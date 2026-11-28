/**
 * @fileoverview Public API for @slot-intel/core.
 * Exports SlotIntelligenceService, storage/calibrator, types/validators, and all 10 engines.
 */

import { randomUUID } from 'node:crypto';
import {
  BUY_BONUS_DECISIONS,
  DATA_ADEQUACY_LEVELS,
  INDETERMINABLE_FACTORS_DEFAULT,
  OBSERVATION_SOURCES,
  RECOMMENDATION_STATUSES,
  SIMPLE_BET_ACTIONS,
  ValidationError,
  validateRecommendation,
  validateSessionConfig,
  validateSpinObservation
} from './types.js';
import * as statisticalEngine from './engines/statistical.js';
import {
  analyzeProbabilities,
  buildNextSpinForecast,
  buildSpinHistory
} from './engines/probability.js';
import { analyzeScatterBonus } from './engines/scatter-bonus.js';
import { analyzeBuyFeature } from './engines/buy-feature.js';
import { analyzePatternTrend } from './engines/pattern-trend.js';
import { analyzeRtpVolatility } from './engines/rtp-volatility.js';
import { evaluateRiskManagement } from './engines/risk-management.js';
import {
  comparePhases,
  compareSessionsByGame,
  summarizeSession
} from './engines/session-history.js';
import { evaluateConfidence } from './engines/confidence.js';
import {
  buildRecommendation,
  computeSafeBetRange,
  roundToPracticalDenomination
} from './engines/recommendation.js';
import { SlotDatabase } from './storage/db.js';
import { Calibrator } from './learning/calibrator.js';

export class SlotIntelligenceService {
  /**
   * @param {Object} [options]
   * @param {string} [options.dbPath=':memory:']
   * @param {number} [options.minBuySamples=15]
   * @param {number} [options.maxBetFraction=0.02]
   */
  constructor(options = {}) {
    this.db = new SlotDatabase(options.dbPath ?? ':memory:');
    this.calibrator = new Calibrator(this.db);
    this.minBuySamples = options.minBuySamples ?? 15;
    this.maxBetFraction = options.maxBetFraction ?? 0.02;
  }

  /**
   * Starts or resumes a game session.
   * @param {import('./types.js').SessionConfig} configInput
   */
  startSession(configInput) {
    const config = validateSessionConfig(configInput);
    const sessionId = config.sessionId ?? randomUUID();

    const existing = this.db.getSession(sessionId);
    if (existing) {
      if (existing.gameId !== config.gameId) {
        throw new ValidationError(
          `Session "${sessionId}" belongs to game "${existing.gameId}", cannot resume as "${config.gameId}"`,
          'gameId'
        );
      }
      const analysis = this.analyzeSession(sessionId);
      return { session: existing, analysis };
    }

    const session = this.db.createSession({ ...config, sessionId });
    const analysis = this.analyzeSession(sessionId);
    return { session, analysis };
  }

  /**
   * @param {string} sessionId
   */
  getSession(sessionId) {
    return this.db.getSession(sessionId);
  }

  /**
   * @param {Object} [filter]
   */
  listSessions(filter = {}) {
    return this.db.listSessions(filter);
  }

  /**
   * Logs a pre-outcome prediction BEFORE the next spin result arrives.
   * @param {string} sessionId
   * @param {Object} [options]
   * @param {number} [options.betAmount]
   * @param {boolean} [options.isBuyFeature]
   * @param {number} [options.buyFeatureCost]
   * @param {number} [options.spinIndex]
   */
  logPreOutcomePrediction(sessionId, options = {}) {
    const analysis = this.analyzeSession(sessionId, {
      evaluatingBuyFeature: Boolean(options.isBuyFeature),
      currentBet: options.betAmount
    });

    const scatterEntry = analysis.probability.bySymbol.Scatter;
    const anyWinEntry = analysis.probability.bySymbol.AnyWin;

    const predictedScatterProb =
      scatterEntry?.aiPrediction?.estimatedNextSpinHitProb ??
      scatterEntry?.observed?.hitFrequency ??
      0.05;
    const predictedWinProb =
      anyWinEntry?.aiPrediction?.estimatedNextSpinHitProb ??
      anyWinEntry?.observed?.hitFrequency ??
      0.25;

    const prediction = this.calibrator.logPrediction(sessionId, {
      targetSpinIndex: options.spinIndex,
      predictedScatterProb,
      predictedWinProb,
      predictedExpectedRtp: analysis.session.theoreticalRtp ?? analysis.rtpVolatility.observedRtp,
      recommendedStatus: analysis.recommendation.status,
      currentBet: analysis.recommendation.currentBet,
      suggestedBet: analysis.recommendation.suggestedBet,
      confidence: analysis.recommendation.confidence,
      dataAdequacy: analysis.recommendation.dataAdequacy,
      basis: analysis.recommendation.statisticalBasis,
      predictionId: analysis.recommendation.predictionId
    });

    return {
      prediction,
      recommendation: analysis.recommendation
    };
  }

  /**
   * Alias for logPreOutcomePrediction.
   */
  predictNextSpin(sessionId, options = {}) {
    return this.logPreOutcomePrediction(sessionId, options);
  }

  /**
   * Reconciles a previously logged pre-outcome prediction against the observed spin.
   * @param {string} predictionId
   * @param {import('./types.js').SpinObservation} spinObservation
   */
  evaluatePredictionOutcome(predictionId, spinObservation) {
    return this.calibrator.evaluatePredictionOutcome(predictionId, spinObservation);
  }

  /**
   * Ingests a spin observation, automatically evaluates any pending pre-outcome predictions
   * for (sessionId, spinIndex), updates isolated game profiles, and returns fresh live analysis.
   *
   * @param {any} rawSpin
   * @param {Object} [options]
   * @param {string} [options.predictionId]
   * @param {boolean} [options.autoCreateSession=false]
   */
  ingestSpin(rawSpin, options = {}) {
    const obs = validateSpinObservation(rawSpin);
    let session = this.db.getSession(obs.sessionId);

    if (!session) {
      if (options.autoCreateSession) {
        const startBankroll = obs.balanceBefore > 0 ? obs.balanceBefore : obs.balanceAfter + obs.betAmount;
        session = this.db.createSession({
          sessionId: obs.sessionId,
          gameId: obs.gameId,
          gameName: obs.gameName,
          provider: obs.provider,
          bankroll: startBankroll,
          baseBet: obs.betAmount > 0 ? obs.betAmount : 1
        });
      } else {
        throw new ValidationError(`Session "${obs.sessionId}" does not exist`, 'sessionId');
      }
    }

    if (session.gameId !== obs.gameId) {
      throw new ValidationError(
        `Game isolation violation: session "${obs.sessionId}" is locked to gameId="${session.gameId}", received "${obs.gameId}"`,
        'gameId'
      );
    }

    this.db.insertSpinObservation(obs);

    // Evaluate any explicit predictionId or pending pre-outcome predictions matching this spinIndex
    const pendingList = this.db.getPendingPredictionsForSpin(obs.sessionId, obs.spinIndex);
    const pendingIds = new Set(pendingList.map((p) => p.predictionId));
    if (options.predictionId && !pendingIds.has(options.predictionId)) {
      const explicitPred = this.db.getPrediction(options.predictionId);
      if (explicitPred && explicitPred.status === 'PENDING') {
        pendingList.push(explicitPred);
      }
    }

    const evaluations = [];
    for (const pred of pendingList) {
      evaluations.push(this.calibrator.evaluatePredictionOutcome(pred.predictionId, obs));
    }

    const updatedSession = this.db.getSession(obs.sessionId);
    const analysis = this.analyzeSession(obs.sessionId);

    return {
      observation: obs,
      evaluation: evaluations[0] ?? null,
      evaluations,
      session: updatedSession,
      analysis
    };
  }

  /**
   * Executes all 10 analytical engines + calibrator for a session, strictly isolated to its gameId.
   * @param {string} sessionId
   * @param {Object} [options]
   */
  analyzeSession(sessionId, options = {}) {
    const session = this.db.getSession(sessionId);
    if (!session) {
      throw new ValidationError(`Session "${sessionId}" not found`, 'sessionId');
    }

    const spins = this.db.getSessionSpins(sessionId);
    const gameProfile = this.db.getGameProfile(session.gameId);
    const historicalSessions = this.db.getSessionSummariesByGame(session.gameId);
    const calibration = this.calibrator.getCalibrationMetrics(session.gameId);

    const probability = analyzeProbabilities(spins, {
      gameId: session.gameId,
      theoreticalScatterProb: session.theoreticalScatterProb,
      historicalProfile: gameProfile
    });

    const scatterBonus = analyzeScatterBonus(spins, {
      theoreticalScatterProb: session.theoreticalScatterProb,
      historicalProfile: gameProfile
    });

    const hasBuyFeature =
      options.hasBuyFeature !== undefined && options.hasBuyFeature !== null
        ? options.hasBuyFeature
        : (session.hasBuyFeature ?? gameProfile?.hasBuyFeature ?? null);

    const buyFeature = analyzeBuyFeature(spins, {
      configuredBuyPrice: session.buyFeaturePrice,
      hasBuyFeature,
      evaluatingBuyFeature: Boolean(options.evaluatingBuyFeature),
      remainingBankroll: session.currentBankroll,
      minSamples: this.minBuySamples
    });

    const patternTrend = analyzePatternTrend(spins);

    const rtpVolatility = analyzeRtpVolatility(spins, {
      initialBankroll: session.initialBankroll,
      theoreticalRtp: session.theoreticalRtp,
      baseBet: session.baseBet
    });

    const currentSummary = summarizeSession(spins, session);
    const phaseComparison = comparePhases(spins);
    const crossSessionComparison = compareSessionsByGame(
      session.gameId,
      historicalSessions,
      currentSummary
    );
    const sessionHistory = {
      currentSummary,
      phaseComparison,
      crossSessionComparison
    };

    const confidence = evaluateConfidence(spins, {
      calibrationMetrics: calibration,
      rtpVolatility
    });

    const currentBet =
      options.currentBet ??
      (spins.length > 0 ? spins[spins.length - 1].betAmount : session.baseBet);

    const risk = evaluateRiskManagement({
      initialBankroll: session.initialBankroll,
      currentBankroll: session.currentBankroll,
      currentBet,
      baseBet: session.baseBet,
      stopLossPct: session.stopLossPct,
      stopWinPct: session.stopWinPct,
      maxBetFraction: this.maxBetFraction,
      rtpVolatility,
      patternTrend,
      dataAdequacy: confidence.dataAdequacy
    });

    const recommendation = buildRecommendation({
      spins,
      sessionConfig: session,
      probability,
      scatterBonus,
      buyFeature,
      patternTrend,
      rtpVolatility,
      riskManagement: risk,
      sessionHistory,
      confidenceResult: confidence,
      options
    });

    const spinHistory = buildSpinHistory(spins, { limit: options.historyLimit ?? 50 });
    const nextSpinForecast = buildNextSpinForecast({
      spins,
      probability,
      rtpVolatility,
      calibration
    });

    return {
      session,
      recommendation,
      simpleDecision: recommendation.simpleDecision,
      symbolStats: probability.symbols,
      perSymbolStats: probability.perSymbolStats,
      perSymbolStatsMap: probability.perSymbolStatsMap,
      spinHistory,
      nextSpinForecast,
      probability,
      scatterBonus,
      buyFeature,
      patternTrend,
      rtpVolatility,
      risk,
      sessionHistory,
      confidence,
      calibration,
      indeterminableFactors: [...INDETERMINABLE_FACTORS_DEFAULT]
    };
  }

  /**
   * @param {string} gameId
   */
  getGameProfile(gameId) {
    const profile = this.db.getGameProfile(gameId);
    const calibration = this.calibrator.getCalibrationMetrics(gameId);
    return profile ? { ...profile, calibration } : null;
  }

  listGames() {
    return this.db.listGameProfiles().map((p) => ({
      ...p,
      calibration: this.calibrator.getCalibrationMetrics(p.gameId)
    }));
  }

  /**
   * @param {string} sessionId
   * @param {string} filePath
   */
  exportSessionJsonl(sessionId, filePath) {
    return this.db.exportSessionToJsonl(sessionId, filePath);
  }

  close() {
    this.db.close();
  }
}

export {
  // Types & validators
  RECOMMENDATION_STATUSES,
  SIMPLE_BET_ACTIONS,
  BUY_BONUS_DECISIONS,
  DATA_ADEQUACY_LEVELS,
  OBSERVATION_SOURCES,
  INDETERMINABLE_FACTORS_DEFAULT,
  ValidationError,
  validateSpinObservation,
  validateSessionConfig,
  validateRecommendation,
  // Storage & Learning
  SlotDatabase,
  Calibrator,
  // All 10 analytical engines
  statisticalEngine,
  analyzeProbabilities,
  buildSpinHistory,
  buildNextSpinForecast,
  analyzeScatterBonus,
  analyzeBuyFeature,
  analyzePatternTrend,
  analyzeRtpVolatility,
  evaluateRiskManagement,
  summarizeSession,
  comparePhases,
  compareSessionsByGame,
  evaluateConfidence,
  buildRecommendation,
  computeSafeBetRange,
  roundToPracticalDenomination
};
