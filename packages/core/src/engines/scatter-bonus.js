/**
 * @fileoverview Scatter & Bonus Analysis Engine.
 * Computes Scatter counts, drought (spins since last Scatter), historical & windowed
 * frequencies, Free Spin / Bonus triggers, Bonus payout statistics, and formal
 * hypothesis testing for the "sắp nổ Scatter" claim (rejecting Gambler's Fallacy).
 */

import {
  binomialTest,
  chiSquareGoodnessOfFit,
  describeSeries,
  runsTest,
  wilsonInterval
} from './statistical.js';

const MIN_HYPOTHESIS_SPINS = 25;

/**
 * Analyzes Scatter occurrences, droughts, bonus triggers, and tests whether
 * any statistically significant deviation from memoryless RNG exists.
 *
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {Object} [options]
 * @param {number|null} [options.theoreticalScatterProb]
 * @param {Object|null} [options.historicalProfile]
 */
export function analyzeScatterBonus(spins, options = {}) {
  const n = spins.length;
  const theoreticalScatterProb = options.theoreticalScatterProb ?? null;
  const historicalProfile = options.historicalProfile ?? null;

  let totalScatters = 0;
  let spinsWithScatter = 0;
  let lastScatterIdx = -1;
  let freeSpinTriggers = 0;
  let bonusTriggers = 0;

  /** @type {Array<number>} */
  const scatterHitIndices = [];
  /** @type {Array<number>} */
  const scatterIntervals = [];
  /** @type {Array<number>} */
  const scatterBinary = [];
  /** @type {Array<number>} */
  const bonusPayouts = [];
  /** @type {Array<number>} */
  const bonusMultipliers = [];

  for (let i = 0; i < n; i += 1) {
    const s = spins[i];
    const sc = s.scatterCount ?? 0;
    totalScatters += sc;

    const hit = sc > 0 ? 1 : 0;
    scatterBinary.push(hit);

    if (hit) {
      spinsWithScatter += 1;
      if (lastScatterIdx >= 0) {
        scatterIntervals.push(i - lastScatterIdx);
      }
      scatterHitIndices.push(i);
      lastScatterIdx = i;
    }

    if ((s.freeSpinCount ?? 0) > 0 && !s.isFreeSpin) {
      freeSpinTriggers += 1;
    }
    if ((s.bonusCount ?? 0) > 0 || s.isBuyFeature) {
      bonusTriggers += 1;
    }

    const isBonusPayoutSpin =
      ((s.bonusCount ?? 0) > 0 || (s.freeSpinCount ?? 0) > 0 || s.isFreeSpin || s.isBuyFeature) &&
      s.winAmount >= 0;

    if (isBonusPayoutSpin && ((s.freeSpinCount ?? 0) > 0 || s.isFreeSpin || s.isBuyFeature || (s.bonusCount ?? 0) >= 3)) {
      bonusPayouts.push(s.winAmount);
      const denom = s.isBuyFeature && s.buyFeatureCost > 0 ? s.buyFeatureCost : Math.max(1e-9, s.betAmount);
      if (denom > 0) {
        bonusMultipliers.push(s.winAmount / denom);
      }
    }
  }

  const spinsSinceLastScatter = lastScatterIdx >= 0 ? (n - 1) - lastScatterIdx : n;
  const scatterHitRate = n > 0 ? spinsWithScatter / n : 0;
  const scattersPerSpin = n > 0 ? totalScatters / n : 0;
  const hitRateCI = wilsonInterval(spinsWithScatter, n);

  const windowStats = (w) => {
    if (n === 0) {
      return { window: w, spins: 0, scatterHits: 0, totalScatters: 0, hitRate: 0, scattersPerSpin: 0 };
    }
    const slice = spins.slice(Math.max(0, n - w));
    const hits = slice.filter((s) => (s.scatterCount ?? 0) > 0).length;
    const sumSc = slice.reduce((acc, s) => acc + (s.scatterCount ?? 0), 0);
    return {
      window: w,
      spins: slice.length,
      scatterHits: hits,
      totalScatters: sumSc,
      hitRate: hits / slice.length,
      scattersPerSpin: sumSc / slice.length
    };
  };

  const windowedFrequency = {
    last20: windowStats(20),
    last50: windowStats(50),
    last100: windowStats(100)
  };

  const intervalStats = describeSeries(scatterIntervals);
  const bonusPayoutStats = describeSeries(bonusPayouts);
  const bonusMultiplierStats = describeSeries(bonusMultipliers);

  // Baseline p0 for hypothesis test: theoretical -> historical same-game -> observed
  const histSpins = historicalProfile?.totalSpins ?? 0;
  const histHits = historicalProfile?.totalScatterHits ?? 0;
  const historicalScatterRate = histSpins > 0 ? histHits / histSpins : null;

  const baselineProb =
    theoreticalScatterProb ??
    (histSpins >= 30 && historicalScatterRate > 0 ? historicalScatterRate : null) ??
    (n >= 20 && scatterHitRate > 0 ? scatterHitRate : null);

  // Run statistical tests for the "sắp nổ Scatter" claim
  const runs = runsTest(scatterBinary);
  const recentWin = windowedFrequency.last20;
  const recentBinomial =
    baselineProb && recentWin.spins >= 10
      ? binomialTest(recentWin.scatterHits, recentWin.spins, baselineProb, 'two-sided')
      : null;

  // Geometric memorylessness drought tail probability: P(Gap >= d) = (1 - p)^d
  const droughtTailProb =
    baselineProb && baselineProb > 0 && baselineProb < 1
      ? Math.pow(1 - baselineProb, spinsSinceLastScatter)
      : null;

  // Chi-square test on interval distribution vs Geometric(p) into 3 bins if >= 15 intervals
  let intervalChiSquare = null;
  if (baselineProb && baselineProb > 0 && baselineProb < 1 && scatterIntervals.length >= 15) {
    const q1 = Math.max(1, Math.round(1 / baselineProb));
    const q2 = q1 * 2;
    const obsBins = [0, 0, 0];
    for (const gap of scatterIntervals) {
      if (gap <= q1) obsBins[0] += 1;
      else if (gap <= q2) obsBins[1] += 1;
      else obsBins[2] += 1;
    }
    const pBin1 = 1 - Math.pow(1 - baselineProb, q1);
    const pBin2 = Math.pow(1 - baselineProb, q1) - Math.pow(1 - baselineProb, q2);
    const pBin3 = Math.pow(1 - baselineProb, q2);
    const totalI = scatterIntervals.length;
    intervalChiSquare = chiSquareGoodnessOfFit(obsBins, [
      totalI * pBin1,
      totalI * pBin2,
      totalI * pBin3
    ]);
  }

  let verdict = 'KHÔNG THỂ XÁC ĐỊNH TỪ VÒNG TRƯỚC';
  let cannotDetermineFromPriorSpins = true;
  let statisticalEvidence = false;
  let conclusion = '';

  if (n < MIN_HYPOTHESIS_SPINS || !baselineProb) {
    verdict = 'CHƯA ĐỦ DỮ LIỆU';
    cannotDetermineFromPriorSpins = true;
    conclusion =
      `Số mẫu hiện tại (${n} vòng) chưa đủ để kiểm định giả thuyết phân phối Scatter (tối thiểu ${MIN_HYPOTHESIS_SPINS} vòng). ` +
      'Không thể kết luận "sắp nổ Scatter" từ chuỗi vòng trước đó.';
  } else {
    const runsAnomaly = runs.adequateSample && runs.pValue < 0.05;
    const windowAnomaly = recentBinomial !== null && recentBinomial.pValue < 0.05;
    const chiAnomaly = intervalChiSquare !== null && !intervalChiSquare.lowExpectedWarning && intervalChiSquare.pValue < 0.05;

    statisticalEvidence = runsAnomaly || windowAnomaly || chiAnomaly;

    if (!statisticalEvidence) {
      verdict = 'KHÔNG THỂ XÁC ĐỊNH TỪ VÒNG TRƯỚC';
      cannotDetermineFromPriorSpins = true;
      conclusion =
        `Kiểm định Runs (p=${runs.pValue.toFixed(3)})` +
        (recentBinomial ? ` và Binomial 20 vòng gần nhất (p=${recentBinomial.pValue.toFixed(3)})` : '') +
        ` không cho thấy bằng chứng thống kê bác bỏ tính độc lập RNG. ` +
        `Dù đã qua ${spinsSinceLastScatter} vòng chưa ra Scatter, xác suất vòng tiếp theo vẫn không tăng (tính chất phi trí nhớ); không thể xác định "sắp nổ Scatter" từ lịch sử vòng trước.`;
    } else {
      verdict = 'CÓ SAI LỆCH PHÂN PHỐI QUAN SÁT (KHÔNG ĐẢM BẢO NỔ)';
      // Even when a past window deviates statistically, RNG cannot guarantee next spin
      cannotDetermineFromPriorSpins = true;
      conclusion =
        `Phát hiện sai lệch thống kê trong dữ liệu quan sát (Runs p=${runs.pValue.toFixed(3)}` +
        (recentBinomial ? `, Binomial p=${recentBinomial.pValue.toFixed(3)}` : '') +
        `). Tuy nhiên, do tính độc lập của máy chủ RNG và biến động mẫu hữu hạn, vẫn không thể khẳng định chắc chắn "sắp nổ Scatter" ở vòng kế tiếp.`;
    }
  }

  return {
    totalSpins: n,
    totalScatters,
    spinsWithScatter,
    spinsSinceLastScatter,
    scatterHitRate,
    scatterHitRateCI95: {
      lower: hitRateCI.lower,
      upper: hitRateCI.upper
    },
    scattersPerSpin,
    historicalFrequency: historicalScatterRate,
    windowedFrequency,
    scatterIntervals,
    intervalStats,
    freeSpinTriggers,
    bonusTriggers,
    bonusPayoutStats: {
      ...bonusPayoutStats,
      meanMultiplier: bonusMultiplierStats.mean,
      medianMultiplier: bonusMultiplierStats.median,
      maxMultiplier: bonusMultiplierStats.max
    },
    scatterReadyHypothesis: {
      claim: 'Sắp nổ Scatter',
      verdict,
      supportsDueClaim: false,
      cannotDetermineFromPriorSpins,
      statisticalEvidence,
      baselineProbUsed: baselineProb,
      droughtSpins: spinsSinceLastScatter,
      droughtTailProb,
      tests: {
        runsTest: runs,
        recentWindowBinomial: recentBinomial,
        intervalChiSquare
      },
      conclusion
    }
  };
}
