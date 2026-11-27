/**
 * @fileoverview Confidence, Sample-Size Gating, Recognition Weighting & Calibration Adjustment Engine.
 */

import { DATA_ADEQUACY_LEVELS } from '../types.js';
import { mean } from './statistical.js';

/**
 * Evaluates overall analytical confidence with strict sample-size gating,
 * OCR/vision recognition-confidence weighting, and historical calibration error adjustment.
 *
 * @param {Array<import('../types.js').SpinObservation>} spins
 * @param {Object} [options]
 * @param {Object|null} [options.calibrationMetrics] - Isolated to current gameId
 * @param {Object|null} [options.rtpVolatility]
 */
export function evaluateConfidence(spins, options = {}) {
  const n = spins.length;
  const calibration = options.calibrationMetrics ?? null;

  // 1. Sample-size gating
  let dataAdequacy = DATA_ADEQUACY_LEVELS[0]; // INSUFFICIENT
  let sampleScore = 0;
  let sampleGatePassed = false;

  if (n < 20) {
    dataAdequacy = 'INSUFFICIENT';
    sampleScore = (n / 20) * 0.35;
    sampleGatePassed = false;
  } else if (n < 50) {
    dataAdequacy = 'LOW';
    sampleScore = 0.35 + ((n - 20) / 30) * 0.25;
    sampleGatePassed = true;
  } else if (n < 150) {
    dataAdequacy = 'MODERATE';
    sampleScore = 0.6 + ((n - 50) / 100) * 0.25;
    sampleGatePassed = true;
  } else {
    dataAdequacy = 'ADEQUATE';
    sampleScore = Math.min(0.95, 0.85 + ((n - 150) / 350) * 0.1);
    sampleGatePassed = true;
  }

  // 2. Recognition-confidence weighting (OCR/Vision quality)
  const recConfidences = spins.map((s) => s.recognitionConfidence ?? 1);
  const avgRecognitionConfidence = n > 0 ? mean(recConfidences) : 0;
  const recentRecConfidence =
    n > 0 ? mean(recConfidences.slice(Math.max(0, n - 10))) : 0;
  const lowConfidenceCount = recConfidences.filter((c) => c < 0.75).length;
  const recognitionWeight =
    n > 0 ? Math.max(0.1, Math.min(1, 0.6 * avgRecognitionConfidence + 0.4 * recentRecConfidence)) : 0;

  // 3. Calibration adjustment (penalize if historical calibration error / Brier is elevated)
  let calibrationAdjustment = 1.0;
  let calibrationNote = 'Chưa có đủ dữ liệu đối chiếu dự đoán để hiệu chỉnh.';
  if (calibration && calibration.evaluatedCount >= 10) {
    const ece = calibration.calibrationError ?? 0;
    // Penalize confidence proportionally to calibration error (max 40% penalty)
    calibrationAdjustment = Math.max(0.6, 1 - Math.min(0.4, ece * 1.5));
    calibrationNote =
      `Hiệu chỉnh từ ${calibration.evaluatedCount} dự đoán cùng game ` +
      `(ECE=${ece.toFixed(3)}, Brier Win=${(calibration.brierWin ?? 0).toFixed(3)}).`;
  }

  // Note: Even at huge N, RNG outcomes remain inherently stochastic, so cap confidence at 0.92
  const rawCombined = sampleScore * recognitionWeight * calibrationAdjustment;
  const confidence = Number(Math.max(0.05, Math.min(0.92, n === 0 ? 0.05 : rawCombined)).toFixed(4));

  const factors = [];
  if (!sampleGatePassed) {
    factors.push(`Số vòng quan sát (${n}/20) chưa đạt ngưỡng tối thiểu để kết luận ổn định.`);
  }
  if (n > 0 && avgRecognitionConfidence < 0.8) {
    factors.push(
      `Độ tin cậy nhận diện OCR/Vision trung bình thấp (${(avgRecognitionConfidence * 100).toFixed(1)}%), có ${lowConfidenceCount} vòng nhiễu.`
    );
  }
  factors.push(calibrationNote);

  return {
    spinCount: n,
    confidence,
    dataAdequacy,
    sampleGatePassed,
    sampleScore: Number(sampleScore.toFixed(4)),
    avgRecognitionConfidence: Number(avgRecognitionConfidence.toFixed(4)),
    recentRecognitionConfidence: Number(recentRecConfidence.toFixed(4)),
    lowConfidenceObservations: lowConfidenceCount,
    recognitionWeight: Number(recognitionWeight.toFixed(4)),
    calibrationAdjustment: Number(calibrationAdjustment.toFixed(4)),
    factors
  };
}
