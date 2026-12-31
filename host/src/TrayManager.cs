using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace AsciiEyeWallpaper
{
    internal sealed class TrayManager : IDisposable
    {
        private readonly WallpaperController _controller;
        private readonly WallpaperSettings _settings;
        private readonly string _settingsPath;
        private readonly string _exePath;
        private readonly Action _onExit;

        private readonly NotifyIcon _notifyIcon;
        private readonly Icon _trayIcon;
        private readonly ContextMenuStrip _menu;

        private readonly Dictionary<string, ToolStripMenuItem> _modeItems = new Dictionary<string, ToolStripMenuItem>();
        private readonly Dictionary<string, ToolStripMenuItem> _themeItems = new Dictionary<string, ToolStripMenuItem>();
        private readonly Dictionary<double, ToolStripMenuItem> _scaleItems = new Dictionary<double, ToolStripMenuItem>();
        private readonly Dictionary<string, ToolStripMenuItem> _monitorItems = new Dictionary<string, ToolStripMenuItem>();

        private ToolStripMenuItem _monitorsMenu;
        private ToolStripMenuItem _hudItem;
        private ToolStripMenuItem _clickBlinkItem;
        private ToolStripMenuItem _fullscreenPauseItem;
        private ToolStripMenuItem _pauseItem;
        private ToolStripMenuItem _autorunItem;

        public TrayManager(
            WallpaperController controller,
            WallpaperSettings settings,
            string settingsPath,
            string exePath,
            Action onExit)
        {
            _controller = controller;
            _settings = settings;
            _settingsPath = settingsPath;
            _exePath = exePath;
            _onExit = onExit;

            _trayIcon = CreateEyeIcon();
            _menu = BuildMenu();

            _notifyIcon = new NotifyIcon
            {
                Icon = _trayIcon,
                ContextMenuStrip = _menu,
                Visible = true
            };
            _notifyIcon.DoubleClick += (s, e) => TogglePause();

            _controller.StateChanged += UpdateMenuStates;
            _controller.MonitorsChanged += RebuildMonitorsSubmenu;
            _menu.Opening += (s, e) => RefreshAutorunStateAsync();
            RebuildMonitorsSubmenu();
            RefreshAutorunStateAsync();
        }

        private void RefreshAutorunStateAsync()
        {
            System.Threading.Tasks.Task.Run(() =>
            {
                bool enabled = AutorunManager.QueryEnabledUncached();
                try
                {
                    if (_menu != null && !_menu.IsDisposed)
                    {
                        if (_menu.InvokeRequired)
                            _menu.BeginInvoke(new Action(() => { if (_autorunItem != null) _autorunItem.Checked = enabled; }));
                        else if (_autorunItem != null)
                            _autorunItem.Checked = enabled;
                    }
                }
                catch { }
            });
        }

        private ContextMenuStrip BuildMenu()
        {
            var menu = new ContextMenuStrip();

            var header = new ToolStripMenuItem("ASCII Eye — Живые обои")
            {
                Enabled = false,
                Font = new Font(menu.Font, FontStyle.Bold)
            };
            menu.Items.Add(header);
            menu.Items.Add(new ToolStripSeparator());

            // Режим глаза
            var modeMenu = new ToolStripMenuItem("Режим глаза");
            AddModeItem(modeMenu, "auto", "Авто-морф (Человек ↔ Рептилия)");
            AddModeItem(modeMenu, "human", "Только человеческий");
            AddModeItem(modeMenu, "slit", "Только рептилоидный (вертикальный зрачок)");
            menu.Items.Add(modeMenu);

            // Цветовая тема
            var themeMenu = new ToolStripMenuItem("Цветовая тема");
            AddThemeItem(themeMenu, "crimson", "Багровый (оригинал)");
            AddThemeItem(themeMenu, "toxic", "Кислотно-зелёный");
            AddThemeItem(themeMenu, "cyber", "Кибер-синий");
            AddThemeItem(themeMenu, "amber", "Янтарный");
            AddThemeItem(themeMenu, "violet", "Фиолетовый");
            menu.Items.Add(themeMenu);

            // Масштаб
            var scaleMenu = new ToolStripMenuItem("Масштаб");
            AddScaleItem(scaleMenu, 0.8, "80%");
            AddScaleItem(scaleMenu, 1.0, "100%");
            AddScaleItem(scaleMenu, 1.2, "120%");
            menu.Items.Add(scaleMenu);

            // Мониторы
            _monitorsMenu = new ToolStripMenuItem("Мониторы");
            menu.Items.Add(_monitorsMenu);

            menu.Items.Add(new ToolStripSeparator());

            _hudItem = new ToolStripMenuItem("Показать HUD (REC / FPS)");
            _hudItem.Click += (s, e) =>
            {
                bool next = !_settings.HudVisible;
                _controller.SetHudVisible(next);
                SaveAndRefresh();
            };
            menu.Items.Add(_hudItem);

            _clickBlinkItem = new ToolStripMenuItem("Моргание по клику на рабочий стол");
            _clickBlinkItem.Click += (s, e) =>
            {
                _settings.ClickToBlink = !_settings.ClickToBlink;
                SaveAndRefresh();
            };
            menu.Items.Add(_clickBlinkItem);

            var blinkNowItem = new ToolStripMenuItem("Моргнуть сейчас");
            blinkNowItem.Click += (s, e) => _controller.TriggerBlinkAll();
            menu.Items.Add(blinkNowItem);

            menu.Items.Add(new ToolStripSeparator());

            _fullscreenPauseItem = new ToolStripMenuItem("Пауза при полноэкранных играх/приложениях");
            _fullscreenPauseItem.Click += (s, e) =>
            {
                bool next = !_settings.PauseOnFullscreen;
                _controller.SetPauseOnFullscreen(next);
                SaveAndRefresh();
            };
            menu.Items.Add(_fullscreenPauseItem);

            _pauseItem = new ToolStripMenuItem("Пауза");
            _pauseItem.Click += (s, e) => TogglePause();
            menu.Items.Add(_pauseItem);

            _autorunItem = new ToolStripMenuItem("Автозапуск с Windows");
            _autorunItem.Click += (s, e) =>
            {
                bool next = !_autorunItem.Checked;
                AutorunManager.SetEnabled(next, _exePath);
                _settings.AutoStart = next;
                SaveAndRefresh();
            };
            menu.Items.Add(_autorunItem);

            menu.Items.Add(new ToolStripSeparator());

            var exitItem = new ToolStripMenuItem("Выход");
            exitItem.Click += (s, e) => _onExit();
            menu.Items.Add(exitItem);

            return menu;
        }

        private void RebuildMonitorsSubmenu()
        {
            if (_menu.InvokeRequired)
            {
                try { _menu.BeginInvoke(new Action(RebuildMonitorsSubmenu)); } catch { }
                return;
            }

            _monitorsMenu.DropDownItems.Clear();
            _monitorItems.Clear();

            AddMonitorItem(_monitorsMenu, "SmartAll", "Все мониторы — умный взгляд");
            AddMonitorItem(_monitorsMenu, "SyncedAll", "Все мониторы — синхронный взгляд (мягкий)");

            Screen[] screens = _controller.OrderedScreens;
            if (screens == null || screens.Length == 0)
                screens = WallpaperController.GetOrderedScreens();

            if (screens.Length > 0)
            {
                _monitorsMenu.DropDownItems.Add(new ToolStripSeparator());
                for (int i = 0; i < screens.Length; i++)
                {
                    string label = string.Format(
                        "Монитор {0} ({1}x{2}){3}",
                        i + 1,
                        screens[i].Bounds.Width,
                        screens[i].Bounds.Height,
                        screens[i].Primary ? " — основной" : "");
                    AddMonitorItem(_monitorsMenu, "monitor:" + i, label);
                }
            }

            UpdateMenuStates();
        }

        private void AddModeItem(ToolStripMenuItem parent, string mode, string title)
        {
            var item = new ToolStripMenuItem(title);
            item.Click += (s, e) =>
            {
                _controller.SetMode(mode);
                SaveAndRefresh();
            };
            _modeItems[mode] = item;
            parent.DropDownItems.Add(item);
        }

        private void AddThemeItem(ToolStripMenuItem parent, string theme, string title)
        {
            var item = new ToolStripMenuItem(title);
            item.Click += (s, e) =>
            {
                _controller.SetTheme(theme);
                SaveAndRefresh();
            };
            _themeItems[theme] = item;
            parent.DropDownItems.Add(item);
        }

        private void AddScaleItem(ToolStripMenuItem parent, double scale, string title)
        {
            var item = new ToolStripMenuItem(title);
            item.Click += (s, e) =>
            {
                _controller.SetScale(scale);
                SaveAndRefresh();
            };
            _scaleItems[scale] = item;
            parent.DropDownItems.Add(item);
        }

        private void AddMonitorItem(ToolStripMenuItem parent, string key, string title)
        {
            var item = new ToolStripMenuItem(title);
            item.Click += (s, e) =>
            {
                _controller.SetMultiMonitorMode(key);
                SaveAndRefresh();
            };
            _monitorItems[key] = item;
            parent.DropDownItems.Add(item);
        }

        private void TogglePause()
        {
            _controller.SetPaused(!_settings.Paused);
            SaveAndRefresh();
        }

        private void SaveAndRefresh()
        {
            _settings.Save(_settingsPath);
            UpdateMenuStates();
        }

        private void UpdateMenuStates()
        {
            if (_menu.InvokeRequired)
            {
                try { _menu.BeginInvoke(new Action(UpdateMenuStates)); } catch { }
                return;
            }

            foreach (var kv in _modeItems)
                kv.Value.Checked = string.Equals(kv.Key, _settings.Mode, StringComparison.OrdinalIgnoreCase);

            foreach (var kv in _themeItems)
                kv.Value.Checked = string.Equals(kv.Key, _settings.Theme, StringComparison.OrdinalIgnoreCase);

            foreach (var kv in _scaleItems)
                kv.Value.Checked = Math.Abs(kv.Key - _settings.Scale) < 0.01;

            foreach (var kv in _monitorItems)
                kv.Value.Checked = string.Equals(kv.Key, _settings.MultiMonitorMode, StringComparison.OrdinalIgnoreCase);

            _hudItem.Checked = _settings.HudVisible;
            _clickBlinkItem.Checked = _settings.ClickToBlink;
            _fullscreenPauseItem.Checked = _settings.PauseOnFullscreen;
            _pauseItem.Text = _settings.Paused ? "Продолжить" : "Пауза";
            _autorunItem.Checked = AutorunManager.GetCachedOrFallback(_settings.AutoStart);

            string status = _settings.Paused
                ? "на паузе"
                : (_controller.IsAnyAutoPausedByFullscreen ? "авто-пауза" : "активны");
            string monInfo = _controller.ActiveWindowCount > 1
                ? (", " + _controller.ActiveWindowCount + " экранов")
                : "";
            string tooltip = "ASCII Eye Обои (" + status + monInfo + ")";
            _notifyIcon.Text = tooltip.Length > 63 ? tooltip.Substring(0, 63) : tooltip;
        }

        private static Icon CreateEyeIcon()
        {
            using (var bmp = new Bitmap(32, 32))
            using (var g = Graphics.FromImage(bmp))
            {
                g.SmoothingMode = SmoothingMode.AntiAlias;
                g.Clear(Color.Transparent);

                using (var bgBrush = new SolidBrush(Color.FromArgb(240, 12, 6, 8)))
                {
                    g.FillEllipse(bgBrush, 1, 1, 30, 30);
                }

                using (var eyePath = new GraphicsPath())
                {
                    eyePath.AddBezier(3, 16, 10, 6, 22, 6, 29, 16);
                    eyePath.AddBezier(29, 16, 22, 26, 10, 26, 3, 16);
                    eyePath.CloseFigure();

                    using (var scleraBrush = new SolidBrush(Color.FromArgb(255, 190, 36, 24)))
                    using (var outlinePen = new Pen(Color.FromArgb(255, 255, 110, 48), 1.8f))
                    {
                        g.FillPath(scleraBrush, eyePath);
                        g.DrawPath(outlinePen, eyePath);
                    }
                }

                using (var irisBrush = new SolidBrush(Color.FromArgb(255, 255, 140, 40)))
                {
                    g.FillEllipse(irisBrush, 10, 10, 12, 12);
                }

                using (var pupilBrush = new SolidBrush(Color.FromArgb(255, 10, 4, 6)))
                using (var glintBrush = new SolidBrush(Color.White))
                {
                    g.FillEllipse(pupilBrush, 13, 12, 6, 8);
                    g.FillEllipse(glintBrush, 17, 12, 3, 3);
                }

                IntPtr hIcon = bmp.GetHicon();
                try
                {
                    return (Icon)Icon.FromHandle(hIcon).Clone();
                }
                finally
                {
                    NativeMethods.DestroyIcon(hIcon);
                }
            }
        }

        public void Dispose()
        {
            try
            {
                _controller.StateChanged -= UpdateMenuStates;
                _controller.MonitorsChanged -= RebuildMonitorsSubmenu;
            }
            catch { }

            try
            {
                _notifyIcon.Visible = false;
                _notifyIcon.Dispose();
            }
            catch { }

            try { _menu.Dispose(); } catch { }
            try { _trayIcon.Dispose(); } catch { }
        }
    }
}
