/**
 * @fileoverview Risk Management & Budget Protection Engine.
 * Enforces stop-loss, fractional bet sizing, bankroll protection,
 * and strictly blocks Gambler's Fallacy / Martingale loss-chasing bet increases.
 */

export const DEFAULT_STOP_LOSS_PCT = 0.35;
export const DEFAULT_MAX_BET_FRACTION = 0.02; // 2% of current bankroll
export const DEFAULT_SAFE_BET_FRACTION = 0.01; // 1% target fractional unit

/**
 * Evaluates risk constraints and safe bet sizing.
 * NEVER assumes increasing bet after losses improves win probability.
 *
 * @param {Object} params
 * @param {number} params.initialBankroll
 * @param {number} params.currentBankroll
 * @param {number} params.currentBet
 * @param {number} params.baseBet
 * @param {number} [params.stopLossPct]
 * @param {number|null} [params.stopWinPct]
 * @param {number} [params.maxBetFraction]
 * @param {Object} params.rtpVolatility
 * @param {Object} params.patternTrend
 * @param {string} params.dataAdequacy
 */
export function evaluateRiskManagement({
  initialBankroll,
  currentBankroll,
  currentBet,
  baseBet,
  stopLossPct = DEFAULT_STOP_LOSS_PCT,
  stopWinPct = null,
  maxBetFraction = DEFAULT_MAX_BET_FRACTION,
  rtpVolatility,
  patternTrend,
  dataAdequacy
}) {
  const netProfitLoss = currentBankroll - initialBankroll;
  const lossFromInitialPct =
    initialBankroll > 0 ? Math.max(0, (initialBankroll - currentBankroll) / initialBankroll) : 0;
  const gainFromInitialPct =
    initialBankroll > 0 ? Math.max(0, (currentBankroll - initialBankroll) / initialBankroll) : 0;

  const stopLossAmount = initialBankroll * (1 - stopLossPct);
  const stopWinAmount = stopWinPct !== null ? initialBankroll * (1 + stopWinPct) : null;

  const bankrollDepleted = currentBankroll <= 0 || currentBankroll < currentBet;
  const stopLossReached = initialBankroll > 0 && lossFromInitialPct >= stopLossPct;
  const stopWinReached = stopWinAmount !== null && currentBankroll >= stopWinAmount;

  const currentBetRatio = currentBankroll > 0 ? currentBet / currentBankroll : Infinity;
  const maxSafeBet = Math.max(0, Number((currentBankroll * maxBetFraction).toFixed(4)));
  const conservativeBet = Math.max(0, Number((currentBankroll * DEFAULT_SAFE_BET_FRACTION).toFixed(4)));

  const currentLossStreak = patternTrend?.streaks?.currentLossStreak ?? 0;
  const riskOfRuin = rtpVolatility?.riskOfRuin ?? 0;
  const currentDrawdownPct = rtpVolatility?.currentDrawdownPct ?? 0;
  const totalSpins = rtpVolatility?.totalSpins ?? 0;

  // Hard anti-Gambler's-Fallacy / anti-Martingale invariant:
  // If the player is on a losing streak OR in net loss OR in drawdown, NEVER allow increasing bet!
  const inDrawdownOrLoss = netProfitLoss <= 0 || currentLossStreak >= 2 || currentDrawdownPct > 0.08;
  const increaseAfterLossAllowed = false;

  const shouldStopSession = bankrollDepleted || stopLossReached || stopWinReached || riskOfRuin >= 0.65;
  const shouldReduceBet =
    !shouldStopSession &&
    (currentBetRatio > maxBetFraction ||
      currentDrawdownPct >= 0.2 ||
      riskOfRuin >= 0.3 ||
      (currentLossStreak >= 8 && currentBet > conservativeBet));

  const sufficientDataForIncrease = dataAdequacy === 'MODERATE' || dataAdequacy === 'ADEQUATE';
  const canConsiderIncrease =
    !shouldStopSession &&
    !shouldReduceBet &&
    !inDrawdownOrLoss &&
    sufficientDataForIncrease &&
    totalSpins >= 40 &&
    gainFromInitialPct >= 0.15 &&
    riskOfRuin < 0.15 &&
    currentBet < maxSafeBet * 0.75;

  let recommendedBet = currentBet;
  if (shouldStopSession) {
    recommendedBet = 0;
  } else if (shouldReduceBet) {
    recommendedBet = Math.max(
      Math.min(baseBet * 0.5, currentBet * 0.5),
      Math.min(currentBet, Math.max(conservativeBet, baseBet * 0.25))
    );
    // Never exceed maxSafeBet if bankroll allows
    if (maxSafeBet > 0) {
      recommendedBet = Math.min(recommendedBet, maxSafeBet);
    }
    recommendedBet = Number(Math.max(0, recommendedBet).toFixed(4));
  } else if (canConsiderIncrease) {
    const stepped = Math.min(maxSafeBet, currentBet * 1.25);
    recommendedBet = Number(Math.max(currentBet, stepped).toFixed(4));
  }

  let riskLevel = 'LOW';
  if (shouldStopSession || riskOfRuin >= 0.5 || lossFromInitialPct >= stopLossPct * 0.9) {
    riskLevel = 'CRITICAL';
  } else if (shouldReduceBet || riskOfRuin >= 0.25 || currentDrawdownPct >= 0.15) {
    riskLevel = 'HIGH';
  } else if (currentDrawdownPct >= 0.08 || currentBetRatio > DEFAULT_SAFE_BET_FRACTION) {
    riskLevel = 'MODERATE';
  }

  const warnings = [];
  if (bankrollDepleted) {
    warnings.push('Số dư không đủ cho mức cược hiện tại hoặc đã cạn vốn.');
  }
  if (stopLossReached) {
    warnings.push(
      `Đã chạm ngưỡng cắt lỗ phiên (${(lossFromInitialPct * 100).toFixed(1)}% >= ${(stopLossPct * 100).toFixed(0)}%).`
    );
  }
  if (stopWinReached) {
    warnings.push(
      `Đã đạt mục tiêu chốt lời phiên (+${(gainFromInitialPct * 100).toFixed(1)}%).`
    );
  }
  if (currentBetRatio > maxBetFraction && !bankrollDepleted) {
    warnings.push(
      `Mức cược hiện tại chiếm ${(currentBetRatio * 100).toFixed(2)}% vốn, vượt giới hạn an toàn ${(maxBetFraction * 100).toFixed(1)}%.`
    );
  }
  if (currentLossStreak >= 5) {
    warnings.push(
      `Đang có chuỗi ${currentLossStreak} vòng không thắng; tuyệt đối không gấp thếp (Martingale) vì không làm tăng xác suất thắng RNG.`
    );
  }

  return {
    initialBankroll,
    currentBankroll,
    netProfitLoss,
    lossFromInitialPct,
    gainFromInitialPct,
    stopLossPct,
    stopLossAmount,
    stopWinPct,
    stopWinAmount,
    stopLossReached,
    stopWinReached,
    bankrollDepleted,
    currentBet,
    currentBetRatio,
    maxBetFraction,
    maxSafeBet,
    conservativeBet,
    recommendedBet,
    riskLevel,
    shouldStopSession,
    shouldReduceBet,
    canConsiderIncrease,
    gamblersFallacyBlocked: true,
    increaseAfterLossAllowed,
    riskOfRuin,
    warnings
  };
}
