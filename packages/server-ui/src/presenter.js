/**
 * @fileoverview Normalizes @slot-intel/core (Baccarat) and @slot-intel/vision outputs into
 * unified HTTP/SSE payloads for the Vietnamese Baccarat AI dashboard and cross-platform clients.
 */

/**
 * Formats a Recommendation's statisticalBasis object into a readable Vietnamese summary.
 * @param {any} basis
 * @returns {string}
 */
export function formatStatisticalBasis(basis) {
  if (!basis) return 'Chờ tích lũy dữ liệu ván Baccarat.';
  if (typeof basis === 'string') return basis;
  const parts = [];
  if (basis.handCount !== undefined) parts.push(`Số ván: ${basis.handCount}`);
  if (basis.bankerProb !== undefined) parts.push(`P(B): ${(basis.bankerProb * 100).toFixed(2)}%`);
  if (basis.playerProb !== undefined) parts.push(`P(P): ${(basis.playerProb * 100).toFixed(2)}%`);
  if (basis.tieProb !== undefined) parts.push(`P(T): ${(basis.tieProb * 100).toFixed(2)}%`);
  if (basis.cardCountingActive !== undefined) {
    parts.push(basis.cardCountingActive ? 'EOR Đếm bài: Bật' : 'EOR Đếm bài: Chưa thấy lá');
  }
  if (basis.currentStreak?.side) {
    parts.push(`Cầu hiện tại: ${basis.currentStreak.side} x${basis.currentStreak.length}`);
  }
  if (basis.maxDrawdownPct !== undefined) {
    parts.push(`Drawdown tối đa: ${(basis.maxDrawdownPct * 100).toFixed(1)}%`);
  }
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
  return `Mức ${level} • Nguy cơ cháy vốn: ${ror} • Cược/Vốn: ${ratio}`;
}

/**
 * Builds the enriched, UI-ready Baccarat analysis payload.
 * @param {any} rawAnalysis
 * @param {import('@slot-intel/core').BaccaratIntelligenceService} [coreService]
 */
export function presentAnalysis(rawAnalysis, coreService = null) {
  if (!rawAnalysis) return null;

  const session = rawAnalysis.session || {};
  const hands = coreService ? coreService.db.getSessionHands(session.sessionId) : [];
  const lastHand = hands.length > 0 ? hands[hands.length - 1] : null;

  const totalBet = hands.reduce((acc, h) => acc + (h.betAmount ?? 0), 0);
  const totalWin = hands.reduce((acc, h) => acc + (h.winAmount ?? 0), 0);

  const enrichedSession = {
    ...session,
    startedAt: new Date(session.createdAt ?? Date.now()).toISOString(),
    totalHands: hands.length,
    totalBet: Number(totalBet.toFixed(2)),
    totalWin: Number(totalWin.toFixed(2)),
    lastSource: lastHand?.source ?? 'api',
  };

  const rec = rawAnalysis.recommendation || {};
  const enrichedRec = {
    ...rec,
    simpleDecision: rawAnalysis.simpleDecision ?? rec.simpleDecision ?? null,
    statisticalBasisSummary: formatStatisticalBasis(rec.statisticalBasis),
    expectedRiskSummary: formatExpectedRisk(rec.expectedRisk),
  };

  const balanceSeries = hands.map((h) => ({
    handIndex: h.handIndex,
    balance: h.balanceAfter,
    outcome: h.outcome,
  }));

  let recentEvaluations = [];
  if (coreService && session.tableId) {
    try {
      const outcomes = coreService.db.getEvaluatedOutcomesByTable(session.tableId);
      recentEvaluations = outcomes.slice(-30).map((o) => ({
        predictionId: o.predictionId,
        targetHandIndex: o.targetHandIndex,
        predictedBankerProb: o.predictedBankerProb,
        predictedPlayerProb: o.predictedPlayerProb,
        actualOutcome: o.actualOutcome,
        brierMultiClass: o.brierMultiClass,
      }));
    } catch {
      recentEvaluations = [];
    }
  }

  const calibration = rawAnalysis.calibration || {};
  const enrichedCalibration = {
    ...calibration,
    brierScore: calibration.brierMultiClass ?? calibration.brierBanker ?? null,
    recentEvaluations,
  };

  return {
    ...rawAnalysis,
    sessionId: enrichedSession.sessionId,
    session: enrichedSession,
    recommendation: enrichedRec,
    simpleDecision: enrichedRec.simpleDecision,
    calibration: enrichedCalibration,
    charts: {
      balanceSeries,
    },
  };
}

/**
 * Formats an isolated per-table profile for `/api/tables` and `/api/games`.
 * @param {any} profile
 */
export function presentTableProfile(profile) {
  const totalHands = profile.totalHands ?? 0;
  return {
    ...profile,
    sessionCount: profile.totalSessions ?? 0,
    bankerPct: totalHands > 0 ? Number((((profile.totalBanker ?? 0) / totalHands) * 100).toFixed(2)) : 0,
    playerPct: totalHands > 0 ? Number((((profile.totalPlayer ?? 0) / totalHands) * 100).toFixed(2)) : 0,
    tiePct: totalHands > 0 ? Number((((profile.totalTie ?? 0) / totalHands) * 100).toFixed(2)) : 0,
  };
}
