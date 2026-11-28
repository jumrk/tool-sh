/**
 * @fileoverview Buy Feature / Buy Bonus Analysis Engine.
 * Evaluates Buy Bonus price, observed payouts, ROI, risk of full/severe loss,
 * bankroll affordability, and enforces strict sample-size gating before any positive recommendation.
 */

import { describeSeries, wilsonInterval } from './statistical.js';

export const DEFAULT_MIN_BUY_SAMPLES = 15;
export const DEFAULT_MAX_BUY_BANKROLL_RATIO = 0.15;

/**
 * Analyzes Buy Feature / Buy Bonus performance and risk.
 *
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {Object} [options]
 * @param {number|null} [options.configuredBuyPrice]
 * @param {boolean|null} [options.hasBuyFeature]
 * @param {number} [options.remainingBankroll]
 * @param {number} [options.minSamples]
 * @param {number} [options.maxBankrollRatio]
 */
export function analyzeBuyFeature(spins, options = {}) {
  const minSamples = options.minSamples ?? DEFAULT_MIN_BUY_SAMPLES;
  const maxBankrollRatio = options.maxBankrollRatio ?? DEFAULT_MAX_BUY_BANKROLL_RATIO;
  const remainingBankroll =
    options.remainingBankroll ??
    (spins.length > 0 ? spins[spins.length - 1].balanceAfter : 0);
  const hasBuyFeature = options.hasBuyFeature === undefined ? null : options.hasBuyFeature;
  const maxSafeBuyPrice =
    hasBuyFeature === false
      ? 0
      : Number((Math.max(0, remainingBankroll) * maxBankrollRatio).toFixed(2));

  if (hasBuyFeature === false) {
    return {
      hasBuyFeature: false,
      buyPrice: 0,
      maxSafeBuyPrice: 0,
      purchaseCount: 0,
      minRequiredSamples: minSamples,
      sufficientSample: false,
      purchaseHistory: [],
      totalCost: 0,
      totalPayout: 0,
      observedAveragePayout: null,
      observedMedianPayout: null,
      observedAverageMultiplier: null,
      observedRoi: null,
      breakEvenRate: null,
      breakEvenCI95: { lower: 0, upper: 1 },
      fullLossRisk: { count: 0, observedRate: null, ci95: { lower: 0, upper: 1 } },
      severeLossRisk: { count: 0, observedRate: null, ci95: { lower: 0, upper: 1 } },
      remainingBankroll,
      costVsBankrollRatio: 0,
      exceedsBankrollLimit: false,
      affordable: false,
      shouldAvoidBuy: false,
      buyBonusDecision: 'GAME KHÔNG CÓ MUA HŨ',
      recommendation: 'GAME KHÔNG CÓ MUA HŨ',
      riskReasons: ['Trò chơi này không hỗ trợ tính năng Mua Hũ / Buy Bonus.']
    };
  }

  const buySpins = spins.filter((s) => s.isBuyFeature || (s.buyFeatureCost ?? 0) > 0);
  const purchaseHistory = buySpins.map((s) => {
    const cost = s.buyFeatureCost > 0 ? s.buyFeatureCost : s.betAmount;
    const payout = s.winAmount;
    const netProfit = payout - cost;
    const roi = cost > 0 ? netProfit / cost : 0;
    const multiplier = cost > 0 ? payout / cost : 0;
    return {
      spinId: s.spinId ?? `${s.sessionId}#${s.spinIndex}`,
      spinIndex: s.spinIndex,
      timestamp: s.timestamp,
      cost,
      payout,
      netProfit,
      roi,
      multiplier
    };
  });

  const purchaseCount = purchaseHistory.length;
  const latestCost = purchaseCount > 0 ? purchaseHistory[purchaseCount - 1].cost : null;
  const buyPrice = options.configuredBuyPrice ?? latestCost ?? 0;

  const payouts = purchaseHistory.map((p) => p.payout);
  const costs = purchaseHistory.map((p) => p.cost);
  const payoutStats = describeSeries(payouts);
  const totalCost = costs.reduce((a, b) => a + b, 0);
  const totalPayout = payouts.reduce((a, b) => a + b, 0);

  const observedRoi = totalCost > 0 ? (totalPayout - totalCost) / totalCost : null;
  const observedAveragePayout = purchaseCount > 0 ? payoutStats.mean : null;
  const observedAverageMultiplier =
    purchaseCount > 0 && totalCost > 0 ? totalPayout / totalCost : null;

  const breakEvenHits = purchaseHistory.filter((p) => p.payout >= p.cost).length;
  const severeLossHits = purchaseHistory.filter((p) => p.payout < p.cost * 0.5).length;
  const fullLossHits = purchaseHistory.filter((p) => p.payout <= p.cost * 0.1).length;

  const fullLossCI = wilsonInterval(fullLossHits, purchaseCount);
  const severeLossCI = wilsonInterval(severeLossHits, purchaseCount);
  const breakEvenCI = wilsonInterval(breakEvenHits, purchaseCount);

  const costVsBankrollRatio =
    buyPrice > 0 && remainingBankroll > 0
      ? buyPrice / remainingBankroll
      : (buyPrice > 0 && remainingBankroll <= 0 ? Infinity : 0);

  const sufficientSample = purchaseCount >= minSamples;
  const exceedsBankrollLimit = costVsBankrollRatio > maxBankrollRatio;
  const negativeObservedRoi = observedRoi !== null && observedRoi < 0;
  const affordable = buyPrice <= remainingBankroll && remainingBankroll > 0;

  let shouldAvoidBuy = false;
  const riskReasons = [];

  if (!sufficientSample) {
    shouldAvoidBuy = true;
    riskReasons.push(
      `Số mẫu Buy Bonus (${purchaseCount}/${minSamples}) chưa đủ để đánh giá kỳ vọng lợi nhuận.`
    );
  }
  if (buyPrice > 0 && (!affordable || exceedsBankrollLimit)) {
    shouldAvoidBuy = true;
    const pct = Number.isFinite(costVsBankrollRatio) ? (costVsBankrollRatio * 100).toFixed(1) : '100+';
    riskReasons.push(
      `Chi phí mua (${buyPrice}) chiếm ${pct}% số dư còn lại (${remainingBankroll}), vượt ngưỡng an toàn ${(maxBankrollRatio * 100).toFixed(0)}%.`
    );
  }
  if (sufficientSample && negativeObservedRoi) {
    shouldAvoidBuy = true;
    riskReasons.push(
      `ROI Buy Bonus quan sát đang âm (${(observedRoi * 100).toFixed(1)}%).`
    );
  }
  if (sufficientSample && fullLossCI.point >= 0.25) {
    shouldAvoidBuy = true;
    riskReasons.push(
      `Xác suất mất gần toàn bộ vốn mua (>=90% chi phí) cao (${(fullLossCI.point * 100).toFixed(1)}%).`
    );
  }

  let buyBonusDecision = 'CHƯA ĐỦ DỮ LIỆU MUA HŨ';
  const bankrollRiskTriggered = buyPrice > 0 && (!affordable || exceedsBankrollLimit);
  const perfRiskTriggered = sufficientSample && (negativeObservedRoi || fullLossCI.point >= 0.25);

  if (
    (purchaseCount > 0 && (bankrollRiskTriggered || perfRiskTriggered)) ||
    ((hasBuyFeature === true || options.evaluatingBuyFeature) && bankrollRiskTriggered)
  ) {
    buyBonusDecision = 'KHÔNG NÊN MUA HŨ';
  } else if (sufficientSample && !shouldAvoidBuy) {
    buyBonusDecision = 'CÓ THỂ CÂN NHẮC MUA HŨ';
  }

  return {
    hasBuyFeature: hasBuyFeature ?? true,
    buyPrice,
    maxSafeBuyPrice,
    purchaseCount,
    minRequiredSamples: minSamples,
    sufficientSample,
    purchaseHistory,
    totalCost,
    totalPayout,
    observedAveragePayout,
    observedMedianPayout: purchaseCount > 0 ? payoutStats.median : null,
    observedAverageMultiplier,
    observedRoi,
    breakEvenRate: purchaseCount > 0 ? breakEvenCI.point : null,
    breakEvenCI95: { lower: breakEvenCI.lower, upper: breakEvenCI.upper },
    fullLossRisk: {
      count: fullLossHits,
      observedRate: purchaseCount > 0 ? fullLossCI.point : null,
      ci95: { lower: fullLossCI.lower, upper: fullLossCI.upper }
    },
    severeLossRisk: {
      count: severeLossHits,
      observedRate: purchaseCount > 0 ? severeLossCI.point : null,
      ci95: { lower: severeLossCI.lower, upper: severeLossCI.upper }
    },
    remainingBankroll,
    costVsBankrollRatio,
    exceedsBankrollLimit,
    affordable,
    shouldAvoidBuy,
    buyBonusDecision,
    recommendation: shouldAvoidBuy ? 'KHÔNG NÊN MUA BONUS' : 'CÂN NHẮC THẬN TRỌNG (KHÔNG ĐẢM BẢO LÃI)',
    riskReasons
  };
}
