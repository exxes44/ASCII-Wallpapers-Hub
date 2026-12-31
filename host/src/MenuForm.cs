using System;
using System.Collections.Generic;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AsciiEyeWallpaper
{
    internal sealed class MenuForm : Form
    {
        private const string VirtualHostName = "asciieye.local";
        private const int BaseWidth = 410;
        private const int BaseHeight = 672;

        private readonly WallpaperController _controller;
        private readonly WallpaperSettings _settings;
        private readonly string _settingsPath;
        private readonly string _exePath;
        private readonly Action _onExit;
        private readonly Action<string> _log;
        private readonly JavaScriptSerializer _json = new JavaScriptSerializer();

        private WebView2 _webView;
        private string _mappedWebDir;
        private bool _webViewInitStarted;
        private bool _webViewReady;
        private bool _allowClose;
        private bool _hasBeenPositioned;
        private bool _applyingFromMenu;

        public MenuForm(
            WallpaperController controller,
            WallpaperSettings settings,
            string settingsPath,
            string exePath,
            Action onExit,
            Action<string> log)
        {
            _controller = controller;
            _settings = settings;
            _settingsPath = settingsPath;
            _exePath = exePath;
            _onExit = onExit;
            _log = log ?? delegate { };

            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            TopMost = true;
            StartPosition = FormStartPosition.Manual;
            KeyPreview = true;
            BackColor = Color.FromArgb(9, 11, 16);
            Text = "ASCII Wallpaper Hub — Меню";
            Size = ComputeScaledSize();

            _webView = new WebView2
            {
                Dock = DockStyle.Fill,
                DefaultBackgroundColor = Color.FromArgb(255, 9, 11, 16)
            };
            Controls.Add(_webView);

            _controller.StateChanged += OnHostStateChanged;
            _controller.MonitorsChanged += OnHostStateChanged;
            _controller.CatalogChanged += OnCatalogChanged;
            _controller.UpdateStatusChanged += OnHostStateChanged;
        }

        protected override CreateParams CreateParams
        {
            get
            {
                CreateParams cp = base.CreateParams;
                cp.ExStyle |= (int)NativeMethods.WS_EX_TOOLWINDOW;
                cp.ExStyle &= ~(int)NativeMethods.WS_EX_APPWINDOW;
                return cp;
            }
        }

        protected override void OnHandleCreated(EventArgs e)
        {
            base.OnHandleCreated(e);
            ApplyWindows11GlassChrome();
        }

        private void ApplyWindows11GlassChrome()
        {
            try
            {
                int dark = 1;
                NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));

                int round = NativeMethods.DWMWCP_ROUND;
                NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));

                int borderColor = 0x002B2227;
                NativeMethods.DwmSetWindowAttribute(Handle, NativeMethods.DWMWA_BORDER_COLOR, ref borderColor, sizeof(int));
            }
            catch
            {
                // Older Windows 10 builds ignore DWMWA_WINDOW_CORNER_PREFERENCE cleanly.
            }
        }

        private Size ComputeScaledSize()
        {
            float dpiScale = 1.0f;
            try
            {
                using (var g = Graphics.FromHwnd(IntPtr.Zero))
                {
                    dpiScale = Math.Max(1.0f, g.DpiX / 96.0f);
                }
            }
            catch { }

            return new Size(
                (int)Math.Round(BaseWidth * dpiScale),
                (int)Math.Round(BaseHeight * dpiScale));
        }

        public void PositionNearTray()
        {
            Screen primary = Screen.PrimaryScreen ?? Screen.AllScreens[0];
            Rectangle wa = primary.WorkingArea;
            int margin = 14;

            int x = wa.Right - Width - margin;
            int y = wa.Bottom - Height - margin;

            if (x < wa.Left + margin)
                x = wa.Left + Math.Max(0, (wa.Width - Width) / 2);
            if (y < wa.Top + margin)
                y = wa.Top + Math.Max(0, (wa.Height - Height) / 2);

            Location = new Point(x, y);
            _hasBeenPositioned = true;
        }

        private void EnsureWithinVisibleScreen()
        {
            bool visibleOnAny = false;
            Rectangle myRect = Bounds;
            foreach (var s in Screen.AllScreens)
            {
                Rectangle inter = Rectangle.Intersect(myRect, s.WorkingArea);
                if (inter.Width >= 120 && inter.Height >= 120)
                {
                    visibleOnAny = true;
                    break;
                }
            }
            if (!visibleOnAny)
                PositionNearTray();
        }

        public void ShowMenu()
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(ShowMenu)); } catch { }
                return;
            }

            if (!_hasBeenPositioned)
                PositionNearTray();
            else
                EnsureWithinVisibleScreen();

            if (!_webViewInitStarted)
                InitializeWebViewAsync();

            if (!Visible)
                Show();

            WindowState = FormWindowState.Normal;
            TopMost = true;
            BringToFront();
            Activate();
            try { NativeMethods.SetForegroundWindow(Handle); } catch { }

            PushStateToWeb();
            _log("[Menu] Opened tray control menu.");
        }

        public void HideMenu()
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(HideMenu)); } catch { }
                return;
            }

            if (Visible)
            {
                Hide();
                _log("[Menu] Hidden to system tray.");
            }
        }

        public void ToggleMenu()
        {
            if (IsDisposed) return;
            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(ToggleMenu)); } catch { }
                return;
            }

            if (Visible)
                HideMenu();
            else
                ShowMenu();
        }

        private async void InitializeWebViewAsync()
        {
            if (_webViewInitStarted || IsDisposed) return;
            _webViewInitStarted = true;

            try
            {
                var env = await _controller.GetSharedEnvironmentAsync();
                if (IsDisposed || _allowClose) return;

                await _webView.EnsureCoreWebView2Async(env);
                if (IsDisposed || _allowClose || _webView.CoreWebView2 == null) return;

                var core = _webView.CoreWebView2;
                core.Settings.AreDefaultContextMenusEnabled = false;
                core.Settings.AreDevToolsEnabled = false;
                core.Settings.IsStatusBarEnabled = false;
                core.Settings.IsZoomControlEnabled = false;
                core.Settings.AreBrowserAcceleratorKeysEnabled = false;
                core.Settings.IsBuiltInErrorPageEnabled = false;

                core.NavigationCompleted += Core_NavigationCompleted;
                core.WebMessageReceived += Core_WebMessageReceived;

                _mappedWebDir = _controller.WebDir;
                core.SetVirtualHostNameToFolderMapping(
                    VirtualHostName,
                    _mappedWebDir,
                    CoreWebView2HostResourceAccessKind.Allow);

                string url = "https://" + VirtualHostName + "/menu.html";
                _log("[Menu] Navigating WebView2 to " + url);
                core.Navigate(url);
            }
            catch (Exception ex)
            {
                _log("[Menu] WebView2 init error: " + ex);
            }
        }

        private void Core_NavigationCompleted(object sender, CoreWebView2NavigationCompletedEventArgs e)
        {
            if (IsDisposed || _allowClose) return;
            _webViewReady = true;
            _log("[Menu] NavigationCompleted: IsSuccess=" + e.IsSuccess);
            PushStateToWeb();
        }

        private void Core_WebMessageReceived(object sender, CoreWebView2WebMessageReceivedEventArgs e)
        {
            if (IsDisposed || _allowClose) return;
            try
            {
                string raw = e.TryGetWebMessageAsString();
                if (string.IsNullOrWhiteSpace(raw))
                    return;

                var msg = _json.DeserializeObject(raw) as IDictionary<string, object>;
                if (msg == null) return;

                object typeObj;
                string type = msg.TryGetValue("type", out typeObj) && typeObj != null
                    ? typeObj.ToString().Trim().ToLowerInvariant()
                    : "";

                if (type == "ready")
                {
                    PushStateToWeb();
                    return;
                }

                if (type == "drag")
                {
                    BeginTitlebarDrag();
                    return;
                }

                if (type == "hide")
                {
                    HideMenu();
                    return;
                }

                if (type == "checkupdates")
                {
                    _controller.CheckForUpdatesAsync(isManual: true);
                    return;
                }

                if (type == "setautoupdate")
                {
                    object valObj;
                    if (msg.TryGetValue("value", out valObj) && valObj != null)
                    {
                        bool enabled;
                        if (valObj is bool) enabled = (bool)valObj;
                        else bool.TryParse(valObj.ToString(), out enabled);
                        _controller.SetAutoUpdateWallpapers(enabled, _settingsPath);
                    }
                    return;
                }

                if (type == "openreleaseurl")
                {
                    _controller.OpenLatestReleaseUrl();
                    return;
                }

                if (type == "triggerglitch")
                {
                    _controller.TriggerGlitchAll();
                    return;
                }

                if (type == "triggerblink")
                {
                    _controller.TriggerBlinkAll();
                    return;
                }

                if (type == "triggerrage")
                {
                    _controller.TriggerRageAll();
                    return;
                }

                if (type == "update")
                {
                    object patchObj;
                    if (msg.TryGetValue("patch", out patchObj))
                    {
                        var patch = patchObj as IDictionary<string, object>;
                        if (patch != null)
                        {
                            _applyingFromMenu = true;
                            try
                            {
                                _controller.ApplyPatch(patch, _settingsPath, _exePath);
                            }
                            finally
                            {
                                _applyingFromMenu = false;
                            }
                        }
                    }
                    return;
                }

                if (type == "action")
                {
                    object actionObj;
                    string action = msg.TryGetValue("action", out actionObj) && actionObj != null
                        ? actionObj.ToString().Trim().ToLowerInvariant()
                        : "";

                    switch (action)
                    {
                        case "drag":
                            BeginTitlebarDrag();
                            break;
                        case "hide":
                            HideMenu();
                            break;
                        case "blink":
                            _controller.TriggerBlinkAll();
                            break;
                        case "glitch":
                            _controller.TriggerGlitchAll();
                            break;
                        case "rage":
                            _controller.TriggerRageAll();
                            break;
                        case "checkupdates":
                            _controller.CheckForUpdatesAsync(isManual: true);
                            break;
                        case "openreleaseurl":
                            _controller.OpenLatestReleaseUrl();
                            break;
                        case "exit":
                            _onExit();
                            break;
                    }
                }
            }
            catch (Exception ex)
            {
                _log("[Menu] WebMessage error: " + ex.Message);
            }
        }

        private void BeginTitlebarDrag()
        {
            if (IsDisposed || !IsHandleCreated) return;
            try
            {
                NativeMethods.ReleaseCapture();
                NativeMethods.SendMessage(Handle, NativeMethods.WM_NCLBUTTONDOWN, new IntPtr(NativeMethods.HTCAPTION), IntPtr.Zero);
            }
            catch { }
        }

        private void OnCatalogChanged()
        {
            if (IsDisposed || _allowClose || !_webViewReady)
                return;

            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(OnCatalogChanged)); } catch { }
                return;
            }

            if (_webView != null && _webView.CoreWebView2 != null)
            {
                string currentDir = _controller.WebDir;
                if (!string.Equals(_mappedWebDir, currentDir, StringComparison.OrdinalIgnoreCase))
                {
                    _mappedWebDir = currentDir;
                    _webView.CoreWebView2.SetVirtualHostNameToFolderMapping(
                        VirtualHostName,
                        currentDir,
                        CoreWebView2HostResourceAccessKind.Allow);
                }
            }

            PushCatalogAndStateToWeb();
        }

        private void OnHostStateChanged()
        {
            if (IsDisposed || _allowClose || _applyingFromMenu || !Visible || !_webViewReady)
                return;

            if (InvokeRequired)
            {
                try { BeginInvoke(new Action(PushStateToWeb)); } catch { }
                return;
            }
            PushStateToWeb();
        }

        private async void PushCatalogAndStateToWeb()
        {
            if (IsDisposed || _allowClose || !_webViewReady || _webView == null || _webView.CoreWebView2 == null)
                return;

            try
            {
                var catalogList = _controller.Catalog != null ? _controller.Catalog.ToMenuList() : new List<Dictionary<string, object>>();
                string catJson = _json.Serialize(catalogList);
                await _webView.CoreWebView2.ExecuteScriptAsync("if(window.MenuApp&&window.MenuApp.setCatalog)window.MenuApp.setCatalog(" + catJson + ");");
            }
            catch { }

            PushStateToWeb();
        }

        public async void PushStateToWeb()
        {
            if (IsDisposed || _allowClose || !_webViewReady || _webView == null || _webView.CoreWebView2 == null)
                return;

            try
            {
                var screens = _controller.OrderedScreens;
                if (screens == null || screens.Length == 0)
                    screens = WallpaperController.GetOrderedScreens();

                var monitors = new List<object>();
                for (int i = 0; i < screens.Length; i++)
                {
                    monitors.Add(new
                    {
                        id = "monitor:" + i,
                        index = i,
                        label = string.Format(
                            "Монитор {0} ({1}x{2}){3}",
                            i + 1,
                            screens[i].Bounds.Width,
                            screens[i].Bounds.Height,
                            screens[i].Primary ? " — основной" : ""),
                        width = screens[i].Bounds.Width,
                        height = screens[i].Bounds.Height,
                        primary = screens[i].Primary
                    });
                }

                bool autoStart = AutorunManager.GetCachedOrFallback(_settings.AutoStart);
                var catalogList = _controller.Catalog != null ? _controller.Catalog.ToMenuList() : new List<Dictionary<string, object>>();
                var updateStatus = _controller.UpdateStatus != null ? _controller.UpdateStatus.ToDictionary() : new Dictionary<string, object>();

                var state = new Dictionary<string, object>
                {
                    { "WallpaperId", _settings.WallpaperId },
                    { "Mode", _settings.Mode },
                    { "Theme", _settings.Theme },
                    { "EyeColor", _settings.EyeColor ?? "" },
                    { "BgColor", _settings.BgColor ?? "#000000" },
                    { "KnightTheme", _settings.KnightTheme },
                    { "KnightAccentColor", _settings.KnightAccentColor ?? "" },
                    { "KnightBgColor", _settings.KnightBgColor ?? "#06040a" },
                    { "KnightRetro", _settings.KnightRetro },
                    { "KnightIntensity", _settings.KnightIntensity },
                    { "Scale", _settings.Scale },
                    { "HudVisible", _settings.HudVisible },
                    { "ClickToBlink", _settings.ClickToBlink },
                    { "PauseOnFullscreen", _settings.PauseOnFullscreen },
                    { "Paused", _settings.Paused },
                    { "AutoStart", autoStart },
                    { "AutoUpdateWallpapers", _settings.AutoUpdateWallpapers },
                    { "autoUpdate", _settings.AutoUpdateWallpapers },
                    { "updateStatus", updateStatus },
                    { "catalog", catalogList },
                    { "MultiMonitorMode", _settings.MultiMonitorMode },
                    { "monitors", monitors },
                    { "activeWindowCount", _controller.ActiveWindowCount },
                    { "isAutoPausedByFullscreen", _controller.IsAnyAutoPausedByFullscreen },
                    { "appVersion", UpdateManager.AppVersion }
                };

                string payload = _json.Serialize(state);
                string js = "if(window.MenuApp&&window.MenuApp.setState)window.MenuApp.setState(" + payload + ");";
                await _webView.CoreWebView2.ExecuteScriptAsync(js);
            }
            catch
            {
                // Ignore transient IPC errors.
            }
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.Escape)
            {
                HideMenu();
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            if (!_allowClose && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                HideMenu();
                return;
            }
            base.OnFormClosing(e);
        }

        public void ForceClose()
        {
            _allowClose = true;
            try
            {
                _controller.StateChanged -= OnHostStateChanged;
                _controller.MonitorsChanged -= OnHostStateChanged;
                _controller.CatalogChanged -= OnCatalogChanged;
                _controller.UpdateStatusChanged -= OnHostStateChanged;
            }
            catch { }

            try
            {
                if (_webView != null)
                {
                    _webView.Dispose();
                    _webView = null;
                }
            }
            catch { }

            try { Close(); } catch { }
            try { Dispose(); } catch { }
        }
    }
}
