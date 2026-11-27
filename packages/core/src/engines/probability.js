/**
 * @fileoverview Probability & Symbol Statistics Engine.
 * Explicitly separates:
 *  1. theoretical probabilities (game spec / prior if known)
 *  2. empirical probabilities (historical same-game profile)
 *  3. observed probabilities (current session counts + Wilson CI)
 *  4. aiPrediction (Beta-Binomial posterior shrinkage estimate)
 *  5. indeterminableFactors (hidden RNG/reel factors)
 */

import { INDETERMINABLE_FACTORS_DEFAULT } from '../types.js';
import { wilsonInterval } from './statistical.js';

const DEFAULT_PRIOR_STRENGTH = 20;

/**
 * Computes Beta-Binomial posterior mean and approximate 95% interval.
 * @param {number} successes
 * @param {number} trials
 * @param {number|null} priorMean
 * @param {number} priorStrength
 */
function betaBinomialPosterior(successes, trials, priorMean, priorStrength = DEFAULT_PRIOR_STRENGTH) {
  if (trials <= 0 && (priorMean === null || priorMean === undefined)) {
    return {
      estimate: null,
      lower: 0,
      upper: 1,
      priorUsed: null,
      uncertaintyWidth: 1
    };
  }

  const p0 = priorMean !== null && priorMean !== undefined
    ? Math.max(1e-4, Math.min(1 - 1e-4, priorMean))
    : 0.5;
  const strength = priorMean !== null && priorMean !== undefined ? priorStrength : 2; // Jeffrey/Laplace weak prior when unknown

  const alpha = p0 * strength + successes;
  const beta = (1 - p0) * strength + Math.max(0, trials - successes);
  const total = alpha + beta;
  const mean = alpha / total;
  const sd = Math.sqrt((alpha * beta) / (total * total * (total + 1)));

  return {
    estimate: mean,
    lower: Math.max(0, mean - 1.96 * sd),
    upper: Math.min(1, mean + 1.96 * sd),
    priorUsed: priorMean !== null && priorMean !== undefined ? p0 : null,
    uncertaintyWidth: Math.min(1, 2 * 1.96 * sd)
  };
}

/**
 * Tracks symbol/event counts and probabilities for a single session.
 * Strictly isolated to the session's own gameId and that gameId's historical profile.
 *
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {Object} [options]
 * @param {string} [options.gameId]
 * @param {number|null} [options.theoreticalScatterProb]
 * @param {Record<string, number>|null} [options.theoreticalSymbolProbs]
 * @param {Object|null} [options.historicalProfile] - Must belong to the same gameId
 */
export function analyzeProbabilities(spins, options = {}) {
  const n = spins.length;
  const gameId = options.gameId ?? (spins[0]?.gameId ?? null);
  const historicalProfile =
    options.historicalProfile && (!gameId || options.historicalProfile.gameId === gameId)
      ? options.historicalProfile
      : null;

  const theoreticalScatterProb = options.theoreticalScatterProb ?? null;
  const theoreticalSymbolProbs = options.theoreticalSymbolProbs ?? {};

  // Track special events + all detected pay symbols
  const eventStats = {
    Scatter: { totalCount: 0, spinHits: 0, lastHitSpin: -1 },
    Wild: { totalCount: 0, spinHits: 0, lastHitSpin: -1 },
    Bonus: { totalCount: 0, spinHits: 0, lastHitSpin: -1 },
    FreeSpin: { totalCount: 0, spinHits: 0, lastHitSpin: -1 },
    AnyWin: { totalCount: 0, spinHits: 0, lastHitSpin: -1 }
  };

  /** @type {Record<string, { totalCount: number, spinHits: number, lastHitSpin: number }>} */
  const paySymbolStats = {};

  for (let idx = 0; idx < n; idx += 1) {
    const s = spins[idx];
    const scatterCnt = s.scatterCount ?? 0;
    const wildCnt = s.wildCount ?? 0;
    const bonusCnt = s.bonusCount ?? 0;
    const fsTrigger = (s.freeSpinCount ?? 0) > 0 && !s.isFreeSpin ? 1 : 0;
    const isWin = s.winAmount > 0 ? 1 : 0;

    if (scatterCnt > 0) {
      eventStats.Scatter.totalCount += scatterCnt;
      eventStats.Scatter.spinHits += 1;
      eventStats.Scatter.lastHitSpin = idx;
    }
    if (wildCnt > 0) {
      eventStats.Wild.totalCount += wildCnt;
      eventStats.Wild.spinHits += 1;
      eventStats.Wild.lastHitSpin = idx;
    }
    if (bonusCnt > 0) {
      eventStats.Bonus.totalCount += bonusCnt;
      eventStats.Bonus.spinHits += 1;
      eventStats.Bonus.lastHitSpin = idx;
    }
    if (fsTrigger > 0) {
      eventStats.FreeSpin.totalCount += s.freeSpinCount;
      eventStats.FreeSpin.spinHits += 1;
      eventStats.FreeSpin.lastHitSpin = idx;
    }
    if (isWin > 0) {
      eventStats.AnyWin.totalCount += 1;
      eventStats.AnyWin.spinHits += 1;
      eventStats.AnyWin.lastHitSpin = idx;
    }

    if (s.symbolsDetected && typeof s.symbolsDetected === 'object') {
      for (const [symName, count] of Object.entries(s.symbolsDetected)) {
        if (!count || count <= 0) continue;
        if (!paySymbolStats[symName]) {
          paySymbolStats[symName] = { totalCount: 0, spinHits: 0, lastHitSpin: -1 };
        }
        paySymbolStats[symName].totalCount += count;
        paySymbolStats[symName].spinHits += 1;
        paySymbolStats[symName].lastHitSpin = idx;
      }
    }
  }

  const histTotalSpins = historicalProfile?.totalSpins ?? 0;
  const buildEntry = (name, stat, category, theoreticalProb, historicalHitRate) => {
    const observedRate = n > 0 ? stat.spinHits / n : 0;
    const avgPerSpin = n > 0 ? stat.totalCount / n : 0;
    const wilson = wilsonInterval(stat.spinHits, n);
    const spinsSinceLast = stat.lastHitSpin >= 0 ? (n - 1) - stat.lastHitSpin : n;
    const prior = theoreticalProb ?? historicalHitRate ?? null;
    const posterior = betaBinomialPosterior(stat.spinHits, n, prior);

    return {
      symbol: name,
      category,
      theoretical: {
        probability: theoreticalProb,
        available: theoreticalProb !== null && theoreticalProb !== undefined
      },
      empirical: {
        gameId,
        historicalSpins: histTotalSpins,
        probability: historicalHitRate
      },
      observed: {
        spins: n,
        totalCount: stat.totalCount,
        spinHits: stat.spinHits,
        hitFrequency: observedRate,
        perSpinAverage: avgPerSpin,
        spinsSinceLast,
        confidenceInterval95: {
          lower: wilson.lower,
          upper: wilson.upper
        }
      },
      aiPrediction: {
        estimatedNextSpinHitProb: posterior.estimate,
        credibleInterval95: {
          lower: posterior.lower,
          upper: posterior.upper
        },
        uncertaintyWidth: posterior.uncertaintyWidth,
        method: 'beta-binomial-shrinkage',
        note: 'Ước lượng hậu nghiệm cho vòng tiếp theo; các vòng RNG độc lập, không có giá trị dự báo chắc chắn.'
      }
    };
  };

  const histScatterProb =
    histTotalSpins > 0 && historicalProfile.totalScatterHits !== undefined
      ? historicalProfile.totalScatterHits / histTotalSpins
      : null;

  const symbols = [
    buildEntry('Scatter', eventStats.Scatter, 'special', theoreticalScatterProb, histScatterProb),
    buildEntry('Wild', eventStats.Wild, 'special', theoreticalSymbolProbs.Wild ?? null, null),
    buildEntry('Bonus', eventStats.Bonus, 'special', theoreticalSymbolProbs.Bonus ?? null, null),
    buildEntry('FreeSpin', eventStats.FreeSpin, 'feature', theoreticalSymbolProbs.FreeSpin ?? null, null),
    buildEntry('AnyWin', eventStats.AnyWin, 'outcome', theoreticalSymbolProbs.AnyWin ?? null, null)
  ];

  const reserved = new Set(['SCATTER', 'WILD', 'BONUS']);
  for (const [symName, stat] of Object.entries(paySymbolStats)) {
    if (reserved.has(symName.toUpperCase())) continue;
    symbols.push(
      buildEntry(symName, stat, 'pay', theoreticalSymbolProbs[symName] ?? null, null)
    );
  }

  return {
    gameId,
    totalSpins: n,
    epistemicLayers: {
      theoretical: 'Xác suất lý thuyết từ thông số trò chơi (nếu nhà phát hành công bố)',
      empirical: 'Xác suất thực nghiệm lịch sử riêng của cùng gameId',
      observed: 'Tần suất quan sát trực tiếp trong phiên hiện tại kèm khoảng tin cậy Wilson 95%',
      aiPrediction: 'Ước lượng AI hiệu chỉnh Beta-Binomial (không vượt qua tính ngẫu nhiên RNG)',
      indeterminableFactors: [...INDETERMINABLE_FACTORS_DEFAULT]
    },
    indeterminableFactors: [...INDETERMINABLE_FACTORS_DEFAULT],
    symbols,
    bySymbol: Object.fromEntries(symbols.map((item) => [item.symbol, item]))
  };
}
