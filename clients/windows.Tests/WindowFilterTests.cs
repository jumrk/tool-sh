using SlotIntel.Windows.Capture;
using Xunit;

namespace SlotIntel.Windows.Tests;

public sealed class WindowFilterTests
{
    [Fact]
    public void FilterAndRank_ExcludesSystemHiddenMinimizedAndSelfWindows()
    {
        var candidates = new[]
        {
            new WindowInfo(new IntPtr(1), "Program Manager", 1920, 1080, true, false, 100),
            new WindowInfo(new IntPtr(2), "SlotIntel Overlay", 404, 348, true, false, 101),
            new WindowInfo(new IntPtr(3), "SlotIntel Windows Observer (Read-Only)", 640, 470, true, false, 101),
            new WindowInfo(new IntPtr(9), "Slot Intel — Baccarat AI - Google Chrome", 1440, 900, true, false, 106),
            new WindowInfo(new IntPtr(4), "Hidden Chrome", 1280, 720, false, false, 102),
            new WindowInfo(new IntPtr(5), "Minimized Chrome", 1280, 720, true, true, 103),
            new WindowInfo(new IntPtr(6), "Tiny Widget", 100, 100, true, false, 104),
            new WindowInfo(new IntPtr(7), "Notepad", 800, 600, true, false, 105),
            new WindowInfo(new IntPtr(8), "Baccarat C07 Sexy - Google Chrome", 1280, 720, true, false, 106)
        };

        var result = WindowFilter.FilterAndRank(candidates);

        Assert.Equal(2, result.Count);
        Assert.Equal("Baccarat C07 Sexy - Google Chrome", result[0].Title);
        Assert.Equal("Notepad", result[1].Title);
    }

    [Fact]
    public void FilterAndRank_PrioritizesBaccaratProviderTitlesAboveGenericBrowsers()
    {
        var candidates = new[]
        {
            new WindowInfo(new IntPtr(1), "New Tab - Google Chrome", 1280, 720, true, false, 200),
            new WindowInfo(new IntPtr(2), "Baccarat C07 Evolution Live Casino SHBET - Chrome", 1280, 720, true, false, 201),
            new WindowInfo(new IntPtr(3), "WM DG SA Baccarat - Edge", 1280, 720, true, false, 202),
            new WindowInfo(new IntPtr(4), "sssh96 Live Baccarat - Chrome", 1280, 720, true, false, 203),
            new WindowInfo(new IntPtr(5), "Baccarat Intel Dashboard - Microsoft Edge", 1280, 720, true, false, 204)
        };

        var result = WindowFilter.FilterAndRank(candidates);

        Assert.Equal(4, result.Count);
        Assert.Equal(new IntPtr(2), result[0].Handle);
        Assert.Equal("New Tab - Google Chrome", result[^1].Title);
    }

    [Fact]
    public void FilterAndRank_AppliesCaseInsensitiveTitleFilter()
    {
        var candidates = new[]
        {
            new WindowInfo(new IntPtr(1), "Speed Baccarat C07 - Edge", 1280, 720, true, false, 200),
            new WindowInfo(new IntPtr(2), "Visual Studio Code", 1400, 900, true, false, 201)
        };

        var result = WindowFilter.FilterAndRank(candidates, "c07");

        var only = Assert.Single(result);
        Assert.Equal(new IntPtr(1), only.Handle);
    }
}
