using System;
using System.IO;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;
using Microsoft.Win32;

namespace AsciiEyeWallpaper
{
    internal sealed class WallpaperSettings
    {
        private static readonly Regex HexColorRegex = new Regex("^#[0-9a-fA-F]{6}$", RegexOptions.Compiled);
        private static readonly Regex WallpaperSlugRegex = new Regex("^[a-z0-9][a-z0-9_-]{0,39}$", RegexOptions.Compiled);

        public string WallpaperId { get; set; }
        public string Mode { get; set; }
        public string Theme { get; set; }
        public string EyeColor { get; set; }
        public string BgColor { get; set; }
        public string KnightTheme { get; set; }
        public string KnightAccentColor { get; set; }
        public string KnightBgColor { get; set; }
        public bool KnightRetro { get; set; }
        public double KnightIntensity { get; set; }
        public double Scale { get; set; }
        public bool HudVisible { get; set; }
        public bool PauseOnFullscreen { get; set; }
        public bool Paused { get; set; }
        public bool ClickToBlink { get; set; }
        public bool AutoStart { get; set; }
        public bool AutoUpdateWallpapers { get; set; }
        public string MultiMonitorMode { get; set; }

        // Legacy field kept only for backwards-compatible deserialization.
        public string MonitorMode { get; set; }

        public WallpaperSettings()
        {
            WallpaperId = "eye";
            Mode = "auto";
            Theme = "crimson";
            EyeColor = "";
            BgColor = "#000000";
            KnightTheme = "crimson";
            KnightAccentColor = "";
            KnightBgColor = "#06040a";
            KnightRetro = false;
            KnightIntensity = 1.0;
            Scale = 1.0;
            HudVisible = false;
            PauseOnFullscreen = true;
            Paused = false;
            ClickToBlink = true;
            AutoUpdateWallpapers = true;
            MultiMonitorMode = "SmartAll";
        }

        public static readonly string[] SceneWallpaperIds = new[]
        {
            "knight", "lighthouse", "samurai", "astronaut", "wolf", "street", "campfire"
        };

        public static bool IsValidWallpaperIdSlug(string id)
        {
            if (string.IsNullOrWhiteSpace(id)) return false;
            return WallpaperSlugRegex.IsMatch(id.Trim().ToLowerInvariant());
        }

        public static bool IsSceneWallpaper(string id)
        {
            if (string.IsNullOrWhiteSpace(id)) return false;
            string s = id.Trim().ToLowerInvariant();
            for (int i = 0; i < SceneWallpaperIds.Length; i++)
            {
                if (SceneWallpaperIds[i] == s) return true;
            }
            return false;
        }

        public static string NormalizeWallpaperId(string id)
        {
            if (string.IsNullOrWhiteSpace(id))
                return "eye";
            string s = id.Trim().ToLowerInvariant();
            return WallpaperSlugRegex.IsMatch(s) ? s : "eye";
        }

        public void Normalize()
        {
            WallpaperId = NormalizeWallpaperId(WallpaperId);

            if (Mode != "human" && Mode != "slit" && Mode != "auto")
                Mode = "auto";

            if (Theme != "crimson" && Theme != "toxic" && Theme != "cyber" && Theme != "amber" && Theme != "violet")
                Theme = "crimson";

            EyeColor = NormalizeHexColor(EyeColor, "", allowEmpty: true);
            BgColor = NormalizeHexColor(BgColor, "#000000", allowEmpty: false);

            if (KnightTheme != "crimson" && KnightTheme != "violet" && KnightTheme != "frost" &&
                KnightTheme != "toxic" && KnightTheme != "amber")
            {
                KnightTheme = "crimson";
            }

            KnightAccentColor = NormalizeHexColor(KnightAccentColor, "", allowEmpty: true);
            KnightBgColor = NormalizeHexColor(KnightBgColor, "#06040a", allowEmpty: false);

            if (double.IsNaN(KnightIntensity) || double.IsInfinity(KnightIntensity) || KnightIntensity <= 0.0)
                KnightIntensity = 1.0;
            else if (KnightIntensity < 0.2)
                KnightIntensity = 0.2;
            else if (KnightIntensity > 1.5)
                KnightIntensity = 1.5;

            if (double.IsNaN(Scale) || double.IsInfinity(Scale) || Scale < 0.5 || Scale > 2.0)
                Scale = 1.0;

            if (string.IsNullOrWhiteSpace(MultiMonitorMode))
            {
                if (!string.IsNullOrWhiteSpace(MonitorMode) &&
                    MonitorMode.StartsWith("monitor:", StringComparison.OrdinalIgnoreCase))
                {
                    MultiMonitorMode = MonitorMode;
                }
                else
                {
                    MultiMonitorMode = "SmartAll";
                }
            }

            if (!string.Equals(MultiMonitorMode, "SmartAll", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(MultiMonitorMode, "SyncedAll", StringComparison.OrdinalIgnoreCase) &&
                !MultiMonitorMode.StartsWith("monitor:", StringComparison.OrdinalIgnoreCase))
            {
                MultiMonitorMode = "SmartAll";
            }

            // Canonicalize casing.
            if (string.Equals(MultiMonitorMode, "SmartAll", StringComparison.OrdinalIgnoreCase))
                MultiMonitorMode = "SmartAll";
            else if (string.Equals(MultiMonitorMode, "SyncedAll", StringComparison.OrdinalIgnoreCase))
                MultiMonitorMode = "SyncedAll";

            MonitorMode = MultiMonitorMode;
        }

        public static string NormalizeHexColor(string input, string fallback, bool allowEmpty)
        {
            if (string.IsNullOrWhiteSpace(input))
                return allowEmpty ? "" : fallback;

            string trimmed = input.Trim();
            if (!trimmed.StartsWith("#", StringComparison.Ordinal) && trimmed.Length == 6)
                trimmed = "#" + trimmed;

            if (HexColorRegex.IsMatch(trimmed))
                return trimmed.ToLowerInvariant();

            return allowEmpty ? "" : fallback;
        }

        public static WallpaperSettings Load(string path)
        {
            try
            {
                if (File.Exists(path))
                {
                    string json = File.ReadAllText(path);
                    var serializer = new JavaScriptSerializer();
                    var loaded = serializer.Deserialize<WallpaperSettings>(json);
                    if (loaded != null)
                    {
                        // Preserve default AutoUpdateWallpapers=true when upgrading older settings.json that lacks the field.
                        if (!json.Contains("AutoUpdateWallpapers"))
                            loaded.AutoUpdateWallpapers = true;
                        loaded.Normalize();
                        return loaded;
                    }
                }
            }
            catch
            {
                // Fall back to defaults on corrupted settings file.
            }

            return new WallpaperSettings();
        }

        public void Save(string path)
        {
            try
            {
                Normalize();
                string dir = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                    Directory.CreateDirectory(dir);

                var serializer = new JavaScriptSerializer();
                string json = serializer.Serialize(this);
                File.WriteAllText(path, json);
            }
            catch
            {
                // Ignore transient write failures.
            }
        }
    }

    internal static class AutorunManager
    {
        private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
        private const string ValueName = "AsciiEyeWallpaper";
        private const string TaskName = "AsciiEyeWallpaper-EarlyStart";
        private static bool? _cachedEnabled;

        public static bool GetCachedOrFallback(bool fallback)
        {
            return _cachedEnabled.HasValue ? _cachedEnabled.Value : fallback;
        }

        public static bool IsEnabled()
        {
            if (_cachedEnabled.HasValue)
                return _cachedEnabled.Value;
            return QueryEnabledUncached();
        }

        public static bool QueryEnabledUncached()
        {
            bool res = IsScheduledTaskPresent();
            if (!res)
            {
                try
                {
                    using (var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, false))
                    {
                        if (key != null)
                        {
                            var val = key.GetValue(ValueName) as string;
                            res = !string.IsNullOrWhiteSpace(val);
                        }
                    }
                }
                catch
                {
                    res = false;
                }
            }
            _cachedEnabled = res;
            return res;
        }

        public static void SetEnabled(bool enabled, string exePath)
        {
            if (enabled)
            {
                bool taskOk = CreateEarlyLogonTask(exePath);
                // Always clear the slower HKCU\Run entry if the faster AtLogOn task succeeded
                // so Windows never launches two copies or delays startup in the Run queue.
                SetRunKey(enabled: !taskOk, exePath: exePath);
                _cachedEnabled = true;
            }
            else
            {
                DeleteEarlyLogonTask();
                SetRunKey(enabled: false, exePath: exePath);
                _cachedEnabled = false;
            }
        }

        private static bool IsScheduledTaskPresent()
        {
            try
            {
                return RunSchtasks("/Query /TN \"" + TaskName + "\"") == 0;
            }
            catch
            {
                return false;
            }
        }

        private static bool CreateEarlyLogonTask(string exePath)
        {
            string xmlPath = null;
            try
            {
                string user = Environment.UserDomainName + "\\" + Environment.UserName;
                string safeExe = EscapeXml(exePath);
                string safeUser = EscapeXml(user);
                string xml =
                    "<?xml version=\"1.0\" encoding=\"UTF-16\"?>\r\n" +
                    "<Task version=\"1.3\" xmlns=\"http://schemas.microsoft.com/windows/2004/02/mit/task\">\r\n" +
                    "  <RegistrationInfo>\r\n" +
                    "    <Description>Starts ASCII Wallpaper Hub interactive live wallpaper immediately at user logon (AboveNormal priority, zero delay).</Description>\r\n" +
                    "  </RegistrationInfo>\r\n" +
                    "  <Principals>\r\n" +
                    "    <Principal id=\"Author\">\r\n" +
                    "      <UserId>" + safeUser + "</UserId>\r\n" +
                    "      <LogonType>InteractiveToken</LogonType>\r\n" +
                    "    </Principal>\r\n" +
                    "  </Principals>\r\n" +
                    "  <Settings>\r\n" +
                    "    <Priority>4</Priority>\r\n" +
                    "    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>\r\n" +
                    "    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>\r\n" +
                    "    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>\r\n" +
                    "    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>\r\n" +
                    "    <StartWhenAvailable>true</StartWhenAvailable>\r\n" +
                    "    <IdleSettings>\r\n" +
                    "      <StopOnIdleEnd>false</StopOnIdleEnd>\r\n" +
                    "      <RestartOnIdle>false</RestartOnIdle>\r\n" +
                    "    </IdleSettings>\r\n" +
                    "  </Settings>\r\n" +
                    "  <Triggers>\r\n" +
                    "    <LogonTrigger>\r\n" +
                    "      <UserId>" + safeUser + "</UserId>\r\n" +
                    "      <Enabled>true</Enabled>\r\n" +
                    "    </LogonTrigger>\r\n" +
                    "  </Triggers>\r\n" +
                    "  <Actions Context=\"Author\">\r\n" +
                    "    <Exec>\r\n" +
                    "      <Command>" + safeExe + "</Command>\r\n" +
                    "    </Exec>\r\n" +
                    "  </Actions>\r\n" +
                    "</Task>";

                xmlPath = Path.Combine(Path.GetTempPath(), "AsciiEyeWallpaper_Task.xml");
                File.WriteAllText(xmlPath, xml, System.Text.Encoding.Unicode);
                return RunSchtasks("/Create /TN \"" + TaskName + "\" /XML \"" + xmlPath + "\" /F") == 0;
            }
            catch
            {
                return false;
            }
            finally
            {
                if (!string.IsNullOrEmpty(xmlPath))
                {
                    try { File.Delete(xmlPath); } catch { }
                }
            }
        }

        private static void DeleteEarlyLogonTask()
        {
            try
            {
                RunSchtasks("/Delete /TN \"" + TaskName + "\" /F");
            }
            catch { }
        }

        private static int RunSchtasks(string arguments)
        {
            var psi = new System.Diagnostics.ProcessStartInfo("schtasks.exe", arguments)
            {
                CreateNoWindow = true,
                UseShellExecute = false,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            using (var proc = System.Diagnostics.Process.Start(psi))
            {
                if (proc == null) return -1;
                proc.WaitForExit(5000);
                return proc.HasExited ? proc.ExitCode : -1;
            }
        }

        private static string EscapeXml(string s)
        {
            if (string.IsNullOrEmpty(s)) return string.Empty;
            return s.Replace("&", "&amp;").Replace("<", "&lt;").Replace(">", "&gt;").Replace("\"", "&quot;");
        }

        private static void SetRunKey(bool enabled, string exePath)
        {
            try
            {
                using (var key = Registry.CurrentUser.OpenSubKey(RunKeyPath, true))
                {
                    if (key == null) return;
                    if (enabled)
                    {
                        key.SetValue(ValueName, "\"" + exePath + "\"", RegistryValueKind.String);
                    }
                    else
                    {
                        if (key.GetValue(ValueName) != null)
                            key.DeleteValue(ValueName, false);
                    }
                }
            }
            catch
            {
                // Ignore registry errors.
            }
        }
    }
}
