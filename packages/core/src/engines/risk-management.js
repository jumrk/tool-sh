/**
 * @fileoverview Baccarat Risk Management & Anti-Martingale Bankroll Protection Engine.
 * Enforces stop-loss, take-profit, fractional bet sizing <= 2% of bankroll,
 * and strictly blocks Martingale doubling after losses.
 */

import { normalCdf } from './statistical.js';

export const DEFAULT_STOP_LOSS_PCT = 0.3;
export const DEFAULT_MAX_BET_FRACTION = 0.02;
export const DEFAULT_SAFE_BET_FRACTION = 0.01;

const CHIP_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/**
 * Rounds a bet amount to clean practical chip denominations without exceeding `maxCap`.
 * @param {number} amount
 * @param {number|null} [maxCap=null]
 * @returns {number}
 */
export function roundToPracticalChip(amount, maxCap = null) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const target = maxCap !== null && maxCap > 0 ? Math.min(amount, maxCap) : amount;
  if (target <= 0) return 0;

  const exp = Math.floor(Math.log10(target));
  const mag = Math.pow(10, exp);
  const candidates = [
    ...CHIP_STEPS.map((s) => Number((s * mag * 0.1).toPrecision(6))),
    ...CHIP_STEPS.map((s) => Number((s * mag).toPrecision(6)))
  ].filter((v) => v > 0);

  const bounded = maxCap !== null && maxCap > 0
    ? candidates.filter((c) => c <= maxCap + 1e-9)
    : candidates;
  const pool = bounded.length > 0 ? bounded : candidates;

  let best = pool[0];
  let bestDist = Math.abs(pool[0] - target);
  for (let i = 1; i < pool.length; i += 1) {
    const d = Math.abs(pool[i] - target);
    if (d < bestDist) {
      best = pool[i];
      bestDist = d;
    }
  }
  return maxCap !== null && maxCap > 0 && best > maxCap ? Number(maxCap.toFixed(4)) : best;
}

/**
 * Evaluates bankroll risk, drawdown, loss streaks, and safe flat/fractional bet sizing.
 * NEVER doubles or increases bets to chase losses (Martingale strictly forbidden).
 *
 * @param {Object} params
 * @param {Array<import('../types.js').BaccaratHandObservation>} params.hands
 * @param {number} params.initialBankroll
 * @param {number} params.currentBankroll
 * @param {number} params.currentBet
 * @param {number} params.baseBet
 * @param {number} [params.stopLossPct]
 * @param {number|null} [params.takeProfitPct]
 * @param {number} [params.maxBetFraction]
 * @param {Object} params.shoeProbability
 */
export function evaluateRiskManagement({
  hands,
  initialBankroll,
  currentBankroll,
  currentBet,
  baseBet,
  stopLossPct = DEFAULT_STOP_LOSS_PCT,
  takeProfitPct = null,
  maxBetFraction = DEFAULT_MAX_BET_FRACTION,
  shoeProbability
}) {
  const n = hands.length;
  let peakBankroll = initialBankroll;
  let maxDrawdownPct = 0;
  let running = initialBankroll;
  let currentLossStreak = 0;
  let maxLossStreak = 0;
  let totalWagered = 0;
  let totalReturned = 0;

  for (const h of hands) {
    running =
      h.balanceAfter > 0 || h.balanceBefore > 0
        ? h.balanceAfter
        : Math.max(0, running - h.betAmount + h.winAmount);
    if (running > peakBankroll) peakBankroll = running;
    const ddPct = peakBankroll > 0 ? Math.max(0, (peakBankroll - running) / peakBankroll) : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    if (h.betAmount > 0 && h.betSide) {
      totalWagered += h.betAmount;
      totalReturned += h.winAmount;
      if (h.outcome === 'T' && h.betSide !== 'T') {
        // Push on Tie does not reset or increment loss streak
      } else if (h.winAmount < h.betAmount) {
        currentLossStreak += 1;
        if (currentLossStreak > maxLossStreak) maxLossStreak = currentLossStreak;
      } else {
        currentLossStreak = 0;
      }
    }
  }

  const netProfitLoss = currentBankroll - initialBankroll;
  const currentDrawdownPct =
    peakBankroll > 0 ? Math.max(0, (peakBankroll - currentBankroll) / peakBankroll) : 0;
  const lossFromInitialPct =
    initialBankroll > 0 ? Math.max(0, (initialBankroll - currentBankroll) / initialBankroll) : 0;
  const gainFromInitialPct =
    initialBankroll > 0 ? Math.max(0, (currentBankroll - initialBankroll) / initialBankroll) : 0;

  const stopLossAmount = initialBankroll * (1 - stopLossPct);
  const takeProfitAmount = takeProfitPct !== null ? initialBankroll * (1 + takeProfitPct) : null;

  const bankrollDepleted = currentBankroll <= 0 || (currentBet > 0 && currentBankroll < Math.min(currentBet, baseBet));
  const stopLossReached = initialBankroll > 0 && lossFromInitialPct >= stopLossPct;
  const takeProfitReached = takeProfitAmount !== null && currentBankroll >= takeProfitAmount;

  const maxSafeBet = Math.max(0, Number((currentBankroll * maxBetFraction).toFixed(4)));
  const ddFactor = Math.max(0.5, 1 - currentDrawdownPct * 1.5);
  const safeMin = roundToPracticalChip(currentBankroll * 0.005 * ddFactor, maxSafeBet);
  const safeMax = Math.max(
    safeMin,
    roundToPracticalChip(currentBankroll * 0.015 * ddFactor, maxSafeBet)
  );
  const safeBetRange = currentBankroll > 0 ? { min: safeMin, max: safeMax } : { min: 0, max: 0 };

  // Risk of ruin over next 60 hands at active bet (Baccarat unit SD ~ 0.95)
  const activeBet = currentBet > 0 ? currentBet : baseBet;
  const bestEv = Math.max(
    (shoeProbability?.evComparison?.bankerEvPct ?? -1.06) / 100,
    (shoeProbability?.evComparison?.playerEvPct ?? -1.24) / 100
  );
  const horizon = 60;
  let riskOfRuin = 0;
  if (currentBankroll <= 0) {
    riskOfRuin = 1;
  } else if (activeBet > 0) {
    const mu = activeBet * bestEv;
    const sd = activeBet * 0.95;
    const muH = mu * horizon;
    const sigmaH = sd * Math.sqrt(horizon);
    const pEnd = normalCdf((-currentBankroll - muH) / sigmaH);
    const reflected =
      Math.exp((2 * mu * currentBankroll) / (sd * sd)) *
      normalCdf((-currentBankroll + muH) / sigmaH);
    riskOfRuin = Math.max(0, Math.min(1, pEnd + (Number.isFinite(reflected) ? reflected : 0)));
  }

  const currentBetRatio = currentBankroll > 0 ? activeBet / currentBankroll : Infinity;
  const shouldStopSession = bankrollDepleted || stopLossReached || takeProfitReached || riskOfRuin >= 0.65;
  const shouldReduceBet =
    !shouldStopSession &&
    (currentBetRatio > maxBetFraction || currentDrawdownPct >= 0.15 || currentLossStreak >= 4);

  // Hard anti-Martingale invariant: NEVER increase bet after losses!
  const martingaleBlocked = true;
  const increaseAfterLossAllowed = false;

  let recommendedBetAmount = activeBet;
  if (shouldStopSession) {
    recommendedBetAmount = 0;
  } else if (shouldReduceBet) {
    const target = Math.min(activeBet * 0.6, safeBetRange.max > 0 ? safeBetRange.max : activeBet * 0.6);
    recommendedBetAmount = roundToPracticalChip(
      Math.max(safeBetRange.min, target),
      maxSafeBet || null
    );
  } else if (maxSafeBet > 0 && activeBet > maxSafeBet) {
    recommendedBetAmount = roundToPracticalChip(safeBetRange.max, maxSafeBet);
  } else {
    recommendedBetAmount = roundToPracticalChip(activeBet, maxSafeBet || null);
  }

  let riskLevel = 'LOW';
  if (shouldStopSession || riskOfRuin >= 0.5 || lossFromInitialPct >= stopLossPct * 0.9) {
    riskLevel = 'CRITICAL';
  } else if (shouldReduceBet || riskOfRuin >= 0.25 || currentDrawdownPct >= 0.12) {
    riskLevel = 'HIGH';
  } else if (currentDrawdownPct >= 0.06 || currentBetRatio > DEFAULT_SAFE_BET_FRACTION) {
    riskLevel = 'MODERATE';
  }

  const warnings = [];
  if (bankrollDepleted) {
    warnings.push('Số dư không đủ cho mức cược tối thiểu hoặc đã cạn vốn.');
  }
  if (stopLossReached) {
    warnings.push(
      `Đã chạm ngưỡng cắt lỗ phiên (${(lossFromInitialPct * 100).toFixed(1)}% >= ${(stopLossPct * 100).toFixed(0)}%).`
    );
  }
  if (takeProfitReached) {
    warnings.push(
      `Đã đạt mục tiêu chốt lời phiên (+${(gainFromInitialPct * 100).toFixed(1)}%).`
    );
  }
  if (currentBetRatio > maxBetFraction && !bankrollDepleted) {
    warnings.push(
      `Mức cược chiếm ${(currentBetRatio * 100).toFixed(2)}% vốn, vượt giới hạn an toàn ${(maxBetFraction * 100).toFixed(1)}%.`
    );
  }
  if (currentLossStreak >= 3) {
    warnings.push(
      `Đang có chuỗi ${currentLossStreak} ván thua; tuyệt đối không gấp thếp (Martingale) vì không làm thay đổi xác suất thắng.`
    );
  }

  return {
    totalHands: n,
    totalWagered,
    totalReturned,
    initialBankroll,
    currentBankroll,
    peakBankroll,
    netProfitLoss,
    lossFromInitialPct,
    gainFromInitialPct,
    currentDrawdownPct,
    maxDrawdownPct,
    stopLossPct,
    stopLossAmount,
    takeProfitPct,
    takeProfitAmount,
    stopLossReached,
    takeProfitReached,
    bankrollDepleted,
    currentBet: activeBet,
    currentBetRatio,
    maxBetFraction,
    maxSafeBet,
    safeBetRange,
    recommendedBetAmount,
    currentLossStreak,
    maxLossStreak,
    martingaleBlocked,
    increaseAfterLossAllowed,
    shouldStopSession,
    shouldReduceBet,
    riskOfRuin,
    bankrollSurvivalProbability: 1 - riskOfRuin,
    riskLevel,
    warnings
  };
}
