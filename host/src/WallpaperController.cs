using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace AsciiEyeWallpaper
{
    internal sealed class WallpaperController : IDisposable
    {
        private readonly WallpaperSettings _settings;
        private readonly string _bundledWebDir;
        private readonly Action<string> _log;
        private readonly UpdateManager _updateManager;
        private readonly List<WallpaperForm> _forms = new List<WallpaperForm>();
        private readonly Dictionary<int, MonitorGazePhase> _lastLoggedPhase = new Dictionary<int, MonitorGazePhase>();

        private readonly Timer _gazeTimer;
        private readonly Timer _fullscreenTimer;
        private readonly Timer _displayChangeDebounce;
        private readonly Timer _bootPriorityResetTimer;
        private readonly Timer _explorerRestartDebounce;
        private readonly ShellBroadcastWindow _shellBroadcastWindow;
        private readonly Stopwatch _frameClock = Stopwatch.StartNew();
        private int _healthTickCounter;

        private Task<CoreWebView2Environment> _sharedEnvTask;
        private Screen[] _orderedScreens = new Screen[0];

        private long _lastTickMs;
        private Point _lastCursorPos;
        private bool _hasLastCursor;
        private bool _lastLeftDown;
        private DateTime _lastClickBlinkUtc = DateTime.MinValue;
        private bool _sessionLocked;
        private bool _disposed;

        public event Action StateChanged;
        public event Action MonitorsChanged;
        public event Action CatalogChanged;
        public event Action UpdateStatusChanged;
        public event Action<string, string> NotificationRequested;

        public WallpaperSettings Settings { get { return _settings; } }
        public string WebDir { get { return _updateManager.EffectiveWebDir; } }
        public WallpaperCatalog Catalog { get { return _updateManager.CurrentCatalog; } }
        public UpdateStatusInfo UpdateStatus { get { return _updateManager.Status; } }
        public Screen[] OrderedScreens { get { return _orderedScreens; } }

        public bool IsAnyAutoPausedByFullscreen
        {
            get { return _forms.Any(f => f.IsAutoPausedByFullscreen); }
        }

        public int ActiveWindowCount { get { return _forms.Count; } }

        public WallpaperController(WallpaperSettings settings, string webDir, Action<string> log)
        {
            _settings = settings;
            _bundledWebDir = webDir;
            _log = log ?? delegate { };

            _updateManager = new UpdateManager(_settings, _bundledWebDir, _log);
            _updateManager.StatusChanged += () =>
            {
                var h = UpdateStatusChanged;
                if (h != null) h();
            };
            _updateManager.CatalogUpdated += (newCount, coreUpdated) =>
            {
                InvokeOrRun(() =>
                {
                    var h = CatalogChanged;
                    if (h != null) h();
                    RaiseStateChanged();
                    if (coreUpdated)
                    {
                        foreach (var f in _forms)
                            f.NavigateToCurrentWallpaper();
                    }
                });
            };
            _updateManager.NotificationRequested += (title, body) =>
            {
                var h = NotificationRequested;
                if (h != null) h(title, body);
            };

            _gazeTimer = new Timer { Interval = 16 }; // Adaptive: 16ms active desktop, 33ms background, 250ms all occluded
            _gazeTimer.Tick += GazeTimer_Tick;

            _fullscreenTimer = new Timer { Interval = 350 };
            _fullscreenTimer.Tick += FullscreenTimer_Tick;

            _displayChangeDebounce = new Timer { Interval = 450 };
            _displayChangeDebounce.Tick += (s, e) =>
            {
                _displayChangeDebounce.Stop();
                if (!_disposed)
                {
                    _log("Display configuration changed; rebuilding monitor windows.");
                    RebuildWindows();
                }
            };

            _bootPriorityResetTimer = new Timer { Interval = 6000 };
            _bootPriorityResetTimer.Tick += (s, e) =>
            {
                _bootPriorityResetTimer.Stop();
                RestoreNormalProcessPriority();
            };

            _explorerRestartDebounce = new Timer { Interval = 350 };
            _explorerRestartDebounce.Tick += (s, e) =>
            {
                _explorerRestartDebounce.Stop();
                if (!_disposed)
                {
                    _log("Explorer TaskbarCreated broadcast received; verifying/re-attaching all wallpaper windows.");
                    foreach (var f in _forms)
                    {
                        f.EnsureAttachedAndOrdered();
                    }
                }
            };

            // Hidden top-level window receives HWND_BROADCAST TaskbarCreated messages (WS_CHILD WallpaperForms cannot!).
            _shellBroadcastWindow = new ShellBroadcastWindow(ScheduleExplorerReattach);

            SystemEvents.DisplaySettingsChanged += OnDisplaySettingsChanged;
            SystemEvents.SessionSwitch += OnSessionSwitch;
        }

        private void OnSessionSwitch(object sender, SessionSwitchEventArgs e)
        {
            if (_disposed) return;
            if (e.Reason == SessionSwitchReason.SessionLock ||
                e.Reason == SessionSwitchReason.ConsoleDisconnect ||
                e.Reason == SessionSwitchReason.RemoteDisconnect)
            {
                _sessionLocked = true;
                _log("Windows session locked; pausing all wallpaper monitors (0 FPS).");
                InvokeOrRun(() => EvaluatePowerStates());
            }
            else if (e.Reason == SessionSwitchReason.SessionUnlock ||
                     e.Reason == SessionSwitchReason.ConsoleConnect ||
                     e.Reason == SessionSwitchReason.RemoteConnect)
            {
                _sessionLocked = false;
                _log("Windows session unlocked; resuming smart wallpaper power evaluation.");
                InvokeOrRun(() => EvaluatePowerStates());
            }
        }

        private void ScheduleExplorerReattach()
        {
            if (_disposed) return;
            _explorerRestartDebounce.Stop();
            _explorerRestartDebounce.Start();
        }

        public void Start()
        {
            try { Process.GetCurrentProcess().PriorityClass = ProcessPriorityClass.AboveNormal; } catch { }
            _bootPriorityResetTimer.Start();

            // Kick off WebView2 environment creation IMMEDIATELY in parallel with desktop discovery & form setup!
            GetSharedEnvironmentAsync();

            RebuildWindows();
            _lastTickMs = _frameClock.ElapsedMilliseconds;
            _gazeTimer.Start();
            _fullscreenTimer.Start();

            _updateManager.StartBackgroundAutoCheck();
        }

        public void CheckForUpdatesAsync(bool isManual)
        {
            _updateManager.CheckForUpdatesAsync(isManual);
        }

        public void OpenLatestReleaseUrl()
        {
            _updateManager.OpenLatestReleaseUrl();
        }

        public void SetAutoUpdateWallpapers(bool enabled, string settingsPath)
        {
            _settings.AutoUpdateWallpapers = enabled;
            if (!string.IsNullOrEmpty(settingsPath))
                _settings.Save(settingsPath);
            RaiseStateChanged();
        }

        public WallpaperCatalogEntry LookupCatalogEntry(string id)
        {
            var cat = _updateManager.CurrentCatalog;
            if (cat != null)
            {
                var found = cat.FindById(id);
                if (found != null) return found;
            }
            return null;
        }

        private bool IsEyeWallpaper(string id)
        {
            var entry = LookupCatalogEntry(id);
            if (entry != null) return entry.IsEye;
            return string.Equals(id, "eye", StringComparison.OrdinalIgnoreCase);
        }

        private bool CanHotSwapScenes(string prevId, string nextId)
        {
            var prev = LookupCatalogEntry(prevId);
            var next = LookupCatalogEntry(nextId);
            if (prev != null && next != null)
            {
                return prev.IsIllustrated && next.IsIllustrated &&
                       string.Equals(prev.Entry, next.Entry, StringComparison.OrdinalIgnoreCase);
            }
            return WallpaperSettings.IsSceneWallpaper(prevId) && WallpaperSettings.IsSceneWallpaper(nextId);
        }

        private void RestoreNormalProcessPriority()
        {
            try
            {
                var p = Process.GetCurrentProcess();
                if (p.PriorityClass != ProcessPriorityClass.Normal)
                {
                    p.PriorityClass = ProcessPriorityClass.Normal;
                    _log("Boot warmup complete; restored process priority to Normal.");
                }
            }
            catch { }
        }

        private void CheckAllFirstFramesRevealed()
        {
            if (_forms.Count > 0 && _forms.All(f => f.IsFirstFrameRevealed))
            {
                try { _bootPriorityResetTimer.Stop(); } catch { }
                RestoreNormalProcessPriority();
            }
        }

        public Task<CoreWebView2Environment> GetSharedEnvironmentAsync()
        {
            if (_sharedEnvTask == null)
            {
                string userDataFolder = Path.Combine(
                    Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                    "AsciiEyeWallpaper",
                    "WebView2");
                Directory.CreateDirectory(userDataFolder);

                var options = new CoreWebView2EnvironmentOptions(
                    "--autoplay-policy=no-user-gesture-required --disable-background-timer-throttling --disable-renderer-backgrounding");

                _sharedEnvTask = CoreWebView2Environment.CreateAsync(null, userDataFolder, options);
            }
            return _sharedEnvTask;
        }

        public static Screen[] GetOrderedScreens()
        {
            Screen[] all = Screen.AllScreens;
            if (all == null || all.Length == 0)
                return new Screen[0];

            return all
                .OrderBy(s => s.Bounds.Left)
                .ThenBy(s => s.Bounds.Top)
                .ToArray();
        }

        public void RebuildWindows()
        {
            if (_disposed) return;

            _orderedScreens = GetOrderedScreens();
            _log("Detected " + _orderedScreens.Length + " monitor(s); WallpaperId=" + _settings.WallpaperId + ", MultiMonitorMode=" + _settings.MultiMonitorMode);
            for (int i = 0; i < _orderedScreens.Length; i++)
            {
                var sc = _orderedScreens[i];
                _log(string.Format(
                    "  Screen[{0}]: {1} Primary={2} Bounds=({3},{4},{5}x{6})",
                    i, sc.DeviceName, sc.Primary, sc.Bounds.X, sc.Bounds.Y, sc.Bounds.Width, sc.Bounds.Height));
            }

            CloseAllForms(refreshDesktop: _forms.Count > 0);
            _lastLoggedPhase.Clear();

            var selected = ResolveTargetScreens(_orderedScreens, _settings.MultiMonitorMode);
            foreach (var pair in selected)
            {
                int idx = pair.Key;
                Screen screen = pair.Value;

                var form = new WallpaperForm(
                    idx,
                    screen,
                    _settings,
                    () => WebDir,
                    LookupCatalogEntry,
                    GetSharedEnvironmentAsync,
                    _log);

                form.StateChanged += RaiseStateChanged;
                form.DisplayChangedRequested += ScheduleDisplayRebuild;
                form.FirstFrameRevealed += CheckAllFirstFramesRevealed;
                _forms.Add(form);
                form.Show();
            }

            RaiseMonitorsChanged();
            RaiseStateChanged();
        }

        private static List<KeyValuePair<int, Screen>> ResolveTargetScreens(Screen[] ordered, string mode)
        {
            var result = new List<KeyValuePair<int, Screen>>();
            if (ordered == null || ordered.Length == 0)
                return result;

            if (!string.IsNullOrEmpty(mode) && mode.StartsWith("monitor:", StringComparison.OrdinalIgnoreCase))
            {
                int idx;
                if (int.TryParse(mode.Substring("monitor:".Length), out idx) && idx >= 0 && idx < ordered.Length)
                {
                    result.Add(new KeyValuePair<int, Screen>(idx, ordered[idx]));
                    return result;
                }
            }

            for (int i = 0; i < ordered.Length; i++)
            {
                result.Add(new KeyValuePair<int, Screen>(i, ordered[i]));
            }
            return result;
        }

        private void OnDisplaySettingsChanged(object sender, EventArgs e)
        {
            ScheduleDisplayRebuild();
        }

        private void ScheduleDisplayRebuild()
        {
            if (_disposed) return;
            var first = _forms.FirstOrDefault();
            if (first != null && first.IsHandleCreated && first.InvokeRequired)
            {
                try { first.BeginInvoke(new Action(ScheduleDisplayRebuild)); } catch { }
                return;
            }
            _displayChangeDebounce.Stop();
            _displayChangeDebounce.Start();
        }

        private void GazeTimer_Tick(object sender, EventArgs e)
        {
            if (_disposed || _forms.Count == 0 || _settings.Paused)
                return;

            long nowMs = _frameClock.ElapsedMilliseconds;
            double dt = Math.Max(0.004, Math.Min(0.10, (nowMs - _lastTickMs) / 1000.0));
            _lastTickMs = nowMs;

            NativeMethods.POINT ptRaw;
            if (!NativeMethods.GetCursorPos(out ptRaw))
                return;

            Point cursorPt = new Point(ptRaw.X, ptRaw.Y);
            double cursorSpeed = 0.0;
            if (_hasLastCursor)
            {
                double dx = cursorPt.X - _lastCursorPos.X;
                double dy = cursorPt.Y - _lastCursorPos.Y;
                cursorSpeed = Math.Sqrt(dx * dx + dy * dy) / dt;
            }
            _lastCursorPos = cursorPt;
            _hasLastCursor = true;

            // Optional desktop click-to-blink / web shockwave on the clicked monitor.
            bool leftDown = (NativeMethods.GetAsyncKeyState(NativeMethods.VK_LBUTTON) & 0x8000) != 0;
            if (_settings.ClickToBlink && leftDown && !_lastLeftDown)
            {
                if ((DateTime.UtcNow - _lastClickBlinkUtc).TotalMilliseconds > 280 && IsDesktopForeground())
                {
                    _lastClickBlinkUtc = DateTime.UtcNow;
                    var clickedForm = _forms.FirstOrDefault(f => f.TargetScreenBounds.Contains(cursorPt)) ?? _forms.FirstOrDefault();
                    if (clickedForm != null)
                        clickedForm.TriggerBlink();
                }
            }
            _lastLeftDown = leftDown;

            Screen activeScreen = _orderedScreens.FirstOrDefault(s => s.Bounds.Contains(cursorPt));
            if (activeScreen == null && _orderedScreens.Length > 0)
                activeScreen = _orderedScreens[0];

            double activeNx = 0.5;
            double activeNy = 0.5;
            if (activeScreen != null)
            {
                Rectangle ab = activeScreen.Bounds;
                activeNx = Clamp01((double)(cursorPt.X - ab.Left) / Math.Max(1, ab.Width));
                activeNy = Clamp01((double)(cursorPt.Y - ab.Top) / Math.Max(1, ab.Height));
            }

            bool syncedSoftMode = string.Equals(_settings.MultiMonitorMode, "SyncedAll", StringComparison.OrdinalIgnoreCase);
            bool isEyeMode = IsEyeWallpaper(_settings.WallpaperId);

            foreach (var form in _forms)
            {
                if (!form.IsWebViewReady || form.GetEffectivePaused())
                    continue;

                bool cursorIsHere = form.TargetScreenBounds.Contains(cursorPt);

                GazeSample sample = form.GazeState.Update(
                    dt,
                    form.TargetScreenBounds,
                    cursorPt,
                    cursorSpeed,
                    cursorIsHere,
                    activeNx,
                    activeNy,
                    syncedSoftMode);

                MonitorGazePhase prevPhase;
                if (!_lastLoggedPhase.TryGetValue(form.MonitorIndex, out prevPhase) || prevPhase != sample.Phase)
                {
                    _lastLoggedPhase[form.MonitorIndex] = sample.Phase;
                    _log(string.Format(
                        CultureInfo.InvariantCulture,
                        "[Mon {0}] Gaze phase -> {1} (nx={2:0.000}, ny={3:0.000}, cursor={4},{5})",
                        form.MonitorIndex, sample.Phase, sample.Nx, sample.Ny, cursorPt.X, cursorPt.Y));
                }

                if (cursorIsHere && form.PowerMode == MonitorPowerMode.IdleMonitor)
                {
                    // Instant zero-latency boost to MAX FPS the millisecond the cursor enters an open secondary monitor!
                    form.SetPowerMode(MonitorPowerMode.FullDesktop, 0);
                    if (_gazeTimer.Interval != 16) _gazeTimer.Interval = 16;
                }

                form.PushCursorNormalized(sample.Nx, sample.Ny, nowMs);
                if (isEyeMode && sample.RequestBlink)
                {
                    form.TriggerBlink();
                }
            }
        }

        private void FullscreenTimer_Tick(object sender, EventArgs e)
        {
            if (_disposed || _forms.Count == 0)
                return;

            _healthTickCounter++;
            if (_healthTickCounter >= 9) // ~3.15s health watchdog
            {
                _healthTickCounter = 0;
                foreach (var f in _forms)
                {
                    f.EnsureAttachedAndOrdered();
                }
            }

            EvaluatePowerStates();
        }

        private void EvaluatePowerStates()
        {
            if (_disposed || _forms.Count == 0)
                return;

            // 1. Locked Windows session -> 0 FPS on all monitors immediately
            if (_sessionLocked)
            {
                foreach (var f in _forms)
                    f.SetPowerMode(MonitorPowerMode.Occluded, 0);
                UpdateAdaptiveGazeTimerInterval();
                return;
            }

            // 2. Smart power saving disabled by user -> MAX FPS everywhere
            if (!_settings.PauseOnFullscreen)
            {
                foreach (var f in _forms)
                    f.SetPowerMode(MonitorPowerMode.FullDesktop, 0);
                UpdateAdaptiveGazeTimerInterval();
                return;
            }

            // 3. Collect all visible, non-cloaked, opaque app windows once per tick (<0.2ms)
            IntPtr fg = NativeMethods.GetForegroundWindow();
            bool desktopOrShellFocused = IsDesktopOrShellWindow(fg);

            NativeMethods.POINT ptRaw;
            bool hasCursor = NativeMethods.GetCursorPos(out ptRaw);
            Point cursorPt = hasCursor ? new Point(ptRaw.X, ptRaw.Y) : Point.Empty;

            var appWindows = CollectVisibleAppWindowRects();

            foreach (var form in _forms)
            {
                Rectangle monBounds = form.TargetScreenBounds;
                Rectangle workArea = form.TargetWorkingArea;
                if (workArea.Width <= 0 || workArea.Height <= 0)
                    workArea = monBounds;

                double monPixels = Math.Max(1.0, (double)monBounds.Width * monBounds.Height);
                double workPixels = Math.Max(1.0, (double)workArea.Width * workArea.Height);

                bool isOccluded = false;
                bool hasOpenAppWindow = false;
                var overlappingRects = new List<Rectangle>();

                for (int i = 0; i < appWindows.Count; i++)
                {
                    AppWindowInfo win = appWindows[i];
                    Rectangle interMon = Rectangle.Intersect(win.Rect, monBounds);
                    if (interMon.Width <= 0 || interMon.Height <= 0)
                        continue;

                    double monCover = ((double)interMon.Width * interMon.Height) / monPixels;
                    Rectangle interWork = Rectangle.Intersect(win.Rect, workArea);
                    double workCover = (interWork.Width > 0 && interWork.Height > 0)
                        ? ((double)interWork.Width * interWork.Height) / workPixels
                        : 0.0;

                    // Fullscreen game/video OR maximized/full-work-area window covering >=93% of this monitor -> Occluded (0 FPS!)
                    if (monCover >= 0.95 || workCover >= 0.93 || (win.IsMaximized && workCover >= 0.85))
                    {
                        isOccluded = true;
                        break;
                    }

                    // Only treat meaningful app windows (>=12% of monitor work area) as covering desktop;
                    // small floating desktop widgets (e.g. compact VPS Monitor) leave desktop open!
                    if (workCover >= 0.12)
                    {
                        hasOpenAppWindow = true;
                        overlappingRects.Add(interWork);
                    }
                }

                // Check if multiple tiled/side-by-side app windows jointly cover >=94% of this monitor's work area
                if (!isOccluded && overlappingRects.Count >= 2)
                {
                    int coveredSamples = 0;
                    const int GRID = 8;
                    for (int gy = 0; gy < GRID; gy++)
                    {
                        int sy = workArea.Top + ((gy * 2 + 1) * workArea.Height) / (GRID * 2);
                        for (int gx = 0; gx < GRID; gx++)
                        {
                            int sx = workArea.Left + ((gx * 2 + 1) * workArea.Width) / (GRID * 2);
                            for (int r = 0; r < overlappingRects.Count; r++)
                            {
                                if (overlappingRects[r].Contains(sx, sy))
                                {
                                    coveredSamples++;
                                    break;
                                }
                            }
                        }
                    }
                    if (coveredSamples >= 60) // >= 93.75% of work area covered by tiled apps
                    {
                        isOccluded = true;
                    }
                }

                if (isOccluded)
                {
                    form.SetPowerMode(MonitorPowerMode.Occluded, 0);
                }
                else if (!hasOpenAppWindow)
                {
                    // Clean, unobstructed desktop on this monitor!
                    bool cursorOnThisMon = hasCursor && monBounds.Contains(cursorPt);
                    if (cursorOnThisMon || desktopOrShellFocused || _forms.Count == 1)
                        form.SetPowerMode(MonitorPowerMode.FullDesktop, 0); // MAX FPS!
                    else
                        form.SetPowerMode(MonitorPowerMode.IdleMonitor, 30); // Smooth 30 FPS on idle secondary monitor
                }
                else
                {
                    // App window(s) partially open over this monitor:
                    // MAX FPS only when user explicitly focused the desktop/shell; otherwise smooth 18 FPS eco mode!
                    if (desktopOrShellFocused)
                        form.SetPowerMode(MonitorPowerMode.FullDesktop, 0);
                    else
                        form.SetPowerMode(MonitorPowerMode.BackgroundApp, 18);
                }
            }

            UpdateAdaptiveGazeTimerInterval();
        }

        private void UpdateAdaptiveGazeTimerInterval()
        {
            if (_disposed || _gazeTimer == null) return;

            bool anyActive = false;
            bool anyFullDesktop = false;
            foreach (var f in _forms)
            {
                if (!f.GetEffectivePaused())
                {
                    anyActive = true;
                    if (f.PowerMode == MonitorPowerMode.FullDesktop)
                        anyFullDesktop = true;
                }
            }

            int desiredMs = !anyActive ? 250 : (anyFullDesktop ? 16 : 33);
            if (_gazeTimer.Interval != desiredMs)
                _gazeTimer.Interval = desiredMs;
        }

        private struct AppWindowInfo
        {
            public Rectangle Rect;
            public bool IsMaximized;
        }

        private List<AppWindowInfo> CollectVisibleAppWindowRects()
        {
            var result = new List<AppWindowInfo>();
            uint selfPid = (uint)Process.GetCurrentProcess().Id;

            NativeMethods.EnumWindows((hWnd, lParam) =>
            {
                if (hWnd == IntPtr.Zero || !NativeMethods.IsWindowVisible(hWnd) || NativeMethods.IsIconic(hWnd))
                    return true;

                // Skip Win11 DWM-cloaked UWP / virtual-desktop background windows!
                int cloaked = 0;
                if (NativeMethods.DwmGetWindowAttribute(hWnd, NativeMethods.DWMWA_CLOAKED, out cloaked, sizeof(int)) == 0 && cloaked != 0)
                    return true;

                long exStyle = NativeMethods.GetWindowLongPtr(hWnd, NativeMethods.GWL_EXSTYLE);
                if ((exStyle & (long)(NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_TRANSPARENT)) != 0)
                    return true;

                // Skip translucent/invisible layered overlays
                if ((exStyle & (long)NativeMethods.WS_EX_LAYERED) != 0)
                {
                    uint crKey;
                    byte alpha;
                    uint flags;
                    if (NativeMethods.GetLayeredWindowAttributes(hWnd, out crKey, out alpha, out flags))
                    {
                        if ((flags & NativeMethods.LWA_ALPHA) != 0 && alpha < 230)
                            return true;
                    }
                }

                string cls = NativeMethods.GetClassNameString(hWnd);
                if (IsIgnoredShellClass(cls))
                    return true;

                uint pid;
                NativeMethods.GetWindowThreadProcessId(hWnd, out pid);
                if (pid == selfPid)
                    return true;

                NativeMethods.RECT r;
                if (NativeMethods.DwmGetWindowAttribute(hWnd, NativeMethods.DWMWA_EXTENDED_FRAME_BOUNDS, out r, System.Runtime.InteropServices.Marshal.SizeOf(typeof(NativeMethods.RECT))) != 0)
                {
                    if (!NativeMethods.GetWindowRect(hWnd, out r))
                        return true;
                }

                if (r.Width < 180 || r.Height < 140)
                    return true;

                if (IsIgnoredShellProcess(pid))
                    return true;

                result.Add(new AppWindowInfo
                {
                    Rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom),
                    IsMaximized = NativeMethods.IsZoomed(hWnd)
                });
                return true;
            }, IntPtr.Zero);

            return result;
        }

        private static bool IsIgnoredShellClass(string cls)
        {
            return cls == "Progman" || cls == "WorkerW" || cls == "Shell_TrayWnd" ||
                   cls == "Shell_SecondaryTrayWnd" || cls == "NotifyIconOverflowWindow" ||
                   cls == "TopLevelWindowForOverflowXamlIsland" ||
                   cls == "Windows.UI.Core.CoreWindow" ||
                   cls == "ApplicationManager_DesktopShellWindow" ||
                   cls == "EdgeUiInputTopWndClass" || cls == "NativeHWNDHost";
        }

        private static bool IsIgnoredShellProcess(uint pid)
        {
            try
            {
                using (var proc = Process.GetProcessById((int)pid))
                {
                    string pname = proc.ProcessName;
                    return string.Equals(pname, "smooth", StringComparison.OrdinalIgnoreCase) ||
                           string.Equals(pname, "SearchHost", StringComparison.OrdinalIgnoreCase) ||
                           string.Equals(pname, "StartMenuExperienceHost", StringComparison.OrdinalIgnoreCase) ||
                           string.Equals(pname, "ShellExperienceHost", StringComparison.OrdinalIgnoreCase) ||
                           string.Equals(pname, "TextInputHost", StringComparison.OrdinalIgnoreCase);
                }
            }
            catch
            {
                // Access denied on elevated process (e.g. fullscreen game) -> definitely NOT an ignored shell app!
                return false;
            }
        }

        private bool IsDesktopOrShellWindow(IntPtr hWnd)
        {
            if (hWnd == IntPtr.Zero) return true;
            string cls = NativeMethods.GetClassNameString(hWnd);
            if (cls == "Progman" || cls == "WorkerW" || cls == "SysListView32" ||
                cls == "Shell_TrayWnd" || cls == "Shell_SecondaryTrayWnd")
            {
                return true;
            }
            uint pid;
            NativeMethods.GetWindowThreadProcessId(hWnd, out pid);
            if (pid == (uint)Process.GetCurrentProcess().Id)
                return true; // Our own tray MenuForm!
            return IsIgnoredShellProcess(pid);
        }

        private static bool IsDesktopForeground()
        {
            IntPtr fg = NativeMethods.GetForegroundWindow();
            if (fg == IntPtr.Zero) return false;
            string cls = NativeMethods.GetClassNameString(fg);
            return cls == "Progman" || cls == "WorkerW" || cls == "SysListView32";
        }

        public void SetWallpaperId(string wallpaperId)
        {
            string normalized = WallpaperSettings.NormalizeWallpaperId(wallpaperId);
            if (string.Equals(_settings.WallpaperId, normalized, StringComparison.OrdinalIgnoreCase))
                return;

            string prevId = _settings.WallpaperId;
            bool hotSwap = CanHotSwapScenes(prevId, normalized);
            _settings.WallpaperId = normalized;

            // When switching from tray quick menu to a scene with a default theme (e.g. spider -> toxic), apply it if no custom accent is active.
            var nextEntry = LookupCatalogEntry(normalized);
            if (nextEntry != null && !nextEntry.IsEye && string.IsNullOrEmpty(_settings.KnightAccentColor) && !string.IsNullOrWhiteSpace(nextEntry.DefaultTheme))
            {
                _settings.KnightTheme = nextEntry.DefaultTheme;
                _settings.Normalize();
            }

            _log("WallpaperId changed -> " + normalized + " (hotSwap=" + hotSwap + ")");

            if (hotSwap)
            {
                string sceneId = (nextEntry != null && !string.IsNullOrWhiteSpace(nextEntry.Scene)) ? nextEntry.Scene : normalized;
                foreach (var f in _forms)
                {
                    f.PushScene(sceneId);
                    f.ApplyAllSettingsToWeb();
                }
            }
            else
            {
                foreach (var f in _forms)
                    f.NavigateToCurrentWallpaper();
            }
            RaiseStateChanged();
        }

        public void SetMode(string mode)
        {
            _settings.Mode = mode;
            _settings.Normalize();
            if (IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushMode(_settings.Mode);
            }
            RaiseStateChanged();
        }

        public void SetTheme(string theme)
        {
            _settings.Theme = theme;
            _settings.EyeColor = "";
            _settings.Normalize();
            if (IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms)
                {
                    f.PushEyeColor("");
                    f.PushTheme(_settings.Theme);
                }
            }
            RaiseStateChanged();
        }

        public void SetEyeColor(string hex)
        {
            _settings.EyeColor = WallpaperSettings.NormalizeHexColor(hex, "", allowEmpty: true);
            if (IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushEyeColor(_settings.EyeColor);
            }
            RaiseStateChanged();
        }

        public void SetBgColor(string hex)
        {
            _settings.BgColor = WallpaperSettings.NormalizeHexColor(hex, "#000000", allowEmpty: false);
            if (IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushBgColor(_settings.BgColor);
            }
            RaiseStateChanged();
        }

        public void SetKnightTheme(string theme)
        {
            _settings.KnightTheme = theme;
            _settings.KnightAccentColor = "";
            _settings.Normalize();
            if (!IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms)
                {
                    f.PushAccentColor("");
                    f.PushTheme(_settings.KnightTheme);
                }
            }
            RaiseStateChanged();
        }

        public void SetKnightAccentColor(string hex)
        {
            _settings.KnightAccentColor = WallpaperSettings.NormalizeHexColor(hex, "", allowEmpty: true);
            if (!IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushAccentColor(_settings.KnightAccentColor);
            }
            RaiseStateChanged();
        }

        public void SetKnightBgColor(string hex)
        {
            _settings.KnightBgColor = WallpaperSettings.NormalizeHexColor(hex, "#06040a", allowEmpty: false);
            if (!IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushBgColor(_settings.KnightBgColor);
            }
            RaiseStateChanged();
        }

        public void SetKnightRetro(bool retro)
        {
            _settings.KnightRetro = retro;
            if (!IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushRetro(retro);
            }
            RaiseStateChanged();
        }

        public void SetKnightIntensity(double intensity)
        {
            _settings.KnightIntensity = intensity;
            _settings.Normalize();
            if (!IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushIntensity(_settings.KnightIntensity);
            }
            RaiseStateChanged();
        }

        public void SetScale(double scale)
        {
            _settings.Scale = scale;
            _settings.Normalize();
            foreach (var f in _forms) f.PushScale(_settings.Scale);
            RaiseStateChanged();
        }

        public void SetHudVisible(bool visible)
        {
            _settings.HudVisible = visible;
            if (IsEyeWallpaper(_settings.WallpaperId))
            {
                foreach (var f in _forms) f.PushHudVisible(visible);
            }
            RaiseStateChanged();
        }

        public void SetClickToBlink(bool enabled)
        {
            _settings.ClickToBlink = enabled;
            RaiseStateChanged();
        }

        public void SetPaused(bool paused)
        {
            _settings.Paused = paused;
            foreach (var f in _forms) f.SyncEffectivePauseState();
            RaiseStateChanged();
        }

        public void SetPauseOnFullscreen(bool enabled)
        {
            _settings.PauseOnFullscreen = enabled;
            if (!enabled)
            {
                foreach (var f in _forms) f.SetAutoPausedByFullscreen(false);
            }
            RaiseStateChanged();
        }

        public void SetMultiMonitorMode(string multiMonitorMode)
        {
            string prev = _settings.MultiMonitorMode;
            _settings.MultiMonitorMode = multiMonitorMode;
            _settings.Normalize();

            bool prevWasAll = prev == "SmartAll" || prev == "SyncedAll";
            bool nextIsAll = _settings.MultiMonitorMode == "SmartAll" || _settings.MultiMonitorMode == "SyncedAll";

            if (prevWasAll && nextIsAll && _forms.Count == _orderedScreens.Length)
            {
                _log("Switched multi-monitor gaze mode: " + prev + " -> " + _settings.MultiMonitorMode);
                RaiseStateChanged();
                return;
            }

            RebuildWindows();
        }

        public void ApplyPatch(IDictionary<string, object> patch, string settingsPath, string exePath)
        {
            if (patch == null || patch.Count == 0) return;

            var ci = new Dictionary<string, object>(StringComparer.OrdinalIgnoreCase);
            foreach (var kv in patch)
                ci[kv.Key] = kv.Value;

            bool wallpaperSwitched = false;
            bool sceneHotSwap = false;
            bool rebuildMonitors = false;

            object val;
            if (ci.TryGetValue("WallpaperId", out val) && val != null)
            {
                string nextId = WallpaperSettings.NormalizeWallpaperId(val.ToString());
                if (!string.Equals(_settings.WallpaperId, nextId, StringComparison.OrdinalIgnoreCase))
                {
                    string prevId = _settings.WallpaperId;
                    _settings.WallpaperId = nextId;
                    if (CanHotSwapScenes(prevId, nextId))
                        sceneHotSwap = true;
                    else
                        wallpaperSwitched = true;
                }
            }

            bool isEye = IsEyeWallpaper(_settings.WallpaperId);

            if (ci.TryGetValue("Mode", out val) && val != null)
            {
                _settings.Mode = val.ToString();
                _settings.Normalize();
                if (!wallpaperSwitched && isEye)
                    foreach (var f in _forms) f.PushMode(_settings.Mode);
            }

            if (ci.TryGetValue("Theme", out val) && val != null)
            {
                _settings.Theme = val.ToString();
                if (!ci.ContainsKey("EyeColor"))
                    _settings.EyeColor = "";
                _settings.Normalize();
                if (!wallpaperSwitched && isEye)
                {
                    foreach (var f in _forms)
                    {
                        if (!ci.ContainsKey("EyeColor"))
                            f.PushEyeColor("");
                        f.PushTheme(_settings.Theme);
                    }
                }
            }

            if (ci.TryGetValue("EyeColor", out val))
            {
                _settings.EyeColor = WallpaperSettings.NormalizeHexColor(val == null ? "" : val.ToString(), "", allowEmpty: true);
                if (!wallpaperSwitched && isEye)
                {
                    foreach (var f in _forms)
                    {
                        if (string.IsNullOrEmpty(_settings.EyeColor))
                        {
                            f.PushEyeColor("");
                            f.PushTheme(_settings.Theme);
                        }
                        else
                        {
                            f.PushEyeColor(_settings.EyeColor);
                        }
                    }
                }
            }

            if (ci.TryGetValue("BgColor", out val) && val != null)
            {
                _settings.BgColor = WallpaperSettings.NormalizeHexColor(val.ToString(), "#000000", allowEmpty: false);
                if (!wallpaperSwitched && isEye)
                    foreach (var f in _forms) f.PushBgColor(_settings.BgColor);
            }

            if (ci.TryGetValue("KnightTheme", out val) && val != null)
            {
                _settings.KnightTheme = val.ToString();
                if (!ci.ContainsKey("KnightAccentColor"))
                    _settings.KnightAccentColor = "";
                _settings.Normalize();
                if (!wallpaperSwitched && !isEye)
                {
                    foreach (var f in _forms)
                    {
                        if (!ci.ContainsKey("KnightAccentColor"))
                            f.PushAccentColor("");
                        f.PushTheme(_settings.KnightTheme);
                    }
                }
            }

            if (ci.TryGetValue("KnightAccentColor", out val))
            {
                _settings.KnightAccentColor = WallpaperSettings.NormalizeHexColor(val == null ? "" : val.ToString(), "", allowEmpty: true);
                if (!wallpaperSwitched && !isEye)
                {
                    foreach (var f in _forms)
                    {
                        if (string.IsNullOrEmpty(_settings.KnightAccentColor))
                        {
                            f.PushAccentColor("");
                            f.PushTheme(_settings.KnightTheme);
                        }
                        else
                        {
                            f.PushAccentColor(_settings.KnightAccentColor);
                        }
                    }
                }
            }

            if (ci.TryGetValue("KnightBgColor", out val) && val != null)
            {
                _settings.KnightBgColor = WallpaperSettings.NormalizeHexColor(val.ToString(), "#06040a", allowEmpty: false);
                if (!wallpaperSwitched && !isEye)
                    foreach (var f in _forms) f.PushBgColor(_settings.KnightBgColor);
            }

            if (ci.TryGetValue("KnightRetro", out val) && val != null)
            {
                bool retro = ToBool(val, _settings.KnightRetro);
                _settings.KnightRetro = retro;
                if (!wallpaperSwitched && !isEye)
                    foreach (var f in _forms) f.PushRetro(retro);
            }

            if (ci.TryGetValue("KnightIntensity", out val) && val != null)
            {
                _settings.KnightIntensity = ToDouble(val, _settings.KnightIntensity);
                _settings.Normalize();
                if (!wallpaperSwitched && !isEye)
                    foreach (var f in _forms) f.PushIntensity(_settings.KnightIntensity);
            }

            if (ci.TryGetValue("Scale", out val) && val != null)
            {
                _settings.Scale = ToDouble(val, _settings.Scale);
                _settings.Normalize();
                if (!wallpaperSwitched)
                    foreach (var f in _forms) f.PushScale(_settings.Scale);
            }

            if (ci.TryGetValue("HudVisible", out val) && val != null)
            {
                bool hud = ToBool(val, _settings.HudVisible);
                _settings.HudVisible = hud;
                if (!wallpaperSwitched && isEye)
                    foreach (var f in _forms) f.PushHudVisible(hud);
            }

            if (ci.TryGetValue("ClickToBlink", out val) && val != null)
            {
                _settings.ClickToBlink = ToBool(val, _settings.ClickToBlink);
            }

            if (ci.TryGetValue("PauseOnFullscreen", out val) && val != null)
            {
                bool pfs = ToBool(val, _settings.PauseOnFullscreen);
                _settings.PauseOnFullscreen = pfs;
                if (!pfs)
                    foreach (var f in _forms) f.SetAutoPausedByFullscreen(false);
            }

            if (ci.TryGetValue("Paused", out val) && val != null)
            {
                _settings.Paused = ToBool(val, _settings.Paused);
                foreach (var f in _forms) f.SyncEffectivePauseState();
            }

            if (ci.TryGetValue("AutoStart", out val) && val != null)
            {
                bool autoStart = ToBool(val, _settings.AutoStart);
                _settings.AutoStart = autoStart;
                AutorunManager.SetEnabled(autoStart, exePath);
            }

            if ((ci.TryGetValue("AutoUpdateWallpapers", out val) || ci.TryGetValue("autoUpdate", out val)) && val != null)
            {
                _settings.AutoUpdateWallpapers = ToBool(val, _settings.AutoUpdateWallpapers);
            }

            if (ci.TryGetValue("MultiMonitorMode", out val) && val != null)
            {
                string prev = _settings.MultiMonitorMode;
                _settings.MultiMonitorMode = val.ToString();
                _settings.Normalize();
                bool prevWasAll = prev == "SmartAll" || prev == "SyncedAll";
                bool nextIsAll = _settings.MultiMonitorMode == "SmartAll" || _settings.MultiMonitorMode == "SyncedAll";
                if (!(prevWasAll && nextIsAll && _forms.Count == _orderedScreens.Length))
                {
                    rebuildMonitors = true;
                }
            }

            _settings.Save(settingsPath);

            if (rebuildMonitors)
            {
                RebuildWindows();
                return;
            }

            if (sceneHotSwap)
            {
                var entry = LookupCatalogEntry(_settings.WallpaperId);
                string sceneId = (entry != null && !string.IsNullOrWhiteSpace(entry.Scene)) ? entry.Scene : _settings.WallpaperId;
                _log("Hot-swapping ASCII scene live -> " + sceneId);
                foreach (var f in _forms)
                    f.PushScene(sceneId);
            }
            else if (wallpaperSwitched)
            {
                _log("Switching wallpaper live -> " + _settings.WallpaperId);
                foreach (var f in _forms)
                    f.NavigateToCurrentWallpaper();
            }

            RaiseStateChanged();
        }

        private static bool ToBool(object val, bool fallback)
        {
            if (val is bool) return (bool)val;
            bool parsed;
            if (bool.TryParse(val.ToString(), out parsed)) return parsed;
            int n;
            if (int.TryParse(val.ToString(), out n)) return n != 0;
            return fallback;
        }

        private static double ToDouble(object val, double fallback)
        {
            if (val is double) return (double)val;
            if (val is float) return (float)val;
            if (val is int) return (int)val;
            if (val is decimal) return (double)(decimal)val;
            double parsed;
            if (double.TryParse(val.ToString(), NumberStyles.Float, CultureInfo.InvariantCulture, out parsed))
                return parsed;
            return fallback;
        }

        public void TriggerBlinkAll()
        {
            foreach (var f in _forms) f.TriggerBlink();
        }

        public void TriggerGlitchAll()
        {
            foreach (var f in _forms) f.TriggerGlitch();
        }

        public void TriggerRageAll()
        {
            foreach (var f in _forms) f.TriggerRage();
        }

        public bool InvokeIfRequired(Action action)
        {
            var first = _forms.FirstOrDefault(f => f.IsHandleCreated && !f.IsDisposed);
            if (first != null && first.InvokeRequired)
            {
                try
                {
                    first.BeginInvoke(action);
                    return true;
                }
                catch { }
            }
            return false;
        }

        private void InvokeOrRun(Action action)
        {
            if (!InvokeIfRequired(action))
            {
                try { action(); } catch { }
            }
        }

        private void CloseAllForms(bool refreshDesktop)
        {
            foreach (var f in _forms)
            {
                try
                {
                    f.StateChanged -= RaiseStateChanged;
                    f.DisplayChangedRequested -= ScheduleDisplayRebuild;
                    f.FirstFrameRevealed -= CheckAllFirstFramesRevealed;
                    f.ShutdownCleanly(refreshDesktop: false);
                    f.Dispose();
                }
                catch { }
            }
            _forms.Clear();

            if (refreshDesktop)
            {
                DesktopEmbedder.RefreshDesktopWallpaper();
            }
        }

        public void ShutdownCleanly()
        {
            if (_disposed) return;
            _disposed = true;

            _log("Shutting down wallpaper host cleanly (" + _forms.Count + " window(s))...");
            try { SystemEvents.DisplaySettingsChanged -= OnDisplaySettingsChanged; } catch { }
            try { SystemEvents.SessionSwitch -= OnSessionSwitch; } catch { }
            try { _updateManager.Dispose(); } catch { }
            try { _gazeTimer.Stop(); _gazeTimer.Dispose(); } catch { }
            try { _fullscreenTimer.Stop(); _fullscreenTimer.Dispose(); } catch { }
            try { _displayChangeDebounce.Stop(); _displayChangeDebounce.Dispose(); } catch { }
            try { _bootPriorityResetTimer.Stop(); _bootPriorityResetTimer.Dispose(); } catch { }
            try { _explorerRestartDebounce.Stop(); _explorerRestartDebounce.Dispose(); } catch { }
            try { _shellBroadcastWindow.Dispose(); } catch { }

            CloseAllForms(refreshDesktop: true);
        }

        private sealed class ShellBroadcastWindow : NativeWindow, IDisposable
        {
            private readonly uint _taskbarCreatedMsg;
            private readonly Action _onTaskbarCreated;

            public ShellBroadcastWindow(Action onTaskbarCreated)
            {
                _onTaskbarCreated = onTaskbarCreated;
                _taskbarCreatedMsg = NativeMethods.RegisterWindowMessage("TaskbarCreated");

                var cp = new CreateParams
                {
                    Caption = "AsciiEyeShellListener",
                    X = 0,
                    Y = 0,
                    Width = 0,
                    Height = 0,
                    Style = unchecked((int)NativeMethods.WS_POPUP),
                    ExStyle = (int)(NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_NOACTIVATE)
                };
                CreateHandle(cp);
            }

            protected override void WndProc(ref Message m)
            {
                if (_taskbarCreatedMsg != 0 && m.Msg == (int)_taskbarCreatedMsg)
                {
                    var cb = _onTaskbarCreated;
                    if (cb != null) cb();
                }
                base.WndProc(ref m);
            }

            public void Dispose()
            {
                if (Handle != IntPtr.Zero)
                {
                    try { DestroyHandle(); } catch { }
                }
            }
        }

        public void Dispose()
        {
            ShutdownCleanly();
        }

        private void RaiseStateChanged()
        {
            var h = StateChanged;
            if (h != null) h();
        }

        private void RaiseMonitorsChanged()
        {
            var h = MonitorsChanged;
            if (h != null) h();
        }

        private static double Clamp01(double v)
        {
            if (v < 0.0) return 0.0;
            if (v > 1.0) return 1.0;
            return v;
        }
    }
}
