using System.Text.Json;
using System.Text.Json.Serialization;

namespace SlotIntel.Windows.Models;

/// <summary>
/// Canonical Vietnamese Baccarat decision statuses returned by @slot-intel/core and @slot-intel/server-ui.
/// </summary>
public static class RecommendationStatuses
{
    public const string BetBanker = "ĐẶT NHÀ CÁI (BANKER)";
    public const string BetPlayer = "ĐẶT NHÀ CON (PLAYER)";
    public const string PauseObserve = "TẠM DỪNG / QUAN SÁT";
    public const string StopSession = "DỪNG PHIÊN";

    public static readonly IReadOnlyList<string> All = new[]
    {
        BetBanker,
        BetPlayer,
        PauseObserve,
        StopSession
    };

    public static bool IsKnown(string? status) =>
        !string.IsNullOrWhiteSpace(status) && All.Contains(status, StringComparer.Ordinal);
}

public sealed record VisionFrameRequest
{
    [JsonPropertyName("sessionId")]
    public string? SessionId { get; init; }

    [JsonPropertyName("platform")]
    public string Platform { get; init; } = "windows";

    [JsonPropertyName("format")]
    public string Format { get; init; } = "png";

    [JsonPropertyName("width")]
    public int Width { get; init; }

    [JsonPropertyName("height")]
    public int Height { get; init; }

    [JsonPropertyName("frameBase64")]
    public string FrameBase64 { get; init; } = string.Empty;

    [JsonPropertyName("windowTitle")]
    public string? WindowTitle { get; init; }

    [JsonPropertyName("timestamp")]
    public string Timestamp { get; init; } = DateTimeOffset.UtcNow.ToString("O");
}

public sealed record SessionCreateRequest
{
    [JsonPropertyName("sessionId")]
    public string? SessionId { get; init; }

    [JsonPropertyName("tableId")]
    public string TableId { get; init; } = string.Empty;

    [JsonPropertyName("tableName")]
    public string TableName { get; init; } = string.Empty;

    [JsonPropertyName("provider")]
    public string? Provider { get; init; }

    [JsonPropertyName("bankroll")]
    public double Bankroll { get; init; }

    [JsonPropertyName("baseBet")]
    public double BaseBet { get; init; }

    [JsonPropertyName("isCommissionFree")]
    public bool? IsCommissionFree { get; init; }
}

public sealed record VisionFrameResponse
{
    [JsonPropertyName("ok")]
    public bool Ok { get; init; }

    [JsonPropertyName("state")]
    public string? State { get; init; }

    [JsonPropertyName("sessionId")]
    public string? SessionId { get; init; }

    [JsonPropertyName("table")]
    public DetectedTableDto? Table { get; init; }

    [JsonPropertyName("game")]
    public DetectedTableDto? Game { get; init; }

    [JsonPropertyName("extraction")]
    public JsonElement? Extraction { get; init; }

    [JsonPropertyName("observation")]
    public JsonElement? Observation { get; init; }

    [JsonPropertyName("analysis")]
    public AnalysisSnapshotDto? Analysis { get; init; }

    public DetectedTableDto? EffectiveTable => Table ?? Game;
}

public sealed record DetectedTableDto
{
    [JsonPropertyName("tableId")]
    public string? TableId { get; init; }

    [JsonPropertyName("tableName")]
    public string? TableName { get; init; }

    [JsonPropertyName("gameId")]
    public string? GameId { get; init; }

    [JsonPropertyName("gameName")]
    public string? GameName { get; init; }

    [JsonPropertyName("provider")]
    public string? Provider { get; init; }

    [JsonPropertyName("confidence")]
    public double? Confidence { get; init; }

    public string? EffectiveTableName => TableName ?? GameName;
}

public sealed record SafeBetRangeDto
{
    [JsonPropertyName("min")]
    public double? Min { get; init; }

    [JsonPropertyName("max")]
    public double? Max { get; init; }
}

public sealed record SimpleDecisionDto
{
    [JsonPropertyName("betSide")]
    public string? BetSide { get; init; }

    [JsonPropertyName("betAction")]
    public string? BetAction { get; init; }

    [JsonPropertyName("recommendedBetAmount")]
    public double? RecommendedBetAmount { get; init; }

    [JsonPropertyName("safeBetRange")]
    public SafeBetRangeDto? SafeBetRange { get; init; }

    [JsonPropertyName("evSummary")]
    public string? EvSummary { get; init; }

    [JsonPropertyName("plainReason")]
    public string? PlainReason { get; init; }
}

public sealed record CurrentStreakDto
{
    [JsonPropertyName("side")]
    public string? Side { get; init; }

    [JsonPropertyName("length")]
    public int Length { get; init; }
}

public sealed record RoadmapSummaryDto
{
    [JsonPropertyName("bankerCount")]
    public int BankerCount { get; init; }

    [JsonPropertyName("playerCount")]
    public int PlayerCount { get; init; }

    [JsonPropertyName("tieCount")]
    public int TieCount { get; init; }

    [JsonPropertyName("totalHands")]
    public int TotalHands { get; init; }

    [JsonPropertyName("beadPlate")]
    public JsonElement? BeadPlate { get; init; }

    [JsonPropertyName("bigEyeBoy")]
    public JsonElement? BigEyeBoy { get; init; }

    [JsonPropertyName("smallRoad")]
    public JsonElement? SmallRoad { get; init; }

    [JsonPropertyName("cockroachPig")]
    public JsonElement? CockroachPig { get; init; }

    [JsonPropertyName("currentStreakSide")]
    public string? CurrentStreakSide { get; init; }

    [JsonPropertyName("currentStreakLength")]
    public int CurrentStreakLength { get; init; }

    [JsonPropertyName("currentStreak")]
    public CurrentStreakDto? CurrentStreak { get; init; }

    [JsonPropertyName("chopRatePct")]
    public double? ChopRatePct { get; init; }

    [JsonPropertyName("patternNote")]
    public string? PatternNote { get; init; }

    public string? EffectiveStreakSide => CurrentStreakSide ?? CurrentStreak?.Side;

    public int EffectiveStreakLength => CurrentStreakLength > 0 ? CurrentStreakLength : (CurrentStreak?.Length ?? 0);
}

public sealed record EvComparisonDto
{
    [JsonPropertyName("bankerEvPct")]
    public double? BankerEvPct { get; init; }

    [JsonPropertyName("playerEvPct")]
    public double? PlayerEvPct { get; init; }

    [JsonPropertyName("tieEvPct")]
    public double? TieEvPct { get; init; }

    [JsonPropertyName("tieWarning")]
    public string? TieWarning { get; init; }
}

public sealed record NextHandForecastDto
{
    [JsonPropertyName("bankerProbPct")]
    public double? BankerProbPct { get; init; }

    [JsonPropertyName("playerProbPct")]
    public double? PlayerProbPct { get; init; }

    [JsonPropertyName("tieProbPct")]
    public double? TieProbPct { get; init; }

    [JsonPropertyName("mostLikelySide")]
    public string? MostLikelySide { get; init; }

    [JsonPropertyName("cardCountingActive")]
    public bool? CardCountingActive { get; init; }

    [JsonPropertyName("calibrationBrierScore")]
    public double? CalibrationBrierScore { get; init; }

    [JsonPropertyName("forecastSummary")]
    public string? ForecastSummary { get; init; }

    [JsonPropertyName("uncertaintyNote")]
    public string? UncertaintyNote { get; init; }
}

public sealed record GeminiAdvisorDto
{
    [JsonPropertyName("enabled")]
    public bool Enabled { get; init; }

    [JsonPropertyName("status")]
    public string? Status { get; init; }

    [JsonPropertyName("model")]
    public string? Model { get; init; }

    [JsonPropertyName("suggestedSide")]
    public string? SuggestedSide { get; init; }

    [JsonPropertyName("confidence")]
    public double? Confidence { get; init; }

    [JsonPropertyName("patternRead")]
    public string? PatternRead { get; init; }

    [JsonPropertyName("vietnameseReason")]
    public string? VietnameseReason { get; init; }

    [JsonPropertyName("followStreak")]
    public bool? FollowStreak { get; init; }

    [JsonPropertyName("caution")]
    public string? Caution { get; init; }

    [JsonPropertyName("applied")]
    public string? Applied { get; init; }

    [JsonPropertyName("guarantee")]
    public bool? Guarantee { get; init; }
}

public sealed record SessionAnalysisResponse
{
    [JsonPropertyName("ok")]
    public bool Ok { get; init; }

    [JsonPropertyName("session")]
    public SessionInfoDto? Session { get; init; }

    [JsonPropertyName("recommendation")]
    public RecommendationDto? Recommendation { get; init; }

    [JsonPropertyName("simpleDecision")]
    public SimpleDecisionDto? SimpleDecision { get; init; }

    [JsonPropertyName("roadmap")]
    public RoadmapSummaryDto? Roadmap { get; init; }

    [JsonPropertyName("evComparison")]
    public EvComparisonDto? EvComparison { get; init; }

    [JsonPropertyName("nextHandForecast")]
    public NextHandForecastDto? NextHandForecast { get; init; }

    [JsonPropertyName("risk")]
    public RiskDto? Risk { get; init; }

    [JsonPropertyName("riskManagement")]
    public RiskDto? RiskManagement { get; init; }

    [JsonPropertyName("geminiAdvisor")]
    public GeminiAdvisorDto? GeminiAdvisor { get; init; }

    [JsonPropertyName("analysis")]
    public AnalysisSnapshotDto? Analysis { get; init; }

    public AnalysisSnapshotDto ToSnapshot()
    {
        if (Analysis is not null)
        {
            return Analysis with
            {
                Session = Analysis.Session ?? Session,
                Recommendation = Analysis.Recommendation ?? Recommendation,
                SimpleDecision = Analysis.SimpleDecision ?? SimpleDecision ?? Analysis.Recommendation?.SimpleDecision ?? Recommendation?.SimpleDecision,
                Roadmap = Analysis.Roadmap ?? Roadmap,
                EvComparison = Analysis.EvComparison ?? EvComparison,
                NextHandForecast = Analysis.NextHandForecast ?? NextHandForecast,
                Risk = Analysis.Risk ?? Analysis.RiskManagement ?? Risk ?? RiskManagement,
                GeminiAdvisor = Analysis.GeminiAdvisor ?? GeminiAdvisor
            };
        }

        return new AnalysisSnapshotDto
        {
            Session = Session,
            Recommendation = Recommendation,
            SimpleDecision = SimpleDecision ?? Recommendation?.SimpleDecision,
            Roadmap = Roadmap,
            EvComparison = EvComparison,
            NextHandForecast = NextHandForecast,
            Risk = Risk ?? RiskManagement,
            GeminiAdvisor = GeminiAdvisor
        };
    }
}

public sealed record AnalysisSnapshotDto
{
    [JsonPropertyName("session")]
    public SessionInfoDto? Session { get; init; }

    [JsonPropertyName("recommendation")]
    public RecommendationDto? Recommendation { get; init; }

    [JsonPropertyName("simpleDecision")]
    public SimpleDecisionDto? SimpleDecision { get; init; }

    [JsonPropertyName("roadmap")]
    public RoadmapSummaryDto? Roadmap { get; init; }

    [JsonPropertyName("evComparison")]
    public EvComparisonDto? EvComparison { get; init; }

    [JsonPropertyName("nextHandForecast")]
    public NextHandForecastDto? NextHandForecast { get; init; }

    [JsonPropertyName("risk")]
    public RiskDto? Risk { get; init; }

    [JsonPropertyName("riskManagement")]
    public RiskDto? RiskManagement { get; init; }

    [JsonPropertyName("geminiAdvisor")]
    public GeminiAdvisorDto? GeminiAdvisor { get; init; }

    public RiskDto? EffectiveRisk => Risk ?? RiskManagement;

    public SimpleDecisionDto? EffectiveSimpleDecision => SimpleDecision ?? Recommendation?.SimpleDecision;
}

public sealed record SessionInfoDto
{
    [JsonPropertyName("sessionId")]
    public string? SessionId { get; init; }

    [JsonPropertyName("tableId")]
    public string? TableId { get; init; }

    [JsonPropertyName("tableName")]
    public string? TableName { get; init; }

    [JsonPropertyName("shoeId")]
    public string? ShoeId { get; init; }

    [JsonPropertyName("gameId")]
    public string? GameId { get; init; }

    [JsonPropertyName("gameName")]
    public string? GameName { get; init; }

    [JsonPropertyName("totalHands")]
    public int? TotalHands { get; init; }

    [JsonPropertyName("handCount")]
    public int? HandCount { get; init; }

    [JsonPropertyName("totalSpins")]
    public int? TotalSpins { get; init; }

    [JsonPropertyName("currentBankroll")]
    public double? CurrentBankroll { get; init; }

    [JsonPropertyName("initialBankroll")]
    public double? InitialBankroll { get; init; }

    public string? EffectiveTableName => TableName ?? GameName;
    public int EffectiveHandCount => TotalHands ?? HandCount ?? TotalSpins ?? 0;
}

public sealed record RecommendationDto
{
    [JsonPropertyName("predictionId")]
    public string? PredictionId { get; init; }

    [JsonPropertyName("status")]
    public string Status { get; init; } = RecommendationStatuses.PauseObserve;

    [JsonPropertyName("currentBet")]
    public double? CurrentBet { get; init; }

    [JsonPropertyName("suggestedBet")]
    public double? SuggestedBet { get; init; }

    [JsonPropertyName("reason")]
    public string? Reason { get; init; }

    [JsonPropertyName("statisticalBasis")]
    public JsonElement? StatisticalBasis { get; init; }

    [JsonPropertyName("statisticalBasisSummary")]
    public string? StatisticalBasisSummary { get; init; }

    [JsonPropertyName("confidence")]
    public double? Confidence { get; init; }

    [JsonPropertyName("expectedRisk")]
    public JsonElement? ExpectedRisk { get; init; }

    [JsonPropertyName("expectedRiskSummary")]
    public string? ExpectedRiskSummary { get; init; }

    [JsonPropertyName("indeterminableFactors")]
    public IReadOnlyList<string>? IndeterminableFactors { get; init; }

    [JsonPropertyName("dataAdequacy")]
    public JsonElement? DataAdequacy { get; init; }

    [JsonPropertyName("simpleDecision")]
    public SimpleDecisionDto? SimpleDecision { get; init; }

    [JsonPropertyName("timestamp")]
    public JsonElement? Timestamp { get; init; }

    public string? EffectiveTimestampText
    {
        get
        {
            if (Timestamp is { ValueKind: JsonValueKind.String } s) return s.GetString();
            if (Timestamp is { ValueKind: JsonValueKind.Number } n && n.TryGetInt64(out var ms))
                return DateTimeOffset.FromUnixTimeMilliseconds(ms).ToString("O");
            return null;
        }
    }

    public string? EffectiveExpectedRiskText
    {
        get
        {
            if (!string.IsNullOrWhiteSpace(ExpectedRiskSummary)) return ExpectedRiskSummary;
            if (ExpectedRisk is { ValueKind: JsonValueKind.String } s) return s.GetString();
            if (ExpectedRisk is { ValueKind: JsonValueKind.Object } obj &&
                obj.TryGetProperty("riskLevel", out var lvl))
            {
                return $"Mức rủi ro: {lvl.GetString()}";
            }
            return null;
        }
    }

    public string? EffectiveDataAdequacyText
    {
        get
        {
            if (DataAdequacy is { ValueKind: JsonValueKind.String } s) return s.GetString();
            if (DataAdequacy is { ValueKind: JsonValueKind.Object } obj)
            {
                if (obj.TryGetProperty("label", out var label)) return label.GetString();
                if (obj.TryGetProperty("level", out var level)) return level.GetString();
            }
            return null;
        }
    }
}

public sealed record RiskDto
{
    [JsonPropertyName("warning")]
    public string? Warning { get; init; }

    [JsonPropertyName("warnings")]
    public IReadOnlyList<string>? Warnings { get; init; }

    [JsonPropertyName("level")]
    public string? Level { get; init; }

    [JsonPropertyName("riskLevel")]
    public string? RiskLevel { get; init; }

    [JsonPropertyName("stopLossTriggered")]
    public bool? StopLossTriggered { get; init; }

    [JsonPropertyName("shouldStopSession")]
    public bool? ShouldStopSession { get; init; }

    [JsonPropertyName("drawdownPercent")]
    public double? DrawdownPercent { get; init; }

    [JsonPropertyName("remainingBankroll")]
    public double? RemainingBankroll { get; init; }

    public string? EffectiveWarning =>
        !string.IsNullOrWhiteSpace(Warning) ? Warning : Warnings?.FirstOrDefault();

    public bool IsStopTriggered => StopLossTriggered == true || ShouldStopSession == true;
}

public sealed record SseEvent(string EventName, string Data, DateTimeOffset ReceivedAt);
