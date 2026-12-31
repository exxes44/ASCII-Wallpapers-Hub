using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Net;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;

namespace AsciiEyeWallpaper
{
    internal sealed class WallpaperCatalogEntry
    {
        public string Id { get; set; }
        public string Kind { get; set; } // "procedural" | "illustrated"
        public string Entry { get; set; } // "index.html" | "spider.html" | "knight.html" | ...
        public string Scene { get; set; } // optional scene slug for illustrated wallpapers
        public string Thumb { get; set; }
        public string DefaultTheme { get; set; }
        public string Title { get; set; }
        public string Subtitle { get; set; }
        public int Version { get; set; }
        public List<string> Files { get; set; }

        public WallpaperCatalogEntry()
        {
            Kind = "illustrated";
            Entry = "knight.html";
            DefaultTheme = "crimson";
            Version = 1;
            Files = new List<string>();
        }

        public bool IsEye
        {
            get
            {
                return string.Equals(Id, "eye", StringComparison.OrdinalIgnoreCase) ||
                       string.Equals(Entry, "index.html", StringComparison.OrdinalIgnoreCase);
            }
        }

        public bool IsIllustrated
        {
            get { return string.Equals(Kind, "illustrated", StringComparison.OrdinalIgnoreCase); }
        }

        public Dictionary<string, object> ToDictionary()
        {
            var dict = new Dictionary<string, object>
            {
                { "id", Id ?? "" },
                { "kind", Kind ?? "illustrated" },
                { "entry", Entry ?? "knight.html" },
                { "thumb", Thumb ?? "" },
                { "defaultTheme", DefaultTheme ?? "crimson" },
                { "title", Title ?? Id ?? "" },
                { "subtitle", Subtitle ?? "" },
                { "version", Version > 0 ? Version : 1 }
            };
            if (!string.IsNullOrWhiteSpace(Scene))
                dict["scene"] = Scene;
            if (Files != null && Files.Count > 0)
                dict["files"] = Files.ToArray();
            return dict;
        }
    }

    internal sealed class WallpaperCatalog
    {
        public int SchemaVersion { get; set; }
        public int CatalogVersion { get; set; }
        public string Repo { get; set; }
        public string Branch { get; set; }
        public List<string> CoreFiles { get; set; }
        public List<WallpaperCatalogEntry> Wallpapers { get; set; }

        public WallpaperCatalog()
        {
            SchemaVersion = 1;
            CatalogVersion = 1;
            Repo = UpdateManager.DefaultRepo;
            Branch = UpdateManager.DefaultBranch;
            CoreFiles = new List<string>();
            Wallpapers = new List<WallpaperCatalogEntry>();
        }

        public WallpaperCatalogEntry FindById(string id)
        {
            if (string.IsNullOrWhiteSpace(id) || Wallpapers == null)
                return null;
            string clean = id.Trim();
            for (int i = 0; i < Wallpapers.Count; i++)
            {
                if (string.Equals(Wallpapers[i].Id, clean, StringComparison.OrdinalIgnoreCase))
                    return Wallpapers[i];
            }
            return null;
        }

        public List<Dictionary<string, object>> ToMenuList()
        {
            var list = new List<Dictionary<string, object>>();
            if (Wallpapers != null)
            {
                for (int i = 0; i < Wallpapers.Count; i++)
                    list.Add(Wallpapers[i].ToDictionary());
            }
            return list;
        }
    }

    internal sealed class UpdateStatusInfo
    {
        public string State { get; set; } // idle | checking | updating | up-to-date | updated | offline | error
        public string Message { get; set; }
        public int NewCount { get; set; }
        public bool AppUpdateAvailable { get; set; }
        public string LatestTag { get; set; }
        public string ReleaseUrl { get; set; }

        public UpdateStatusInfo()
        {
            State = "idle";
            Message = "Актуально";
            NewCount = 0;
            AppUpdateAvailable = false;
            LatestTag = "";
            ReleaseUrl = "";
        }

        public UpdateStatusInfo Clone()
        {
            return new UpdateStatusInfo
            {
                State = State,
                Message = Message,
                NewCount = NewCount,
                AppUpdateAvailable = AppUpdateAvailable,
                LatestTag = LatestTag,
                ReleaseUrl = ReleaseUrl
            };
        }

        public Dictionary<string, object> ToDictionary()
        {
            return new Dictionary<string, object>
            {
                { "state", State ?? "idle" },
                { "message", Message ?? "" },
                { "newCount", NewCount },
                { "appUpdateAvailable", AppUpdateAvailable },
                { "latestTag", LatestTag ?? "" },
                { "releaseUrl", ReleaseUrl ?? "" }
            };
        }
    }

    internal sealed class UpdateManager : IDisposable
    {
        public const string AppVersion = "1.3.0";
        public const string DefaultRepo = "exxes44/ASCII-Wallpapers-Hub";
        public const string DefaultBranch = "main";
        private const int RequestTimeoutMs = 12000;

        private static readonly HashSet<string> AllowedExtensions = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            ".html", ".css", ".js", ".json", ".jpg", ".jpeg", ".png", ".webp"
        };

        private readonly WallpaperSettings _settings;
        private readonly string _bundledWebDir;
        private readonly string _overlayWebDir;
        private readonly bool _bundledWritable;
        private readonly Action<string> _log;
        private readonly object _stateLock = new object();

        private WallpaperCatalog _catalog;
        private UpdateStatusInfo _status = new UpdateStatusInfo();
        private int _checkInFlight;
        private System.Threading.Timer _startupTimer;
        private bool _disposed;

        public event Action StatusChanged;
        public event Action<int, bool> CatalogUpdated; // (newOrUpdatedWallpaperCount, coreUpdated)
        public event Action<string, string> NotificationRequested; // (title, body)

        static UpdateManager()
        {
            try
            {
                ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12 | (SecurityProtocolType)3072;
            }
            catch
            {
                try { ServicePointManager.SecurityProtocol = (SecurityProtocolType)3072; } catch { }
            }
        }

        public UpdateManager(WallpaperSettings settings, string bundledWebDir, Action<string> log)
        {
            _settings = settings;
            _bundledWebDir = Path.GetFullPath(bundledWebDir);
            _overlayWebDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "ASCIIWallpaperHub",
                "web");
            _log = log ?? delegate { };
            _bundledWritable = ProbeWritableDirectory(_bundledWebDir);

            // If an overlay already exists and has catalog.json, prefer it when bundled is read-only.
            _catalog = LoadLocalCatalog();
            _log(string.Format(
                "[Updater] Ready (AppVersion={0}, CatalogVersion={1}, Wallpapers={2}, EffectiveWebDir={3}, BundledWritable={4})",
                AppVersion, _catalog.CatalogVersion, _catalog.Wallpapers.Count, EffectiveWebDir, _bundledWritable));
        }

        public string EffectiveWebDir
        {
            get
            {
                if (!_bundledWritable && File.Exists(Path.Combine(_overlayWebDir, "catalog.json")))
                    return _overlayWebDir;
                return _bundledWebDir;
            }
        }

        public WallpaperCatalog CurrentCatalog
        {
            get
            {
                lock (_stateLock) return _catalog;
            }
        }

        public UpdateStatusInfo Status
        {
            get
            {
                lock (_stateLock) return _status.Clone();
            }
        }

        public void StartBackgroundAutoCheck()
        {
            if (_disposed || !_settings.AutoUpdateWallpapers)
                return;

            try { if (_startupTimer != null) _startupTimer.Dispose(); } catch { }
            _startupTimer = new System.Threading.Timer(_ =>
            {
                if (!_disposed && _settings.AutoUpdateWallpapers)
                {
                    CheckForUpdatesAsync(isManual: false);
                }
            }, null, 5000, Timeout.Infinite);
        }

        public WallpaperCatalog ReloadLocalCatalog()
        {
            var loaded = LoadLocalCatalog();
            lock (_stateLock)
            {
                _catalog = loaded;
            }
            return loaded;
        }

        public void OpenLatestReleaseUrl()
        {
            string url;
            lock (_stateLock)
            {
                url = _status.ReleaseUrl;
            }
            if (string.IsNullOrWhiteSpace(url))
            {
                var cat = CurrentCatalog;
                string repo = string.IsNullOrWhiteSpace(cat.Repo) ? DefaultRepo : cat.Repo;
                url = "https://github.com/" + repo + "/releases";
            }

            if (!url.StartsWith("https://github.com/", StringComparison.OrdinalIgnoreCase))
                return;

            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                _log("[Updater] Failed to open release URL: " + ex.Message);
            }
        }

        public void CheckForUpdatesAsync(bool isManual)
        {
            if (_disposed) return;
            if (Interlocked.CompareExchange(ref _checkInFlight, 1, 0) != 0)
                return;

            Task.Run(() =>
            {
                try
                {
                    RunUpdateCheck(isManual);
                }
                catch (Exception ex)
                {
                    _log("[Updater] Unexpected error: " + ex.Message);
                    SetStatus("error", isManual ? "Ошибка проверки" : "Актуально", 0, preserveRelease: true);
                }
                finally
                {
                    Interlocked.Exchange(ref _checkInFlight, 0);
                }
            });
        }

        private void RunUpdateCheck(bool isManual)
        {
            _log("[Updater] Starting update check (manual=" + isManual + ")...");
            SetStatus("checking", "Проверка...", 0, preserveRelease: true);

            WallpaperCatalog local = CurrentCatalog;
            string repo = ValidateRepoSlug(local.Repo) ? local.Repo : DefaultRepo;
            string branch = ValidateBranchSlug(local.Branch) ? local.Branch : DefaultBranch;

            string rawBase = "https://raw.githubusercontent.com/" + repo + "/" + branch + "/web/";
            string catalogUrl = rawBase + "catalog.json";

            string remoteJson;
            try
            {
                remoteJson = DownloadString(catalogUrl);
            }
            catch (Exception ex)
            {
                _log("[Updater] Catalog fetch failed (offline or unreachable): " + ex.Message);
                SetStatus("offline", "Нет сети", 0, preserveRelease: true);
                return;
            }

            WallpaperCatalog remote = ParseCatalogJson(remoteJson);
            if (remote == null || remote.Wallpapers == null || remote.Wallpapers.Count == 0)
            {
                _log("[Updater] Remote catalog.json empty or invalid; skipping sync.");
                SetStatus("error", "Неверный каталог", 0, preserveRelease: true);
                return;
            }

            // Determine files to download (new wallpapers, bumped wallpaper versions, missing local files, or bumped coreFiles).
            string syncTargetDir = _bundledWritable ? _bundledWebDir : _overlayWebDir;
            var filesToDownload = new List<string>();
            var queuedSet = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            int addedOrUpdatedScenes = 0;
            bool coreUpdated = false;

            foreach (var remoteWp in remote.Wallpapers)
            {
                var localWp = local.FindById(remoteWp.Id);
                bool isNew = localWp == null;
                bool isBumped = !isNew && remoteWp.Version > localWp.Version;
                bool hasMissingFile = false;

                if (remoteWp.Files != null)
                {
                    foreach (var f in remoteWp.Files)
                    {
                        if (IsSafeRelativeWebPath(f) && !File.Exists(Path.Combine(syncTargetDir, f.Replace('/', Path.DirectorySeparatorChar))))
                        {
                            hasMissingFile = true;
                            break;
                        }
                    }
                }

                if (isNew || isBumped || hasMissingFile)
                {
                    if (isNew || isBumped)
                        addedOrUpdatedScenes++;

                    if (remoteWp.Files != null)
                    {
                        foreach (var f in remoteWp.Files)
                            EnqueueSafeFile(f, filesToDownload, queuedSet);
                    }
                    if (!string.IsNullOrWhiteSpace(remoteWp.Thumb))
                        EnqueueSafeFile(remoteWp.Thumb, filesToDownload, queuedSet);
                    if (!string.IsNullOrWhiteSpace(remoteWp.Entry))
                        EnqueueSafeFile(remoteWp.Entry, filesToDownload, queuedSet);
                }
            }

            if (remote.CatalogVersion > local.CatalogVersion && remote.CoreFiles != null)
            {
                foreach (var cf in remote.CoreFiles)
                {
                    if (EnqueueSafeFile(cf, filesToDownload, queuedSet))
                        coreUpdated = true;
                }
            }

            bool catalogNeedsWrite =
                filesToDownload.Count > 0 ||
                remote.CatalogVersion > local.CatalogVersion ||
                remote.Wallpapers.Count != local.Wallpapers.Count;

            if (filesToDownload.Count > 0)
            {
                SetStatus("updating", "Загрузка обоев...", addedOrUpdatedScenes, preserveRelease: true);

                // If bundled dir is read-only, ensure overlay directory has a complete copy of bundled web assets first.
                if (!_bundledWritable && !Directory.Exists(_overlayWebDir))
                {
                    MirrorDirectorySafe(_bundledWebDir, _overlayWebDir);
                }

                string remoteRepo = ValidateRepoSlug(remote.Repo) ? remote.Repo : repo;
                string remoteBranch = ValidateBranchSlug(remote.Branch) ? remote.Branch : branch;
                string fileRawBase = "https://raw.githubusercontent.com/" + remoteRepo + "/" + remoteBranch + "/web/";

                bool allDownloaded = true;
                foreach (string relPath in filesToDownload)
                {
                    string fileUrl = fileRawBase + Uri.EscapeUriString(relPath.Replace('\\', '/'));
                    if (!DownloadFileAtomically(fileUrl, syncTargetDir, relPath))
                    {
                        allDownloaded = false;
                        break;
                    }
                }

                if (!allDownloaded)
                {
                    _log("[Updater] Aborted catalog.json overwrite because one or more asset downloads failed.");
                    SetStatus("error", "Ошибка загрузки", 0, preserveRelease: true);
                    return;
                }
            }

            if (catalogNeedsWrite)
            {
                if (!_bundledWritable && !Directory.Exists(_overlayWebDir))
                {
                    MirrorDirectorySafe(_bundledWebDir, _overlayWebDir);
                }

                if (WriteTextAtomically(syncTargetDir, "catalog.json", remoteJson))
                {
                    lock (_stateLock)
                    {
                        _catalog = remote;
                    }
                    _log(string.Format(
                        "[Updater] Catalog synced to v{0} ({1} wallpapers, +{2} scenes, coreUpdated={3}).",
                        remote.CatalogVersion, remote.Wallpapers.Count, addedOrUpdatedScenes, coreUpdated));

                    if (addedOrUpdatedScenes > 0 || coreUpdated)
                    {
                        var cb = CatalogUpdated;
                        if (cb != null) cb(addedOrUpdatedScenes, coreUpdated);

                        if (addedOrUpdatedScenes > 0)
                        {
                            var notif = NotificationRequested;
                            if (notif != null)
                            {
                                notif(
                                    "ASCII Wallpaper Hub — Обновление обоев",
                                    string.Format("Обновление обоев: добавлено {0} новых сцен", addedOrUpdatedScenes));
                            }
                        }
                    }
                }
            }

            // Step 2: Check GitHub Releases API for newer host app version.
            bool appUpdateAvailable = false;
            string latestTag = "";
            string releaseUrl = "";
            CheckLatestHostRelease(repo, out appUpdateAvailable, out latestTag, out releaseUrl);

            lock (_stateLock)
            {
                _status.AppUpdateAvailable = appUpdateAvailable;
                _status.LatestTag = latestTag ?? "";
                _status.ReleaseUrl = releaseUrl ?? "";

                if (addedOrUpdatedScenes > 0)
                {
                    _status.State = "updated";
                    _status.NewCount = addedOrUpdatedScenes;
                    _status.Message = string.Format("Обновлено (+{0})", addedOrUpdatedScenes);
                }
                else if (appUpdateAvailable)
                {
                    _status.State = "up-to-date";
                    _status.NewCount = 0;
                    _status.Message = "Доступна " + latestTag;
                }
                else
                {
                    _status.State = "up-to-date";
                    _status.NewCount = 0;
                    _status.Message = "Актуально";
                }
            }

            RaiseStatusChanged();

            if (appUpdateAvailable && isManual)
            {
                var notif = NotificationRequested;
                if (notif != null)
                {
                    notif("ASCII Wallpaper Hub", "Доступна новая версия программы: " + latestTag);
                }
            }
        }

        private void CheckLatestHostRelease(string repo, out bool available, out string latestTag, out string releaseUrl)
        {
            available = false;
            latestTag = "";
            releaseUrl = "";

            try
            {
                string apiUrl = "https://api.github.com/repos/" + repo + "/releases/latest";
                string json = DownloadString(apiUrl);
                var ser = new JavaScriptSerializer();
                var dict = ser.DeserializeObject(json) as IDictionary<string, object>;
                if (dict == null) return;

                string tag = GetString(dict, "tag_name", "");
                string htmlUrl = GetString(dict, "html_url", "");
                if (string.IsNullOrWhiteSpace(tag)) return;

                Version remoteVer = ParseSemVer(tag);
                Version currentVer = ParseSemVer(AppVersion);
                if (remoteVer != null && currentVer != null && remoteVer > currentVer)
                {
                    available = true;
                    latestTag = tag.StartsWith("v", StringComparison.OrdinalIgnoreCase) ? tag : ("v" + tag);
                    releaseUrl = htmlUrl.StartsWith("https://github.com/", StringComparison.OrdinalIgnoreCase)
                        ? htmlUrl
                        : ("https://github.com/" + repo + "/releases/latest");
                    _log("[Updater] New host release available: " + latestTag + " -> " + releaseUrl);
                }
            }
            catch (WebException wex)
            {
                // 404 is normal if the repository has no GitHub Releases published yet.
                var resp = wex.Response as HttpWebResponse;
                if (resp != null && resp.StatusCode == HttpStatusCode.NotFound)
                {
                    _log("[Updater] No GitHub Releases published yet (404).");
                }
                else
                {
                    _log("[Updater] Release check skipped: " + wex.Message);
                }
            }
            catch (Exception ex)
            {
                _log("[Updater] Release check error: " + ex.Message);
            }
        }

        private static Version ParseSemVer(string tag)
        {
            if (string.IsNullOrWhiteSpace(tag)) return null;
            string s = tag.Trim();
            if (s.StartsWith("v", StringComparison.OrdinalIgnoreCase))
                s = s.Substring(1);
            int dash = s.IndexOf('-');
            if (dash > 0) s = s.Substring(0, dash);
            Version v;
            if (Version.TryParse(s, out v)) return v;
            return null;
        }

        private bool EnqueueSafeFile(string relPath, List<string> list, HashSet<string> seen)
        {
            if (!IsSafeRelativeWebPath(relPath))
            {
                _log("[Updater] Rejected unsafe catalog path: " + (relPath ?? "<null>"));
                return false;
            }
            string normalized = relPath.Trim().Replace('\\', '/');
            if (seen.Add(normalized))
            {
                list.Add(normalized);
                return true;
            }
            return false;
        }

        public static bool IsSafeRelativeWebPath(string relPath)
        {
            if (string.IsNullOrWhiteSpace(relPath)) return false;
            string trimmed = relPath.Trim();
            if (trimmed.Length > 200) return false;
            if (trimmed.StartsWith("/", StringComparison.Ordinal) ||
                trimmed.StartsWith("\\", StringComparison.Ordinal) ||
                trimmed.Contains(":") ||
                trimmed.Contains(".."))
            {
                return false;
            }

            for (int i = 0; i < trimmed.Length; i++)
            {
                char ch = trimmed[i];
                if (ch < 32 || ch == '*' || ch == '?' || ch == '"' || ch == '<' || ch == '>' || ch == '|')
                    return false;
            }

            if (Path.IsPathRooted(trimmed))
                return false;

            string ext = Path.GetExtension(trimmed);
            if (string.IsNullOrEmpty(ext) || !AllowedExtensions.Contains(ext))
                return false;

            return true;
        }

        private static bool ValidateRepoSlug(string repo)
        {
            if (string.IsNullOrWhiteSpace(repo)) return false;
            string[] parts = repo.Trim().Split('/');
            if (parts.Length != 2) return false;
            return IsSafeSlug(parts[0]) && IsSafeSlug(parts[1]);
        }

        private static bool ValidateBranchSlug(string branch)
        {
            return IsSafeSlug(branch);
        }

        private static bool IsSafeSlug(string s)
        {
            if (string.IsNullOrWhiteSpace(s) || s.Length > 80) return false;
            for (int i = 0; i < s.Length; i++)
            {
                char c = s[i];
                bool ok = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
                          (c >= '0' && c <= '9') || c == '-' || c == '_' || c == '.';
                if (!ok) return false;
            }
            return true;
        }

        private bool DownloadFileAtomically(string url, string targetRoot, string relPath)
        {
            if (!IsSafeRelativeWebPath(relPath))
                return false;

            try
            {
                string rootFull = Path.GetFullPath(targetRoot);
                if (!rootFull.EndsWith(Path.DirectorySeparatorChar.ToString(), StringComparison.Ordinal))
                    rootFull += Path.DirectorySeparatorChar;

                string destFull = Path.GetFullPath(Path.Combine(rootFull, relPath.Replace('/', Path.DirectorySeparatorChar)));
                if (!destFull.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase))
                {
                    _log("[Updater] Blocked path traversal attempt: " + relPath);
                    return false;
                }

                byte[] data = DownloadBytes(url);
                if (data == null || data.Length == 0)
                    return false;

                string dir = Path.GetDirectoryName(destFull);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                    Directory.CreateDirectory(dir);

                string tmp = destFull + ".tmp";
                File.WriteAllBytes(tmp, data);
                File.Copy(tmp, destFull, overwrite: true);
                try { File.Delete(tmp); } catch { }
                _log("[Updater] Synced " + relPath + " (" + data.Length + " B)");
                return true;
            }
            catch (Exception ex)
            {
                _log("[Updater] Failed to download " + relPath + ": " + ex.Message);
                return false;
            }
        }

        private bool WriteTextAtomically(string targetRoot, string relPath, string content)
        {
            try
            {
                string destFull = Path.GetFullPath(Path.Combine(targetRoot, relPath));
                string dir = Path.GetDirectoryName(destFull);
                if (!string.IsNullOrEmpty(dir) && !Directory.Exists(dir))
                    Directory.CreateDirectory(dir);

                string tmp = destFull + ".tmp";
                File.WriteAllText(tmp, content, new UTF8Encoding(false));
                File.Copy(tmp, destFull, overwrite: true);
                try { File.Delete(tmp); } catch { }
                return true;
            }
            catch (Exception ex)
            {
                _log("[Updater] Atomic write failed for " + relPath + ": " + ex.Message);
                return false;
            }
        }

        private static string DownloadString(string url)
        {
            byte[] bytes = DownloadBytes(url);
            return Encoding.UTF8.GetString(bytes);
        }

        private static byte[] DownloadBytes(string url)
        {
            var req = (HttpWebRequest)WebRequest.Create(url);
            req.Method = "GET";
            req.Timeout = RequestTimeoutMs;
            req.ReadWriteTimeout = RequestTimeoutMs;
            req.UserAgent = "ASCIIWallpaperHub/" + AppVersion;
            req.Accept = "application/vnd.github+json, application/json, */*";
            req.Headers["Cache-Control"] = "no-cache";

            using (var resp = (HttpWebResponse)req.GetResponse())
            using (var stream = resp.GetResponseStream())
            using (var ms = new MemoryStream())
            {
                if (stream == null) return new byte[0];
                byte[] buf = new byte[16384];
                int read;
                while ((read = stream.Read(buf, 0, buf.Length)) > 0)
                {
                    ms.Write(buf, 0, read);
                }
                return ms.ToArray();
            }
        }

        private WallpaperCatalog LoadLocalCatalog()
        {
            string[] candidates =
            {
                Path.Combine(_overlayWebDir, "catalog.json"),
                Path.Combine(_bundledWebDir, "catalog.json")
            };

            foreach (string path in candidates)
            {
                try
                {
                    if (File.Exists(path))
                    {
                        string json = File.ReadAllText(path, Encoding.UTF8);
                        var parsed = ParseCatalogJson(json);
                        if (parsed != null && parsed.Wallpapers != null && parsed.Wallpapers.Count > 0)
                            return parsed;
                    }
                }
                catch (Exception ex)
                {
                    _log("[Updater] Failed to read " + path + ": " + ex.Message);
                }
            }

            return BuildBuiltInFallbackCatalog();
        }

        public static WallpaperCatalog ParseCatalogJson(string json)
        {
            if (string.IsNullOrWhiteSpace(json)) return null;
            try
            {
                var ser = new JavaScriptSerializer { MaxJsonLength = 8 * 1024 * 1024 };
                var root = ser.DeserializeObject(json) as IDictionary<string, object>;
                if (root == null) return null;

                var cat = new WallpaperCatalog
                {
                    SchemaVersion = GetInt(root, "schemaVersion", 1),
                    CatalogVersion = GetInt(root, "catalogVersion", 1),
                    Repo = GetString(root, "repo", DefaultRepo),
                    Branch = GetString(root, "branch", DefaultBranch),
                    CoreFiles = GetStringList(root, "coreFiles"),
                    Wallpapers = new List<WallpaperCatalogEntry>()
                };

                object wpObj;
                if (root.TryGetValue("wallpapers", out wpObj))
                {
                    var arr = wpObj as object[];
                    if (arr != null)
                    {
                        foreach (var item in arr)
                        {
                            var d = item as IDictionary<string, object>;
                            if (d == null) continue;
                            string id = GetString(d, "id", "").Trim().ToLowerInvariant();
                            if (!WallpaperSettings.IsValidWallpaperIdSlug(id))
                                continue;

                            var entry = new WallpaperCatalogEntry
                            {
                                Id = id,
                                Kind = GetString(d, "kind", id == "eye" || id == "spider" ? "procedural" : "illustrated"),
                                Entry = GetString(d, "entry", id == "eye" ? "index.html" : (id == "spider" ? "spider.html" : "knight.html")),
                                Scene = GetString(d, "scene", ""),
                                Thumb = GetString(d, "thumb", "assets/thumb-" + id + ".jpg"),
                                DefaultTheme = GetString(d, "defaultTheme", id == "spider" ? "toxic" : "crimson"),
                                Title = GetString(d, "title", id),
                                Subtitle = GetString(d, "subtitle", ""),
                                Version = GetInt(d, "version", 1),
                                Files = GetStringList(d, "files")
                            };

                            if (!IsSafeRelativeWebPath(entry.Entry))
                                continue;

                            cat.Wallpapers.Add(entry);
                        }
                    }
                }

                return cat;
            }
            catch
            {
                return null;
            }
        }

        public static WallpaperCatalog BuildBuiltInFallbackCatalog()
        {
            return new WallpaperCatalog
            {
                SchemaVersion = 1,
                CatalogVersion = 2,
                Repo = DefaultRepo,
                Branch = DefaultBranch,
                CoreFiles = new List<string> { "knight.html", "knight.css", "knight-engine.js", "menu.html", "menu.css", "menu.js" },
                Wallpapers = new List<WallpaperCatalogEntry>
                {
                    new WallpaperCatalogEntry
                    {
                        Id = "eye", Kind = "procedural", Entry = "index.html", Thumb = "assets/thumb-eye.png",
                        DefaultTheme = "crimson", Title = "Алый Глаз", Subtitle = "Слежение · Рептилоид · Ярость", Version = 2,
                        Files = new List<string> { "index.html", "style.css", "eye-engine.js", "assets/thumb-eye.png" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "spider", Kind = "procedural", Entry = "spider.html", Thumb = "assets/thumb-spider.jpg",
                        DefaultTheme = "toxic", Title = "ASCII Паук", Subtitle = "Паутина · IK-лапки · Код", Version = 1,
                        Files = new List<string> { "spider.html", "spider.css", "spider-engine.js", "assets/thumb-spider.jpg" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "knight", Kind = "illustrated", Entry = "knight.html", Scene = "knight", Thumb = "assets/thumb-knight.jpg",
                        DefaultTheme = "crimson", Title = "Рыцарь и Замок", Subtitle = "Кровавая луна · Тёмное фэнтези", Version = 1,
                        Files = new List<string> { "assets/dark-knight.jpg", "assets/thumb-knight.jpg" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "lighthouse", Kind = "illustrated", Entry = "knight.html", Scene = "lighthouse", Thumb = "assets/thumb-lighthouse.jpg",
                        DefaultTheme = "frost", Title = "Штормовой Маяк", Subtitle = "Гроза · Луч маяка · Дождь", Version = 1,
                        Files = new List<string> { "assets/scene-lighthouse.jpg", "assets/thumb-lighthouse.jpg" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "samurai", Kind = "illustrated", Entry = "knight.html", Scene = "samurai", Thumb = "assets/thumb-samurai.jpg",
                        DefaultTheme = "frost", Title = "Неоновый Ронин", Subtitle = "Неоновый дождь · Голограммы · Кибер", Version = 1,
                        Files = new List<string> { "assets/scene-samurai.jpg", "assets/thumb-samurai.jpg" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "astronaut", Kind = "illustrated", Entry = "knight.html", Scene = "astronaut", Thumb = "assets/thumb-astronaut.jpg",
                        DefaultTheme = "violet", Title = "Горизонт Событий", Subtitle = "Чёрная дыра · Аккреция · Звёзды", Version = 1,
                        Files = new List<string> { "assets/scene-astronaut.jpg", "assets/thumb-astronaut.jpg" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "wolf", Kind = "illustrated", Entry = "knight.html", Scene = "wolf", Thumb = "assets/thumb-wolf.jpg",
                        DefaultTheme = "toxic", Title = "Северный Волк", Subtitle = "Сияние · Луна · Снегопад", Version = 1,
                        Files = new List<string> { "assets/scene-wolf.jpg", "assets/thumb-wolf.jpg" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "street", Kind = "illustrated", Entry = "knight.html", Scene = "street", Thumb = "assets/thumb-street.jpg",
                        DefaultTheme = "crimson", Title = "Ночной Токио", Subtitle = "JDM · Дождь · Неоновый переулок", Version = 1,
                        Files = new List<string> { "assets/scene-street.jpg", "assets/thumb-street.jpg" }
                    },
                    new WallpaperCatalogEntry
                    {
                        Id = "campfire", Kind = "illustrated", Entry = "knight.html", Scene = "campfire", Thumb = "assets/thumb-campfire.jpg",
                        DefaultTheme = "amber", Title = "Ночной Костёр", Subtitle = "Лес · Млечный путь · Искры", Version = 1,
                        Files = new List<string> { "assets/scene-campfire.jpg", "assets/thumb-campfire.jpg" }
                    }
                }
            };
        }

        private static bool ProbeWritableDirectory(string dir)
        {
            try
            {
                if (!Directory.Exists(dir)) return false;
                string probe = Path.Combine(dir, ".asciiwp_write_probe.tmp");
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                return true;
            }
            catch
            {
                return false;
            }
        }

        private static void MirrorDirectorySafe(string srcDir, string dstDir)
        {
            try
            {
                Directory.CreateDirectory(dstDir);
                foreach (string file in Directory.GetFiles(srcDir))
                {
                    string name = Path.GetFileName(file);
                    if (string.IsNullOrEmpty(name)) continue;
                    File.Copy(file, Path.Combine(dstDir, name), overwrite: true);
                }
                foreach (string sub in Directory.GetDirectories(srcDir))
                {
                    string name = Path.GetFileName(sub);
                    if (string.IsNullOrEmpty(name)) continue;
                    MirrorDirectorySafe(sub, Path.Combine(dstDir, name));
                }
            }
            catch { }
        }

        private void SetStatus(string state, string message, int newCount, bool preserveRelease)
        {
            lock (_stateLock)
            {
                _status.State = state;
                _status.Message = message;
                _status.NewCount = newCount;
                if (!preserveRelease)
                {
                    _status.AppUpdateAvailable = false;
                    _status.LatestTag = "";
                    _status.ReleaseUrl = "";
                }
            }
            RaiseStatusChanged();
        }

        private void RaiseStatusChanged()
        {
            var cb = StatusChanged;
            if (cb != null) cb();
        }

        private static string GetString(IDictionary<string, object> dict, string key, string fallback)
        {
            object val;
            if (dict.TryGetValue(key, out val) && val != null)
                return val.ToString();
            return fallback;
        }

        private static int GetInt(IDictionary<string, object> dict, string key, int fallback)
        {
            object val;
            if (dict.TryGetValue(key, out val) && val != null)
            {
                int n;
                if (val is int) return (int)val;
                if (int.TryParse(val.ToString(), out n)) return n;
            }
            return fallback;
        }

        private static List<string> GetStringList(IDictionary<string, object> dict, string key)
        {
            var res = new List<string>();
            object val;
            if (dict.TryGetValue(key, out val) && val != null)
            {
                var arr = val as object[];
                if (arr != null)
                {
                    foreach (var o in arr)
                    {
                        if (o != null && !string.IsNullOrWhiteSpace(o.ToString()))
                            res.Add(o.ToString().Trim());
                    }
                }
            }
            return res;
        }

        public void Dispose()
        {
            _disposed = true;
            try
            {
                if (_startupTimer != null)
                {
                    _startupTimer.Dispose();
                    _startupTimer = null;
                }
            }
            catch { }
        }
    }
}
