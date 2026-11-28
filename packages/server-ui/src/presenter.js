/**
 * @fileoverview Normalizes @slot-intel/core and @slot-intel/vision outputs into
 * unified HTTP/SSE payloads for the Vietnamese dashboard UI and cross-platform clients.
 */

/**
 * Formats a Recommendation's statisticalBasis object into a readable Vietnamese summary.
 * @param {any} basis
 * @returns {string}
 */
export function formatStatisticalBasis(basis) {
  if (!basis) return 'Chờ tích lũy dữ liệu vòng quay.';
  if (typeof basis === 'string') return basis;
  const parts = [];
  if (basis.spinCount !== undefined) parts.push(`Mẫu: ${basis.spinCount} vòng`);
  if (basis.observedRtp !== undefined) parts.push(`RTP quan sát: ${(basis.observedRtp * 100).toFixed(2)}%`);
  if (basis.theoreticalRtp !== null && basis.theoreticalRtp !== undefined) {
    parts.push(`RTP lý thuyết: ${(basis.theoreticalRtp * 100).toFixed(2)}%`);
  }
  if (basis.hitRate !== undefined) parts.push(`Tỷ lệ trúng: ${(basis.hitRate * 100).toFixed(1)}%`);
  if (basis.volatilityClass) parts.push(`Biến động: ${basis.volatilityClass}`);
  if (basis.maxDrawdownPct !== undefined) parts.push(`Drawdown tối đa: ${(basis.maxDrawdownPct * 100).toFixed(1)}%`);
  if (basis.scatterTestVerdict) parts.push(`Scatter: ${basis.scatterTestVerdict}`);
  return parts.join(' • ');
}

/**
 * Formats a Recommendation's expectedRisk object into a readable Vietnamese summary.
 * @param {any} risk
 * @returns {string}
 */
export function formatExpectedRisk(risk) {
  if (!risk) return 'Chưa xác định';
  if (typeof risk === 'string') return risk;
  const ror = risk.riskOfRuin !== undefined ? `${(risk.riskOfRuin * 100).toFixed(1)}%` : '—';
  const ratio = risk.currentBetToBankrollRatio !== undefined
    ? `${(risk.currentBetToBankrollRatio * 100).toFixed(2)}%`
    : '—';
  const level = risk.riskLevel || 'N/A';
  return `Mức ${level} • Nguy cơ cháy vốn (100 vòng): ${ror} • Cược/Vốn: ${ratio}`;
}

/**
 * Builds the enriched, backward-compatible analysis payload for UI and clients.
 * @param {any} rawAnalysis
 * @param {import('@slot-intel/core').SlotIntelligenceService} [coreService]
 */
export function presentAnalysis(rawAnalysis, coreService = null) {
  if (!rawAnalysis) return null;

  const session = rawAnalysis.session || {};
  const rtpVol = rawAnalysis.rtpVolatility || {};
  const scatter = rawAnalysis.scatterBonus || {};
  const buy = rawAnalysis.buyFeature || {};
  const rec = rawAnalysis.recommendation || {};
  const summary = rawAnalysis.sessionHistory?.currentSummary || {};
  const calibration = rawAnalysis.calibration || {};

  const spins = coreService ? coreService.db.getSessionSpins(session.sessionId) : [];
  const lastSpin = spins.length > 0 ? spins[spins.length - 1] : null;

  const enrichedSession = {
    ...session,
    startedAt: new Date(session.createdAt ?? Date.now()).toISOString(),
    totalSpins: rtpVol.totalSpins ?? summary.totalSpins ?? spins.length ?? 0,
    totalBet: rtpVol.totalBet ?? summary.totalBet ?? 0,
    totalWin: rtpVol.totalWin ?? summary.totalWin ?? 0,
    theoreticalRtpPct:
      session.theoreticalRtp !== null && session.theoreticalRtp !== undefined
        ? Number((session.theoreticalRtp * 100).toFixed(2))
        : null,
    lastSource: lastSpin?.source ?? 'api',
  };

  const symbolStats = (rawAnalysis.symbolStats || []).map((entry) => ({
    ...entry,
    label: entry.symbol,
    count: entry.observed?.totalCount ?? 0,
    empiricalFrequency: entry.observed?.hitFrequency ?? 0,
    ci95: entry.observed?.confidenceInterval95 ?? { lower: 0, upper: 0 },
    spinsSinceLast: entry.observed?.spinsSinceLast ?? 0,
  }));

  const hyp = scatter.scatterReadyHypothesis || {};
  const enrichedScatter = {
    ...scatter,
    gapDistribution: scatter.scatterIntervals || [],
    avgSpinsBetweenScatters: scatter.intervalStats?.mean ?? null,
    hypothesisTest: {
      tested: (scatter.totalSpins ?? 0) >= 25 && Boolean(hyp.baselineProbUsed),
      statisticallySignificant: Boolean(hyp.statisticalEvidence),
      pValue: hyp.tests?.runsTest?.pValue ?? hyp.tests?.recentWindowBinomial?.pValue ?? null,
      verdict: hyp.verdict ?? 'CHƯA ĐỦ DỮ LIỆU',
      conclusion: hyp.conclusion ?? '',
    },
  };

  const enrichedBuy = {
    ...buy,
    buyCost: buy.buyPrice ?? 0,
    averagePayout: buy.observedAveragePayout ?? 0,
    observedRoiPct: buy.observedRoi !== null && buy.observedRoi !== undefined ? buy.observedRoi * 100 : 0,
    lossProbability: buy.fullLossRisk?.observedRate ?? 0,
    costToBankrollRatio: buy.costVsBankrollRatio ?? 0,
    recommendationReason:
      Array.isArray(buy.riskReasons) && buy.riskReasons.length > 0
        ? buy.riskReasons.join(' ')
        : buy.recommendation || '',
  };

  const enrichedRtpVol = {
    ...rtpVol,
    observedRtpPct: (rtpVol.observedRtp ?? 0) * 100,
    theoreticalRtpPct:
      rtpVol.theoreticalRtp !== null && rtpVol.theoreticalRtp !== undefined
        ? rtpVol.theoreticalRtp * 100
        : enrichedSession.theoreticalRtpPct,
    standardErrorPct: (rtpVol.rtpStandardError ?? 0) * 100,
    maxDrawdownDisplayPct: (rtpVol.maxDrawdownPct ?? 0) * 100,
    riskOfRuinPct: (rtpVol.riskOfRuin ?? 0) * 100,
  };

  const balanceRtpSeries = (rtpVol.balanceSeries || []).map((p) => ({
    spinIndex: p.spinIndex,
    balance: p.balance,
    observedRtpPct: (p.cumulativeRtp ?? 0) * 100,
  }));

  let recentEvaluations = [];
  if (coreService && session.gameId) {
    try {
      const outcomes = coreService.db.getEvaluatedOutcomesByGame(session.gameId);
      recentEvaluations = outcomes.slice(-30).map((o) => ({
        predictionId: o.predictionId,
        targetSpinIndex: o.targetSpinIndex,
        predictedWinProb: o.predictedWinProb,
        predictedScatterProb: o.predictedScatterProb,
        actualHit: Boolean(o.actualWinHit),
        actualScatterHit: Boolean(o.actualScatterHit),
        brierWin: o.brierWin,
      }));
    } catch {
      recentEvaluations = [];
    }
  }

  const enrichedCalibration = {
    ...calibration,
    brierScore: calibration.brierWin ?? calibration.brierScatter ?? null,
    recentEvaluations,
  };

  const enrichedRec = {
    ...rec,
    simpleDecision: rawAnalysis.simpleDecision ?? rec.simpleDecision ?? null,
    statisticalBasisSummary: formatStatisticalBasis(rec.statisticalBasis),
    expectedRiskSummary: formatExpectedRisk(rec.expectedRisk),
  };

  return {
    ...rawAnalysis,
    sessionId: enrichedSession.sessionId,
    session: enrichedSession,
    recommendation: enrichedRec,
    simpleDecision: enrichedRec.simpleDecision,
    symbolStats,
    perSymbolStats: rawAnalysis.perSymbolStats ?? rawAnalysis.probability?.perSymbolStats ?? [],
    perSymbolStatsMap: rawAnalysis.perSymbolStatsMap ?? rawAnalysis.probability?.perSymbolStatsMap ?? {},
    spinHistory: rawAnalysis.spinHistory ?? [],
    nextSpinForecast: rawAnalysis.nextSpinForecast ?? null,
    scatterBonus: enrichedScatter,
    buyFeature: enrichedBuy,
    rtpVolatility: enrichedRtpVol,
    calibration: enrichedCalibration,
    charts: {
      balanceRtpSeries,
    },
  };
}

/**
 * Formats an isolated per-game profile for `/api/games`.
 * @param {any} profile
 */
export function presentGameProfile(profile) {
  const totalBet = profile.totalBet ?? 0;
  const totalWin = profile.totalWin ?? 0;
  return {
    ...profile,
    sessionCount: profile.totalSessions ?? 0,
    observedRtpPct: totalBet > 0 ? Number(((totalWin / totalBet) * 100).toFixed(2)) : 0,
  };
}
