using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using SlotIntel.Windows.Api;
using SlotIntel.Windows.Models;

namespace SlotIntel.Windows.Capture;

/// <summary>
/// Strictly read-only Win32 window enumeration and frame capture service.
/// Uses EnumWindows, PrintWindow, and BitBlt; never injects mouse or keyboard input.
/// </summary>
public sealed class WindowCaptureService
{
    private const uint PwRenderFullContent = 0x00000002;
    private const int Srccopy = 0x00CC0020;

    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    private static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool GetWindowRect(IntPtr hWnd, out Rect lpRect);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    private static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("user32.dll")]
    private static extern IntPtr GetWindowDC(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern int ReleaseDC(IntPtr hWnd, IntPtr hDC);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateCompatibleDC(IntPtr hdc);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteDC(IntPtr hdc);

    [DllImport("gdi32.dll")]
    private static extern IntPtr CreateCompatibleBitmap(IntPtr hdc, int nWidth, int nHeight);

    [DllImport("gdi32.dll")]
    private static extern IntPtr SelectObject(IntPtr hdc, IntPtr hgdiobj);

    [DllImport("gdi32.dll")]
    private static extern bool DeleteObject(IntPtr hObject);

    [DllImport("gdi32.dll")]
    private static extern bool BitBlt(
        IntPtr hdcDest,
        int nXDest,
        int nYDest,
        int nWidth,
        int nHeight,
        IntPtr hdcSrc,
        int nXSrc,
        int nYSrc,
        int dwRop);

    [StructLayout(LayoutKind.Sequential)]
    private struct Rect
    {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    public IReadOnlyList<WindowInfo> EnumerateCandidateWindows(string? titleFilter = null)
    {
        var collected = new List<WindowInfo>();

        EnumWindows((hWnd, _) =>
        {
            var visible = IsWindowVisible(hWnd);
            var minimized = IsIconic(hWnd);
            var len = GetWindowTextLength(hWnd);
            if (len <= 0)
            {
                return true;
            }

            var sb = new StringBuilder(len + 1);
            GetWindowText(hWnd, sb, sb.Capacity);
            if (!GetWindowRect(hWnd, out var rect))
            {
                return true;
            }

            GetWindowThreadProcessId(hWnd, out var pid);
            var width = Math.Max(0, rect.Right - rect.Left);
            var height = Math.Max(0, rect.Bottom - rect.Top);

            collected.Add(new WindowInfo(
                hWnd,
                sb.ToString(),
                width,
                height,
                visible,
                minimized,
                pid));

            return true;
        }, IntPtr.Zero);

        return WindowFilter.FilterAndRank(collected, titleFilter);
    }

    public string GetWindowTitle(IntPtr hWnd)
    {
        var len = GetWindowTextLength(hWnd);
        if (len <= 0)
        {
            return string.Empty;
        }

        var sb = new StringBuilder(len + 1);
        GetWindowText(hWnd, sb, sb.Capacity);
        return sb.ToString();
    }

    public CapturedFrame? CaptureWindowPng(IntPtr hWnd)
    {
        if (hWnd == IntPtr.Zero || !IsWindowVisible(hWnd) || IsIconic(hWnd))
        {
            return null;
        }

        if (!GetWindowRect(hWnd, out var rect))
        {
            return null;
        }

        var width = rect.Right - rect.Left;
        var height = rect.Bottom - rect.Top;
        if (width <= 0 || height <= 0)
        {
            return null;
        }

        using var bitmap = CaptureWindowBitmap(hWnd, width, height);
        if (bitmap is null)
        {
            return null;
        }

        using var ms = new MemoryStream();
        bitmap.Save(ms, ImageFormat.Png);
        var title = GetWindowTitle(hWnd);
        return new CapturedFrame(ms.ToArray(), width, height, title, DateTimeOffset.UtcNow);
    }

    private static Bitmap? CaptureWindowBitmap(IntPtr hWnd, int width, int height)
    {
        var windowDc = GetWindowDC(hWnd);
        if (windowDc == IntPtr.Zero)
        {
            return null;
        }

        var memDc = IntPtr.Zero;
        var hBitmap = IntPtr.Zero;
        var oldObj = IntPtr.Zero;

        try
        {
            memDc = CreateCompatibleDC(windowDc);
            hBitmap = CreateCompatibleBitmap(windowDc, width, height);
            if (memDc == IntPtr.Zero || hBitmap == IntPtr.Zero)
            {
                return null;
            }

            oldObj = SelectObject(memDc, hBitmap);
            var ok = PrintWindow(hWnd, memDc, PwRenderFullContent);
            if (!ok)
            {
                ok = BitBlt(memDc, 0, 0, width, height, windowDc, 0, 0, Srccopy);
            }

            if (!ok)
            {
                return null;
            }

            return Image.FromHbitmap(hBitmap);
        }
        finally
        {
            if (oldObj != IntPtr.Zero && memDc != IntPtr.Zero)
            {
                SelectObject(memDc, oldObj);
            }

            if (hBitmap != IntPtr.Zero)
            {
                DeleteObject(hBitmap);
            }

            if (memDc != IntPtr.Zero)
            {
                DeleteDC(memDc);
            }

            ReleaseDC(hWnd, windowDc);
        }
    }

    public async Task RunCaptureLoopAsync(
        IntPtr targetHandle,
        AnalysisClient apiClient,
        FrameThrottler throttler,
        Func<string?> sessionIdProvider,
        Action<VisionFrameResponse>? onFrameProcessed,
        Action<string>? onError,
        CancellationToken cancellationToken)
    {
        while (!cancellationToken.IsCancellationRequested)
        {
            try
            {
                var frame = CaptureWindowPng(targetHandle);
                if (frame is not null)
                {
                    var hash = FrameThrottler.ComputeSampleHash(frame.PngBytes);
                    if (throttler.TryAcquireSlot(hash))
                    {
                        var request = new VisionFrameRequest
                        {
                            SessionId = sessionIdProvider(),
                            Platform = "windows",
                            Format = "png",
                            Width = frame.Width,
                            Height = frame.Height,
                            FrameBase64 = Convert.ToBase64String(frame.PngBytes),
                            WindowTitle = frame.WindowTitle,
                            Timestamp = frame.CapturedAt.ToString("O")
                        };

                        var response = await apiClient.SendVisionFrameAsync(request, cancellationToken).ConfigureAwait(false);
                        if (response is not null)
                        {
                            onFrameProcessed?.Invoke(response);
                        }
                    }
                }
            }
            catch (OperationCanceledException) when (cancellationToken.IsCancellationRequested)
            {
                break;
            }
            catch (Exception ex)
            {
                onError?.Invoke(ex.Message);
            }

            var delayMs = Math.Clamp((int)(1000.0 / Math.Max(throttler.TargetFps, 0.2) / 2.0), 60, 500);
            try
            {
                await Task.Delay(delayMs, cancellationToken).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                break;
            }
        }
    }
}
