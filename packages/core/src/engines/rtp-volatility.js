/**
 * @fileoverview RTP, Volatility, Drawdown & Bankroll Survival / Risk of Ruin Engine.
 */

import { DATA_ADEQUACY_LEVELS } from '../types.js';
import {
  mean,
  normalCdf,
  normalInterval,
  stdDev,
  wilsonInterval
} from './statistical.js';

/**
 * Classifies volatility based on per-spin payout multiplier standard deviation.
 * @param {number} sd
 * @returns {'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME'}
 */
function classifyVolatility(sd) {
  if (sd < 2) return 'LOW';
  if (sd < 5) return 'MEDIUM';
  if (sd < 10) return 'HIGH';
  return 'EXTREME';
}

/**
 * Estimates sample adequacy for RTP inference given observed variance.
 * @param {number} n
 * @param {number} requiredSpins
 * @returns {import('../types.js').DataAdequacyLevel}
 */
function classifyRtpAdequacy(n, requiredSpins) {
  if (n < 20) return DATA_ADEQUACY_LEVELS[0]; // INSUFFICIENT
  if (n < 50) return DATA_ADEQUACY_LEVELS[1]; // LOW
  if (n < Math.max(150, requiredSpins * 0.5)) return DATA_ADEQUACY_LEVELS[2]; // MODERATE
  return DATA_ADEQUACY_LEVELS[3]; // ADEQUATE
}

/**
 * Computes RTP, volatility, drawdown, and bankroll survival probabilities.
 *
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {Object} [options]
 * @param {number} [options.initialBankroll]
 * @param {number|null} [options.theoreticalRtp]
 * @param {number} [options.baseBet]
 * @param {number} [options.horizonSpins=100]
 */
export function analyzeRtpVolatility(spins, options = {}) {
  const n = spins.length;
  const initialBankroll =
    options.initialBankroll ??
    (n > 0 ? spins[0].balanceBefore : 0);
  const theoreticalRtp = options.theoreticalRtp ?? null;
  const horizonSpins = options.horizonSpins ?? 100;

  let totalBet = 0;
  let totalWin = 0;
  let hits = 0;
  let bigWins = 0;
  let megaWins = 0;

  const multipliers = [];
  let peakBankroll = initialBankroll;
  let maxDrawdown = 0;
  let maxDrawdownPct = 0;
  let runningBalance = initialBankroll;

  const balanceSeries = [];

  for (let i = 0; i < n; i += 1) {
    const s = spins[i];
    totalBet += s.betAmount;
    totalWin += s.winAmount;

    const mult = s.betAmount > 0 ? s.winAmount / s.betAmount : 0;
    multipliers.push(mult);
    if (s.winAmount > 0) hits += 1;
    if (mult >= 10) bigWins += 1;
    if (mult >= 50) megaWins += 1;

    runningBalance =
      s.balanceAfter > 0 || s.balanceBefore > 0
        ? s.balanceAfter
        : Math.max(0, runningBalance - s.betAmount + s.winAmount);

    if (runningBalance > peakBankroll) {
      peakBankroll = runningBalance;
    }
    const dd = Math.max(0, peakBankroll - runningBalance);
    const ddPct = peakBankroll > 0 ? dd / peakBankroll : 0;
    if (dd > maxDrawdown) maxDrawdown = dd;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    const cumulativeRtp = totalBet > 0 ? totalWin / totalBet : 0;
    balanceSeries.push({
      spinIndex: s.spinIndex,
      balance: runningBalance,
      cumulativeRtp
    });
  }

  const currentBankroll = n > 0 ? runningBalance : initialBankroll;
  const currentDrawdown = Math.max(0, peakBankroll - currentBankroll);
  const currentDrawdownPct = peakBankroll > 0 ? currentDrawdown / peakBankroll : 0;

  const observedRtp = totalBet > 0 ? totalWin / totalBet : 0;
  const rtpDifference =
    theoreticalRtp !== null && theoreticalRtp !== undefined
      ? observedRtp - theoreticalRtp
      : null;

  // Weighted per-spin RTP series (multipliers)
  const multMean = n > 0 ? mean(multipliers) : 0;
  const multSd = n > 1 ? stdDev(multipliers, 1) : 0;
  const rtpInterval = normalInterval(observedRtp, multSd, n);

  // Required spins for +/- 5% RTP margin at 95% confidence: n >= (1.96 * sd / 0.05)^2
  const effectiveSd = multSd > 0 ? multSd : 2.5;
  const requiredSpinsFor5PctCI = Math.ceil(Math.pow((1.96 * effectiveSd) / 0.05, 2));
  const sampleAdequacy = classifyRtpAdequacy(n, requiredSpinsFor5PctCI);

  const hitRateCI = wilsonInterval(hits, n);
  const volatilityClass = classifyVolatility(effectiveSd);

  // Bankroll survival & risk of ruin over next `horizonSpins` using conservative drift-diffusion
  const activeBet =
    n > 0
      ? spins[n - 1].betAmount
      : (options.baseBet ?? 1);
  const expectedRtpForDrift = theoreticalRtp ?? (n >= 50 ? Math.min(1.0, observedRtp) : 0.96);
  const driftPerSpin = activeBet * (expectedRtpForDrift - 1);
  const sdPerSpin = activeBet * effectiveSd;

  let riskOfRuin = 0;
  if (currentBankroll <= 0) {
    riskOfRuin = 1;
  } else if (activeBet > 0 && sdPerSpin > 0) {
    // Normal approximation for ruin at horizon H + immediate bet affordability check
    const muH = driftPerSpin * horizonSpins;
    const sigmaH = sdPerSpin * Math.sqrt(horizonSpins);
    const zRuin = (-currentBankroll - muH) / sigmaH;
    const pEndBelowZero = normalCdf(zRuin);
    // Reflection principle approximation for hitting 0 before horizon H
    const reflected =
      Math.exp((2 * driftPerSpin * currentBankroll) / (sdPerSpin * sdPerSpin)) *
      normalCdf((-currentBankroll + muH) / sigmaH);
    const pHitZero = Math.min(1, Math.max(pEndBelowZero, pEndBelowZero + (Number.isFinite(reflected) ? reflected : 0)));
    riskOfRuin = Math.max(0, Math.min(1, pHitZero));
  }
  const bankrollSurvivalProbability = 1 - riskOfRuin;

  return {
    totalSpins: n,
    totalBet,
    totalWin,
    netProfit: totalWin - totalBet,
    initialBankroll,
    currentBankroll,
    peakBankroll,
    observedRtp,
    theoreticalRtp,
    rtpDifference,
    rtpStandardError: rtpInterval.standardError,
    rtpConfidenceInterval95: {
      lower: Math.max(0, rtpInterval.lower),
      upper: rtpInterval.upper
    },
    requiredSpinsFor5PctCI,
    sampleAdequacy,
    volatilityIndex: multSd,
    volatilityClass,
    meanMultiplier: multMean,
    hitRate: n > 0 ? hits / n : 0,
    hitRateCI95: { lower: hitRateCI.lower, upper: hitRateCI.upper },
    bigWinRate: n > 0 ? bigWins / n : 0,
    megaWinRate: n > 0 ? megaWins / n : 0,
    maxDrawdown,
    maxDrawdownPct,
    currentDrawdown,
    currentDrawdownPct,
    horizonSpins,
    riskOfRuin,
    bankrollSurvivalProbability,
    balanceSeries
  };
}
