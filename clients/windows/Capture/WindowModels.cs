namespace SlotIntel.Windows.Capture;

public sealed record WindowInfo(
    IntPtr Handle,
    string Title,
    int Width,
    int Height,
    bool IsVisible,
    bool IsMinimized,
    uint ProcessId)
{
    public override string ToString() => $"{Title} ({Width}x{Height}, PID {ProcessId})";
}

public sealed record CapturedFrame(
    byte[] PngBytes,
    int Width,
    int Height,
    string WindowTitle,
    DateTimeOffset CapturedAt);

/// <summary>
/// Pure window-filtering rules for locating candidate browser or desktop game windows
/// while ignoring system shell chrome and SlotIntel's own floating overlay.
/// </summary>
public static class WindowFilter
{
    private static readonly string[] ExcludedExactTitles =
    {
        "Program Manager",
        "Default IME",
        "MSCTFIME UI",
        "Windows Input Experience",
        "Microsoft Text Input Application",
        "SlotIntel Overlay"
    };

    private static readonly string[] GamePriorityKeywords =
    {
        "navigation",
        "đường mạt chược",
        "duong mat chuoc",
        "mahjong",
        "gates",
        "super ace",
        "shbet",
        "pg",
        "jili",
        "pp",
        "pragmatic",
        "casino",
        "nổ hũ",
        "no hu",
        "slot"
    };

    private static readonly string[] BrowserKeywords =
    {
        "chrome",
        "edge",
        "firefox",
        "cốc cốc",
        "coc coc",
        "brave",
        "opera"
    };

    private static readonly string[] SelfExclusionSubstrings =
    {
        "slotintel",
        "slot intel"
    };

    public static bool IsCandidateWindow(WindowInfo window, string? titleFilter = null, int minWidth = 240, int minHeight = 160)
    {
        if (!window.IsVisible || window.IsMinimized)
        {
            return false;
        }

        if (string.IsNullOrWhiteSpace(window.Title))
        {
            return false;
        }

        if (window.Width < minWidth || window.Height < minHeight)
        {
            return false;
        }

        var trimmed = window.Title.Trim();
        if (ExcludedExactTitles.Any(t => string.Equals(t, trimmed, StringComparison.OrdinalIgnoreCase)))
        {
            return false;
        }

        if (SelfExclusionSubstrings.Any(s => trimmed.Contains(s, StringComparison.OrdinalIgnoreCase)))
        {
            return false;
        }

        if (!string.IsNullOrWhiteSpace(titleFilter))
        {
            return trimmed.Contains(titleFilter.Trim(), StringComparison.OrdinalIgnoreCase);
        }

        return true;
    }

    public static int ScoreRelevance(WindowInfo window)
    {
        var score = 0;
        var title = window.Title ?? string.Empty;
        foreach (var keyword in GamePriorityKeywords)
        {
            if (title.Contains(keyword, StringComparison.OrdinalIgnoreCase))
            {
                score += 20;
            }
        }

        foreach (var keyword in BrowserKeywords)
        {
            if (title.Contains(keyword, StringComparison.OrdinalIgnoreCase))
            {
                score += 10;
            }
        }

        if (window.Width >= 800 && window.Height >= 600)
        {
            score += 5;
        }

        return score;
    }

    public static IReadOnlyList<WindowInfo> FilterAndRank(IEnumerable<WindowInfo> windows, string? titleFilter = null) =>
        windows
            .Where(w => IsCandidateWindow(w, titleFilter))
            .OrderByDescending(ScoreRelevance)
            .ThenByDescending(w => (long)w.Width * w.Height)
            .ToList();
}

/// <summary>
/// Deterministic frame-rate limiter for observation capture loops.
/// Clamps target FPS to [0.2, 10.0] to avoid excessive CPU or API load.
/// </summary>
public sealed class FrameThrottler
{
    private readonly Func<DateTimeOffset> _clock;
    private TimeSpan _minInterval;
    private DateTimeOffset _lastEmit = DateTimeOffset.MinValue;
    private int _lastHash;
    private bool _hasLastHash;

    public double TargetFps { get; private set; }

    public FrameThrottler(double targetFps = 2.0, Func<DateTimeOffset>? clock = null)
    {
        _clock = clock ?? (() => DateTimeOffset.UtcNow);
        SetTargetFps(targetFps);
    }

    public void SetTargetFps(double fps)
    {
        var clamped = Math.Clamp(fps, 0.2, 10.0);
        TargetFps = clamped;
        _minInterval = TimeSpan.FromSeconds(1.0 / clamped);
    }

    public bool TryAcquireSlot(int? contentHash = null, TimeSpan? maxDuplicateSkip = null)
    {
        var now = _clock();
        var elapsed = now - _lastEmit;
        if (_lastEmit != DateTimeOffset.MinValue && elapsed < _minInterval)
        {
            return false;
        }

        if (contentHash.HasValue && _hasLastHash && contentHash.Value == _lastHash)
        {
            var heartbeat = maxDuplicateSkip ?? TimeSpan.FromSeconds(3);
            if (_lastEmit != DateTimeOffset.MinValue && elapsed < heartbeat)
            {
                return false;
            }
        }

        _lastEmit = now;
        if (contentHash.HasValue)
        {
            _lastHash = contentHash.Value;
            _hasLastHash = true;
        }

        return true;
    }

    public void Reset()
    {
        _lastEmit = DateTimeOffset.MinValue;
        _hasLastHash = false;
        _lastHash = 0;
    }

    public static int ComputeSampleHash(ReadOnlySpan<byte> bytes)
    {
        if (bytes.IsEmpty)
        {
            return 0;
        }

        unchecked
        {
            var hash = 17;
            var step = Math.Max(1, bytes.Length / 128);
            for (var i = 0; i < bytes.Length; i += step)
            {
                hash = (hash * 31) ^ bytes[i];
            }

            hash = (hash * 31) ^ bytes.Length;
            return hash;
        }
    }
}
