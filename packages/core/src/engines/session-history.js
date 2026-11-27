/**
 * @fileoverview Session History & Cross-Session Comparison Engine.
 * Strictly isolates all historical comparisons by `gameId`.
 * NEVER mixes Game A statistics into Game B analysis.
 */

import { ValidationError } from '../types.js';

/**
 * Summarizes a single session's observed telemetry.
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {Object} [sessionConfig]
 */
export function summarizeSession(spins, sessionConfig = {}) {
  const n = spins.length;
  const gameId = sessionConfig.gameId ?? spins[0]?.gameId ?? null;
  const gameName = sessionConfig.gameName ?? spins[0]?.gameName ?? gameId;
  const provider = sessionConfig.provider ?? spins[0]?.provider ?? 'unknown';
  const sessionId = sessionConfig.sessionId ?? spins[0]?.sessionId ?? null;

  let totalBet = 0;
  let totalWin = 0;
  let hits = 0;
  let totalScatters = 0;
  let scatterHits = 0;
  let freeSpinTriggers = 0;
  let buyFeatureCount = 0;

  for (const s of spins) {
    totalBet += s.betAmount;
    totalWin += s.winAmount;
    if (s.winAmount > 0) hits += 1;
    totalScatters += s.scatterCount ?? 0;
    if ((s.scatterCount ?? 0) > 0) scatterHits += 1;
    if ((s.freeSpinCount ?? 0) > 0 && !s.isFreeSpin) freeSpinTriggers += 1;
    if (s.isBuyFeature) buyFeatureCount += 1;
  }

  const startBalance =
    sessionConfig.initialBankroll ??
    sessionConfig.bankroll ??
    (n > 0 ? spins[0].balanceBefore : 0);
  const endBalance =
    n > 0 ? spins[n - 1].balanceAfter : startBalance;

  const startedAt = sessionConfig.createdAt ?? (n > 0 ? spins[0].timestamp : null);
  const endedAt = n > 0 ? spins[n - 1].timestamp : startedAt;

  return {
    sessionId,
    gameId,
    gameName,
    provider,
    startedAt,
    endedAt,
    totalSpins: n,
    totalBet,
    totalWin,
    netProfit: totalWin - totalBet,
    startBalance,
    endBalance,
    observedRtp: totalBet > 0 ? totalWin / totalBet : 0,
    hitRate: n > 0 ? hits / n : 0,
    totalScatters,
    scatterHitRate: n > 0 ? scatterHits / n : 0,
    freeSpinTriggers,
    buyFeatureCount
  };
}

/**
 * Compares early, middle, and recent phases within the same session.
 * @param {Array<import('../types.js').SpinObservation>} spins
 */
export function comparePhases(spins) {
  const n = spins.length;
  if (n < 6) {
    return {
      sufficientForPhaseComparison: false,
      phases: [],
      summary: summarizeSession(spins)
    };
  }

  const chunk = Math.floor(n / 3);
  const ranges = [
    { name: 'early', label: 'Giai đoạn đầu', slice: spins.slice(0, chunk) },
    { name: 'middle', label: 'Giai đoạn giữa', slice: spins.slice(chunk, chunk * 2) },
    { name: 'recent', label: 'Giai đoạn gần nhất', slice: spins.slice(chunk * 2) }
  ];

  const phases = ranges.map((r) => {
    const sum = summarizeSession(r.slice);
    return {
      phase: r.name,
      label: r.label,
      spinCount: sum.totalSpins,
      observedRtp: sum.observedRtp,
      hitRate: sum.hitRate,
      scatterHitRate: sum.scatterHitRate,
      netProfit: sum.netProfit
    };
  });

  const rtpDeltaRecentVsEarly = phases[2].observedRtp - phases[0].observedRtp;

  return {
    sufficientForPhaseComparison: true,
    phases,
    rtpDeltaRecentVsEarly
  };
}

/**
 * Compares the current session ONLY against historical sessions with the exact same `gameId`.
 * Foreign game sessions are strictly filtered out and counted in `excludedForeignGameCount`.
 *
 * @param {string} gameId
 * @param {Array<Object>} historicalSessions
 * @param {Object} currentSummary
 */
export function compareSessionsByGame(gameId, historicalSessions = [], currentSummary = null) {
  if (typeof gameId !== 'string' || gameId.trim().length === 0) {
    throw new ValidationError('gameId is required for isolated session history comparison', 'gameId');
  }

  const sameGameSessions = [];
  let excludedForeignGameCount = 0;

  for (const s of historicalSessions) {
    if (!s || s.gameId !== gameId) {
      excludedForeignGameCount += 1;
      continue;
    }
    if (currentSummary?.sessionId && s.sessionId === currentSummary.sessionId) {
      continue;
    }
    sameGameSessions.push(s);
  }

  let histTotalSpins = 0;
  let histTotalBet = 0;
  let histTotalWin = 0;
  let histScatterHits = 0;

  for (const s of sameGameSessions) {
    histTotalSpins += s.totalSpins ?? 0;
    histTotalBet += s.totalBet ?? 0;
    histTotalWin += s.totalWin ?? 0;
    histScatterHits += s.totalScatterHits ?? Math.round((s.scatterHitRate ?? 0) * (s.totalSpins ?? 0));
  }

  const historicalRtp = histTotalBet > 0 ? histTotalWin / histTotalBet : null;
  const historicalScatterRate = histTotalSpins > 0 ? histScatterHits / histTotalSpins : null;

  return {
    gameId,
    crossGameIsolationVerified: true,
    excludedForeignGameCount,
    priorSessionsCount: sameGameSessions.length,
    historicalTotals: {
      spins: histTotalSpins,
      totalBet: histTotalBet,
      totalWin: histTotalWin,
      rtp: historicalRtp,
      scatterHitRate: historicalScatterRate
    },
    currentSession: currentSummary,
    deltaVsHistorical:
      currentSummary && historicalRtp !== null
        ? {
            rtpDelta: currentSummary.observedRtp - historicalRtp,
            scatterRateDelta:
              historicalScatterRate !== null
                ? currentSummary.scatterHitRate - historicalScatterRate
                : null
          }
        : null,
    recentSameGameSessions: sameGameSessions.slice(-10)
  };
}
