using System;
using System.Drawing;
using System.Text;

namespace AsciiEyeWallpaper
{
    internal enum DesktopLayerArchitecture
    {
        Unknown,
        Win11RaisedDesktop,
        LegacyWorkerW
    }

    internal sealed class DesktopEmbedResult
    {
        public bool Success { get; set; }
        public DesktopLayerArchitecture Architecture { get; set; }
        public IntPtr ProgmanHandle { get; set; }
        public IntPtr DefViewHandle { get; set; }
        public IntPtr WorkerWHandle { get; set; }
        public IntPtr ParentHandle { get; set; }
        public Rectangle LocalBounds { get; set; }
        public string Message { get; set; }
    }

    internal sealed class DesktopEmbedder
    {
        public DesktopLayerArchitecture Architecture { get; private set; }
        public IntPtr ProgmanHandle { get; private set; }
        public IntPtr DefViewHandle { get; private set; }
        public IntPtr WorkerWHandle { get; private set; }
        public IntPtr ParentHandle { get; private set; }

        public DesktopEmbedResult Attach(IntPtr wallpaperHwnd, Rectangle targetScreenBounds, byte initialAlpha = 255)
        {
            var result = new DesktopEmbedResult();
            IntPtr progman = NativeMethods.FindWindow("Progman", null);
            if (progman == IntPtr.Zero)
            {
                result.Success = false;
                result.Message = "Progman window not found (Explorer still starting).";
                return result;
            }

            ProgmanHandle = progman;
            result.ProgmanHandle = progman;

            // Trigger Windows to create/expose the desktop WorkerW layer.
            UIntPtr msgResult;
            NativeMethods.SendMessageTimeout(
                progman,
                NativeMethods.WM_SPAWN_WORKER,
                new UIntPtr(0x0000000D),
                new IntPtr(0x00000001),
                NativeMethods.SMTO_NORMAL,
                1000,
                out msgResult);

            long progmanEx = NativeMethods.GetWindowLongPtr(progman, NativeMethods.GWL_EXSTYLE);
            IntPtr defViewDirect = NativeMethods.FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);
            IntPtr workerWChild = NativeMethods.FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);

            bool isRaisedDesktop =
                defViewDirect != IntPtr.Zero &&
                ((progmanEx & NativeMethods.WS_EX_NOREDIRECTIONBITMAP) != 0 || workerWChild != IntPtr.Zero);

            if (isRaisedDesktop)
            {
                // Windows 11 24H2 / 25H2 / 26H2 raised desktop architecture:
                // Progman (WS_EX_NOREDIRECTIONBITMAP)
                //   ├── SHELLDLL_DefView (WS_EX_LAYERED - icons)
                //   ├── [Our Wallpaper Window] (WS_CHILD + WS_EX_LAYERED alpha=255, inserted right after SHELLDLL_DefView)
                //   └── WorkerW (static desktop wallpaper)
                Architecture = DesktopLayerArchitecture.Win11RaisedDesktop;
                DefViewHandle = defViewDirect;
                WorkerWHandle = workerWChild;
                ParentHandle = progman;

                // Ensure style is clean borderless child with WS_EX_LAYERED (required under WS_EX_NOREDIRECTIONBITMAP Progman).
                long style = NativeMethods.GetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_STYLE);
                style &= ~(long)(NativeMethods.WS_POPUP | NativeMethods.WS_CAPTION | NativeMethods.WS_THICKFRAME |
                                 NativeMethods.WS_BORDER | NativeMethods.WS_SYSMENU | NativeMethods.WS_MINIMIZEBOX | NativeMethods.WS_MAXIMIZEBOX);
                style |= (long)(NativeMethods.WS_CHILD | NativeMethods.WS_CLIPSIBLINGS | NativeMethods.WS_CLIPCHILDREN);
                NativeMethods.SetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_STYLE, style);

                long exStyle = NativeMethods.GetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_EXSTYLE);
                exStyle &= ~(long)NativeMethods.WS_EX_APPWINDOW;
                exStyle |= (long)(NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_NOACTIVATE);
                NativeMethods.SetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_EXSTYLE, exStyle);

                NativeMethods.SetLayeredWindowAttributes(wallpaperHwnd, 0, initialAlpha, NativeMethods.LWA_ALPHA);
                NativeMethods.SetParent(wallpaperHwnd, progman);

                Rectangle localBounds = ComputeLocalBounds(progman, targetScreenBounds);

                // Place immediately BELOW SHELLDLL_DefView (so desktop icons stay on top) and ABOVE child WorkerW.
                NativeMethods.SetWindowPos(
                    wallpaperHwnd,
                    defViewDirect,
                    localBounds.X,
                    localBounds.Y,
                    localBounds.Width,
                    localBounds.Height,
                    NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW | NativeMethods.SWP_FRAMECHANGED);

                result.Success = true;
                result.Architecture = Architecture;
                result.DefViewHandle = defViewDirect;
                result.WorkerWHandle = workerWChild;
                result.ParentHandle = progman;
                result.LocalBounds = localBounds;
                result.Message = string.Format(
                    "Attached via Win11 24H2+ Raised Desktop (Progman=0x{0:X}, DefView=0x{1:X}, WorkerWChild=0x{2:X}, Local={3})",
                    progman.ToInt64(), defViewDirect.ToInt64(), workerWChild.ToInt64(), localBounds);
                return result;
            }

            // Legacy Windows 10 / Windows 11 <= 23H2 path:
            // Send classic 0x052C(0, 0) as well in case 0xD/1 did not split WorkerW on older builds.
            NativeMethods.SendMessageTimeout(
                progman,
                NativeMethods.WM_SPAWN_WORKER,
                UIntPtr.Zero,
                IntPtr.Zero,
                NativeMethods.SMTO_NORMAL,
                1000,
                out msgResult);

            IntPtr foundWorkerW = IntPtr.Zero;
            IntPtr foundDefView = IntPtr.Zero;

            NativeMethods.EnumWindows((topHandle, lParam) =>
            {
                IntPtr defView = NativeMethods.FindWindowEx(topHandle, IntPtr.Zero, "SHELLDLL_DefView", null);
                if (defView != IntPtr.Zero)
                {
                    foundDefView = defView;
                    foundWorkerW = NativeMethods.FindWindowEx(IntPtr.Zero, topHandle, "WorkerW", null);
                    return false;
                }
                return true;
            }, IntPtr.Zero);

            if (foundDefView == IntPtr.Zero)
            {
                result.Success = false;
                result.Message = "SHELLDLL_DefView not ready yet (early logon boot).";
                return result;
            }

            if (foundWorkerW == IntPtr.Zero)
            {
                // On Windows 11 24H2+ early logon, Progman may host SHELLDLL_DefView for a brief moment
                // before Explorer finishes enabling WS_EX_NOREDIRECTIONBITMAP / creating the child WorkerW.
                // Never blindly attach onto Progman without WS_EX_LAYERED & Z-order below SHELLDLL_DefView!
                result.Success = false;
                result.Message = "Desktop WorkerW / Raised Desktop layer not finalized yet (retrying).";
                return result;
            }

            Architecture = DesktopLayerArchitecture.LegacyWorkerW;
            DefViewHandle = foundDefView;
            WorkerWHandle = foundWorkerW;
            ParentHandle = foundWorkerW;

            long legacyStyle = NativeMethods.GetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_STYLE);
            legacyStyle &= ~(long)(NativeMethods.WS_POPUP | NativeMethods.WS_CAPTION | NativeMethods.WS_THICKFRAME |
                                   NativeMethods.WS_BORDER | NativeMethods.WS_SYSMENU | NativeMethods.WS_MINIMIZEBOX | NativeMethods.WS_MAXIMIZEBOX);
            legacyStyle |= (long)(NativeMethods.WS_CHILD | NativeMethods.WS_CLIPSIBLINGS | NativeMethods.WS_CLIPCHILDREN);
            NativeMethods.SetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_STYLE, legacyStyle);

            long legacyEx = NativeMethods.GetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_EXSTYLE);
            legacyEx &= ~(long)NativeMethods.WS_EX_APPWINDOW;
            legacyEx |= (long)(NativeMethods.WS_EX_LAYERED | NativeMethods.WS_EX_TOOLWINDOW | NativeMethods.WS_EX_NOACTIVATE);
            NativeMethods.SetWindowLongPtr(wallpaperHwnd, NativeMethods.GWL_EXSTYLE, legacyEx);

            NativeMethods.SetLayeredWindowAttributes(wallpaperHwnd, 0, initialAlpha, NativeMethods.LWA_ALPHA);
            NativeMethods.SetParent(wallpaperHwnd, foundWorkerW);

            Rectangle legacyBounds = ComputeLocalBounds(foundWorkerW, targetScreenBounds);
            NativeMethods.SetWindowPos(
                wallpaperHwnd,
                IntPtr.Zero,
                legacyBounds.X,
                legacyBounds.Y,
                legacyBounds.Width,
                legacyBounds.Height,
                NativeMethods.SWP_NOZORDER | NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW | NativeMethods.SWP_FRAMECHANGED);

            result.Success = true;
            result.Architecture = Architecture;
            result.DefViewHandle = foundDefView;
            result.WorkerWHandle = foundWorkerW;
            result.ParentHandle = foundWorkerW;
            result.LocalBounds = legacyBounds;
            result.Message = string.Format(
                "Attached via Legacy WorkerW (Progman=0x{0:X}, DefView=0x{1:X}, WorkerW=0x{2:X}, Local={3})",
                progman.ToInt64(), foundDefView.ToInt64(), foundWorkerW.ToInt64(), legacyBounds);
            return result;
        }

        public void SetWindowAlpha(IntPtr wallpaperHwnd, byte alpha)
        {
            if (wallpaperHwnd == IntPtr.Zero || !NativeMethods.IsWindow(wallpaperHwnd))
                return;

            NativeMethods.SetLayeredWindowAttributes(wallpaperHwnd, 0, alpha, NativeMethods.LWA_ALPHA);
        }

        public bool IsAttachmentHealthy(IntPtr wallpaperHwnd)
        {
            if (wallpaperHwnd == IntPtr.Zero || !NativeMethods.IsWindow(wallpaperHwnd))
                return false;
            if (ParentHandle == IntPtr.Zero || !NativeMethods.IsWindow(ParentHandle))
                return false;
            if (NativeMethods.GetParent(wallpaperHwnd) != ParentHandle)
                return false;
            if (Architecture == DesktopLayerArchitecture.Win11RaisedDesktop &&
                (DefViewHandle == IntPtr.Zero || !NativeMethods.IsWindow(DefViewHandle)))
                return false;
            return true;
        }

        public void UpdateBounds(IntPtr wallpaperHwnd, Rectangle targetScreenBounds)
        {
            if (ParentHandle == IntPtr.Zero || !NativeMethods.IsWindow(ParentHandle))
                return;

            Rectangle localBounds = ComputeLocalBounds(ParentHandle, targetScreenBounds);
            if (Architecture == DesktopLayerArchitecture.Win11RaisedDesktop &&
                DefViewHandle != IntPtr.Zero && NativeMethods.IsWindow(DefViewHandle))
            {
                NativeMethods.SetWindowPos(
                    wallpaperHwnd,
                    DefViewHandle,
                    localBounds.X,
                    localBounds.Y,
                    localBounds.Width,
                    localBounds.Height,
                    NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW);
            }
            else
            {
                NativeMethods.SetWindowPos(
                    wallpaperHwnd,
                    IntPtr.Zero,
                    localBounds.X,
                    localBounds.Y,
                    localBounds.Width,
                    localBounds.Height,
                    NativeMethods.SWP_NOZORDER | NativeMethods.SWP_NOACTIVATE | NativeMethods.SWP_SHOWWINDOW);
            }
        }

        public void DetachAndRefreshDesktop(IntPtr wallpaperHwnd)
        {
            try
            {
                if (wallpaperHwnd != IntPtr.Zero && NativeMethods.IsWindow(wallpaperHwnd))
                {
                    NativeMethods.SetWindowPos(
                        wallpaperHwnd,
                        IntPtr.Zero,
                        0, 0, 0, 0,
                        NativeMethods.SWP_HIDEWINDOW | NativeMethods.SWP_NOMOVE | NativeMethods.SWP_NOSIZE |
                        NativeMethods.SWP_NOZORDER | NativeMethods.SWP_NOACTIVATE);
                    NativeMethods.SetParent(wallpaperHwnd, IntPtr.Zero);
                }
            }
            catch
            {
                // Best-effort detach.
            }

            RefreshDesktopWallpaper();
        }

        public static void RefreshDesktopWallpaper()
        {
            try
            {
                // Read current wallpaper path first so we never wipe or alter the user's wallpaper.
                var pathBuf = new StringBuilder(512);
                if (NativeMethods.SystemParametersInfo(NativeMethods.SPI_GETDESKWALLPAPER, (uint)pathBuf.Capacity, pathBuf, 0))
                {
                    string currentWallpaper = pathBuf.ToString().TrimEnd('\0');
                    if (!string.IsNullOrEmpty(currentWallpaper))
                    {
                        NativeMethods.SystemParametersInfo(
                            NativeMethods.SPI_SETDESKWALLPAPER,
                            0,
                            currentWallpaper,
                            NativeMethods.SPIF_SENDCHANGE);
                    }
                }

                IntPtr progman = NativeMethods.FindWindow("Progman", null);
                if (progman != IntPtr.Zero)
                {
                    NativeMethods.RedrawWindow(
                        progman,
                        IntPtr.Zero,
                        IntPtr.Zero,
                        NativeMethods.RDW_INVALIDATE | NativeMethods.RDW_ERASE |
                        NativeMethods.RDW_ALLCHILDREN | NativeMethods.RDW_UPDATENOW);
                }
            }
            catch
            {
                // Best-effort refresh.
            }
        }

        private static Rectangle ComputeLocalBounds(IntPtr parentHwnd, Rectangle screenBounds)
        {
            NativeMethods.RECT parentRect;
            if (NativeMethods.GetWindowRect(parentHwnd, out parentRect) && parentRect.Width > 0 && parentRect.Height > 0)
            {
                return new Rectangle(
                    screenBounds.X - parentRect.Left,
                    screenBounds.Y - parentRect.Top,
                    screenBounds.Width,
                    screenBounds.Height);
            }

            int vx = NativeMethods.GetSystemMetrics(NativeMethods.SM_XVIRTUALSCREEN);
            int vy = NativeMethods.GetSystemMetrics(NativeMethods.SM_YVIRTUALSCREEN);
            return new Rectangle(
                screenBounds.X - vx,
                screenBounds.Y - vy,
                screenBounds.Width,
                screenBounds.Height);
        }
    }
}
