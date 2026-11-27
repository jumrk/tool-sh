using System.Text.Json;
using System.Text.Json.Serialization;

namespace SlotIntel.Windows.Models;

/// <summary>
/// Canonical Vietnamese decision statuses returned by @slot-intel/core and @slot-intel/server-ui.
/// </summary>
public static class RecommendationStatuses
{
    public const string Keep = "GIỮ NGUYÊN";
    public const string ReduceBet = "GIẢM CƯỢC";
    public const string ConsiderIncrease = "CÂN NHẮC TĂNG";
    public const string DoNotBuyBonus = "KHÔNG NÊN MUA BONUS";
    public const string StopSession = "DỪNG PHIÊN";

    public static readonly IReadOnlyList<string> All = new[]
    {
        Keep,
        ReduceBet,
        ConsiderIncrease,
        DoNotBuyBonus,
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

    [JsonPropertyName("gameId")]
    public string GameId { get; init; } = string.Empty;

    [JsonPropertyName("gameName")]
    public string GameName { get; init; } = string.Empty;

    [JsonPropertyName("provider")]
    public string? Provider { get; init; }

    [JsonPropertyName("bankroll")]
    public double Bankroll { get; init; }

    [JsonPropertyName("baseBet")]
    public double BaseBet { get; init; }

    [JsonPropertyName("theoreticalRtp")]
    public double? TheoreticalRtp { get; init; }
}

public sealed record VisionFrameResponse
{
    [JsonPropertyName("ok")]
    public bool Ok { get; init; }

    [JsonPropertyName("state")]
    public string? State { get; init; }

    [JsonPropertyName("sessionId")]
    public string? SessionId { get; init; }

    [JsonPropertyName("game")]
    public DetectedGameDto? Game { get; init; }

    [JsonPropertyName("extraction")]
    public JsonElement? Extraction { get; init; }

    [JsonPropertyName("observation")]
    public JsonElement? Observation { get; init; }

    [JsonPropertyName("analysis")]
    public AnalysisSnapshotDto? Analysis { get; init; }
}

public sealed record DetectedGameDto
{
    [JsonPropertyName("gameId")]
    public string? GameId { get; init; }

    [JsonPropertyName("gameName")]
    public string? GameName { get; init; }

    [JsonPropertyName("provider")]
    public string? Provider { get; init; }

    [JsonPropertyName("layout")]
    public string? Layout { get; init; }

    [JsonPropertyName("confidence")]
    public double? Confidence { get; init; }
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
    [JsonPropertyName("betAction")]
    public string? BetAction { get; init; }

    [JsonPropertyName("recommendedBetAmount")]
    public double? RecommendedBetAmount { get; init; }

    [JsonPropertyName("safeBetRange")]
    public SafeBetRangeDto? SafeBetRange { get; init; }

    [JsonPropertyName("buyBonusDecision")]
    public string? BuyBonusDecision { get; init; }

    [JsonPropertyName("maxSafeBuyPrice")]
    public double? MaxSafeBuyPrice { get; init; }

    [JsonPropertyName("plainReason")]
    public string? PlainReason { get; init; }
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

    [JsonPropertyName("scatterBonus")]
    public ScatterBonusDto? ScatterBonus { get; init; }

    [JsonPropertyName("rtpVolatility")]
    public RtpVolatilityDto? RtpVolatility { get; init; }

    [JsonPropertyName("risk")]
    public RiskDto? Risk { get; init; }

    [JsonPropertyName("riskManagement")]
    public RiskDto? RiskManagement { get; init; }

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
                ScatterBonus = Analysis.ScatterBonus ?? ScatterBonus,
                RtpVolatility = Analysis.RtpVolatility ?? RtpVolatility,
                Risk = Analysis.Risk ?? Analysis.RiskManagement ?? Risk ?? RiskManagement
            };
        }

        return new AnalysisSnapshotDto
        {
            Session = Session,
            Recommendation = Recommendation,
            SimpleDecision = SimpleDecision ?? Recommendation?.SimpleDecision,
            ScatterBonus = ScatterBonus,
            RtpVolatility = RtpVolatility,
            Risk = Risk ?? RiskManagement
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

    [JsonPropertyName("scatterBonus")]
    public ScatterBonusDto? ScatterBonus { get; init; }

    [JsonPropertyName("rtpVolatility")]
    public RtpVolatilityDto? RtpVolatility { get; init; }

    [JsonPropertyName("risk")]
    public RiskDto? Risk { get; init; }

    [JsonPropertyName("riskManagement")]
    public RiskDto? RiskManagement { get; init; }

    public RiskDto? EffectiveRisk => Risk ?? RiskManagement;

    public SimpleDecisionDto? EffectiveSimpleDecision => SimpleDecision ?? Recommendation?.SimpleDecision;
}

public sealed record SessionInfoDto
{
    [JsonPropertyName("sessionId")]
    public string? SessionId { get; init; }

    [JsonPropertyName("gameId")]
    public string? GameId { get; init; }

    [JsonPropertyName("gameName")]
    public string? GameName { get; init; }

    [JsonPropertyName("totalSpins")]
    public int? TotalSpins { get; init; }

    [JsonPropertyName("spinCount")]
    public int? SpinCount { get; init; }

    [JsonPropertyName("currentBankroll")]
    public double? CurrentBankroll { get; init; }

    [JsonPropertyName("initialBankroll")]
    public double? InitialBankroll { get; init; }
}

public sealed record RecommendationDto
{
    [JsonPropertyName("predictionId")]
    public string? PredictionId { get; init; }

    [JsonPropertyName("status")]
    public string Status { get; init; } = RecommendationStatuses.Keep;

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

    /// <summary>
    /// Handles both epoch-ms numbers emitted by @slot-intel/core and ISO-8601 strings.
    /// </summary>
    [JsonPropertyName("timestamp")]
    public JsonElement? Timestamp { get; init; }

    public string? EffectiveTimestampText
    {
        get
        {
            if (Timestamp is { ValueKind: JsonValueKind.String } s)
            {
                return s.GetString();
            }

            if (Timestamp is { ValueKind: JsonValueKind.Number } n && n.TryGetInt64(out var ms))
            {
                return DateTimeOffset.FromUnixTimeMilliseconds(ms).ToString("O");
            }

            return null;
        }
    }

    public string? EffectiveExpectedRiskText
    {
        get
        {
            if (!string.IsNullOrWhiteSpace(ExpectedRiskSummary))
            {
                return ExpectedRiskSummary;
            }

            if (ExpectedRisk is { ValueKind: JsonValueKind.String } s)
            {
                return s.GetString();
            }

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
            if (DataAdequacy is { ValueKind: JsonValueKind.String } s)
            {
                return s.GetString();
            }

            if (DataAdequacy is { ValueKind: JsonValueKind.Object } obj)
            {
                if (obj.TryGetProperty("label", out var label))
                {
                    return label.GetString();
                }

                if (obj.TryGetProperty("level", out var level))
                {
                    return level.GetString();
                }
            }

            return null;
        }
    }
}

public sealed record ScatterHypothesisDto
{
    [JsonPropertyName("verdict")]
    public string? Verdict { get; init; }

    [JsonPropertyName("conclusion")]
    public string? Conclusion { get; init; }

    [JsonPropertyName("pValue")]
    public double? PValue { get; init; }

    [JsonPropertyName("statisticallySignificant")]
    public bool? StatisticallySignificant { get; init; }
}

public sealed record ScatterBonusDto
{
    [JsonPropertyName("scatterCount")]
    public int? ScatterCount { get; init; }

    [JsonPropertyName("totalScatters")]
    public int? TotalScatters { get; init; }

    [JsonPropertyName("spinsSinceLastScatter")]
    public int? SpinsSinceLastScatter { get; init; }

    [JsonPropertyName("scattersPerSpin")]
    public double? ScattersPerSpin { get; init; }

    [JsonPropertyName("historicalFrequency")]
    public double? HistoricalFrequency { get; init; }

    /// <summary>
    /// Handles both { last20, last50, last100 } objects from @slot-intel/core and scalar numbers.
    /// </summary>
    [JsonPropertyName("windowedFrequency")]
    public JsonElement? WindowedFrequency { get; init; }

    [JsonPropertyName("freeSpinTriggers")]
    public int? FreeSpinTriggers { get; init; }

    [JsonPropertyName("hypothesisVerdict")]
    public string? HypothesisVerdict { get; init; }

    [JsonPropertyName("verdict")]
    public string? Verdict { get; init; }

    [JsonPropertyName("hypothesisTest")]
    public ScatterHypothesisDto? HypothesisTest { get; init; }

    [JsonPropertyName("scatterReadyHypothesis")]
    public ScatterHypothesisDto? ScatterReadyHypothesis { get; init; }

    [JsonPropertyName("pValue")]
    public double? PValue { get; init; }

    [JsonPropertyName("hasStatisticalEvidence")]
    public bool? HasStatisticalEvidence { get; init; }

    public int EffectiveScatterCount => ScatterCount ?? TotalScatters ?? 0;

    public string EffectiveVerdict =>
        !string.IsNullOrWhiteSpace(HypothesisVerdict)
            ? HypothesisVerdict!
            : (!string.IsNullOrWhiteSpace(HypothesisTest?.Verdict)
                ? HypothesisTest!.Verdict!
                : (!string.IsNullOrWhiteSpace(ScatterReadyHypothesis?.Verdict)
                    ? ScatterReadyHypothesis!.Verdict!
                    : (!string.IsNullOrWhiteSpace(Verdict)
                        ? Verdict!
                        : "Chưa đủ bằng chứng thống kê — RNG độc lập giữa các vòng.")));
}

public sealed record RtpVolatilityDto
{
    [JsonPropertyName("observedRtp")]
    public double? ObservedRtp { get; init; }

    [JsonPropertyName("observedRtpPct")]
    public double? ObservedRtpPct { get; init; }

    [JsonPropertyName("theoreticalRtp")]
    public double? TheoreticalRtp { get; init; }

    [JsonPropertyName("theoreticalRtpPct")]
    public double? TheoreticalRtpPct { get; init; }

    [JsonPropertyName("standardError")]
    public double? StandardError { get; init; }

    [JsonPropertyName("sampleAdequacy")]
    public JsonElement? SampleAdequacy { get; init; }

    [JsonPropertyName("hitRate")]
    public double? HitRate { get; init; }

    [JsonPropertyName("maxDrawdown")]
    public double? MaxDrawdown { get; init; }

    [JsonPropertyName("riskOfRuin")]
    public double? RiskOfRuin { get; init; }

    public double? EffectiveObservedRtpPercent =>
        ObservedRtpPct ?? (ObservedRtp is { } r ? (r <= 2.0 ? r * 100.0 : r) : null);

    public double? EffectiveTheoreticalRtpPercent =>
        TheoreticalRtpPct ?? (TheoreticalRtp is { } t ? (t <= 2.0 ? t * 100.0 : t) : null);

    public string? EffectiveSampleAdequacyText
    {
        get
        {
            if (SampleAdequacy is { ValueKind: JsonValueKind.String } s)
            {
                return s.GetString();
            }

            if (SampleAdequacy is { ValueKind: JsonValueKind.Object } obj)
            {
                if (obj.TryGetProperty("label", out var label))
                {
                    return label.GetString();
                }

                if (obj.TryGetProperty("level", out var level))
                {
                    return level.GetString();
                }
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
