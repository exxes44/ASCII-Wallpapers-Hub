using System;
using System.Drawing;
using System.Globalization;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AsciiEyeWallpaper
{
    internal enum MonitorPowerMode
    {
        FullDesktop = 0,   // Desktop open & active on this monitor -> Max FPS (native refresh)
        IdleMonitor = 1,   // Secondary monitor with open desktop while cursor is elsewhere -> 30 FPS
        BackgroundApp = 2, // App window open over part of monitor, desktop inactive -> 18 FPS
        Occluded = 3       // Covered by fullscreen/maximized/tiled apps or locked -> 0 FPS (paused)
    }

    internal sealed class WallpaperForm : Form
    {
        private const int WM_MOUSEACTIVATE = 0x0021;
        private const int MA_NOACTIVATE = 3;
        private const int WM_DISPLAYCHANGE = 0x007E;
        private const string VirtualHostName = "asciieye.local";

        private readonly WallpaperSettings _settings;
        private readonly Func<string> _webDirProvider;
        private readonly Func<string, WallpaperCatalogEntry> _catalogLookup;
        private readonly Func<Task<CoreWebView2Environment>> _envProvider;
        private readonly Action<string> _log;
        private readonly DesktopEmbedder _embedder = new DesktopEmbedder();
        private readonly uint _taskbarCreatedMsg;

        private WebView2 _webView;
        private string _mappedWebDir;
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
        private MonitorPowerMode _powerMode = MonitorPowerMode.FullDesktop;
        private int _targetFps; // 0 = uncapped max FPS, >0 = throttled FPS
        private long _lastCursorPushMs;
        private int _syncRetriesLeft;
        private int _attachRetriesLeft;
        private bool _isClosing;

        public int MonitorIndex { get; private set; }
        public string MonitorDeviceName { get; private set; }
        public bool IsPrimaryMonitor { get; private set; }
        public Rectangle TargetScreenBounds { get; private set; }
        public Rectangle TargetWorkingArea { get; private set; }
        public DesktopEmbedResult LastEmbedResult { get; private set; }
        public SmartGazeState GazeState { get; private set; }
        public bool IsAutoPausedByFullscreen { get { return _autoPausedByFullscreen; } }
        public MonitorPowerMode PowerMode { get { return _powerMode; } }
        public int TargetFps { get { return _targetFps; } }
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
            Func<string> webDirProvider,
            Func<string, WallpaperCatalogEntry> catalogLookup,
            Func<Task<CoreWebView2Environment>> envProvider,
            Action<string> log)
        {
            MonitorIndex = monitorIndex;
            MonitorDeviceName = screen.DeviceName;
            IsPrimaryMonitor = screen.Primary;
            TargetScreenBounds = screen.Bounds;
            TargetWorkingArea = screen.WorkingArea;
            GazeState = new SmartGazeState(monitorIndex);

            _settings = settings;
            _webDirProvider = webDirProvider;
            _catalogLookup = catalogLookup;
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

            if (IsHandleCreated && LastEmbedResult != null && LastEmbedResult.Success)
            {
                _embedder.SetWindowAlpha(Handle, 255);
                _log("[Mon " + MonitorIndex + "] Revealed live WebGL2 wallpaper (" + reason + ", id=" + _settings.WallpaperId + ").");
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

        private WallpaperCatalogEntry ResolveCurrentEntry()
        {
            WallpaperCatalogEntry entry = _catalogLookup != null ? _catalogLookup(_settings.WallpaperId) : null;
            if (entry != null) return entry;

            if (string.Equals(_settings.WallpaperId, "spider", StringComparison.OrdinalIgnoreCase))
            {
                return new WallpaperCatalogEntry
                {
                    Id = "spider", Kind = "procedural", Entry = "spider.html", DefaultTheme = "toxic"
                };
            }

            if (WallpaperSettings.IsSceneWallpaper(_settings.WallpaperId))
            {
                return new WallpaperCatalogEntry
                {
                    Id = _settings.WallpaperId, Kind = "illustrated", Entry = "knight.html", Scene = _settings.WallpaperId, DefaultTheme = "crimson"
                };
            }

            return new WallpaperCatalogEntry
            {
                Id = "eye", Kind = "procedural", Entry = "index.html", DefaultTheme = "crimson"
            };
        }

        private string BuildWallpaperUrl()
        {
            WallpaperCatalogEntry entry = ResolveCurrentEntry();
            string entryFile = string.IsNullOrWhiteSpace(entry.Entry) ? "index.html" : entry.Entry.TrimStart('/');

            if (entry.IsEye)
            {
                return string.Format(
                    CultureInfo.InvariantCulture,
                    "https://{0}/{1}?mode={2}&theme={3}&eyeColor={4}&bgColor={5}&scale={6}&hud={7}",
                    VirtualHostName,
                    entryFile,
                    Uri.EscapeDataString(_settings.Mode ?? "auto"),
                    Uri.EscapeDataString(_settings.Theme ?? "crimson"),
                    Uri.EscapeDataString(_settings.EyeColor ?? ""),
                    Uri.EscapeDataString(_settings.BgColor ?? "#000000"),
                    _settings.Scale.ToString("0.###", CultureInfo.InvariantCulture),
                    _settings.HudVisible ? "1" : "0");
            }

            if (entry.IsIllustrated)
            {
                string sceneId = string.IsNullOrWhiteSpace(entry.Scene) ? entry.Id : entry.Scene;
                return string.Format(
                    CultureInfo.InvariantCulture,
                    "https://{0}/{1}?scene={2}&theme={3}&accentColor={4}&bgColor={5}&retro={6}&intensity={7}&scale={8}",
                    VirtualHostName,
                    entryFile,
                    Uri.EscapeDataString(sceneId),
                    Uri.EscapeDataString(_settings.KnightTheme ?? entry.DefaultTheme ?? "crimson"),
                    Uri.EscapeDataString(_settings.KnightAccentColor ?? ""),
                    Uri.EscapeDataString(_settings.KnightBgColor ?? "#06040a"),
                    _settings.KnightRetro ? "1" : "0",
                    _settings.KnightIntensity.ToString("0.###", CultureInfo.InvariantCulture),
                    _settings.Scale.ToString("0.###", CultureInfo.InvariantCulture));
            }

            // Generic procedural wallpaper (e.g. spider.html or future procedural scenes in catalog.json).
            return string.Format(
                CultureInfo.InvariantCulture,
                "https://{0}/{1}?theme={2}&accentColor={3}&bgColor={4}&retro={5}&intensity={6}&scale={7}",
                VirtualHostName,
                entryFile,
                Uri.EscapeDataString(_settings.KnightTheme ?? entry.DefaultTheme ?? "toxic"),
                Uri.EscapeDataString(_settings.KnightAccentColor ?? ""),
                Uri.EscapeDataString(_settings.KnightBgColor ?? "#04070a"),
                _settings.KnightRetro ? "1" : "0",
                _settings.KnightIntensity.ToString("0.###", CultureInfo.InvariantCulture),
                _settings.Scale.ToString("0.###", CultureInfo.InvariantCulture));
        }

        public void EnsureVirtualHostMappingCurrent()
        {
            if (_isClosing || IsDisposed || _webView == null || _webView.CoreWebView2 == null)
                return;

            string currentDir = _webDirProvider();
            if (!string.Equals(_mappedWebDir, currentDir, StringComparison.OrdinalIgnoreCase))
            {
                _mappedWebDir = currentDir;
                _webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                    VirtualHostName,
                    currentDir,
                    CoreWebView2HostResourceAccessKind.Allow);
            }
        }

        public void NavigateToCurrentWallpaper()
        {
            if (_isClosing || IsDisposed || _webView == null || _webView.CoreWebView2 == null)
                return;

            EnsureVirtualHostMappingCurrent();

            _webViewReady = false;
            _apiConfirmed = false;
            _firstCursorLogged = false;
            _lastSentNx = -1.0;
            _lastSentNy = -1.0;
            _lastEffectivePaused = null;
            _syncRetryTimer.Stop();

            string url = BuildWallpaperUrl();
            _log("[Mon " + MonitorIndex + "] Switching wallpaper -> " + url);
            _webView.CoreWebView2.Navigate(url);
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

                _mappedWebDir = _webDirProvider();
                core.SetVirtualHostNameToFolderMapping(
                    VirtualHostName,
                    _mappedWebDir,
                    CoreWebView2HostResourceAccessKind.Allow);

                string url = BuildWallpaperUrl();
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
            string pausedStr = effectivePaused ? "true" : "false";
            WallpaperCatalogEntry entry = ResolveCurrentEntry();
            string js;

            if (entry.IsEye)
            {
                string hudStr = _settings.HudVisible ? "true" : "false";
                js = string.Format(
                    CultureInfo.InvariantCulture,
                    "if(window.AsciiEye){{" +
                    "if(window.AsciiEye.setMode)window.AsciiEye.setMode('{0}');" +
                    "if(window.AsciiEye.setTheme)window.AsciiEye.setTheme('{1}');" +
                    "if('{2}'!=='' && window.AsciiEye.setEyeColor)window.AsciiEye.setEyeColor('{2}');" +
                    "if(window.AsciiEye.setBgColor)window.AsciiEye.setBgColor('{3}');" +
                    "if(window.AsciiEye.setScale)window.AsciiEye.setScale({4});" +
                    "if(window.AsciiEye.setHudVisible)window.AsciiEye.setHudVisible({5});" +
                    "if(window.AsciiEye.setTargetFps)window.AsciiEye.setTargetFps({7});" +
                    "if(window.AsciiEye.setPaused)window.AsciiEye.setPaused({6});" +
                    "'ok'}}else{{'pending'}}",
                    EscapeJs(_settings.Mode),
                    EscapeJs(_settings.Theme),
                    EscapeJs(_settings.EyeColor),
                    EscapeJs(_settings.BgColor),
                    scaleStr,
                    hudStr,
                    pausedStr,
                    _targetFps);
            }
            else
            {
                string retroStr = _settings.KnightRetro ? "true" : "false";
                string intensityStr = _settings.KnightIntensity.ToString("0.###", CultureInfo.InvariantCulture);
                string sceneCall = entry.IsIllustrated
                    ? ("if(window.AsciiEye.setScene)window.AsciiEye.setScene('" + EscapeJs(string.IsNullOrWhiteSpace(entry.Scene) ? entry.Id : entry.Scene) + "');")
                    : "";
                js = string.Format(
                    CultureInfo.InvariantCulture,
                    "if(window.AsciiEye){{" +
                    "{7}" +
                    "if(window.AsciiEye.setTheme)window.AsciiEye.setTheme('{0}');" +
                    "if('{1}'!==''){{if(window.AsciiEye.setAccentColor)window.AsciiEye.setAccentColor('{1}');else if(window.AsciiEye.setEyeColor)window.AsciiEye.setEyeColor('{1}');}}" +
                    "if(window.AsciiEye.setBgColor)window.AsciiEye.setBgColor('{2}');" +
                    "if(window.AsciiEye.setRetro)window.AsciiEye.setRetro({3});" +
                    "if(window.AsciiEye.setIntensity)window.AsciiEye.setIntensity({4});" +
                    "if(window.AsciiEye.setScale)window.AsciiEye.setScale({5});" +
                    "if(window.AsciiEye.setTargetFps)window.AsciiEye.setTargetFps({8});" +
                    "if(window.AsciiEye.setPaused)window.AsciiEye.setPaused({6});" +
                    "'ok'}}else{{'pending'}}",
                    EscapeJs(_settings.KnightTheme),
                    EscapeJs(_settings.KnightAccentColor),
                    EscapeJs(_settings.KnightBgColor),
                    retroStr,
                    intensityStr,
                    scaleStr,
                    pausedStr,
                    sceneCall,
                    _targetFps);
            }

            ExecuteScriptSafe(js, result =>
            {
                if (result != null && result.Contains("ok"))
                {
                    if (!_apiConfirmed)
                    {
                        _apiConfirmed = true;
                        _log("[Mon " + MonitorIndex + "] window.AsciiEye JS API connected (id=" + _settings.WallpaperId + ").");
                    }
                    _syncRetryTimer.Stop();
                    _syncRetriesLeft = 0;
                }
            });
        }

        public void PushScene(string sceneId)
        {
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setScene)window.AsciiEye.setScene('" + EscapeJs(sceneId) + "');");
        }

        public void PushMode(string mode)
        {
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setMode)window.AsciiEye.setMode('" + EscapeJs(mode) + "');");
        }

        public void PushTheme(string theme)
        {
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setTheme)window.AsciiEye.setTheme('" + EscapeJs(theme) + "');");
        }

        public void PushEyeColor(string hex)
        {
            string escaped = EscapeJs(hex);
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setEyeColor)window.AsciiEye.setEyeColor('" + escaped + "');");
        }

        public void PushAccentColor(string hex)
        {
            string escaped = EscapeJs(hex);
            ExecuteScriptSafe(
                "if(window.AsciiEye){if(window.AsciiEye.setAccentColor)window.AsciiEye.setAccentColor('" + escaped +
                "');else if(window.AsciiEye.setEyeColor)window.AsciiEye.setEyeColor('" + escaped + "');}");
        }

        public void PushBgColor(string hex)
        {
            string escaped = EscapeJs(hex);
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setBgColor)window.AsciiEye.setBgColor('" + escaped + "');");
        }

        public void PushRetro(bool retro)
        {
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setRetro)window.AsciiEye.setRetro(" + (retro ? "true" : "false") + ");");
        }

        public void PushIntensity(double intensity)
        {
            string v = intensity.ToString("0.###", CultureInfo.InvariantCulture);
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setIntensity)window.AsciiEye.setIntensity(" + v + ");");
        }

        public void PushScale(double scale)
        {
            string s = scale.ToString("0.###", CultureInfo.InvariantCulture);
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setScale)window.AsciiEye.setScale(" + s + ");");
        }

        public void PushHudVisible(bool visible)
        {
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setHudVisible)window.AsciiEye.setHudVisible(" + (visible ? "true" : "false") + ");");
        }

        public void PushTargetFps(int fps)
        {
            if (fps < 0) fps = 0;
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setTargetFps)window.AsciiEye.setTargetFps(" + fps.ToString(CultureInfo.InvariantCulture) + ");");
        }

        public void SetPowerMode(MonitorPowerMode mode, int targetFps)
        {
            if (targetFps < 0) targetFps = 0;
            bool pause = (mode == MonitorPowerMode.Occluded);
            bool modeChanged = _powerMode != mode;
            bool fpsChanged = _targetFps != targetFps;

            _powerMode = mode;
            _targetFps = targetFps;

            if (modeChanged)
            {
                _log(string.Format(
                    CultureInfo.InvariantCulture,
                    "[Mon {0}] Power mode -> {1} ({2})",
                    MonitorIndex,
                    mode,
                    pause ? "0 FPS paused" : (targetFps == 0 ? "MAX FPS" : targetFps + " FPS")));
            }

            if (fpsChanged && !pause)
            {
                PushTargetFps(targetFps);
            }

            if (_autoPausedByFullscreen != pause)
            {
                _autoPausedByFullscreen = pause;
                SyncEffectivePauseState();
                if (!pause)
                {
                    PushTargetFps(targetFps);
                }
            }
        }

        public void SetAutoPausedByFullscreen(bool autoPaused)
        {
            if (autoPaused)
                SetPowerMode(MonitorPowerMode.Occluded, 0);
            else
                SetPowerMode(MonitorPowerMode.FullDesktop, 0);
        }

        public void SyncEffectivePauseState()
        {
            bool effective = GetEffectivePaused();
            if (_lastEffectivePaused.HasValue && _lastEffectivePaused.Value == effective)
                return;

            _lastEffectivePaused = effective;
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.setPaused)window.AsciiEye.setPaused(" + (effective ? "true" : "false") + ");");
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
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.triggerBlink)window.AsciiEye.triggerBlink();");
        }

        public void TriggerGlitch()
        {
            if (GetEffectivePaused()) return;
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.triggerGlitch)window.AsciiEye.triggerGlitch(1.0);");
        }

        public void TriggerRage()
        {
            if (GetEffectivePaused()) return;
            ExecuteScriptSafe("if(window.AsciiEye&&window.AsciiEye.triggerRage)window.AsciiEye.triggerRage(4000);");
        }

        public async void PushCursorNormalized(double nx, double ny, long nowMs)
        {
            if (_isClosing || !_webViewReady || _webView == null || _webView.CoreWebView2 == null)
                return;
            if (GetEffectivePaused() || _cursorDispatchInFlight)
                return;

            // Match cursor IPC rate to this monitor's active power mode so background monitors don't burn WebView2 IPC!
            int minIpcIntervalMs = (_targetFps > 0 && _targetFps <= 45) ? Math.Max(16, 1000 / _targetFps) : 14;
            if (nowMs - _lastCursorPushMs < minIpcIntervalMs)
                return;

            if (Math.Abs(nx - _lastSentNx) < 0.0004 && Math.Abs(ny - _lastSentNy) < 0.0004)
                return;

            _lastCursorPushMs = nowMs;
            _lastSentNx = nx;
            _lastSentNy = ny;
            _cursorDispatchInFlight = true;

            try
            {
                string js = string.Format(
                    CultureInfo.InvariantCulture,
                    "if(window.AsciiEye&&window.AsciiEye.setCursor)window.AsciiEye.setCursor({0:0.0000},{1:0.0000});",
                    nx, ny);
                await _webView.CoreWebView2.ExecuteScriptAsync(js);

                if (!_firstCursorLogged)
                {
                    _firstCursorLogged = true;
                    _log(string.Format(
                        CultureInfo.InvariantCulture,
                        "[Mon {0}] First gaze update injected: nx={1:0.0000}, ny={2:0.0000} (phase={3}, id={4})",
                        MonitorIndex, nx, ny, GazeState.CurrentPhase, _settings.WallpaperId));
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
