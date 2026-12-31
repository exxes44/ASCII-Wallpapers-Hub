using System;
using System.IO;
using System.Linq;
using System.Threading;
using System.Windows.Forms;

namespace AsciiEyeWallpaper
{
    internal static class Program
    {
        private const string SingleInstanceMutexName = "Local\\AsciiEyeWallpaperHostMutex_v1";
        private const string StopEventName = "Local\\AsciiEyeWallpaperHostStopEvent_v1";

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                NativeMethods.SetProcessDpiAwarenessContext(
                    NativeMethods.DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            }
            catch
            {
                // Older Windows 10 builds fall back to app.manifest DPI settings.
            }

            bool stopRequested = args != null && args.Any(a =>
                string.Equals(a, "--stop", StringComparison.OrdinalIgnoreCase) ||
                string.Equals(a, "/stop", StringComparison.OrdinalIgnoreCase));

            if (stopRequested)
            {
                return SignalStopRunningInstance();
            }

            bool createdNew;
            using (var mutex = new Mutex(true, SingleInstanceMutexName, out createdNew))
            {
                if (!createdNew)
                {
                    return 0;
                }

                using (var stopEvent = new EventWaitHandle(false, EventResetMode.ManualReset, StopEventName))
                {
                    Application.EnableVisualStyles();
                    Application.SetCompatibleTextRenderingDefault(false);

                    string exePath = Application.ExecutablePath;
                    string exeDir = Path.GetDirectoryName(exePath) ?? Environment.CurrentDirectory;
                    string hostRoot = ResolveHostRoot(exeDir);
                    string webDir = ResolveWebDir(exeDir, hostRoot);
                    string settingsPath = Path.Combine(hostRoot, "settings.json");
                    string logPath = Path.Combine(hostRoot, "last-run.log");

                    Action<string> log = CreateLogger(logPath);
                    log("=== ASCII Eye Wallpaper Host started ===");
                    log("Exe: " + exePath);
                    log("HostRoot: " + hostRoot);
                    log("WebDir: " + (webDir ?? "<not found>"));

                    if (string.IsNullOrEmpty(webDir) || !File.Exists(Path.Combine(webDir, "index.html")))
                    {
                        log("ERROR: web\\index.html not found.");
                        MessageBox.Show(
                            "Не найден файл web\\index.html.\nОжидалось рядом с папкой host\\.",
                            "ASCII Eye Wallpaper",
                            MessageBoxButtons.OK,
                            MessageBoxIcon.Error);
                        return 2;
                    }

                    var settings = WallpaperSettings.Load(settingsPath);
                    var context = new WallpaperAppContext(settings, settingsPath, webDir, exePath, stopEvent, log);
                    Application.Run(context);
                    log("=== ASCII Eye Wallpaper Host exited cleanly ===");
                    return 0;
                }
            }
        }

        private static int SignalStopRunningInstance()
        {
            try
            {
                using (var ev = EventWaitHandle.OpenExisting(StopEventName))
                {
                    ev.Set();
                }

                for (int i = 0; i < 40; i++)
                {
                    Thread.Sleep(100);
                    bool canAcquire;
                    using (var testMutex = new Mutex(false, SingleInstanceMutexName, out canAcquire))
                    {
                        if (canAcquire)
                            return 0;
                    }
                }
                return 0;
            }
            catch (WaitHandleCannotBeOpenedException)
            {
                DesktopEmbedder.RefreshDesktopWallpaper();
                return 0;
            }
            catch
            {
                return 1;
            }
        }

        private static string ResolveHostRoot(string exeDir)
        {
            var dirInfo = new DirectoryInfo(exeDir);
            if (string.Equals(dirInfo.Name, "bin", StringComparison.OrdinalIgnoreCase) && dirInfo.Parent != null)
                return dirInfo.Parent.FullName;
            return exeDir;
        }

        private static string ResolveWebDir(string exeDir, string hostRoot)
        {
            string[] candidates =
            {
                Path.GetFullPath(Path.Combine(hostRoot, "..", "web")),
                Path.GetFullPath(Path.Combine(exeDir, "..", "web")),
                Path.GetFullPath(Path.Combine(exeDir, "..", "..", "web")),
                Path.GetFullPath(Path.Combine(exeDir, "web"))
            };

            foreach (string c in candidates)
            {
                if (Directory.Exists(c) && File.Exists(Path.Combine(c, "index.html")))
                    return c;
            }
            return null;
        }

        private static Action<string> CreateLogger(string logPath)
        {
            object sync = new object();
            try
            {
                string dir = Path.GetDirectoryName(logPath);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                    Directory.CreateDirectory(dir);
                File.WriteAllText(logPath, string.Empty);
            }
            catch { }

            return msg =>
            {
                lock (sync)
                {
                    try
                    {
                        string line = string.Format("[{0:HH:mm:ss.fff}] {1}{2}", DateTime.Now, msg, Environment.NewLine);
                        File.AppendAllText(logPath, line);
                    }
                    catch { }
                }
            };
        }
    }

    internal sealed class WallpaperAppContext : ApplicationContext
    {
        private readonly WallpaperController _controller;
        private readonly TrayManager _tray;
        private readonly EventWaitHandle _stopEvent;
        private readonly Action<string> _log;
        private readonly RegisteredWaitHandle _stopWaitRegistration;
        private bool _exiting;

        public WallpaperAppContext(
            WallpaperSettings settings,
            string settingsPath,
            string webDir,
            string exePath,
            EventWaitHandle stopEvent,
            Action<string> log)
        {
            _stopEvent = stopEvent;
            _log = log;

            _controller = new WallpaperController(settings, webDir, log);
            _controller.Start();
            _tray = new TrayManager(_controller, settings, settingsPath, exePath, RequestExit);

            _stopWaitRegistration = ThreadPool.RegisterWaitForSingleObject(
                _stopEvent,
                (state, timedOut) =>
                {
                    if (!timedOut)
                    {
                        _log("Stop signal received via --stop.");
                        RequestExit();
                    }
                },
                null,
                Timeout.Infinite,
                true);
        }

        private void RequestExit()
        {
            if (_exiting) return;

            if (_controller.InvokeIfRequired(RequestExit))
                return;

            _exiting = true;

            try { _stopWaitRegistration.Unregister(null); } catch { }
            try { _tray.Dispose(); } catch { }
            try { _controller.ShutdownCleanly(); } catch { }

            ExitThread();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing)
            {
                try { _stopWaitRegistration.Unregister(null); } catch { }
                try { _tray.Dispose(); } catch { }
                try { _controller.Dispose(); } catch { }
            }
            base.Dispose(disposing);
        }
    }
}
