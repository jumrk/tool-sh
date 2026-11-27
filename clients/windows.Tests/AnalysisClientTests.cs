using System.Net;
using System.Text;
using System.Text.Json;
using SlotIntel.Windows.Api;
using SlotIntel.Windows.Models;
using Xunit;

namespace SlotIntel.Windows.Tests;

public sealed class AnalysisClientTests
{
    [Fact]
    public void DeserializeSessionAnalysis_SupportsAllFiveVietnameseDecisionStatuses()
    {
        foreach (var status in RecommendationStatuses.All)
        {
            var json = @"
{
  ""ok"": true,
  ""session"": {
    ""sessionId"": ""sess-01"",
    ""gameId"": ""PG-Mahjong"",
    ""gameName"": ""Mahjong Ways 2"",
    ""totalSpins"": 45
  },
  ""recommendation"": {
    ""predictionId"": ""pred-45"",
    ""status"": """ + status + @""",
    ""currentBet"": 10000,
    ""suggestedBet"": 5000,
    ""reason"": ""Kiểm soát rủi ro theo biến động thực tế"",
    ""confidence"": 0.72,
    ""dataAdequacy"": ""Trung bình (45 vòng)""
  },
  ""scatterBonus"": {
    ""scatterCount"": 8,
    ""spinsSinceLastScatter"": 14,
    ""scattersPerSpin"": 0.177,
    ""hypothesisVerdict"": ""Không có bằng chứng 'sắp nổ Scatter' (p=0.61)""
  },
  ""rtpVolatility"": {
    ""observedRtp"": 92.4,
    ""theoreticalRtp"": 96.95,
    ""sampleAdequacy"": ""Chưa đủ hội tụ""
  },
  ""risk"": {
    ""warning"": ""Drawdown 18% — giữ kỷ luật dừng lỗ"",
    ""stopLossTriggered"": false
  }
}";

            var parsed = JsonSerializer.Deserialize<SessionAnalysisResponse>(json, AnalysisClient.JsonOptions);
            Assert.NotNull(parsed);
            Assert.True(parsed!.Ok);
            var snapshot = parsed.ToSnapshot();
            Assert.Equal(status, snapshot.Recommendation?.Status);
            Assert.True(RecommendationStatuses.IsKnown(snapshot.Recommendation?.Status));
            Assert.Equal(14, snapshot.ScatterBonus?.SpinsSinceLastScatter);
            Assert.Equal(92.4, snapshot.RtpVolatility?.EffectiveObservedRtpPercent);
        }
    }

    [Fact]
    public void DeserializePresenterPayload_HandlesLiveServerObjectFieldsAndNumericTimestamp()
    {
        const string presenterJson = @"{
  ""ok"": true,
  ""session"": { ""sessionId"": ""srv-1"", ""gameId"": ""PG-Mahjong"", ""gameName"": ""Mahjong Ways 2"", ""totalSpins"": 40 },
  ""recommendation"": {
    ""predictionId"": ""pred-live-40"",
    ""status"": ""GIẢM CƯỢC"",
    ""currentBet"": 10000,
    ""suggestedBet"": 5000,
    ""statisticalBasis"": { ""spinCount"": 40, ""observedRtp"": 0.88 },
    ""statisticalBasisSummary"": ""Mẫu: 40 vòng"",
    ""expectedRisk"": { ""riskLevel"": ""HIGH"", ""riskOfRuin"": 0.35 },
    ""expectedRiskSummary"": ""Mức HIGH • Nguy cơ cháy vốn: 35.0%"",
    ""dataAdequacy"": { ""level"": ""MODERATE"", ""label"": ""Trung bình"" },
    ""confidence"": 0.71,
    ""timestamp"": 1795765000123
  },
  ""scatterBonus"": {
    ""totalScatters"": 5,
    ""spinsSinceLastScatter"": 17,
    ""windowedFrequency"": {
      ""last20"": { ""count"": 2, ""rate"": 0.1 },
      ""last50"": { ""count"": 5, ""rate"": 0.125 },
      ""last100"": { ""count"": 5, ""rate"": 0.125 }
    },
    ""hypothesisTest"": { ""verdict"": ""KHÔNG CÓ BẰNG CHỨNG"", ""pValue"": 0.52 }
  },
  ""rtpVolatility"": {
    ""observedRtp"": 0.88,
    ""observedRtpPct"": 88.0,
    ""theoreticalRtp"": 0.9695,
    ""theoreticalRtpPct"": 96.95,
    ""sampleAdequacy"": { ""level"": ""MODERATE"", ""label"": ""Trung bình"" }
  },
  ""riskManagement"": {
    ""riskLevel"": ""HIGH"",
    ""shouldStopSession"": true,
    ""warnings"": [""Drawdown vượt ngưỡng cảnh báo 25%""]
  }
}";

        var parsed = JsonSerializer.Deserialize<SessionAnalysisResponse>(presenterJson, AnalysisClient.JsonOptions);
        Assert.NotNull(parsed);
        var snapshot = parsed!.ToSnapshot();
        Assert.Equal(RecommendationStatuses.ReduceBet, snapshot.Recommendation?.Status);
        Assert.NotNull(snapshot.Recommendation?.EffectiveTimestampText);
        Assert.Equal(5, snapshot.ScatterBonus?.EffectiveScatterCount);
        Assert.Equal("KHÔNG CÓ BẰNG CHỨNG", snapshot.ScatterBonus?.EffectiveVerdict);
        Assert.Equal(88.0, snapshot.RtpVolatility?.EffectiveObservedRtpPercent);
        Assert.Equal("Trung bình", snapshot.RtpVolatility?.EffectiveSampleAdequacyText);
        Assert.Contains("HIGH", snapshot.Recommendation?.EffectiveExpectedRiskText);
        Assert.True(snapshot.EffectiveRisk?.IsStopTriggered);
        Assert.Equal("Drawdown vượt ngưỡng cảnh báo 25%", snapshot.EffectiveRisk?.EffectiveWarning);
    }

    [Fact]
    public void DeserializeSimpleDecision_SupportsTopLevelAndNestedRecommendationAndNoBuyFeature()
    {
        const string topLevelJson = @"{
  ""ok"": true,
  ""session"": { ""sessionId"": ""mj-1"", ""gameId"": ""PG-MahjongWays2"", ""gameName"": ""Đường Mạt Chược 2"", ""totalSpins"": 18 },
  ""simpleDecision"": {
    ""betAction"": ""GIỮ NGUYÊN"",
    ""recommendedBetAmount"": 2000,
    ""safeBetRange"": { ""min"": 1000, ""max"": 5000 },
    ""buyBonusDecision"": ""GAME KHÔNG CÓ MUA HŨ"",
    ""maxSafeBuyPrice"": 0,
    ""plainReason"": ""Giữ mức cược 2.000đ để tiếp tục theo dõi mẫu.""
  },
  ""recommendation"": {
    ""status"": ""GIỮ NGUYÊN"",
    ""currentBet"": 2000,
    ""suggestedBet"": 2000,
    ""confidence"": 0.62
  }
}";

        var parsedTop = JsonSerializer.Deserialize<SessionAnalysisResponse>(topLevelJson, AnalysisClient.JsonOptions);
        Assert.NotNull(parsedTop);
        var snapTop = parsedTop!.ToSnapshot();
        Assert.Equal("GIỮ NGUYÊN", snapTop.EffectiveSimpleDecision?.BetAction);
        Assert.Equal(2000, snapTop.EffectiveSimpleDecision?.RecommendedBetAmount);
        Assert.Equal(1000, snapTop.EffectiveSimpleDecision?.SafeBetRange?.Min);
        Assert.Equal(5000, snapTop.EffectiveSimpleDecision?.SafeBetRange?.Max);
        Assert.Equal("GAME KHÔNG CÓ MUA HŨ", snapTop.EffectiveSimpleDecision?.BuyBonusDecision);
        Assert.Contains("2.000đ", snapTop.EffectiveSimpleDecision?.PlainReason);

        const string sseRecommendationPayload = @"{
  ""sessionId"": ""gates-1"",
  ""simpleDecision"": {
    ""betAction"": ""GIẢM TIỀN"",
    ""recommendedBetAmount"": 1000,
    ""safeBetRange"": { ""min"": 1000, ""max"": 3000 },
    ""buyBonusDecision"": ""KHÔNG NÊN MUA HŨ"",
    ""maxSafeBuyPrice"": 100000,
    ""plainReason"": ""Drawdown đang tăng, nên giảm cược để giữ vốn.""
  },
  ""recommendation"": {
    ""status"": ""GIẢM CƯỢC"",
    ""confidence"": 0.78
  }
}";

        var sseSnap = AnalysisClient.TryParseSnapshotFromSse(
            new SseEvent("recommendation", sseRecommendationPayload, DateTimeOffset.UtcNow));
        Assert.NotNull(sseSnap);
        Assert.Equal("GIẢM TIỀN", sseSnap!.EffectiveSimpleDecision?.BetAction);
        Assert.Equal(1000, sseSnap.EffectiveSimpleDecision?.RecommendedBetAmount);
        Assert.Equal("KHÔNG NÊN MUA HŨ", sseSnap.EffectiveSimpleDecision?.BuyBonusDecision);
        Assert.Equal(100000, sseSnap.EffectiveSimpleDecision?.MaxSafeBuyPrice);
    }

    [Fact]
    public void TryParseSnapshotFromSse_DecodesSpinUpdateAndRecommendationEvents()
    {
        const string ssePayload = @"{
  ""sessionId"": ""sess-99"",
  ""analysis"": {
    ""session"": { ""sessionId"": ""sess-99"", ""gameName"": ""Super Ace"", ""totalSpins"": 30 },
    ""recommendation"": { ""status"": ""KHÔNG NÊN MUA BONUS"", ""currentBet"": 2000, ""suggestedBet"": 2000, ""confidence"": 0.65 },
    ""scatterBonus"": { ""scatterCount"": 4, ""spinsSinceLastScatter"": 19 }
  }
}";

        var snapshot = AnalysisClient.TryParseSnapshotFromSse(
            new SseEvent("spin_update", ssePayload, DateTimeOffset.UtcNow));

        Assert.NotNull(snapshot);
        Assert.Equal("Super Ace", snapshot!.Session?.GameName);
        Assert.Equal(RecommendationStatuses.DoNotBuyBonus, snapshot.Recommendation?.Status);
        Assert.Equal(19, snapshot.ScatterBonus?.SpinsSinceLastScatter);
    }

    [Fact]
    public async Task SendVisionFrameAsync_PostsExpectedContractToApi()
    {
        string? capturedPath = null;
        string? capturedBody = null;

        var handler = new StubHttpMessageHandler(async (req, ct) =>
        {
            capturedPath = req.RequestUri?.AbsolutePath;
            capturedBody = await req.Content!.ReadAsStringAsync(ct);

            const string responseJson = @"{
  ""ok"": true,
  ""state"": ""RESULT_READY"",
  ""sessionId"": ""sess-win-1"",
  ""game"": { ""gameId"": ""PG-Mahjong"", ""gameName"": ""Mahjong Ways 2"", ""confidence"": 0.94 }
}";

            return new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent(responseJson, Encoding.UTF8, "application/json")
            };
        });

        using var http = new HttpClient(handler);
        using var client = new AnalysisClient("http://127.0.0.1:3456", http);

        var result = await client.SendVisionFrameAsync(new VisionFrameRequest
        {
            SessionId = "sess-win-1",
            Platform = "windows",
            Format = "png",
            Width = 1280,
            Height = 720,
            FrameBase64 = Convert.ToBase64String(new byte[] { 137, 80, 78, 71 }),
            WindowTitle = "Mahjong Ways 2 - Chrome"
        });

        Assert.Equal("/api/vision/frame", capturedPath);
        Assert.Contains("\"platform\":\"windows\"", capturedBody);
        Assert.NotNull(result);
        Assert.True(result!.Ok);
        Assert.Equal("RESULT_READY", result.State);
        Assert.Equal("PG-Mahjong", result.Game?.GameId);
    }

    private sealed class StubHttpMessageHandler : HttpMessageHandler
    {
        private readonly Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _handler;

        public StubHttpMessageHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler) =>
            _handler = handler;

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
            _handler(request, cancellationToken);
    }
}
