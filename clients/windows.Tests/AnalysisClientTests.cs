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
    public void DeserializeSessionAnalysis_SupportsAllFourBaccaratRecommendationStatuses()
    {
        foreach (var status in RecommendationStatuses.All)
        {
            var json = @"
{
  ""ok"": true,
  ""session"": {
    ""sessionId"": ""bac-01"",
    ""tableId"": ""baccarat-c07"",
    ""tableName"": ""Baccarat C07"",
    ""shoeId"": ""shoe-27401"",
    ""totalHands"": 43
  },
  ""simpleDecision"": {
    ""betSide"": ""B"",
    ""betAction"": ""ĐẶT NHÀ CÁI (B)"",
    ""recommendedBetAmount"": 2000,
    ""safeBetRange"": { ""min"": 1000, ""max"": 8000 },
    ""evSummary"": ""EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)"",
    ""plainReason"": ""Ưu tiên Nhà Cái (1.06% House Edge). Không gấp thếp.""
  },
  ""recommendation"": {
    ""predictionId"": ""pred-43"",
    ""status"": """ + status + @""",
    ""currentBet"": 2000,
    ""suggestedBet"": 2000,
    ""reason"": ""Quản trị vốn Baccarat"",
    ""confidence"": 0.72,
    ""dataAdequacy"": ""Ổn định (43 ván)""
  },
  ""roadmap"": {
    ""bankerCount"": 21,
    ""playerCount"": 17,
    ""tieCount"": 5,
    ""totalHands"": 43,
    ""currentStreakSide"": ""B"",
    ""currentStreakLength"": 2
  },
  ""nextHandForecast"": {
    ""bankerProbPct"": 45.86,
    ""playerProbPct"": 44.62,
    ""tieProbPct"": 9.52,
    ""cardCountingActive"": false,
    ""calibrationBrierScore"": 0.219
  },
  ""risk"": {
    ""warning"": ""Drawdown 8% — giữ cược đều tay"",
    ""stopLossTriggered"": false
  }
}";

            var parsed = JsonSerializer.Deserialize<SessionAnalysisResponse>(json, AnalysisClient.JsonOptions);
            Assert.NotNull(parsed);
            Assert.True(parsed!.Ok);
            var snapshot = parsed.ToSnapshot();
            Assert.Equal(status, snapshot.Recommendation?.Status);
            Assert.True(RecommendationStatuses.IsKnown(snapshot.Recommendation?.Status));
            Assert.Equal(21, snapshot.Roadmap?.BankerCount);
            Assert.Equal(45.86, snapshot.NextHandForecast?.BankerProbPct);
            Assert.Equal("B", snapshot.EffectiveSimpleDecision?.BetSide);
        }
    }

    [Fact]
    public void DeserializePresenterPayload_HandlesLiveServerBaccaratObjectsAndNumericTimestamp()
    {
        const string presenterJson = @"{
  ""ok"": true,
  ""session"": { ""sessionId"": ""srv-bac-1"", ""tableId"": ""baccarat-c07"", ""tableName"": ""Baccarat C07"", ""totalHands"": 44 },
  ""simpleDecision"": {
    ""betSide"": ""P"",
    ""betAction"": ""ĐẶT NHÀ CON (P)"",
    ""recommendedBetAmount"": 1000,
    ""safeBetRange"": { ""min"": 1000, ""max"": 4000 },
    ""evSummary"": ""EV: B -1.46% | P -1.24% | Tránh Hòa (-14.36%)"",
    ""plainReason"": ""Bàn không hoa hồng Super 6: chọn Nhà Con.""
  },
  ""recommendation"": {
    ""predictionId"": ""pred-live-44"",
    ""status"": ""ĐẶT NHÀ CON (PLAYER)"",
    ""currentBet"": 2000,
    ""suggestedBet"": 1000,
    ""statisticalBasis"": { ""handCount"": 44 },
    ""statisticalBasisSummary"": ""Mẫu: 44 ván"",
    ""expectedRisk"": { ""riskLevel"": ""MEDIUM"" },
    ""expectedRiskSummary"": ""Mức MEDIUM • Giới hạn ≤2% vốn"",
    ""dataAdequacy"": { ""level"": ""MODERATE"", ""label"": ""Ổn định"" },
    ""confidence"": 0.71,
    ""timestamp"": 1795765000123
  },
  ""roadmap"": {
    ""bankerCount"": 21,
    ""playerCount"": 18,
    ""tieCount"": 5,
    ""totalHands"": 44,
    ""bigEyeBoy"": { ""sequence"": [""R"", ""B""] },
    ""smallRoad"": { ""sequence"": [""R""] },
    ""cockroachPig"": { ""sequence"": [""B""] },
    ""currentStreak"": { ""side"": ""P"", ""length"": 1 }
  },
  ""evComparison"": {
    ""bankerEvPct"": -1.46,
    ""playerEvPct"": -1.24,
    ""tieEvPct"": -14.36
  },
  ""nextHandForecast"": {
    ""bankerProbPct"": 45.40,
    ""playerProbPct"": 45.08,
    ""tieProbPct"": 9.52,
    ""cardCountingActive"": true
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
        Assert.Equal(RecommendationStatuses.BetPlayer, snapshot.Recommendation?.Status);
        Assert.NotNull(snapshot.Recommendation?.EffectiveTimestampText);
        Assert.Equal("ĐẶT NHÀ CON (P)", snapshot.EffectiveSimpleDecision?.BetAction);
        Assert.Equal(44, snapshot.Roadmap?.TotalHands);
        Assert.Equal("P", snapshot.Roadmap?.EffectiveStreakSide);
        Assert.Equal(1, snapshot.Roadmap?.EffectiveStreakLength);
        Assert.Equal(-14.36, snapshot.EvComparison?.TieEvPct);
        Assert.True(snapshot.NextHandForecast?.CardCountingActive);
        Assert.True(snapshot.EffectiveRisk?.IsStopTriggered);
        Assert.Equal("Drawdown vượt ngưỡng cảnh báo 25%", snapshot.EffectiveRisk?.EffectiveWarning);
    }

    [Fact]
    public void TryParseSnapshotFromSse_DecodesHandUpdateAndRoadmapUpdateEvents()
    {
        const string ssePayload = @"{
  ""sessionId"": ""bac-sse-99"",
  ""analysis"": {
    ""session"": { ""sessionId"": ""bac-sse-99"", ""tableName"": ""Sexy Baccarat 02"", ""totalHands"": 30 },
    ""simpleDecision"": { ""betSide"": ""B"", ""betAction"": ""ĐẶT NHÀ CÁI (B)"", ""recommendedBetAmount"": 2000 },
    ""recommendation"": { ""status"": ""ĐẶT NHÀ CÁI (BANKER)"", ""confidence"": 0.68 },
    ""roadmap"": { ""bankerCount"": 15, ""playerCount"": 12, ""tieCount"": 3, ""totalHands"": 30 }
  }
}";

        var snapshot = AnalysisClient.TryParseSnapshotFromSse(
            new SseEvent("hand_update", ssePayload, DateTimeOffset.UtcNow));

        Assert.NotNull(snapshot);
        Assert.Equal("Sexy Baccarat 02", snapshot!.Session?.EffectiveTableName);
        Assert.Equal(RecommendationStatuses.BetBanker, snapshot.Recommendation?.Status);
        Assert.Equal(15, snapshot.Roadmap?.BankerCount);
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
  ""state"": ""SETTLED"",
  ""sessionId"": ""sess-win-1"",
  ""table"": { ""tableId"": ""baccarat-c07"", ""tableName"": ""Baccarat C07"", ""confidence"": 0.94 }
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
            WindowTitle = "Baccarat C07 - Chrome"
        });

        Assert.Equal("/api/vision/frame", capturedPath);
        Assert.Contains("\"platform\":\"windows\"", capturedBody);
        Assert.NotNull(result);
        Assert.True(result!.Ok);
        Assert.Equal("SETTLED", result.State);
        Assert.Equal("Baccarat C07", result.EffectiveTable?.EffectiveTableName);
    }

    [Fact]
    public void TryParseSnapshotFromSse_DecodesGeminiUpdateAndSessionGeminiAdvisor()
    {
        const string geminiSsePayload = @"{
  ""sessionId"": ""bac-gem-1"",
  ""geminiAdvisor"": {
    ""enabled"": true,
    ""status"": ""ready"",
    ""model"": ""gemini-3.5-flash-lite"",
    ""suggestedSide"": ""B"",
    ""confidence"": 0.67,
    ""patternRead"": ""Cầu Bệt B×3"",
    ""vietnameseReason"": ""Ưu tiên Nhà Cái với EV -1.06%."",
    ""followStreak"": true,
    ""caution"": ""Không đảm bảo trúng."",
    ""applied"": ""gemini-agrees"",
    ""guarantee"": false
  }
}";

        var snapshot = AnalysisClient.TryParseSnapshotFromSse(
            new SseEvent("gemini_update", geminiSsePayload, DateTimeOffset.UtcNow));

        Assert.NotNull(snapshot);
        Assert.NotNull(snapshot!.GeminiAdvisor);
        Assert.True(snapshot.GeminiAdvisor!.Enabled);
        Assert.Equal("gemini-3.5-flash-lite", snapshot.GeminiAdvisor.Model);
        Assert.Equal("B", snapshot.GeminiAdvisor.SuggestedSide);
        Assert.Equal(false, snapshot.GeminiAdvisor.Guarantee);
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
