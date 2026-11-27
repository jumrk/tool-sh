using SlotIntel.Windows.Capture;
using Xunit;

namespace SlotIntel.Windows.Tests;

public sealed class FrameThrottlerTests
{
    [Fact]
    public void TryAcquireSlot_EnforcesTargetFpsAndClampsBounds()
    {
        var now = new DateTimeOffset(2026, 11, 27, 10, 0, 0, TimeSpan.Zero);
        var throttler = new FrameThrottler(2.0, () => now); // 500ms interval

        Assert.Equal(2.0, throttler.TargetFps);
        Assert.True(throttler.TryAcquireSlot(contentHash: 100));

        now = now.AddMilliseconds(250);
        Assert.False(throttler.TryAcquireSlot(contentHash: 200));

        now = now.AddMilliseconds(260); // 510ms total
        Assert.True(throttler.TryAcquireSlot(contentHash: 200));

        throttler.SetTargetFps(100.0);
        Assert.Equal(10.0, throttler.TargetFps);

        throttler.SetTargetFps(0.01);
        Assert.Equal(0.2, throttler.TargetFps);
    }

    [Fact]
    public void TryAcquireSlot_SkipsIdenticalHashUntilHeartbeatElapsed()
    {
        var now = new DateTimeOffset(2026, 11, 27, 10, 0, 0, TimeSpan.Zero);
        var throttler = new FrameThrottler(5.0, () => now); // 200ms interval

        Assert.True(throttler.TryAcquireSlot(contentHash: 42, maxDuplicateSkip: TimeSpan.FromSeconds(2)));

        now = now.AddMilliseconds(500);
        Assert.False(throttler.TryAcquireSlot(contentHash: 42, maxDuplicateSkip: TimeSpan.FromSeconds(2)));

        now = now.AddMilliseconds(1600); // 2.1s since last emit
        Assert.True(throttler.TryAcquireSlot(contentHash: 42, maxDuplicateSkip: TimeSpan.FromSeconds(2)));
    }
}
