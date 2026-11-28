/**
 * @fileoverview Public API for @slot-intel/core (Baccarat AI Intelligence).
 * Exports BaccaratIntelligenceService, storage/calibrator, types/validators, and all analytical engines.
 */

import { randomUUID } from 'node:crypto';
import {
  BACCARAT_OUTCOMES,
  DATA_ADEQUACY_LEVELS,
  INDETERMINABLE_FACTORS_DEFAULT,
  OBSERVATION_SOURCES,
  RECOMMENDATION_STATUSES,
  SIMPLE_BET_ACTIONS,
  ValidationError,
  normalizeBaccaratOutcome,
  validateHandObservation,
  validateRecommendation,
  validateSessionConfig
} from './types.js';
import * as statisticalEngine from './engines/statistical.js';
import {
  HOUSE_EDGE_BANKER_COMMISSION_PCT,
  HOUSE_EDGE_BANKER_SUPERSIX_PCT,
  HOUSE_EDGE_PLAYER_PCT,
  HOUSE_EDGE_TIE_PCT,
  THEORETICAL_P_BANKER,
  THEORETICAL_P_PLAYER,
  THEORETICAL_P_TIE,
  TOTAL_SHOE_CARDS_8_DECK,
  analyzeShoeProbability,
  toBaccaratPointValue
} from './engines/shoe-probability.js';
import { analyzeRoadmap } from './engines/roadmap.js';
import { evaluateRiskManagement, roundToPracticalChip } from './engines/risk-management.js';
import {
  buildHandHistory,
  buildNextHandForecast,
  evaluateConfidence
} from './engines/forecast-calibrator.js';
import { buildRecommendation } from './engines/recommendation.js';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_FALLBACKS,
  VERIFIED_GEMINI_MODELS,
  GeminiAdvisor,
  applyGeminiAdvice,
  buildGeminiPrompt,
  buildGeminiSnapshot,
  maskApiKey,
  normalizeGeminiAdvice,
  parseGeminiJson
} from './engines/gemini-advisor.js';
import { BaccaratDatabase } from './storage/db.js';
import { Calibrator } from './learning/calibrator.js';

export class BaccaratIntelligenceService {
  /**
   * @param {Object} [options]
   * @param {string} [options.dbPath=':memory:']
   * @param {number} [options.maxBetFraction=0.02]
   */
  constructor(options = {}) {
    this.db = new BaccaratDatabase(options.dbPath ?? ':memory:');
    this.calibrator = new Calibrator(this.db);
    this.maxBetFraction = options.maxBetFraction ?? 0.02;
  }

  /**
   * Starts or resumes a Baccarat table session.
   * @param {import('./types.js').SessionConfig} configInput
   */
  startSession(configInput) {
    const config = validateSessionConfig(configInput);
    const sessionId = config.sessionId ?? randomUUID();

    const existing = this.db.getSession(sessionId);
    if (existing) {
      if (existing.tableId !== config.tableId) {
        throw new ValidationError(
          `Session "${sessionId}" belongs to table "${existing.tableId}", cannot resume as "${config.tableId}"`,
          'tableId'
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
   * Logs a pre-outcome prediction BEFORE the next hand result arrives.
   * @param {string} sessionId
   * @param {Object} [options]
   * @param {number} [options.betAmount]
   * @param {number} [options.handIndex]
   */
  logPreOutcomePrediction(sessionId, options = {}) {
    const analysis = this.analyzeSession(sessionId, {
      currentBet: options.betAmount
    });

    const prediction = this.calibrator.logPrediction(sessionId, {
      targetHandIndex: options.handIndex,
      shoeId: analysis.session.shoeId,
      predictedBankerProb: analysis.nextHandForecast.bankerProbPct / 100,
      predictedPlayerProb: analysis.nextHandForecast.playerProbPct / 100,
      predictedTieProb: analysis.nextHandForecast.tieProbPct / 100,
      recommendedStatus: analysis.recommendation.status,
      recommendedSide: analysis.simpleDecision.betSide,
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
  predictNextHand(sessionId, options = {}) {
    return this.logPreOutcomePrediction(sessionId, options);
  }

  /**
   * Reconciles a logged pre-outcome prediction against the observed hand.
   * @param {string} predictionId
   * @param {import('./types.js').BaccaratHandObservation} handObservation
   */
  evaluatePredictionOutcome(predictionId, handObservation) {
    return this.calibrator.evaluatePredictionOutcome(predictionId, handObservation);
  }

  /**
   * Ingests a Baccarat hand observation, reconciles pending predictions for (sessionId, handIndex),
   * updates isolated table profiles, and returns full live analysis.
   *
   * @param {any} rawHand
   * @param {Object} [options]
   * @param {string} [options.predictionId]
   * @param {boolean} [options.autoCreateSession=false]
   */
  ingestHand(rawHand, options = {}) {
    if (!rawHand || typeof rawHand !== 'object') {
      throw new ValidationError('BaccaratHandObservation must be an object');
    }

    const sessionIdKey = typeof rawHand.sessionId === 'string' ? rawHand.sessionId.trim() : '';
    let session = sessionIdKey ? this.db.getSession(sessionIdKey) : null;

    const hasBalanceBefore = rawHand.balanceBefore !== undefined && rawHand.balanceBefore !== null;
    const hasBalanceAfter = rawHand.balanceAfter !== undefined && rawHand.balanceAfter !== null;
    const rawBet = typeof rawHand.betAmount === 'number' && Number.isFinite(rawHand.betAmount) ? rawHand.betAmount : 0;
    const rawWin = typeof rawHand.winAmount === 'number' && Number.isFinite(rawHand.winAmount) ? rawHand.winAmount : 0;

    let hydratedInput = rawHand;
    if (session && (!hasBalanceBefore || !hasBalanceAfter)) {
      const derivedBefore = hasBalanceBefore ? rawHand.balanceBefore : session.currentBankroll;
      const derivedAfter = hasBalanceAfter
        ? rawHand.balanceAfter
        : Math.max(0, derivedBefore - rawBet + rawWin);
      hydratedInput = {
        ...rawHand,
        balanceBefore: derivedBefore,
        balanceAfter: derivedAfter
      };
    } else if (!session && options.autoCreateSession && !hasBalanceBefore && !hasBalanceAfter) {
      const fallbackBankroll = Math.max(1000, rawBet * 50);
      hydratedInput = {
        ...rawHand,
        balanceBefore: fallbackBankroll,
        balanceAfter: Math.max(0, fallbackBankroll - rawBet + rawWin)
      };
    }

    const obs = validateHandObservation(hydratedInput);

    if (!session) {
      if (options.autoCreateSession) {
        const startBankroll = obs.balanceBefore > 0 ? obs.balanceBefore : obs.balanceAfter + obs.betAmount;
        const autoConfig = validateSessionConfig({
          sessionId: obs.sessionId,
          tableId: obs.tableId,
          tableName: obs.tableName,
          provider: rawHand.provider ?? 'unknown',
          shoeId: obs.shoeId,
          bankroll: startBankroll > 0 ? startBankroll : 1000,
          baseBet: obs.betAmount > 0 ? obs.betAmount : 10,
          isCommissionFree: obs.isCommissionFree
        });
        session = this.db.createSession({ ...autoConfig, sessionId: obs.sessionId });
      } else {
        throw new ValidationError(`Session "${obs.sessionId}" does not exist`, 'sessionId');
      }
    }

    if (session.tableId !== obs.tableId) {
      throw new ValidationError(
        `Table isolation violation: session "${obs.sessionId}" is locked to tableId="${session.tableId}", received "${obs.tableId}"`,
        'tableId'
      );
    }

    this.db.insertHandObservation(obs);

    const pendingList = this.db.getPendingPredictionsForHand(obs.sessionId, obs.handIndex);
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
   * Executes all Baccarat analytical engines + calibrator for a session, isolated by tableId/shoeId.
   * @param {string} sessionId
   * @param {Object} [options]
   */
  analyzeSession(sessionId, options = {}) {
    const session = this.db.getSession(sessionId);
    if (!session) {
      throw new ValidationError(`Session "${sessionId}" not found`, 'sessionId');
    }

    const hands = this.db.getSessionHands(sessionId);
    const tableProfile = this.db.getTableProfile(session.tableId);
    const tableSessions = this.db.getSessionSummariesByTable(session.tableId);
    const calibration = this.calibrator.getCalibrationMetrics(session.tableId);

    const shoeProbability = analyzeShoeProbability(hands, {
      tableId: session.tableId,
      shoeId: session.shoeId,
      isCommissionFree: session.isCommissionFree,
      historicalTableProfile: tableProfile
    });

    const roadmap = analyzeRoadmap(hands);

    const currentBet =
      options.currentBet ??
      (hands.length > 0 && hands[hands.length - 1].betAmount > 0
        ? hands[hands.length - 1].betAmount
        : session.baseBet);

    const risk = evaluateRiskManagement({
      hands,
      initialBankroll: session.initialBankroll,
      currentBankroll: session.currentBankroll,
      currentBet,
      baseBet: session.baseBet,
      stopLossPct: session.stopLossPct,
      takeProfitPct: session.takeProfitPct,
      maxBetFraction: this.maxBetFraction,
      shoeProbability
    });

    const confidence = evaluateConfidence(hands, {
      calibration,
      shoeProbability
    });

    const nextHandForecast = buildNextHandForecast({
      hands,
      shoeProbability,
      calibration
    });

    const handHistory = buildHandHistory(hands, { limit: options.historyLimit ?? 50 });

    const recommendation = buildRecommendation({
      hands,
      sessionConfig: session,
      shoeProbability,
      roadmap,
      riskManagement: risk,
      confidenceResult: confidence,
      options: { ...options, currentBet }
    });

    return {
      session,
      recommendation,
      simpleDecision: recommendation.simpleDecision,
      evComparison: shoeProbability.evComparison,
      shoeProbability,
      roadmap,
      risk,
      nextHandForecast,
      handHistory,
      confidence,
      calibration,
      sessionHistory: {
        tableId: session.tableId,
        crossTableIsolationVerified: true,
        priorSessionsCount: tableSessions.filter((s) => s.sessionId !== sessionId).length,
        tableSessions: tableSessions.slice(-10)
      },
      indeterminableFactors: [...INDETERMINABLE_FACTORS_DEFAULT]
    };
  }

  /**
   * @param {string} tableId
   */
  getTableProfile(tableId) {
    const profile = this.db.getTableProfile(tableId);
    const calibration = this.calibrator.getCalibrationMetrics(tableId);
    return profile ? { ...profile, calibration } : null;
  }

  listTables() {
    return this.db.listTableProfiles().map((p) => ({
      ...p,
      calibration: this.calibrator.getCalibrationMetrics(p.tableId)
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
  // Constants & validators
  BACCARAT_OUTCOMES,
  RECOMMENDATION_STATUSES,
  SIMPLE_BET_ACTIONS,
  DATA_ADEQUACY_LEVELS,
  OBSERVATION_SOURCES,
  INDETERMINABLE_FACTORS_DEFAULT,
  ValidationError,
  normalizeBaccaratOutcome,
  validateHandObservation,
  validateSessionConfig,
  validateRecommendation,
  // 8-deck theoretical constants
  TOTAL_SHOE_CARDS_8_DECK,
  THEORETICAL_P_BANKER,
  THEORETICAL_P_PLAYER,
  THEORETICAL_P_TIE,
  HOUSE_EDGE_BANKER_COMMISSION_PCT,
  HOUSE_EDGE_BANKER_SUPERSIX_PCT,
  HOUSE_EDGE_PLAYER_PCT,
  HOUSE_EDGE_TIE_PCT,
  // Storage & Learning
  BaccaratDatabase,
  Calibrator,
  // Engines
  statisticalEngine,
  analyzeShoeProbability,
  toBaccaratPointValue,
  analyzeRoadmap,
  evaluateRiskManagement,
  roundToPracticalChip,
  evaluateConfidence,
  buildNextHandForecast,
  buildHandHistory,
  buildRecommendation,
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_FALLBACKS,
  VERIFIED_GEMINI_MODELS,
  GeminiAdvisor,
  applyGeminiAdvice,
  buildGeminiPrompt,
  buildGeminiSnapshot,
  maskApiKey,
  normalizeGeminiAdvice,
  parseGeminiJson
};
