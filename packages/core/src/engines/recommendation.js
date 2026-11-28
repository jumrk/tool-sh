/**
 * @fileoverview Decision Recommendation Engine.
 * Synthesizes all analytical engines into one of the 5 strict statuses:
 *  - 'GIỮ NGUYÊN'
 *  - 'GIẢM CƯỢC'
 *  - 'CÂN NHẮC TĂNG'
 *  - 'KHÔNG NÊN MUA BONUS'
 *  - 'DỪNG PHIÊN'
 * with full traceability to source spin IDs and explicit uncertainty/indeterminable factors.
 */

import { randomUUID } from 'node:crypto';
import { INDETERMINABLE_FACTORS_DEFAULT, validateRecommendation } from '../types.js';

const DENOM_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10];

/**
 * Rounds an amount to a clean practical slot denomination without exceeding `maxCap` (when provided).
 * @param {number} amount
 * @param {number|null} [maxCap=null]
 * @returns {number}
 */
export function roundToPracticalDenomination(amount, maxCap = null) {
  if (!Number.isFinite(amount) || amount <= 0) return 0;
  const effectiveTarget = maxCap !== null && maxCap > 0 ? Math.min(amount, maxCap) : amount;
  if (effectiveTarget <= 0) return 0;

  const exp = Math.floor(Math.log10(effectiveTarget));
  const mag = Math.pow(10, exp);
  const candidates = [
    ...DENOM_STEPS.map((s) => Number((s * mag * 0.1).toPrecision(6))),
    ...DENOM_STEPS.map((s) => Number((s * mag).toPrecision(6)))
  ].filter((v) => v > 0);

  const bounded = maxCap !== null && maxCap > 0
    ? candidates.filter((c) => c <= maxCap + 1e-9)
    : candidates;
  const pool = bounded.length > 0 ? bounded : candidates;

  let best = pool[0];
  let bestDist = Math.abs(pool[0] - effectiveTarget);
  for (let i = 1; i < pool.length; i += 1) {
    const d = Math.abs(pool[i] - effectiveTarget);
    if (d < bestDist) {
      best = pool[i];
      bestDist = d;
    }
  }
  return maxCap !== null && maxCap > 0 && best > maxCap ? Number(maxCap.toFixed(4)) : best;
}

/**
 * Computes bankroll-safe bet range (0.5%-1.5% adjusted by volatility & drawdown).
 * @param {Object} riskManagement
 * @param {Object} rtpVolatility
 * @returns {{ min: number, max: number }}
 */
export function computeSafeBetRange(riskManagement, rtpVolatility) {
  const bankroll = Math.max(0, riskManagement.currentBankroll ?? 0);
  if (bankroll <= 0) {
    return { min: 0, max: 0 };
  }

  const volClass = rtpVolatility?.volatilityClass ?? 'MEDIUM';
  const volFactor =
    volClass === 'LOW' ? 1.05 : volClass === 'MEDIUM' ? 1.0 : volClass === 'HIGH' ? 0.85 : 0.7;
  const drawdownPct = Math.max(0, rtpVolatility?.currentDrawdownPct ?? 0);
  const ddFactor = Math.max(0.5, 1 - drawdownPct * 1.5);

  const rawMin = bankroll * 0.005 * volFactor * ddFactor;
  const rawMax = bankroll * 0.015 * volFactor * ddFactor;
  const hardCap = riskManagement.maxSafeBet > 0 ? riskManagement.maxSafeBet : bankroll * 0.02;

  const min = roundToPracticalDenomination(rawMin, hardCap);
  const max = Math.max(min, roundToPracticalDenomination(rawMax, hardCap));
  return { min, max };
}

/**
 * Maps internal 5-status recommendation + engines into user-friendly `simpleDecision`.
 */
function buildSimpleDecision({
  status,
  currentBet,
  suggestedBet,
  spinsCount,
  buyFeature,
  riskManagement,
  rtpVolatility,
  confidenceResult
}) {
  const betActionMap = {
    'CÂN NHẮC TĂNG': 'NÂNG TIỀN',
    'GIẢM CƯỢC': 'GIẢM TIỀN',
    'GIỮ NGUYÊN': 'GIỮ NGUYÊN',
    'KHÔNG NÊN MUA BONUS': 'GIỮ NGUYÊN',
    'DỪNG PHIÊN': 'DỪNG CHƠI'
  };
  const betAction = betActionMap[status] ?? 'GIỮ NGUYÊN';
  const safeBetRange = computeSafeBetRange(riskManagement, rtpVolatility);

  let recommendedBetAmount = 0;
  if (betAction === 'DỪNG CHƠI') {
    recommendedBetAmount = 0;
  } else if (betAction === 'GIẢM TIỀN') {
    const target = Math.min(suggestedBet, safeBetRange.max > 0 ? safeBetRange.max : suggestedBet);
    recommendedBetAmount = roundToPracticalDenomination(target, riskManagement.maxSafeBet || null);
  } else if (betAction === 'NÂNG TIỀN') {
    recommendedBetAmount = roundToPracticalDenomination(suggestedBet, riskManagement.maxSafeBet || null);
  } else {
    // GIỮ NGUYÊN: keep currentBet if valid & safe, otherwise snap to safe range
    recommendedBetAmount = currentBet > 0
      ? currentBet
      : roundToPracticalDenomination(safeBetRange.min, riskManagement.maxSafeBet || null);
  }

  let buyBonusDecision = buyFeature.buyBonusDecision ?? (
    buyFeature.hasBuyFeature === false
      ? 'GAME KHÔNG CÓ MUA HŨ'
      : buyFeature.shouldAvoidBuy
        ? (buyFeature.sufficientSample || buyFeature.exceedsBankrollLimit || !buyFeature.affordable
            ? 'KHÔNG NÊN MUA HŨ'
            : 'CHƯA ĐỦ DỮ LIỆU MUA HŨ')
        : 'CÓ THỂ CÂN NHẮC MUA HŨ'
  );
  if (
    status === 'KHÔNG NÊN MUA BONUS' &&
    buyFeature.hasBuyFeature !== false &&
    (buyFeature.sufficientSample || buyFeature.exceedsBankrollLimit || !buyFeature.affordable)
  ) {
    buyBonusDecision = 'KHÔNG NÊN MUA HŨ';
  }

  const maxSafeBuyPrice =
    buyFeature.hasBuyFeature === false
      ? 0
      : roundToPracticalDenomination(
          buyFeature.maxSafeBuyPrice ?? Math.max(0, riskManagement.currentBankroll * 0.15),
          Math.max(0, riskManagement.currentBankroll * 0.15)
        );

  let plainReason = 'Mức cược hiện tại đang cân đối với số dư, bạn nên giữ nguyên nhịp quay ổn định.';
  if (betAction === 'DỪNG CHƠI') {
    if (riskManagement.stopWinReached) {
      plainReason = 'Bạn đã đạt mục tiêu lợi nhuận của phiên, nên dừng chơi để bảo toàn tiền thắng.';
    } else {
      plainReason = 'Số dư đã chạm ngưỡng bảo vệ hoặc không đủ an toàn để quay tiếp, nên dừng phiên để giữ vốn.';
    }
  } else if (betAction === 'GIẢM TIỀN') {
    plainReason = `Mức cược hiện tại hơi cao so với số dư còn lại, nên hạ về khoảng ${recommendedBetAmount} để giữ vốn chơi lâu hơn.`;
  } else if (status === 'KHÔNG NÊN MUA BONUS') {
    plainReason = 'Chưa đủ dữ liệu lời/lỗ hoặc giá mua hũ quá cao so với số dư hiện tại, không nên mua Bonus lúc này.';
  } else if (betAction === 'NÂNG TIỀN') {
    plainReason = `Số dư đang tăng tốt so với lúc đầu phiên, có thể nâng nhẹ mức cược lên ${recommendedBetAmount} trong vùng an toàn.`;
  } else if (!confidenceResult.sampleGatePassed) {
    plainReason = `Mới quan sát được ${spinsCount} vòng nên chưa đủ dữ liệu, cứ giữ nguyên mức cược hiện tại để theo dõi thêm.`;
  }

  return {
    betAction,
    recommendedBetAmount,
    safeBetRange,
    buyBonusDecision,
    maxSafeBuyPrice,
    plainReason
  };
}

/**
 * Generates an actionable, statistically grounded, non-fallacious recommendation.
 *
 * @param {Object} context
 * @param {Array<import('../types.js').SpinObservation>} context.spins
 * @param {Object} context.sessionConfig
 * @param {Object} context.probability
 * @param {Object} context.scatterBonus
 * @param {Object} context.buyFeature
 * @param {Object} context.patternTrend
 * @param {Object} context.rtpVolatility
 * @param {Object} context.riskManagement
 * @param {Object} context.sessionHistory
 * @param {Object} context.confidenceResult
 * @param {Object} [context.options]
 * @param {string} [context.options.predictionId]
 * @param {boolean} [context.options.evaluatingBuyFeature]
 * @param {number} [context.options.currentBet]
 * @param {number} [context.options.timestamp]
 * @returns {import('../types.js').Recommendation}
 */
export function buildRecommendation(context) {
  const {
    spins,
    sessionConfig,
    scatterBonus,
    buyFeature,
    rtpVolatility,
    riskManagement,
    confidenceResult,
    options = {}
  } = context;

  const predictionId = options.predictionId ?? randomUUID();
  const timestamp = options.timestamp ?? Date.now();
  const currentBet =
    options.currentBet ??
    (spins.length > 0 ? spins[spins.length - 1].betAmount : sessionConfig.baseBet);

  let status = 'GIỮ NGUYÊN';
  let suggestedBet = currentBet;
  const reasons = [];

  const latestSpin = spins.length > 0 ? spins[spins.length - 1] : null;
  const hasBuyFeature = buyFeature.hasBuyFeature !== false && sessionConfig.hasBuyFeature !== false;
  const buyContextActive =
    hasBuyFeature &&
    (Boolean(options.evaluatingBuyFeature) ||
      Boolean(latestSpin?.isBuyFeature) ||
      (buyFeature.buyPrice > 0 && buyFeature.purchaseCount > 0));

  // Priority 1: Stop session for budget protection / stop-loss / stop-win / ruin risk
  if (riskManagement.shouldStopSession) {
    status = 'DỪNG PHIÊN';
    suggestedBet = 0;
    if (riskManagement.bankrollDepleted) {
      reasons.push('Số dư không đủ để tiếp tục mức cược hiện tại.');
    }
    if (riskManagement.stopLossReached) {
      reasons.push(
        `Đã chạm giới hạn cắt lỗ ${(riskManagement.stopLossPct * 100).toFixed(0)}% vốn ban đầu.`
      );
    }
    if (riskManagement.stopWinReached) {
      reasons.push('Đã đạt mục tiêu chốt lời đã cấu hình cho phiên.');
    }
    if (!riskManagement.bankrollDepleted && !riskManagement.stopLossReached && !riskManagement.stopWinReached) {
      reasons.push(
        `Xác suất cạn vốn (Risk of Ruin ${(rtpVolatility.riskOfRuin * 100).toFixed(1)}%) ở mức nguy hiểm.`
      );
    }
  } else if (riskManagement.shouldReduceBet) {
    // Priority 2: Reduce bet if over-betting bankroll, deep drawdown, or elevated ruin risk
    status = 'GIẢM CƯỢC';
    suggestedBet = riskManagement.recommendedBet;
    reasons.push(
      `Khuyến nghị giảm cược từ ${currentBet} xuống ${suggestedBet} để bảo vệ vốn ` +
      `(Drawdown hiện tại ${(rtpVolatility.currentDrawdownPct * 100).toFixed(1)}%, ` +
      `RoR ${(rtpVolatility.riskOfRuin * 100).toFixed(1)}%).`
    );
  } else if (buyContextActive && buyFeature.shouldAvoidBuy) {
    // Priority 3: Warn against Buy Bonus when sample insufficient, ROI negative, or cost/bankroll high
    status = 'KHÔNG NÊN MUA BONUS';
    suggestedBet = currentBet;
    reasons.push(...buyFeature.riskReasons);
  } else if (riskManagement.canConsiderIncrease && confidenceResult.sampleGatePassed) {
    // Priority 4: Cautious fractional increase ONLY when bankroll grew, drawdown low, sample adequate
    status = 'CÂN NHẮC TĂNG';
    suggestedBet = riskManagement.recommendedBet;
    reasons.push(
      `Vốn tăng ${(riskManagement.gainFromInitialPct * 100).toFixed(1)}% so với đầu phiên, ` +
      `mức cược vẫn trong giới hạn an toàn <= ${(riskManagement.maxBetFraction * 100).toFixed(1)}% số dư. ` +
      `Có thể cân nhắc tăng nhẹ lên ${suggestedBet} (không phải do chuỗi thắng/thua).`
    );
  } else {
    // Priority 5: Hold steady (default conservative posture)
    status = 'GIỮ NGUYÊN';
    suggestedBet = currentBet;
    if (!confidenceResult.sampleGatePassed) {
      reasons.push(
        `Dữ liệu phiên hiện tại (${spins.length} vòng) chưa đủ ngưỡng thống kê tối thiểu (20 vòng); giữ nguyên mức cược cơ sở để tiếp tục quan sát.`
      );
    } else {
      reasons.push(
        `Các chỉ số rủi ro và tỷ lệ cược/vốn (${(riskManagement.currentBetRatio * 100).toFixed(2)}%) đang nằm trong vùng kiểm soát.`
      );
    }
  }

  // Always attach Scatter RNG independence note when drought is notable
  if (scatterBonus.spinsSinceLastScatter >= 20) {
    reasons.push(
      `Lưu ý: Đã ${scatterBonus.spinsSinceLastScatter} vòng chưa có Scatter, nhưng kiểm định RNG (${scatterBonus.scatterReadyHypothesis.verdict}) cho thấy không thể suy đoán "sắp nổ".`
    );
  }

  const sourceSpinIds = spins.map((s) => s.spinId ?? `${s.sessionId}#${s.spinIndex}`);

  const statisticalBasis = {
    gameId: sessionConfig.gameId,
    sessionId: sessionConfig.sessionId ?? (spins[0]?.sessionId ?? null),
    spinCount: spins.length,
    sourceSpinIds,
    observedRtp: rtpVolatility.observedRtp,
    theoreticalRtp: rtpVolatility.theoreticalRtp,
    rtpConfidenceInterval95: rtpVolatility.rtpConfidenceInterval95,
    hitRate: rtpVolatility.hitRate,
    volatilityIndex: rtpVolatility.volatilityIndex,
    volatilityClass: rtpVolatility.volatilityClass,
    drawdownPct: rtpVolatility.currentDrawdownPct,
    maxDrawdownPct: rtpVolatility.maxDrawdownPct,
    scatterDrought: scatterBonus.spinsSinceLastScatter,
    scatterHitRate: scatterBonus.scatterHitRate,
    scatterTestVerdict: scatterBonus.scatterReadyHypothesis.verdict,
    buyFeatureSamples: buyFeature.purchaseCount,
    buyFeatureRoi: buyFeature.observedRoi,
    gamblersFallacyBlocked: true
  };

  const expectedRisk = {
    riskLevel: riskManagement.riskLevel,
    riskOfRuin: rtpVolatility.riskOfRuin,
    bankrollSurvivalProbability: rtpVolatility.bankrollSurvivalProbability,
    horizonSpins: rtpVolatility.horizonSpins,
    currentBetToBankrollRatio: riskManagement.currentBetRatio,
    maxSafeBet: riskManagement.maxSafeBet,
    stopLossRemainingBuffer: Math.max(0, riskManagement.currentBankroll - riskManagement.stopLossAmount)
  };

  const simpleDecision = buildSimpleDecision({
    status,
    currentBet,
    suggestedBet,
    spinsCount: spins.length,
    buyFeature,
    riskManagement,
    rtpVolatility,
    confidenceResult
  });

  return validateRecommendation({
    predictionId,
    status,
    currentBet,
    suggestedBet,
    reason: reasons.join(' '),
    statisticalBasis,
    confidence: confidenceResult.confidence,
    expectedRisk,
    indeterminableFactors: [...INDETERMINABLE_FACTORS_DEFAULT],
    dataAdequacy: confidenceResult.dataAdequacy,
    timestamp,
    simpleDecision
  });
}
