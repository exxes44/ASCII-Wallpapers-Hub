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
        private readonly Action _onToggleMenu;
        private readonly Action _onShowMenu;
        private readonly Action _onExit;

        private readonly NotifyIcon _notifyIcon;
        private readonly Icon _trayIcon;
        private readonly ContextMenuStrip _menu;

        private readonly Dictionary<string, ToolStripMenuItem> _wallpaperItems = new Dictionary<string, ToolStripMenuItem>(StringComparer.OrdinalIgnoreCase);
        private readonly Dictionary<string, ToolStripMenuItem> _monitorItems = new Dictionary<string, ToolStripMenuItem>(StringComparer.OrdinalIgnoreCase);

        private ToolStripMenuItem _wallpaperMenu;
        private ToolStripMenuItem _monitorsMenu;
        private ToolStripMenuItem _pauseItem;
        private ToolStripMenuItem _autorunItem;
        private ToolStripMenuItem _checkUpdatesItem;

        public TrayManager(
            WallpaperController controller,
            WallpaperSettings settings,
            string settingsPath,
            string exePath,
            Action onToggleMenu,
            Action onShowMenu,
            Action onExit)
        {
            _controller = controller;
            _settings = settings;
            _settingsPath = settingsPath;
            _exePath = exePath;
            _onToggleMenu = onToggleMenu;
            _onShowMenu = onShowMenu;
            _onExit = onExit;

            _trayIcon = CreateEyeIcon();
            _menu = BuildMenu();

            _notifyIcon = new NotifyIcon
            {
                Icon = _trayIcon,
                ContextMenuStrip = _menu,
                Visible = true
            };
            _notifyIcon.MouseClick += (s, e) =>
            {
                if (e.Button == MouseButtons.Left)
                {
                    _onToggleMenu();
                }
            };

            _controller.StateChanged += UpdateMenuStates;
            _controller.MonitorsChanged += RebuildMonitorsSubmenu;
            _controller.CatalogChanged += RebuildWallpaperSubmenu;
            _controller.NotificationRequested += ShowBalloonNotification;
            _menu.Opening += (s, e) => RefreshAutorunStateAsync();

            RebuildWallpaperSubmenu();
            RebuildMonitorsSubmenu();
            RefreshAutorunStateAsync();
        }

        private void ShowBalloonNotification(string title, string body)
        {
            try
            {
                if (_menu != null && !_menu.IsDisposed && _menu.InvokeRequired)
                {
                    _menu.BeginInvoke(new Action(() => ShowBalloonNotification(title, body)));
                    return;
                }
                _notifyIcon.BalloonTipTitle = title ?? "ASCII Wallpaper Hub";
                _notifyIcon.BalloonTipText = body ?? "";
                _notifyIcon.BalloonTipIcon = ToolTipIcon.Info;
                _notifyIcon.ShowBalloonTip(4000);
            }
            catch { }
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

            var openMenuItem = new ToolStripMenuItem("Открыть меню обоев...")
            {
                Font = new Font(menu.Font, FontStyle.Bold)
            };
            openMenuItem.Click += (s, e) => _onShowMenu();
            menu.Items.Add(openMenuItem);
            menu.Items.Add(new ToolStripSeparator());

            // Динамический список обоев из catalog.json
            _wallpaperMenu = new ToolStripMenuItem("Обои");
            menu.Items.Add(_wallpaperMenu);

            // Мониторы
            _monitorsMenu = new ToolStripMenuItem("Мониторы");
            menu.Items.Add(_monitorsMenu);

            menu.Items.Add(new ToolStripSeparator());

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

            _checkUpdatesItem = new ToolStripMenuItem("Проверить обновления");
            _checkUpdatesItem.Click += (s, e) => _controller.CheckForUpdatesAsync(isManual: true);
            menu.Items.Add(_checkUpdatesItem);

            menu.Items.Add(new ToolStripSeparator());

            var exitItem = new ToolStripMenuItem("Выход");
            exitItem.Click += (s, e) => _onExit();
            menu.Items.Add(exitItem);

            return menu;
        }

        private void RebuildWallpaperSubmenu()
        {
            if (_menu.InvokeRequired)
            {
                try { _menu.BeginInvoke(new Action(RebuildWallpaperSubmenu)); } catch { }
                return;
            }

            _wallpaperMenu.DropDownItems.Clear();
            _wallpaperItems.Clear();

            var cat = _controller.Catalog;
            if (cat != null && cat.Wallpapers != null && cat.Wallpapers.Count > 0)
            {
                for (int i = 0; i < cat.Wallpapers.Count; i++)
                {
                    var wp = cat.Wallpapers[i];
                    string title = string.IsNullOrWhiteSpace(wp.Title) ? wp.Id : wp.Title;
                    AddWallpaperItem(_wallpaperMenu, wp.Id, title);
                }
            }
            else
            {
                AddWallpaperItem(_wallpaperMenu, "eye", "Алый Глаз");
                AddWallpaperItem(_wallpaperMenu, "spider", "ASCII Паук");
                AddWallpaperItem(_wallpaperMenu, "knight", "Рыцарь и Замок");
            }

            UpdateMenuStates();
        }

        private void AddWallpaperItem(ToolStripMenuItem parent, string id, string title)
        {
            var item = new ToolStripMenuItem(title);
            item.Click += (s, e) =>
            {
                _controller.SetWallpaperId(id);
                SaveAndRefresh();
            };
            _wallpaperItems[id] = item;
            parent.DropDownItems.Add(item);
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

            foreach (var kv in _wallpaperItems)
                kv.Value.Checked = string.Equals(kv.Key, _settings.WallpaperId, StringComparison.OrdinalIgnoreCase);

            foreach (var kv in _monitorItems)
                kv.Value.Checked = string.Equals(kv.Key, _settings.MultiMonitorMode, StringComparison.OrdinalIgnoreCase);

            _pauseItem.Text = _settings.Paused ? "Продолжить" : "Пауза";
            _autorunItem.Checked = AutorunManager.GetCachedOrFallback(_settings.AutoStart);

            string wpName = "ASCII Wallpaper Hub";
            ToolStripMenuItem activeWpItem;
            if (_wallpaperItems.TryGetValue(_settings.WallpaperId ?? "eye", out activeWpItem))
                wpName = activeWpItem.Text;
            string status = _settings.Paused
                ? "на паузе"
                : (_controller.IsAnyAutoPausedByFullscreen ? "авто-пауза" : "активны");
            string tooltip = wpName + " (" + status + ") — ЛКМ: меню";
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
                _controller.CatalogChanged -= RebuildWallpaperSubmenu;
                _controller.NotificationRequested -= ShowBalloonNotification;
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
