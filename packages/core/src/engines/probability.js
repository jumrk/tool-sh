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

  // Track special events + all detected pay symbols + win-when-present metrics
  const eventStats = {
    Scatter: { totalCount: 0, spinHits: 0, lastHitSpin: -1, winningSpins: 0, sumWin: 0, sumNet: 0 },
    Wild: { totalCount: 0, spinHits: 0, lastHitSpin: -1, winningSpins: 0, sumWin: 0, sumNet: 0 },
    Bonus: { totalCount: 0, spinHits: 0, lastHitSpin: -1, winningSpins: 0, sumWin: 0, sumNet: 0 },
    FreeSpin: { totalCount: 0, spinHits: 0, lastHitSpin: -1, winningSpins: 0, sumWin: 0, sumNet: 0 },
    AnyWin: { totalCount: 0, spinHits: 0, lastHitSpin: -1, winningSpins: 0, sumWin: 0, sumNet: 0 }
  };

  /** @type {Record<string, { totalCount: number, spinHits: number, lastHitSpin: number, winningSpins: number, sumWin: number, sumNet: number }>} */
  const paySymbolStats = {};

  for (let idx = 0; idx < n; idx += 1) {
    const s = spins[idx];
    const effectiveCost = s.isBuyFeature && s.buyFeatureCost > 0 ? s.buyFeatureCost : s.betAmount;
    const netAmount = s.winAmount - effectiveCost;
    const isWin = s.winAmount > 0 ? 1 : 0;

    const detectedEntries =
      s.symbolsDetected && typeof s.symbolsDetected === 'object'
        ? Object.entries(s.symbolsDetected)
        : [];

    const findDetectedCount = (targetUpper) => {
      let total = 0;
      for (const [k, cnt] of detectedEntries) {
        if (cnt > 0 && k.toUpperCase() === targetUpper) {
          total += cnt;
        }
      }
      return total;
    };

    const scatterCnt = Math.max(s.scatterCount ?? 0, findDetectedCount('SCATTER'));
    const wildCnt = Math.max(s.wildCount ?? 0, findDetectedCount('WILD'));
    const bonusCnt = Math.max(s.bonusCount ?? 0, findDetectedCount('BONUS'));
    const fsTriggerCnt =
      (s.freeSpinCount ?? 0) > 0 && !s.isFreeSpin
        ? s.freeSpinCount
        : findDetectedCount('FREESPIN');

    const recordEvent = (stat, count) => {
      stat.totalCount += count;
      stat.spinHits += 1;
      stat.lastHitSpin = idx;
      if (isWin) stat.winningSpins += 1;
      stat.sumWin += s.winAmount;
      stat.sumNet += netAmount;
    };

    if (scatterCnt > 0) recordEvent(eventStats.Scatter, scatterCnt);
    if (wildCnt > 0) recordEvent(eventStats.Wild, wildCnt);
    if (bonusCnt > 0) recordEvent(eventStats.Bonus, bonusCnt);
    if (fsTriggerCnt > 0) recordEvent(eventStats.FreeSpin, fsTriggerCnt);
    if (isWin > 0) recordEvent(eventStats.AnyWin, 1);

    for (const [symName, count] of detectedEntries) {
      if (!count || count <= 0) continue;
      const upper = symName.toUpperCase();
      if (upper === 'SCATTER' || upper === 'WILD' || upper === 'BONUS' || upper === 'FREESPIN') {
        continue;
      }
      if (!paySymbolStats[symName]) {
        paySymbolStats[symName] = {
          totalCount: 0,
          spinHits: 0,
          lastHitSpin: -1,
          winningSpins: 0,
          sumWin: 0,
          sumNet: 0
        };
      }
      recordEvent(paySymbolStats[symName], count);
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

  const reserved = new Set(['SCATTER', 'WILD', 'BONUS', 'FREESPIN']);
  for (const [symName, stat] of Object.entries(paySymbolStats)) {
    if (reserved.has(symName.toUpperCase())) continue;
    symbols.push(
      buildEntry(symName, stat, 'pay', theoreticalSymbolProbs[symName] ?? null, null)
    );
  }

  const statLookup = {
    Scatter: eventStats.Scatter,
    Wild: eventStats.Wild,
    Bonus: eventStats.Bonus,
    FreeSpin: eventStats.FreeSpin,
    ...paySymbolStats
  };

  const perSymbolStats = symbols
    .filter((entry) => entry.symbol !== 'AnyWin')
    .map((entry) => {
      const raw = statLookup[entry.symbol] ?? {
        totalCount: entry.observed.totalCount,
        spinHits: entry.observed.spinHits,
        winningSpins: 0,
        sumWin: 0,
        sumNet: 0
      };
      const appearances = raw.spinHits;
      const appearanceRatePct = n > 0 ? Number(((appearances / n) * 100).toFixed(2)) : 0;
      const winRateWhenPresentPct =
        appearances > 0 ? Number(((raw.winningSpins / appearances) * 100).toFixed(2)) : 0;
      const avgWinWhenPresent =
        appearances > 0 ? Number((raw.sumWin / appearances).toFixed(4)) : 0;
      const avgNetWhenPresent =
        appearances > 0 ? Number((raw.sumNet / appearances).toFixed(4)) : 0;

      return {
        symbol: entry.symbol,
        category: entry.category,
        appearances,
        totalOccurrences: raw.totalCount,
        appearanceRatePct,
        winningSpinsWithSymbol: raw.winningSpins,
        winRateWhenPresentPct,
        avgWinWhenPresent,
        avgNetWhenPresent
      };
    });

  const perSymbolStatsMap = Object.fromEntries(perSymbolStats.map((s) => [s.symbol, s]));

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
    bySymbol: Object.fromEntries(symbols.map((item) => [item.symbol, item])),
    perSymbolStats,
    perSymbolStatsMap
  };
}

/**
 * Builds recent per-spin outcome history items (`ĂN` | `HÒA` | `KHÔNG ĂN`).
 *
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {Object} [options]
 * @param {number} [options.limit=50]
 */
export function buildSpinHistory(spins, options = {}) {
  const limit = Math.max(1, options.limit ?? 50);
  const recent = spins.slice(-limit).reverse();

  return recent.map((s) => {
    const cost = s.isBuyFeature && s.buyFeatureCost > 0 ? s.buyFeatureCost : s.betAmount;
    const netAmount = Number((s.winAmount - cost).toFixed(4));
    let outcomeLabel = 'KHÔNG ĂN';
    if (s.winAmount > 0 && netAmount > 0) {
      outcomeLabel = 'ĂN';
    } else if (s.winAmount > 0 && Math.abs(netAmount) < 1e-9) {
      outcomeLabel = 'HÒA';
    }

    const presentSet = new Set();
    if ((s.scatterCount ?? 0) > 0) presentSet.add('Scatter');
    if ((s.wildCount ?? 0) > 0) presentSet.add('Wild');
    if ((s.bonusCount ?? 0) > 0) presentSet.add('Bonus');
    if ((s.freeSpinCount ?? 0) > 0 && !s.isFreeSpin) presentSet.add('FreeSpin');
    if (s.symbolsDetected && typeof s.symbolsDetected === 'object') {
      for (const [sym, cnt] of Object.entries(s.symbolsDetected)) {
        if (cnt > 0) presentSet.add(sym);
      }
    }

    return {
      spinId: s.spinId ?? `${s.sessionId}#${s.spinIndex}`,
      spinIndex: s.spinIndex,
      betAmount: cost,
      winAmount: s.winAmount,
      netAmount,
      outcomeLabel,
      scatterCount: s.scatterCount ?? 0,
      symbolsPresent: [...presentSet],
      timestamp: s.timestamp
    };
  });
}

/**
 * Builds Beta-smoothed empirical forecast for the next spin with explicit RNG uncertainty.
 *
 * @param {Object} params
 * @param {Array<import('../types.js').SpinObservation>} params.spins
 * @param {Object} params.probability
 * @param {Object} params.rtpVolatility
 * @param {Object|null} [params.calibration]
 */
export function buildNextSpinForecast({ spins, probability, rtpVolatility, calibration = null }) {
  const n = spins.length;
  const anyWin = probability?.bySymbol?.AnyWin;
  const scatter = probability?.bySymbol?.Scatter;

  const winPrior =
    anyWin?.theoretical?.probability ??
    anyWin?.empirical?.probability ??
    0.28;
  const scatterPrior =
    scatter?.theoretical?.probability ??
    scatter?.empirical?.probability ??
    0.05;

  const winHits = anyWin?.observed?.spinHits ?? 0;
  const scatterHits = scatter?.observed?.spinHits ?? 0;

  const winPost = betaBinomialPosterior(winHits, n, winPrior, 20);
  const scatterPost = betaBinomialPosterior(scatterHits, n, scatterPrior, 20);

  const priorRtp = rtpVolatility?.theoreticalRtp ?? 0.96;
  const priorStrength = 20;
  const observedMeanMult = rtpVolatility?.meanMultiplier ?? priorRtp;
  const expectedPayoutMultiplier = Number(
    ((priorRtp * priorStrength + observedMeanMult * n) / (priorStrength + n)).toFixed(4)
  );

  return {
    spinCountObserved: n,
    estimatedWinProbPct: Number(((winPost.estimate ?? winPrior) * 100).toFixed(2)),
    estimatedScatterProbPct: Number(((scatterPost.estimate ?? scatterPrior) * 100).toFixed(2)),
    expectedPayoutMultiplier,
    winCredibleInterval95Pct: {
      lower: Number((winPost.lower * 100).toFixed(2)),
      upper: Number((winPost.upper * 100).toFixed(2))
    },
    scatterCredibleInterval95Pct: {
      lower: Number((scatterPost.lower * 100).toFixed(2)),
      upper: Number((scatterPost.upper * 100).toFixed(2))
    },
    calibrationBrierScore: calibration?.brierWin ?? null,
    calibrationBrierScatter: calibration?.brierScatter ?? null,
    calibrationError: calibration?.calibrationError ?? null,
    method: 'beta-binomial-empirical-smoothing',
    uncertaintyNote:
      'Đây là ước lượng thực nghiệm làm mịn Beta-Binomial từ dữ liệu đã quan sát; mỗi vòng quay RNG hoàn toàn độc lập, không mang tính dự đoán chắc chắn.'
  };
}
