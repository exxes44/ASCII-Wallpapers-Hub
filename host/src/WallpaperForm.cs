using System;
using System.Drawing;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AsciiEyeWallpaper
{
    internal sealed class WallpaperForm : Form
    {
        private const int WM_MOUSEACTIVATE = 0x0021;
        private const int MA_NOACTIVATE = 3;
        private const int WM_DISPLAYCHANGE = 0x007E;
        private const string VirtualHostName = "asciieye.local";

        private readonly WallpaperSettings _settings;
        private readonly string _webDir;
        private readonly Func<Task<CoreWebView2Environment>> _envProvider;
        private readonly Action<string> _log;
        private readonly DesktopEmbedder _embedder = new DesktopEmbedder();
        private readonly uint _taskbarCreatedMsg;

        private WebView2 _webView;
        private Timer _syncRetryTimer;
        private Timer _attachRetryTimer;
        private Timer _postAttachVerifyTimer;
        private Timer _revealFallbackTimer;

        private bool _webViewReady;
        private bool _apiConfirmed;
        private bool _firstFrameRevealed;
        private bool _firstCursorLogged;
        private bool _cursorDispatchInFlight;
        private double _lastSentNx = -1.0;
        private double _lastSentNy = -1.0;
        private bool _autoPausedByFullscreen;
        private bool? _lastEffectivePaused;
        private int _syncRetriesLeft;
        private int _attachRetriesLeft;
        private bool _isClosing;

        public int MonitorIndex { get; private set; }
        public string MonitorDeviceName { get; private set; }
        public bool IsPrimaryMonitor { get; private set; }
        public Rectangle TargetScreenBounds { get; private set; }
        public DesktopEmbedResult LastEmbedResult { get; private set; }
        public SmartGazeState GazeState { get; private set; }
        public bool IsAutoPausedByFullscreen { get { return _autoPausedByFullscreen; } }
        public bool IsWebViewReady { get { return _webViewReady && !_isClosing; } }
        public bool IsFirstFrameRevealed { get { return _firstFrameRevealed; } }
        public double LastSentNx { get { return _lastSentNx; } }
        public double LastSentNy { get { return _lastSentNy; } }

        public event Action StateChanged;
        public event Action DisplayChangedRequested;
        public event Action ExplorerRestarted;
        public event Action FirstFrameRevealed;

        public WallpaperForm(
            int monitorIndex,
            Screen screen,
            WallpaperSettings settings,
            string webDir,
            Func<Task<CoreWebView2Environment>> envProvider,
            Action<string> log)
        {
            MonitorIndex = monitorIndex;
            MonitorDeviceName = screen.DeviceName;
            IsPrimaryMonitor = screen.Primary;
            TargetScreenBounds = screen.Bounds;
            GazeState = new SmartGazeState(monitorIndex);

            _settings = settings;
            _webDir = webDir;
            _envProvider = envProvider;
            _log = log ?? delegate { };
            _taskbarCreatedMsg = NativeMethods.RegisterWindowMessage("TaskbarCreated");

            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            BackColor = Color.Black;
            Text = "AsciiEyeWallpaperHost_" + monitorIndex;
            DoubleBuffered = true;
            Bounds = TargetScreenBounds;

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.Black
            };
            Controls.Add(_webView);

            _syncRetryTimer = new Timer { Interval = 250 };
            _syncRetryTimer.Tick += SyncRetryTimer_Tick;

            _attachRetryTimer = new Timer { Interval = 100 };
            _attachRetryTimer.Tick += AttachRetryTimer_Tick;

            _postAttachVerifyTimer = new Timer { Interval = 1500 };
            _postAttachVerifyTimer.Tick += (s, e) =>
            {
                _postAttachVerifyTimer.Stop();
                if (!_isClosing && IsHandleCreated && LastEmbedResult != null && LastEmbedResult.Success)
                {
                    _embedder.UpdateBounds(Handle, TargetScreenBounds);
                }
            };

            _revealFallbackTimer = new Timer { Interval = 10000 };
            _revealFallbackTimer.Tick += (s, e) =>
            {
                _revealFallbackTimer.Stop();
                RevealFirstFrame("timeout-fallback");
            };
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                // Include WS_EX_LAYERED from creation so alpha=0 prevents ANY top-level black flash
                // or cold-boot blocker before DesktopEmbedder attaches behind SHELLDLL_DefView!
                cp.ExStyle |= (int)(NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_NOACTIVATE | NativeMethods.WS_EX_LAYERED);
                cp.ExStyle &= ~(int)NativeMethods.WS_EX_APPWINDOW;
                return cp;
            }
        }

        protected override bool ShowWithoutActivation
        {
            get { return true; }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            // Keep completely invisible until attached to desktop AND first WebGL2 frame paints.
            NativeMethods.SetLayeredWindowAttributes(Handle, 0, 0, NativeMethods.LWA_ALPHA);
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            _attachRetriesLeft = 250; // Up to 25s wait during early Windows logon before Explorer creates Progman/DefView
            AttachToDesktop();
            InitializeWebViewAsync();
            _revealFallbackTimer.Start();
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == WM_MOUSEACTIVATE)
            {
                m.Result = new IntPtr(MA_NOACTIVATE);
                return;
            }

            if (m.Msg == WM_DISPLAYCHANGE)
            {
                var h = DisplayChangedRequested;
                if (h != null) h();
            }
            else if (_taskbarCreatedMsg != 0 && m.Msg == (int)_taskbarCreatedMsg)
            {
                _log("[Mon " + MonitorIndex + "] Explorer restarted (TaskbarCreated); re-attaching wallpaper.");
                AttachToDesktop();
                var h = ExplorerRestarted;
                if (h != null) h();
            }

            base.WndProc(ref m);
        }

        public void AttachToDesktop()
        {
            if (_isClosing || !IsHandleCreated) return;
            // Start with alpha=1 on Win11 Raised Desktop until WebGL2 paints its first frame,
            // so the exact-match static desktop wallpaper stays visible with zero black flash!
            byte initialAlpha = _firstFrameRevealed ? (byte)255 : (byte)1;
            LastEmbedResult = _embedder.Attach(Handle, TargetScreenBounds, initialAlpha);
            _log("[Mon " + MonitorIndex + "] " + LastEmbedResult.Message);

            if (LastEmbedResult.Success)
            {
                _attachRetryTimer.Stop();
                _postAttachVerifyTimer.Stop();
                _postAttachVerifyTimer.Start();
            }
            else if (_attachRetriesLeft > 0 && !_attachRetryTimer.Enabled)
            {
                _attachRetryTimer.Start();
            }
        }

        private void AttachRetryTimer_Tick(object sender, EventArgs e)
        {
            if (_isClosing || !IsHandleCreated)
            {
                _attachRetryTimer.Stop();
                return;
            }
            _attachRetriesLeft--;
            byte initialAlpha = _firstFrameRevealed ? (byte)255 : (byte)1;
            LastEmbedResult = _embedder.Attach(Handle, TargetScreenBounds, initialAlpha);
            if (LastEmbedResult.Success)
            {
                _attachRetryTimer.Stop();
                _log("[Mon " + MonitorIndex + "] Early-boot attach succeeded: " + LastEmbedResult.Message);
                _postAttachVerifyTimer.Start();
            }
            else if (_attachRetriesLeft <= 0)
            {
                _attachRetryTimer.Stop();
                _log("[Mon " + MonitorIndex + "] Early-boot attach retries exhausted: " + LastEmbedResult.Message);
            }
        }

        public void EnsureAttachedAndOrdered()
        {
            if (_isClosing || !IsHandleCreated) return;
            if (LastEmbedResult == null || !LastEmbedResult.Success || !_embedder.IsAttachmentHealthy(Handle))
            {
                _attachRetriesLeft = Math.Max(_attachRetriesLeft, 80);
                AttachToDesktop();
                return;
            }
            _embedder.UpdateBounds(Handle, TargetScreenBounds);
        }

        private void RevealFirstFrame(string reason)
        {
            if (_isClosing || _firstFrameRevealed) return;
            _firstFrameRevealed = true;
            try { _revealFallbackTimer.Stop(); } catch { }

            // Only reveal visually if already attached behind desktop icons (prevents revealing as a top-level window on cold boot!).
            if (IsHandleCreated && LastEmbedResult != null && LastEmbedResult.Success)
            {
                _embedder.SetWindowAlpha(Handle, 255);
                _log("[Mon " + MonitorIndex + "] Revealed live WebGL2 eye (" + reason + ").");
            }
            else
            {
                _log("[Mon " + MonitorIndex + "] First frame ready (" + reason + "); awaiting desktop attach before reveal.");
            }
            var h = FirstFrameRevealed;
            if (h != null) h();
        }

        public void UpdateScreenBounds(Rectangle bounds)
        {
            TargetScreenBounds = bounds;
            if (_isClosing || !IsHandleCreated) return;

            if (LastEmbedResult != null && LastEmbedResult.Success)
            {
                _embedder.UpdateBounds(Handle, TargetScreenBounds);
                _log("[Mon " + MonitorIndex + "] Updated monitor bounds to " + TargetScreenBounds);
            }
            else
            {
                Bounds = TargetScreenBounds;
            }
        }

        private async void InitializeWebViewAsync()
        {
            try
            {
                var env = await _envProvider();
                if (_isClosing || IsDisposed)
                    return;

                await _webView.EnsureCoreWebView2Async(env);

                if (_isClosing || IsDisposed || _webView.CoreWebView2 == null)
                    return;

                var core = _webView.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsBuiltInErrorPageEnabled = false;

                core.NavigationCompleted += Core_NavigationCompleted;
                core.WebMessageReceived += Core_WebMessageReceived;

                core.SetVirtualHostNameToFolderMapping(
                    VirtualHostName,
                    _webDir,
                    CoreWebView2HostResourceAccessKind.Allow);

                string url = string.Format(
                    CultureInfo.InvariantCulture,
                    "https://{0}/index.html?mode={1}&theme={2}&scale={3}&hud={4}",
                    VirtualHostName,
                    Uri.EscapeDataString(_settings.Mode ?? "auto"),
                    Uri.EscapeDataString(_settings.Theme ?? "crimson"),
                    _settings.Scale.ToString("0.###", CultureInfo.InvariantCulture),
                    _settings.HudVisible ? "1" : "0");
                _log("[Mon " + MonitorIndex + "] Navigating WebView2 to " + url);
                core.Navigate(url);
            }
            catch (Exception ex)
            {
                _log("[Mon " + MonitorIndex + "] WebView2 initialization error: " + ex);
            }
        }

        private void Core_WebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (_isClosing || IsDisposed) return;
            try
            {
                string msg = e.TryGetWebMessageAsString();
                if (string.Equals(msg, "first-frame", StringComparison.OrdinalIgnoreCase))
                {
                    RevealFirstFrame("first-frame");
                }
            }
            catch { }
        }

        private void Core_NavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (_isClosing || IsDisposed) return;

            _log("[Mon " + MonitorIndex + "] NavigationCompleted: IsSuccess=" + e.IsSuccess + ", WebErrorStatus=" + e.WebErrorStatus);
            _webViewReady = true;
            _lastEffectivePaused = null;
            _syncRetriesLeft = 8;
            ApplyAllSettingsToWeb();
            _syncRetryTimer.Start();
        }

        private void SyncRetryTimer_Tick(object sender, EventArgs e)
        {
            if (_isClosing || !_webViewReady || _syncRetriesLeft <= 0)
            {
                _syncRetryTimer.Stop();
                return;
            }
            _syncRetriesLeft--;
            ApplyAllSettingsToWeb();
        }

        public void ApplyAllSettingsToWeb()
        {
            if (!_webViewReady || _isClosing || _webView == null || _webView.CoreWebView2 == null)
                return;

            bool effectivePaused = GetEffectivePaused();
            _lastEffectivePaused = effectivePaused;

            string scaleStr = _settings.Scale.ToString("0.###", CultureInfo.InvariantCulture);
            string hudStr = _settings.HudVisible ? "true" : "false";
            string pausedStr = effectivePaused ? "true" : "false";

            string js = string.Format(
                CultureInfo.InvariantCulture,
                "if(window.AsciiEye){{window.AsciiEye.setMode('{0}');window.AsciiEye.setTheme('{1}');window.AsciiEye.setScale({2});window.AsciiEye.setHudVisible({3});window.AsciiEye.setPaused({4});'ok'}}else{{'pending'}}",
                EscapeJs(_settings.Mode),
                EscapeJs(_settings.Theme),
                scaleStr,
                hudStr,
                pausedStr);

            ExecuteScriptSafe(js, result =>
            {
                if (result != null && result.Contains("ok"))
                {
                    if (!_apiConfirmed)
                    {
                        _apiConfirmed = true;
                        _log("[Mon " + MonitorIndex + "] window.AsciiEye JS API connected and initial settings applied.");
                    }
                    _syncRetryTimer.Stop();
                    _syncRetriesLeft = 0;
                }
            });
        }

        public void PushMode(string mode)
        {
            ExecuteScriptSafe("if(window.AsciiEye)window.AsciiEye.setMode('" + EscapeJs(mode) + "');");
        }

        public void PushTheme(string theme)
        {
            ExecuteScriptSafe("if(window.AsciiEye)window.AsciiEye.setTheme('" + EscapeJs(theme) + "');");
        }

        public void PushScale(double scale)
        {
            string s = scale.ToString("0.###", CultureInfo.InvariantCulture);
            ExecuteScriptSafe("if(window.AsciiEye)window.AsciiEye.setScale(" + s + ");");
        }

        public void PushHudVisible(bool visible)
        {
            ExecuteScriptSafe("if(window.AsciiEye)window.AsciiEye.setHudVisible(" + (visible ? "true" : "false") + ");");
        }

        public void SetAutoPausedByFullscreen(bool autoPaused)
        {
            if (_autoPausedByFullscreen == autoPaused) return;
            _autoPausedByFullscreen = autoPaused;
            _log("[Mon " + MonitorIndex + "] Fullscreen auto-pause -> " + autoPaused);
            SyncEffectivePauseState();
        }

        public void SyncEffectivePauseState()
        {
            bool effective = GetEffectivePaused();
            if (_lastEffectivePaused.HasValue && _lastEffectivePaused.Value == effective)
                return;

            _lastEffectivePaused = effective;
            ExecuteScriptSafe("if(window.AsciiEye)window.AsciiEye.setPaused(" + (effective ? "true" : "false") + ");");
            var handler = StateChanged;
            if (handler != null) handler();
        }

        public bool GetEffectivePaused()
        {
            return _settings.Paused || (_settings.PauseOnFullscreen && _autoPausedByFullscreen);
        }

        public void TriggerBlink()
        {
            if (GetEffectivePaused()) return;
            ExecuteScriptSafe("if(window.AsciiEye)window.AsciiEye.triggerBlink();");
        }

        public async void PushCursorNormalized(double nx, double ny)
        {
            if (_isClosing || !_webViewReady || _webView == null || _webView.CoreWebView2 == null)
                return;
            if (GetEffectivePaused() || _cursorDispatchInFlight)
                return;

            if (Math.Abs(nx - _lastSentNx) < 0.0004 && Math.Abs(ny - _lastSentNy) < 0.0004)
                return;

            _lastSentNx = nx;
            _lastSentNy = ny;
            _cursorDispatchInFlight = true;

            try
            {
                string js = string.Format(
                    CultureInfo.InvariantCulture,
                    "if(window.AsciiEye)window.AsciiEye.setCursor({0:0.0000},{1:0.0000});",
                    nx, ny);
                await _webView.CoreWebView2.ExecuteScriptAsync(js);

                if (!_firstCursorLogged)
                {
                    _firstCursorLogged = true;
                    _log(string.Format(
                        CultureInfo.InvariantCulture,
                        "[Mon {0}] First gaze update injected: nx={1:0.0000}, ny={2:0.0000} (phase={3})",
                        MonitorIndex, nx, ny, GazeState.CurrentPhase));
                }
            }
            catch
            {
                // Ignore transient IPC errors during shutdown/navigation.
            }
            finally
            {
                _cursorDispatchInFlight = false;
            }
        }

        private async void ExecuteScriptSafe(string script, Action<string> onResult = null)
        {
            if (_isClosing || !_webViewReady || _webView == null || _webView.CoreWebView2 == null)
                return;

            try
            {
                string res = await _webView.CoreWebView2.ExecuteScriptAsync(script);
                if (onResult != null) onResult(res);
            }
            catch
            {
                // Ignore during shutdown.
            }
        }

        private static string EscapeJs(string value)
        {
            if (string.IsNullOrEmpty(value)) return string.Empty;
            return value.Replace("\\", "\\\\").Replace("'", "\\'");
        }

        public void ShutdownCleanly(bool refreshDesktop)
        {
            if (_isClosing) return;
            _isClosing = true;

            try { _syncRetryTimer.Stop(); _syncRetryTimer.Dispose(); } catch { }
            try { _attachRetryTimer.Stop(); _attachRetryTimer.Dispose(); } catch { }
            try { _postAttachVerifyTimer.Stop(); _postAttachVerifyTimer.Dispose(); } catch { }
            try { _revealFallbackTimer.Stop(); _revealFallbackTimer.Dispose(); } catch { }

            try
            {
                if (_webView != null)
                {
                    _webView.Dispose();
                    _webView = null;
                }
            }
            catch { }

            if (IsHandleCreated)
            {
                if (refreshDesktop)
                {
                    _embedder.DetachAndRefreshDesktop(Handle);
                }
                else
                {
                    try
                    {
                        NativeMethods.SetWindowPos(
                            Handle,
                            IntPtr.Zero,
                            0, 0, 0, 0,
                            NativeMethods.SWP_HIDEWINDOW | NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE |
                            NativeMethods.SWP_NOZORDER | NativeMethods.SWP_NOACTIVATE);
                        NativeMethods.SetParent(Handle, IntPtr.Zero);
                    }
                    catch { }
                }
            }

            try { Close(); } catch { }
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!_isClosing)
            {
                _isClosing = true;
                try { _syncRetryTimer.Stop(); _syncRetryTimer.Dispose(); } catch { }
            try { _attachRetryTimer.Stop(); _attachRetryTimer.Dispose(); } catch { }
            try { _postAttachVerifyTimer.Stop(); _postAttachVerifyTimer.Dispose(); } catch { }
            try { _revealFallbackTimer.Stop(); _revealFallbackTimer.Dispose(); } catch { }
                if (IsHandleCreated)
                {
                    try { NativeMethods.SetParent(Handle, IntPtr.Zero); } catch { }
                }
            }
            base.OnFormClosing(e);
        }
    }
}
