/**
 * @fileoverview Baccarat Continuous Learning & Probability Calibrator.
 * Enforces strict pre-outcome prediction logging BEFORE hand result is observed,
 * post-outcome reconciliation, multi-class (B/P/T) & binary Brier score, accuracy,
 * and Expected Calibration Error (ECE), strictly isolated per `tableId` / `shoeId`.
 */

import { randomUUID } from 'node:crypto';
import { ValidationError, validateHandObservation } from '../types.js';
import { mean } from '../engines/statistical.js';

export class Calibrator {
  /**
   * @param {import('../storage/db.js').BaccaratDatabase} db
   */
  constructor(db) {
    this.db = db;
  }

  /**
   * Logs a prediction BEFORE the outcome of `targetHandIndex` is observed.
   * Throws ValidationError if a hand observation already exists for (sessionId, targetHandIndex).
   *
   * @param {string} sessionId
   * @param {Object} payload
   */
  logPrediction(sessionId, payload) {
    const session = this.db.getSession(sessionId);
    if (!session) {
      throw new ValidationError(`Session "${sessionId}" not found`, 'sessionId');
    }

    const maxIdx = this.db.getMaxHandIndex(sessionId);
    const targetHandIndex =
      payload.targetHandIndex !== undefined && payload.targetHandIndex !== null
        ? payload.targetHandIndex
        : maxIdx + 1;

    if (!Number.isInteger(targetHandIndex) || targetHandIndex < 0) {
      throw new ValidationError('targetHandIndex must be a non-negative integer', 'targetHandIndex');
    }

    if (this.db.hasHandOutcome(sessionId, targetHandIndex) || targetHandIndex <= maxIdx) {
      throw new ValidationError(
        `Pre-outcome invariant violated: handIndex ${targetHandIndex} has already been observed (maxObserved=${maxIdx}).`,
        'targetHandIndex'
      );
    }

    const pB = Math.max(0, Math.min(1, Number(payload.predictedBankerProb ?? 0.458597)));
    const pP = Math.max(0, Math.min(1, Number(payload.predictedPlayerProb ?? 0.446247)));
    const pT = Math.max(0, Math.min(1, Number(payload.predictedTieProb ?? 0.095156)));
    const sum = pB + pP + pT || 1;

    const record = {
      predictionId: payload.predictionId ?? randomUUID(),
      sessionId,
      tableId: session.tableId,
      shoeId: payload.shoeId ?? session.shoeId,
      targetHandIndex,
      createdAt: Date.now(),
      predictedBankerProb: pB / sum,
      predictedPlayerProb: pP / sum,
      predictedTieProb: pT / sum,
      recommendedStatus: payload.recommendedStatus ?? 'ĐẶT NHÀ CÁI (BANKER)',
      recommendedSide: payload.recommendedSide ?? null,
      currentBet: Number(payload.currentBet ?? session.baseBet),
      suggestedBet: Number(payload.suggestedBet ?? session.baseBet),
      confidence: Number(payload.confidence ?? 0.5),
      dataAdequacy: payload.dataAdequacy ?? 'INSUFFICIENT',
      basis: payload.basis ?? {}
    };

    return this.db.insertPrediction(record);
  }

  /**
   * Reconciles a logged pre-outcome prediction against the actual observed hand outcome.
   *
   * @param {string} predictionId
   * @param {import('../types.js').BaccaratHandObservation} rawHandObservation
   */
  evaluatePredictionOutcome(predictionId, rawHandObservation) {
    const prediction = this.db.getPrediction(predictionId);
    if (!prediction) {
      throw new ValidationError(`Prediction "${predictionId}" not found`, 'predictionId');
    }
    if (prediction.status === 'EVALUATED') {
      throw new ValidationError(`Prediction "${predictionId}" has already been evaluated`, 'predictionId');
    }

    const obs = validateHandObservation(rawHandObservation);
    if (obs.sessionId !== prediction.sessionId) {
      throw new ValidationError(
        `Prediction session "${prediction.sessionId}" does not match hand session "${obs.sessionId}"`,
        'sessionId'
      );
    }
    if (obs.tableId !== prediction.tableId) {
      throw new ValidationError(
        `Table isolation violation: prediction table "${prediction.tableId}" != hand table "${obs.tableId}"`,
        'tableId'
      );
    }
    if (obs.handIndex !== prediction.targetHandIndex) {
      throw new ValidationError(
        `Prediction targetHandIndex (${prediction.targetHandIndex}) does not match handIndex (${obs.handIndex})`,
        'handIndex'
      );
    }

    const yB = obs.outcome === 'B' ? 1 : 0;
    const yP = obs.outcome === 'P' ? 1 : 0;
    const yT = obs.outcome === 'T' ? 1 : 0;

    const brierBanker = Math.pow(prediction.predictedBankerProb - yB, 2);
    const brierPlayer = Math.pow(prediction.predictedPlayerProb - yP, 2);
    const brierTie = Math.pow(prediction.predictedTieProb - yT, 2);
    const brierMultiClass = brierBanker + brierPlayer + brierTie;
    const calibrationAbsError = Math.abs(prediction.predictedBankerProb - yB);

    const netLoss = Math.max(0, obs.betAmount - obs.winAmount);
    const withinExpectedRisk = netLoss <= obs.betAmount;

    const outcome = {
      predictionId,
      sessionId: obs.sessionId,
      tableId: obs.tableId,
      shoeId: obs.shoeId,
      targetHandIndex: obs.handIndex,
      evaluatedAt: Date.now(),
      predictedBankerProb: prediction.predictedBankerProb,
      predictedPlayerProb: prediction.predictedPlayerProb,
      predictedTieProb: prediction.predictedTieProb,
      recommendedSide: prediction.recommendedSide,
      actualOutcome: obs.outcome,
      actualBetSide: obs.betSide,
      actualBetAmount: obs.betAmount,
      actualWinAmount: obs.winAmount,
      brierMultiClass,
      brierBanker,
      brierPlayer,
      calibrationAbsError,
      withinExpectedRisk
    };

    this.db.insertPredictionOutcome(outcome);
    return outcome;
  }

  /**
   * Computes isolated calibration metrics (Brier scores, accuracy, ECE) for a single `tableId`
   * (and optionally filtered to a single `shoeId`).
   * @param {string} tableId
   * @param {string|null} [shoeId=null]
   */
  getCalibrationMetrics(tableId, shoeId = null) {
    if (!tableId) {
      throw new ValidationError('tableId is required for calibration metrics', 'tableId');
    }
    const outcomes = this.db.getEvaluatedOutcomesByTable(tableId, shoeId);
    const count = outcomes.length;

    if (count === 0) {
      return {
        tableId,
        shoeId,
        evaluatedCount: 0,
        brierMultiClass: null,
        brierBanker: null,
        brierPlayer: null,
        sidePickAccuracy: null,
        nonTieSideAccuracy: null,
        bankerMae: null,
        calibrationError: null,
        reliabilityBins: []
      };
    }

    const brierMultiClass = mean(outcomes.map((o) => o.brierMultiClass));
    const brierBanker = mean(outcomes.map((o) => o.brierBanker));
    const brierPlayer = mean(outcomes.map((o) => o.brierPlayer));

    let sidePicks = 0;
    let sideHits = 0;
    let nonTieSidePicks = 0;
    let nonTieSideHits = 0;
    let sumPredB = 0;
    let sumObsB = 0;

    const numBins = 5;
    const bins = Array.from({ length: numBins }, (_, i) => ({
      range: `${(i * 0.2).toFixed(1)}-${((i + 1) * 0.2).toFixed(1)}`,
      count: 0,
      sumPred: 0,
      sumObs: 0
    }));

    for (const o of outcomes) {
      const obsB = o.actualOutcome === 'B' ? 1 : 0;
      sumPredB += o.predictedBankerProb;
      sumObsB += obsB;

      if (o.recommendedSide === 'B' || o.recommendedSide === 'P') {
        sidePicks += 1;
        if (o.recommendedSide === o.actualOutcome) sideHits += 1;
        if (o.actualOutcome !== 'T') {
          nonTieSidePicks += 1;
          if (o.recommendedSide === o.actualOutcome) nonTieSideHits += 1;
        }
      }

      const binIdx = Math.min(numBins - 1, Math.floor(o.predictedBankerProb * numBins));
      bins[binIdx].count += 1;
      bins[binIdx].sumPred += o.predictedBankerProb;
      bins[binIdx].sumObs += obsB;
    }

    let eceBanker = 0;
    const reliabilityBins = bins.map((b) => {
      if (b.count === 0) {
        return { range: b.range, count: 0, avgPredicted: null, observedRate: null, gap: null };
      }
      const avgPred = b.sumPred / b.count;
      const obsRate = b.sumObs / b.count;
      const gap = Math.abs(avgPred - obsRate);
      eceBanker += (b.count / count) * gap;
      return {
        range: b.range,
        count: b.count,
        avgPredicted: Number(avgPred.toFixed(4)),
        observedRate: Number(obsRate.toFixed(4)),
        gap: Number(gap.toFixed(4))
      };
    });

    return {
      tableId,
      shoeId,
      evaluatedCount: count,
      brierMultiClass: Number(brierMultiClass.toFixed(6)),
      brierBanker: Number(brierBanker.toFixed(6)),
      brierPlayer: Number(brierPlayer.toFixed(6)),
      sidePickAccuracy: sidePicks > 0 ? Number((sideHits / sidePicks).toFixed(4)) : null,
      nonTieSideAccuracy: nonTieSidePicks > 0 ? Number((nonTieSideHits / nonTieSidePicks).toFixed(4)) : null,
      bankerMae: Number(Math.abs(sumPredB / count - sumObsB / count).toFixed(4)),
      calibrationError: Number(eceBanker.toFixed(4)),
      reliabilityBins
    };
  }
}
