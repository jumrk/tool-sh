/**
 * @fileoverview Baccarat Forecast, Confidence & Hand History Engine.
 * Combines 8-deck theoretical / EOR probabilities with weak empirical smoothing,
 * sample-size & OCR-confidence gating, calibration metrics, and hand history formatting.
 */

import { DATA_ADEQUACY_LEVELS } from '../types.js';
import { mean } from './statistical.js';

/**
 * Evaluates overall analytical confidence with sample-size gating,
 * recognition-confidence weighting, and calibration adjustment.
 *
 * @param {Array<import('../types.js').BaccaratHandObservation>} hands
 * @param {Object} [options]
 * @param {Object|null} [options.calibration]
 * @param {Object|null} [options.shoeProbability]
 */
export function evaluateConfidence(hands, options = {}) {
  const n = hands.length;
  const calibration = options.calibration ?? null;
  const cardCountingActive = Boolean(options.shoeProbability?.shoeComposition?.cardCountingActive);

  let dataAdequacy = DATA_ADEQUACY_LEVELS[0]; // INSUFFICIENT
  let sampleScore = 0;
  let sampleGatePassed = false;

  if (n < 10) {
    dataAdequacy = 'INSUFFICIENT';
    sampleScore = (n / 10) * 0.35;
    sampleGatePassed = false;
  } else if (n < 30) {
    dataAdequacy = 'LOW';
    sampleScore = 0.35 + ((n - 10) / 20) * 0.25;
    sampleGatePassed = true;
  } else if (n < 60) {
    dataAdequacy = 'MODERATE';
    sampleScore = 0.6 + ((n - 30) / 30) * 0.15;
    sampleGatePassed = true;
  } else {
    dataAdequacy = 'ADEQUATE';
    sampleScore = Math.min(0.85, 0.75 + ((n - 60) / 80) * 0.1);
    sampleGatePassed = true;
  }

  const recConfs = hands.map((h) => h.recognitionConfidence ?? 1);
  const avgRecognitionConfidence = n > 0 ? mean(recConfs) : 1;
  const recentRecConfidence = n > 0 ? mean(recConfs.slice(Math.max(0, n - 8))) : 1;
  const recognitionWeight =
    n > 0 ? Math.max(0.15, Math.min(1, 0.55 * avgRecognitionConfidence + 0.45 * recentRecConfidence)) : 0.5;

  let calibrationAdjustment = 1.0;
  if (calibration && calibration.evaluatedCount >= 10) {
    const ece = calibration.calibrationError ?? 0;
    calibrationAdjustment = Math.max(0.65, 1 - Math.min(0.35, ece * 1.4));
  }

  // Without card-by-card EOR, Baccarat outcome predictability remains fundamentally bounded
  const epistemicCap = cardCountingActive ? 0.85 : 0.72;
  const raw = (n === 0 ? 0.2 : sampleScore) * recognitionWeight * calibrationAdjustment;
  const confidence = Number(Math.max(0.1, Math.min(epistemicCap, raw)).toFixed(4));

  return {
    handCount: n,
    confidence,
    dataAdequacy,
    sampleGatePassed,
    avgRecognitionConfidence: Number(avgRecognitionConfidence.toFixed(4)),
    recentRecognitionConfidence: Number(recentRecConfidence.toFixed(4)),
    recognitionWeight: Number(recognitionWeight.toFixed(4)),
    calibrationAdjustment: Number(calibrationAdjustment.toFixed(4)),
    cardCountingActive
  };
}

/**
 * Builds next-hand probability forecast with explicit RNG/shoe uncertainty.
 *
 * @param {Object} params
 * @param {Array<import('../types.js').BaccaratHandObservation>} params.hands
 * @param {Object} params.shoeProbability
 * @param {Object|null} [params.calibration]
 */
export function buildNextHandForecast({ hands, shoeProbability, calibration = null }) {
  const n = hands.length;
  const priorB = shoeProbability.adjustedProbabilities.bankerProb;
  const priorP = shoeProbability.adjustedProbabilities.playerProb;
  const priorT = shoeProbability.adjustedProbabilities.tieProb;
  const cardCountingActive = Boolean(shoeProbability.shoeComposition?.cardCountingActive);

  // Strong Dirichlet prior (alphaSum = 250) reflects known 8-deck physics so small streaks never overfit
  const priorStrength = 250;
  const obsB = shoeProbability.observed.bankerCount;
  const obsP = shoeProbability.observed.playerCount;
  const obsT = shoeProbability.observed.tieCount;

  const total = priorStrength + n;
  const postB = (priorB * priorStrength + obsB) / total;
  const postP = (priorP * priorStrength + obsP) / total;
  const postT = (priorT * priorStrength + obsT) / total;
  const norm = postB + postP + postT;

  const bankerProb = postB / norm;
  const playerProb = postP / norm;
  const tieProb = postT / norm;

  const mostLikelySide = bankerProb >= playerProb ? 'B' : 'P';

  return {
    handCountObserved: n,
    bankerProbPct: Number((bankerProb * 100).toFixed(2)),
    playerProbPct: Number((playerProb * 100).toFixed(2)),
    tieProbPct: Number((tieProb * 100).toFixed(2)),
    mostLikelySide,
    cardCountingActive,
    calibrationBrierScore: calibration?.brierMultiClass ?? null,
    calibrationBrierBanker: calibration?.brierBanker ?? null,
    calibrationError: calibration?.calibrationError ?? null,
    method: cardCountingActive ? '8-deck-eor-dirichlet' : '8-deck-prior-dirichlet',
    uncertaintyNote: cardCountingActive
      ? 'Xác suất được điều chỉnh theo Effect-of-Removal (EOR) từ các lá bài đã thấy trong hộp; các lá còn lại vẫn có biến động ngẫu nhiên, không đảm bảo thắng.'
      : 'Chỉ quan sát kết quả B/P/T (không thấy từng lá bài để đếm bài); xác suất bám sát chuẩn 8 bộ bài (45.86% B / 44.62% P / 9.52% T) và không thể đoán chắc ván kế tiếp.'
  };
}

/**
 * Formats recent hands into clean UI-ready history records (newest first).
 * @param {Array<import('../types.js').BaccaratHandObservation>} hands
 * @param {Object} [options]
 * @param {number} [options.limit=50]
 */
export function buildHandHistory(hands, options = {}) {
  const limit = Math.max(1, options.limit ?? 50);
  return hands
    .slice(-limit)
    .reverse()
    .map((h) => {
      const hasBet = Boolean(h.betSide) && h.betAmount > 0;
      let netAmount = 0;
      let outcomeLabel = 'QUAN SÁT';

      if (hasBet) {
        netAmount = Number((h.winAmount - h.betAmount).toFixed(4));
        if (h.outcome === 'T' && h.betSide !== 'T' && Math.abs(netAmount) < 1e-9) {
          outcomeLabel = 'HÒA';
        } else if (netAmount > 0) {
          outcomeLabel = 'THẮNG';
        } else if (Math.abs(netAmount) < 1e-9) {
          outcomeLabel = 'HÒA';
        } else {
          outcomeLabel = 'THUA';
        }
      }

      return {
        handId: h.handId ?? `${h.sessionId}#${h.handIndex}`,
        handIndex: h.handIndex,
        outcome: h.outcome,
        betSide: h.betSide,
        betAmount: h.betAmount,
        winAmount: h.winAmount,
        netAmount,
        outcomeLabel,
        sideEvents: h.sideEvents ?? {},
        timestamp: h.timestamp
      };
    });
}
