/**
 * @fileoverview Honest Baccarat Decision Recommendation Engine.
 * Synthesizes 8-deck EV/EOR, roadmap independence checks, risk management, and confidence
 * into one of the 4 strict statuses:
 *  - 'ĐẶT NHÀ CÁI (BANKER)'
 *  - 'ĐẶT NHÀ CON (PLAYER)'
 *  - 'TẠM DỪNG / QUAN SÁT'
 *  - 'DỪNG PHIÊN'
 * NEVER recommends Tie ('T') or high-house-edge side bets, and NEVER recommends Martingale.
 */

import { randomUUID } from 'node:crypto';
import { INDETERMINABLE_FACTORS_DEFAULT, validateRecommendation } from '../types.js';

/**
 * Builds a complete, traceable Baccarat recommendation + `simpleDecision` + `evComparison`.
 *
 * @param {Object} context
 * @param {Array<import('../types.js').BaccaratHandObservation>} context.hands
 * @param {Object} context.sessionConfig
 * @param {Object} context.shoeProbability
 * @param {Object} context.roadmap
 * @param {Object} context.riskManagement
 * @param {Object} context.confidenceResult
 * @param {Object} [context.options]
 * @returns {import('../types.js').Recommendation}
 */
export function buildRecommendation(context) {
  const {
    hands,
    sessionConfig,
    shoeProbability,
    roadmap,
    riskManagement,
    confidenceResult,
    options = {}
  } = context;

  const predictionId = options.predictionId ?? randomUUID();
  const timestamp = options.timestamp ?? Date.now();
  const currentBet = options.currentBet ?? riskManagement.currentBet ?? sessionConfig.baseBet;
  const ev = shoeProbability.evComparison;

  let status = 'ĐẶT NHÀ CÁI (BANKER)';
  let betSide = 'B';
  let betAction = 'ĐẶT NHÀ CÁI (B)';
  let suggestedBet = riskManagement.recommendedBetAmount;
  const reasons = [];
  let plainReason = '';

  const lowOcrQuality = hands.length > 0 && confidenceResult.recentRecognitionConfidence < 0.55;
  const coolDownBreak = riskManagement.currentLossStreak >= 5 && !riskManagement.shouldStopSession;

  if (riskManagement.shouldStopSession) {
    status = 'DỪNG PHIÊN';
    betSide = null;
    betAction = 'DỪNG PHIÊN';
    suggestedBet = 0;

    if (riskManagement.bankrollDepleted) {
      reasons.push('Số dư không đủ để đặt mức cược an toàn.');
      plainReason = 'Số dư hiện tại đã quá thấp, nên dừng phiên ngay để bảo toàn phần vốn còn lại.';
    } else if (riskManagement.takeProfitReached) {
      reasons.push('Đã đạt mục tiêu chốt lời của phiên.');
      plainReason = 'Bạn đã đạt mục tiêu lãi đề ra cho phiên này, nên dừng lại để giữ lợi nhuận.';
    } else if (riskManagement.stopLossReached) {
      reasons.push(
        `Đã chạm giới hạn cắt lỗ ${(riskManagement.stopLossPct * 100).toFixed(0)}% vốn ban đầu.`
      );
      plainReason = 'Đã chạm ngưỡng cắt lỗ an toàn của phiên, tuyệt đối không gỡ gạc và hãy dừng phiên.';
    } else {
      reasons.push(
        `Rủi ro cạn vốn cao (${(riskManagement.riskOfRuin * 100).toFixed(1)}%).`
      );
      plainReason = 'Rủi ro cạn vốn đang quá cao, nên dừng phiên để bảo vệ tài khoản.';
    }
  } else if (lowOcrQuality) {
    status = 'TẠM DỪNG / QUAN SÁT';
    betSide = null;
    betAction = 'ĐỨNG NGOÀI';
    suggestedBet = 0;
    reasons.push(
      `Độ tin cậy nhận diện bàn chơi đang thấp (${(confidenceResult.recentRecognitionConfidence * 100).toFixed(0)}%), cần chờ hình ảnh ổn định.`
    );
    plainReason = 'Hình ảnh bàn chơi đang bị mờ hoặc chưa rõ kết quả, tạm đứng ngoài chờ vài giây để AI đọc chuẩn xác.';
  } else if (coolDownBreak) {
    status = 'TẠM DỪNG / QUAN SÁT';
    betSide = null;
    betAction = 'ĐỨNG NGOÀI';
    suggestedBet = 0;
    reasons.push(
      `Đang có chuỗi ${riskManagement.currentLossStreak} ván thua liên tiếp; tạm đứng ngoài quan sát để hạ nhiệt và tuyệt đối không gấp thếp.`
    );
    plainReason = `Bạn vừa thua ${riskManagement.currentLossStreak} ván liên tiếp, hãy đứng ngoài quan sát vài ván để giữ tâm lý và không gấp thếp.`;
  } else if (ev.bestEvSide === 'P') {
    status = 'ĐẶT NHÀ CON (PLAYER)';
    betSide = 'P';
    betAction = 'ĐẶT NHÀ CON (P)';
    suggestedBet = riskManagement.recommendedBetAmount;
    if (ev.commissionFreeMode) {
      reasons.push(
        `Bàn Không Hoa Hồng (Super-6) khiến Nhà Con có lợi thế tốt hơn (${ev.playerEvPct}% so với ${ev.bankerEvPct}% của Nhà Cái).`
      );
      plainReason = `Bàn Super-6 không thu phế nên cửa Nhà Con ít bất lợi hơn (${ev.playerEvPct}%), giữ cược ${suggestedBet} và tránh cửa Hòa.`;
    } else {
      reasons.push(
        `Hiệu ứng rút bài (EOR) từ các lá đã thấy nghiêng nhẹ về Nhà Con (${ev.playerEvPct}% so với ${ev.bankerEvPct}%).`
      );
      plainReason = `Thành phần bài còn lại trong hộp đang nghiêng nhẹ về Nhà Con, đặt mức an toàn ${suggestedBet} và không cược Hòa.`;
    }
  } else {
    status = 'ĐẶT NHÀ CÁI (BANKER)';
    betSide = 'B';
    betAction = 'ĐẶT NHÀ CÁI (B)';
    suggestedBet = riskManagement.recommendedBetAmount;
    reasons.push(
      `Nhà Cái có lợi thế nhà cái thấp nhất (${ev.bankerEvPct}% so với Player ${ev.playerEvPct}% và Tie ${ev.tieEvPct}%).`
    );
    if (riskManagement.shouldReduceBet) {
      reasons.push(`Khuyến nghị hạ mức cược về ${suggestedBet} (<= ${(riskManagement.maxBetFraction * 100).toFixed(1)}% vốn).`);
      plainReason = `Nhà Cái có EV tốt nhất (-1.06%), nhưng vốn đang giảm nên hãy hạ cược về ${suggestedBet} và tuyệt đối tránh cửa Hòa.`;
    } else {
      plainReason = `Nhà Cái có tỉ lệ tối ưu nhất trong Baccarat (${ev.bankerEvPct}%), đặt đều ${suggestedBet} và tuyệt đối tránh cửa Hòa (${ev.tieEvPct}%).`;
    }
  }

  if (roadmap.patterns.currentStreak.length >= 4 && status !== 'DỪNG PHIÊN') {
    reasons.push(
      `Ghi nhận bệt ${roadmap.patterns.currentStreak.side === 'B' ? 'Banker' : 'Player'} (${roadmap.patterns.currentStreak.length} tay), nhưng không phải tín hiệu chắc chắn để bẻ cầu hay tất tay.`
    );
  }

  const evSummary = `Banker ${ev.bankerEvPct}% | Player ${ev.playerEvPct}% | Tránh Hòa (${ev.tieEvPct}%)`;

  const simpleDecision = {
    betSide,
    betAction,
    recommendedBetAmount: suggestedBet,
    safeBetRange: riskManagement.safeBetRange,
    evSummary,
    plainReason
  };

  const sourceHandIds = hands.map((h) => h.handId ?? `${h.sessionId}#${h.handIndex}`);

  const statisticalBasis = {
    tableId: sessionConfig.tableId,
    shoeId: sessionConfig.shoeId,
    sessionId: sessionConfig.sessionId ?? (hands[0]?.sessionId ?? null),
    handCount: hands.length,
    sourceHandIds,
    bankerProb: shoeProbability.adjustedProbabilities.bankerProb,
    playerProb: shoeProbability.adjustedProbabilities.playerProb,
    tieProb: shoeProbability.adjustedProbabilities.tieProb,
    cardCountingActive: shoeProbability.shoeComposition.cardCountingActive,
    evComparison: ev,
    currentStreak: roadmap.patterns.currentStreak,
    drawdownPct: riskManagement.currentDrawdownPct,
    maxDrawdownPct: riskManagement.maxDrawdownPct,
    martingaleBlocked: true,
    tieBetBlocked: true
  };

  const expectedRisk = {
    riskLevel: riskManagement.riskLevel,
    riskOfRuin: riskManagement.riskOfRuin,
    bankrollSurvivalProbability: riskManagement.bankrollSurvivalProbability,
    currentBetToBankrollRatio: riskManagement.currentBetRatio,
    maxSafeBet: riskManagement.maxSafeBet,
    stopLossRemainingBuffer: Math.max(0, riskManagement.currentBankroll - riskManagement.stopLossAmount)
  };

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
