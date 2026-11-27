/**
 * @fileoverview Pattern & Trend Descriptive Engine.
 * Moving-window trend analysis, phase-shift detection, streak/cluster recognition.
 * Strictly descriptive — never claims predictive determinism over RNG spins.
 */

import { describeSeries, mean, stdDev, variance } from './statistical.js';

/**
 * Computes moving-window metrics on the trailing `windowSize` spins.
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {number} windowSize
 */
function computeWindowMetrics(spins, windowSize) {
  if (spins.length === 0) {
    return {
      windowSize,
      actualCount: 0,
      hitRate: 0,
      avgMultiplier: 0,
      rtp: 0,
      netProfit: 0
    };
  }
  const slice = spins.slice(Math.max(0, spins.length - windowSize));
  let totalBet = 0;
  let totalWin = 0;
  let hits = 0;
  const multipliers = [];
  for (const s of slice) {
    totalBet += s.betAmount;
    totalWin += s.winAmount;
    if (s.winAmount > 0) hits += 1;
    multipliers.push(s.betAmount > 0 ? s.winAmount / s.betAmount : 0);
  }
  return {
    windowSize,
    actualCount: slice.length,
    hitRate: hits / slice.length,
    avgMultiplier: mean(multipliers),
    rtp: totalBet > 0 ? totalWin / totalBet : 0,
    netProfit: totalWin - totalBet
  };
}

/**
 * Analyzes descriptive streaks, clusters, and moving-window shifts.
 * @param {Array<import('../types.js').SpinObservation>} spins
 */
export function analyzePatternTrend(spins) {
  const n = spins.length;
  const multipliers = spins.map((s) => (s.betAmount > 0 ? s.winAmount / s.betAmount : 0));
  const winsBinary = spins.map((s) => (s.winAmount > 0 ? 1 : 0));

  let currentWinStreak = 0;
  let currentLossStreak = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;

  let runWin = 0;
  let runLoss = 0;
  for (let i = 0; i < n; i += 1) {
    if (winsBinary[i] === 1) {
      runWin += 1;
      runLoss = 0;
      if (runWin > maxWinStreak) maxWinStreak = runWin;
    } else {
      runLoss += 1;
      runWin = 0;
      if (runLoss > maxLossStreak) maxLossStreak = runLoss;
    }
  }
  currentWinStreak = runWin;
  currentLossStreak = runLoss;

  // Cluster / dispersion index (Fano factor of wins across 10-spin blocks)
  const blockSize = 10;
  const blockWinCounts = [];
  for (let i = 0; i + blockSize <= n; i += blockSize) {
    let cnt = 0;
    for (let j = i; j < i + blockSize; j += 1) {
      cnt += winsBinary[j];
    }
    blockWinCounts.push(cnt);
  }
  const fanoFactor =
    blockWinCounts.length >= 2 && mean(blockWinCounts) > 0
      ? variance(blockWinCounts, 1) / mean(blockWinCounts)
      : 1;

  const movingWindows = {
    w10: computeWindowMetrics(spins, 10),
    w30: computeWindowMetrics(spins, 30),
    w50: computeWindowMetrics(spins, 50)
  };

  // Phase shift: compare recent 15 spins vs prior spins
  let phaseShift = {
    detected: false,
    label: 'CHƯA ĐỦ MẪU',
    zScore: 0,
    recentHitRate: movingWindows.w10.hitRate,
    baselineHitRate: n > 0 ? winsBinary.reduce((a, b) => a + b, 0) / n : 0
  };

  if (n >= 30) {
    const recentLen = 15;
    const recentSlice = multipliers.slice(n - recentLen);
    const baselineSlice = multipliers.slice(0, n - recentLen);
    const baseMean = mean(baselineSlice);
    const baseSd = stdDev(baselineSlice, 1);
    const recentMean = mean(recentSlice);
    const se = baseSd > 0 ? baseSd / Math.sqrt(recentLen) : 0;
    const z = se > 0 ? (recentMean - baseMean) / se : 0;

    let label = 'ỔN ĐỊNH';
    let detected = false;
    if (z >= 1.96) {
      label = 'BIẾN ĐỘNG TĂNG TẠM THỜI (MÔ TẢ)';
      detected = true;
    } else if (z <= -1.96) {
      label = 'BIẾN ĐỘNG GIẢM TẠM THỜI (MÔ TẢ)';
      detected = true;
    }

    phaseShift = {
      detected,
      label,
      zScore: z,
      recentMeanMultiplier: recentMean,
      baselineMeanMultiplier: baseMean,
      recentHitRate: mean(winsBinary.slice(n - recentLen)),
      baselineHitRate: mean(winsBinary.slice(0, n - recentLen))
    };
  }

  return {
    totalSpins: n,
    predictiveDeterminism: false,
    disclaimer:
      'Phân tích chuỗi thắng/thua và xu hướng cửa sổ trượt chỉ mô tả dữ liệu quá khứ; không có khả năng dự đoán chắc chắn kết quả vòng quay RNG tiếp theo.',
    movingWindows,
    streaks: {
      currentWinStreak,
      currentLossStreak,
      maxWinStreak,
      maxLossStreak
    },
    clustering: {
      blockSize,
      blocksAnalyzed: blockWinCounts.length,
      fanoFactor,
      interpretation:
        blockWinCounts.length < 2
          ? 'Chưa đủ block 10 vòng để đo độ tụ cụm.'
          : fanoFactor > 1.5
            ? 'Quan sát có sự tụ cụm biến động trong quá khứ (hồi cứu).'
            : 'Phân bố trúng thưởng theo block phù hợp biến động ngẫu nhiên.'
    },
    phaseShift,
    multiplierDistribution: describeSeries(multipliers)
  };
}
