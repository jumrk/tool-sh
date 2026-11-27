/**
 * @fileoverview Continuous Learning & Probability Calibrator.
 * Enforces strict pre-outcome prediction logging BEFORE spin result is observed,
 * post-outcome reconciliation, Brier score, accuracy, and Expected Calibration Error (ECE)
 * strictly isolated per `gameId`.
 */

import { randomUUID } from 'node:crypto';
import { ValidationError, validateSpinObservation } from '../types.js';
import { mean } from '../engines/statistical.js';

export class Calibrator {
  /**
   * @param {import('../storage/db.js').SlotDatabase} db
   */
  constructor(db) {
    this.db = db;
  }

  /**
   * Logs a prediction BEFORE the outcome of `targetSpinIndex` is observed.
   * Throws ValidationError if a spin observation already exists for (sessionId, targetSpinIndex).
   *
   * @param {string} sessionId
   * @param {Object} payload
   * @param {number} [payload.targetSpinIndex]
   * @param {number} payload.predictedScatterProb
   * @param {number} payload.predictedWinProb
   * @param {number|null} [payload.predictedExpectedRtp]
   * @param {string} payload.recommendedStatus
   * @param {number} payload.currentBet
   * @param {number} payload.suggestedBet
   * @param {number} payload.confidence
   * @param {string} payload.dataAdequacy
   * @param {Object} [payload.basis]
   * @param {string} [payload.predictionId]
   */
  logPrediction(sessionId, payload) {
    const session = this.db.getSession(sessionId);
    if (!session) {
      throw new ValidationError(`Session "${sessionId}" not found`, 'sessionId');
    }

    const maxIdx = this.db.getMaxSpinIndex(sessionId);
    const targetSpinIndex =
      payload.targetSpinIndex !== undefined && payload.targetSpinIndex !== null
        ? payload.targetSpinIndex
        : maxIdx + 1;

    if (!Number.isInteger(targetSpinIndex) || targetSpinIndex < 0) {
      throw new ValidationError('targetSpinIndex must be a non-negative integer', 'targetSpinIndex');
    }

    // Strict pre-outcome invariant: cannot log prediction for an already observed spin
    if (this.db.hasSpinOutcome(sessionId, targetSpinIndex) || targetSpinIndex <= maxIdx) {
      throw new ValidationError(
        `Pre-outcome invariant violated: spinIndex ${targetSpinIndex} has already been observed (maxObserved=${maxIdx}).`,
        'targetSpinIndex'
      );
    }

    const pScatter = Math.max(0, Math.min(1, Number(payload.predictedScatterProb ?? 0)));
    const pWin = Math.max(0, Math.min(1, Number(payload.predictedWinProb ?? 0)));

    const record = {
      predictionId: payload.predictionId ?? randomUUID(),
      sessionId,
      gameId: session.gameId,
      targetSpinIndex,
      createdAt: Date.now(),
      predictedScatterProb: pScatter,
      predictedWinProb: pWin,
      predictedExpectedRtp: payload.predictedExpectedRtp ?? null,
      recommendedStatus: payload.recommendedStatus ?? 'GIỮ NGUYÊN',
      currentBet: Number(payload.currentBet ?? session.baseBet),
      suggestedBet: Number(payload.suggestedBet ?? session.baseBet),
      confidence: Number(payload.confidence ?? 0.5),
      dataAdequacy: payload.dataAdequacy ?? 'INSUFFICIENT',
      basis: payload.basis ?? {}
    };

    return this.db.insertPrediction(record);
  }

  /**
   * Reconciles a logged prediction against the actual observed spin outcome.
   *
   * @param {string} predictionId
   * @param {import('../types.js').SpinObservation} rawSpinObservation
   */
  evaluatePredictionOutcome(predictionId, rawSpinObservation) {
    const prediction = this.db.getPrediction(predictionId);
    if (!prediction) {
      throw new ValidationError(`Prediction "${predictionId}" not found`, 'predictionId');
    }
    if (prediction.status === 'EVALUATED') {
      throw new ValidationError(`Prediction "${predictionId}" has already been evaluated`, 'predictionId');
    }

    const obs = validateSpinObservation(rawSpinObservation);
    if (obs.sessionId !== prediction.sessionId) {
      throw new ValidationError(
        `Prediction session "${prediction.sessionId}" does not match spin session "${obs.sessionId}"`,
        'sessionId'
      );
    }
    if (obs.gameId !== prediction.gameId) {
      throw new ValidationError(
        `Cross-game contamination blocked: prediction game "${prediction.gameId}" != spin game "${obs.gameId}"`,
        'gameId'
      );
    }
    if (obs.spinIndex !== prediction.targetSpinIndex) {
      throw new ValidationError(
        `Prediction targetSpinIndex (${prediction.targetSpinIndex}) does not match spinIndex (${obs.spinIndex})`,
        'spinIndex'
      );
    }

    const actualScatterHit = obs.scatterCount > 0 ? 1 : 0;
    const actualWinHit = obs.winAmount > 0 ? 1 : 0;
    const actualRtp = obs.betAmount > 0 ? obs.winAmount / obs.betAmount : 0;

    const brierScatter = Math.pow(prediction.predictedScatterProb - actualScatterHit, 2);
    const brierWin = Math.pow(prediction.predictedWinProb - actualWinHit, 2);
    const calibrationAbsError =
      (Math.abs(prediction.predictedScatterProb - actualScatterHit) +
        Math.abs(prediction.predictedWinProb - actualWinHit)) /
      2;

    const netLoss = Math.max(0, obs.betAmount - obs.winAmount);
    const withinExpectedRisk = netLoss <= Math.max(obs.betAmount, obs.buyFeatureCost || 0);

    const outcome = {
      predictionId,
      sessionId: obs.sessionId,
      gameId: obs.gameId,
      targetSpinIndex: obs.spinIndex,
      evaluatedAt: Date.now(),
      predictedScatterProb: prediction.predictedScatterProb,
      predictedWinProb: prediction.predictedWinProb,
      actualScatterHit: Boolean(actualScatterHit),
      actualWinHit: Boolean(actualWinHit),
      actualWinAmount: obs.winAmount,
      actualBetAmount: obs.betAmount,
      actualRtp,
      brierScatter,
      brierWin,
      calibrationAbsError,
      withinExpectedRisk
    };

    this.db.insertPredictionOutcome(outcome);
    return outcome;
  }

  /**
   * Computes isolated calibration metrics (Brier score, accuracy, ECE) for a single `gameId`.
   * @param {string} gameId
   */
  getCalibrationMetrics(gameId) {
    if (!gameId) {
      throw new ValidationError('gameId is required for calibration metrics', 'gameId');
    }
    const outcomes = this.db.getEvaluatedOutcomesByGame(gameId);
    const count = outcomes.length;

    if (count === 0) {
      return {
        gameId,
        evaluatedCount: 0,
        brierScatter: null,
        brierWin: null,
        scatterAccuracy: null,
        winAccuracy: null,
        scatterMae: null,
        winMae: null,
        calibrationError: null,
        reliabilityBins: []
      };
    }

    const brierScatter = mean(outcomes.map((o) => o.brierScatter));
    const brierWin = mean(outcomes.map((o) => o.brierWin));

    let scatterCorrect = 0;
    let winCorrect = 0;
    let sumPredScatter = 0;
    let sumObsScatter = 0;
    let sumPredWin = 0;
    let sumObsWin = 0;

    // 5-bin ECE on win probability predictions
    const numBins = 5;
    const bins = Array.from({ length: numBins }, (_, i) => ({
      range: `${(i * 0.2).toFixed(1)}-${((i + 1) * 0.2).toFixed(1)}`,
      count: 0,
      sumPred: 0,
      sumObs: 0
    }));

    for (const o of outcomes) {
      const obsSc = o.actualScatterHit ? 1 : 0;
      const obsWn = o.actualWinHit ? 1 : 0;
      if ((o.predictedScatterProb >= 0.5 ? 1 : 0) === obsSc) scatterCorrect += 1;
      if ((o.predictedWinProb >= 0.5 ? 1 : 0) === obsWn) winCorrect += 1;

      sumPredScatter += o.predictedScatterProb;
      sumObsScatter += obsSc;
      sumPredWin += o.predictedWinProb;
      sumObsWin += obsWn;

      const binIdx = Math.min(numBins - 1, Math.floor(o.predictedWinProb * numBins));
      bins[binIdx].count += 1;
      bins[binIdx].sumPred += o.predictedWinProb;
      bins[binIdx].sumObs += obsWn;
    }

    let eceWin = 0;
    const reliabilityBins = bins.map((b) => {
      if (b.count === 0) {
        return { range: b.range, count: 0, avgPredicted: null, observedRate: null, gap: null };
      }
      const avgPred = b.sumPred / b.count;
      const obsRate = b.sumObs / b.count;
      const gap = Math.abs(avgPred - obsRate);
      eceWin += (b.count / count) * gap;
      return {
        range: b.range,
        count: b.count,
        avgPredicted: Number(avgPred.toFixed(4)),
        observedRate: Number(obsRate.toFixed(4)),
        gap: Number(gap.toFixed(4))
      };
    });

    const scatterMae = Math.abs(sumPredScatter / count - sumObsScatter / count);
    const winMae = Math.abs(sumPredWin / count - sumObsWin / count);

    return {
      gameId,
      evaluatedCount: count,
      brierScatter: Number(brierScatter.toFixed(6)),
      brierWin: Number(brierWin.toFixed(6)),
      scatterAccuracy: Number((scatterCorrect / count).toFixed(4)),
      winAccuracy: Number((winCorrect / count).toFixed(4)),
      scatterMae: Number(scatterMae.toFixed(4)),
      winMae: Number(winMae.toFixed(4)),
      calibrationError: Number(eceWin.toFixed(4)),
      reliabilityBins
    };
  }
}
