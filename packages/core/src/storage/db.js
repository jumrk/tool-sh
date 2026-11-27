/**
 * @fileoverview Atomic SQLite persistence (via built-in `node:sqlite`) + JSONL export/import.
 * Enforces strict gameId isolation across sessions, profiles, predictions, and outcomes.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ValidationError } from '../types.js';

export class SlotDatabase {
  /**
   * @param {string} [dbPath=':memory:']
   */
  constructor(dbPath = ':memory:') {
    this.dbPath = dbPath;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this._initSchema();
  }

  _initSchema() {
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS sessions (
        session_id TEXT PRIMARY KEY,
        game_id TEXT NOT NULL,
        game_name TEXT NOT NULL,
        provider TEXT NOT NULL,
        initial_bankroll REAL NOT NULL,
        current_bankroll REAL NOT NULL,
        base_bet REAL NOT NULL,
        theoretical_rtp REAL,
        theoretical_scatter_prob REAL,
        stop_loss_pct REAL NOT NULL,
        stop_win_pct REAL,
        buy_feature_price REAL,
        has_buy_feature INTEGER,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_game_id ON sessions(game_id);

      CREATE TABLE IF NOT EXISTS spin_observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        spin_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        game_id TEXT NOT NULL,
        game_name TEXT NOT NULL,
        provider TEXT NOT NULL,
        spin_index INTEGER NOT NULL,
        timestamp INTEGER NOT NULL,
        bet_amount REAL NOT NULL,
        win_amount REAL NOT NULL,
        balance_before REAL NOT NULL,
        balance_after REAL NOT NULL,
        reel_grid_json TEXT NOT NULL,
        symbols_detected_json TEXT NOT NULL,
        scatter_count INTEGER NOT NULL,
        wild_count INTEGER NOT NULL,
        bonus_count INTEGER NOT NULL,
        free_spin_count INTEGER NOT NULL,
        is_free_spin INTEGER NOT NULL,
        buy_feature_cost REAL NOT NULL,
        is_buy_feature INTEGER NOT NULL,
        recognition_confidence REAL NOT NULL,
        source TEXT NOT NULL,
        UNIQUE(session_id, spin_index),
        FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_spins_session_idx ON spin_observations(session_id, spin_index);
      CREATE INDEX IF NOT EXISTS idx_spins_game_id ON spin_observations(game_id);

      CREATE TABLE IF NOT EXISTS predictions (
        prediction_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        game_id TEXT NOT NULL,
        target_spin_index INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        predicted_scatter_prob REAL NOT NULL,
        predicted_win_prob REAL NOT NULL,
        predicted_expected_rtp REAL,
        recommended_status TEXT NOT NULL,
        current_bet REAL NOT NULL,
        suggested_bet REAL NOT NULL,
        confidence REAL NOT NULL,
        data_adequacy TEXT NOT NULL,
        basis_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(session_id, target_spin_index, status);
      CREATE INDEX IF NOT EXISTS idx_predictions_game ON predictions(game_id);

      CREATE TABLE IF NOT EXISTS prediction_outcomes (
        prediction_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        game_id TEXT NOT NULL,
        target_spin_index INTEGER NOT NULL,
        evaluated_at INTEGER NOT NULL,
        actual_scatter_hit INTEGER NOT NULL,
        actual_win_hit INTEGER NOT NULL,
        actual_win_amount REAL NOT NULL,
        actual_bet_amount REAL NOT NULL,
        actual_rtp REAL NOT NULL,
        brier_scatter REAL NOT NULL,
        brier_win REAL NOT NULL,
        calibration_abs_error REAL NOT NULL,
        within_expected_risk INTEGER NOT NULL,
        outcome_json TEXT NOT NULL,
        FOREIGN KEY(prediction_id) REFERENCES predictions(prediction_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_outcomes_game ON prediction_outcomes(game_id);

      CREATE TABLE IF NOT EXISTS game_profiles (
        game_id TEXT PRIMARY KEY,
        game_name TEXT NOT NULL,
        provider TEXT NOT NULL,
        theoretical_rtp REAL,
        theoretical_scatter_prob REAL,
        has_buy_feature INTEGER,
        total_sessions INTEGER NOT NULL DEFAULT 0,
        total_spins INTEGER NOT NULL DEFAULT 0,
        total_bet REAL NOT NULL DEFAULT 0,
        total_win REAL NOT NULL DEFAULT 0,
        total_scatters INTEGER NOT NULL DEFAULT 0,
        total_scatter_hits INTEGER NOT NULL DEFAULT 0,
        total_free_spins INTEGER NOT NULL DEFAULT 0,
        total_bonus_triggers INTEGER NOT NULL DEFAULT 0,
        total_buy_features INTEGER NOT NULL DEFAULT 0,
        total_buy_cost REAL NOT NULL DEFAULT 0,
        total_buy_win REAL NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `);

    this._ensureColumn('sessions', 'has_buy_feature', 'INTEGER');
    this._ensureColumn('game_profiles', 'has_buy_feature', 'INTEGER');
  }

  _ensureColumn(table, column, colType) {
    const cols = this.db.prepare(`PRAGMA table_info(${table})`).all();
    if (!cols.some((c) => c.name === column)) {
      this.db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${colType}`);
    }
  }

  /**
   * @param {Object} session
   */
  createSession(session) {
    const now = session.createdAt ?? Date.now();
    const hasBuyFeatureInt =
      session.hasBuyFeature === undefined || session.hasBuyFeature === null
        ? null
        : session.hasBuyFeature
          ? 1
          : 0;

    this.db.prepare(`
      INSERT INTO sessions (
        session_id, game_id, game_name, provider,
        initial_bankroll, current_bankroll, base_bet,
        theoretical_rtp, theoretical_scatter_prob,
        stop_loss_pct, stop_win_pct, buy_feature_price, has_buy_feature,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      session.sessionId,
      session.gameId,
      session.gameName,
      session.provider,
      session.bankroll,
      session.bankroll,
      session.baseBet,
      session.theoreticalRtp ?? null,
      session.theoreticalScatterProb ?? null,
      session.stopLossPct ?? 0.35,
      session.stopWinPct ?? null,
      session.buyFeaturePrice ?? null,
      hasBuyFeatureInt,
      'ACTIVE',
      now,
      now
    );

    // Ensure game profile exists and increment session counter
    this.db.prepare(`
      INSERT INTO game_profiles (
        game_id, game_name, provider, theoretical_rtp, theoretical_scatter_prob,
        has_buy_feature, total_sessions, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?)
      ON CONFLICT(game_id) DO UPDATE SET
        game_name = COALESCE(excluded.game_name, game_profiles.game_name),
        provider = COALESCE(excluded.provider, game_profiles.provider),
        theoretical_rtp = COALESCE(excluded.theoretical_rtp, game_profiles.theoretical_rtp),
        theoretical_scatter_prob = COALESCE(excluded.theoretical_scatter_prob, game_profiles.theoretical_scatter_prob),
        has_buy_feature = COALESCE(excluded.has_buy_feature, game_profiles.has_buy_feature),
        total_sessions = game_profiles.total_sessions + 1,
        updated_at = excluded.updated_at
    `).run(
      session.gameId,
      session.gameName,
      session.provider,
      session.theoreticalRtp ?? null,
      session.theoreticalScatterProb ?? null,
      hasBuyFeatureInt,
      now
    );

    return this.getSession(session.sessionId);
  }

  /**
   * @param {string} sessionId
   */
  getSession(sessionId) {
    const row = this.db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(sessionId);
    if (!row) return null;
    return this._mapSession(row);
  }

  _mapSession(row) {
    return {
      sessionId: row.session_id,
      gameId: row.game_id,
      gameName: row.game_name,
      provider: row.provider,
      initialBankroll: row.initial_bankroll,
      currentBankroll: row.current_bankroll,
      baseBet: row.base_bet,
      theoreticalRtp: row.theoretical_rtp,
      theoreticalScatterProb: row.theoretical_scatter_prob,
      stopLossPct: row.stop_loss_pct,
      stopWinPct: row.stop_win_pct,
      buyFeaturePrice: row.buy_feature_price,
      hasBuyFeature:
        row.has_buy_feature === null || row.has_buy_feature === undefined
          ? null
          : Boolean(row.has_buy_feature),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  /**
   * @param {Object} [filter]
   * @param {string} [filter.gameId]
   */
  listSessions(filter = {}) {
    const rows = filter.gameId
      ? this.db.prepare('SELECT * FROM sessions WHERE game_id = ? ORDER BY created_at ASC').all(filter.gameId)
      : this.db.prepare('SELECT * FROM sessions ORDER BY created_at ASC').all();

    return rows.map((row) => this._mapSession(row));
  }

  /**
   * Inserts a validated SpinObservation and atomically updates session bankroll & game profile.
   * @param {import('../types.js').SpinObservation} obs
   */
  insertSpinObservation(obs) {
    const existing = this.db.prepare(
      'SELECT id FROM spin_observations WHERE session_id = ? AND spin_index = ?'
    ).get(obs.sessionId, obs.spinIndex);

    if (existing) {
      throw new ValidationError(
        `Spin index ${obs.spinIndex} already exists in session "${obs.sessionId}"`,
        'spinIndex'
      );
    }

    const now = Date.now();
    this.db.exec('BEGIN');
    try {
      this.db.prepare(`
        INSERT INTO spin_observations (
          spin_id, session_id, game_id, game_name, provider,
          spin_index, timestamp, bet_amount, win_amount,
          balance_before, balance_after, reel_grid_json, symbols_detected_json,
          scatter_count, wild_count, bonus_count, free_spin_count,
          is_free_spin, buy_feature_cost, is_buy_feature,
          recognition_confidence, source
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        obs.spinId,
        obs.sessionId,
        obs.gameId,
        obs.gameName,
        obs.provider,
        obs.spinIndex,
        obs.timestamp,
        obs.betAmount,
        obs.winAmount,
        obs.balanceBefore,
        obs.balanceAfter,
        JSON.stringify(obs.reelGrid ?? []),
        JSON.stringify(obs.symbolsDetected ?? {}),
        obs.scatterCount,
        obs.wildCount,
        obs.bonusCount,
        obs.freeSpinCount,
        obs.isFreeSpin ? 1 : 0,
        obs.buyFeatureCost,
        obs.isBuyFeature ? 1 : 0,
        obs.recognitionConfidence,
        obs.source
      );

      this.db.prepare(`
        UPDATE sessions SET current_bankroll = ?, updated_at = ? WHERE session_id = ?
      `).run(obs.balanceAfter, now, obs.sessionId);

      const scatterHit = obs.scatterCount > 0 ? 1 : 0;
      const fsTrigger = obs.freeSpinCount > 0 && !obs.isFreeSpin ? 1 : 0;
      const bonusTrig = obs.bonusCount > 0 || obs.isBuyFeature ? 1 : 0;
      const buyCount = obs.isBuyFeature ? 1 : 0;
      const buyCost = obs.isBuyFeature ? (obs.buyFeatureCost || obs.betAmount) : 0;
      const buyWin = obs.isBuyFeature ? obs.winAmount : 0;

      this.db.prepare(`
        INSERT INTO game_profiles (
          game_id, game_name, provider,
          total_sessions, total_spins, total_bet, total_win,
          total_scatters, total_scatter_hits, total_free_spins,
          total_bonus_triggers, total_buy_features, total_buy_cost, total_buy_win,
          updated_at
        ) VALUES (?, ?, ?, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(game_id) DO UPDATE SET
          total_spins = game_profiles.total_spins + 1,
          total_bet = game_profiles.total_bet + excluded.total_bet,
          total_win = game_profiles.total_win + excluded.total_win,
          total_scatters = game_profiles.total_scatters + excluded.total_scatters,
          total_scatter_hits = game_profiles.total_scatter_hits + excluded.total_scatter_hits,
          total_free_spins = game_profiles.total_free_spins + excluded.total_free_spins,
          total_bonus_triggers = game_profiles.total_bonus_triggers + excluded.total_bonus_triggers,
          total_buy_features = game_profiles.total_buy_features + excluded.total_buy_features,
          total_buy_cost = game_profiles.total_buy_cost + excluded.total_buy_cost,
          total_buy_win = game_profiles.total_buy_win + excluded.total_buy_win,
          updated_at = excluded.updated_at
      `).run(
        obs.gameId,
        obs.gameName,
        obs.provider,
        obs.betAmount,
        obs.winAmount,
        obs.scatterCount,
        scatterHit,
        fsTrigger,
        bonusTrig,
        buyCount,
        buyCost,
        buyWin,
        now
      );

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * @param {string} sessionId
   * @returns {Array<import('../types.js').SpinObservation>}
   */
  getSessionSpins(sessionId) {
    const rows = this.db.prepare(
      'SELECT * FROM spin_observations WHERE session_id = ? ORDER BY spin_index ASC'
    ).all(sessionId);

    return rows.map((row) => ({
      spinId: row.spin_id,
      sessionId: row.session_id,
      gameId: row.game_id,
      gameName: row.game_name,
      provider: row.provider,
      spinIndex: row.spin_index,
      timestamp: row.timestamp,
      betAmount: row.bet_amount,
      winAmount: row.win_amount,
      balanceBefore: row.balance_before,
      balanceAfter: row.balance_after,
      reelGrid: JSON.parse(row.reel_grid_json),
      symbolsDetected: JSON.parse(row.symbols_detected_json),
      scatterCount: row.scatter_count,
      wildCount: row.wild_count,
      bonusCount: row.bonus_count,
      freeSpinCount: row.free_spin_count,
      isFreeSpin: Boolean(row.is_free_spin),
      buyFeatureCost: row.buy_feature_cost,
      isBuyFeature: Boolean(row.is_buy_feature),
      recognitionConfidence: row.recognition_confidence,
      source: row.source
    }));
  }

  /**
   * Returns max observed spin_index for a session, or -1 if no spins yet.
   * @param {string} sessionId
   * @returns {number}
   */
  getMaxSpinIndex(sessionId) {
    const row = this.db.prepare(
      'SELECT MAX(spin_index) AS max_idx FROM spin_observations WHERE session_id = ?'
    ).get(sessionId);
    return row && row.max_idx !== null && row.max_idx !== undefined ? Number(row.max_idx) : -1;
  }

  /**
   * Checks whether a spin observation already exists for (sessionId, spinIndex).
   * @param {string} sessionId
   * @param {number} spinIndex
   * @returns {boolean}
   */
  hasSpinOutcome(sessionId, spinIndex) {
    const row = this.db.prepare(
      'SELECT 1 AS found FROM spin_observations WHERE session_id = ? AND spin_index = ?'
    ).get(sessionId, spinIndex);
    return Boolean(row);
  }

  /**
   * Returns historical session summaries strictly isolated to `gameId`.
   * @param {string} gameId
   */
  getSessionSummariesByGame(gameId) {
    const rows = this.db.prepare(`
      SELECT
        s.session_id,
        s.game_id,
        s.game_name,
        s.provider,
        s.initial_bankroll,
        s.current_bankroll,
        s.created_at,
        COUNT(o.id) AS total_spins,
        COALESCE(SUM(o.bet_amount), 0) AS total_bet,
        COALESCE(SUM(o.win_amount), 0) AS total_win,
        COALESCE(SUM(CASE WHEN o.scatter_count > 0 THEN 1 ELSE 0 END), 0) AS total_scatter_hits
      FROM sessions s
      LEFT JOIN spin_observations o ON s.session_id = o.session_id
      WHERE s.game_id = ?
      GROUP BY s.session_id
      ORDER BY s.created_at ASC
    `).all(gameId);

    return rows.map((r) => ({
      sessionId: r.session_id,
      gameId: r.game_id,
      gameName: r.game_name,
      provider: r.provider,
      startBalance: r.initial_bankroll,
      endBalance: r.current_bankroll,
      createdAt: r.created_at,
      totalSpins: Number(r.total_spins),
      totalBet: Number(r.total_bet),
      totalWin: Number(r.total_win),
      totalScatterHits: Number(r.total_scatter_hits),
      observedRtp: r.total_bet > 0 ? Number(r.total_win) / Number(r.total_bet) : 0,
      scatterHitRate: r.total_spins > 0 ? Number(r.total_scatter_hits) / Number(r.total_spins) : 0
    }));
  }

  /**
   * @param {Object} pred
   */
  insertPrediction(pred) {
    this.db.prepare(`
      INSERT INTO predictions (
        prediction_id, session_id, game_id, target_spin_index, created_at,
        predicted_scatter_prob, predicted_win_prob, predicted_expected_rtp,
        recommended_status, current_bet, suggested_bet, confidence, data_adequacy,
        basis_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
    `).run(
      pred.predictionId,
      pred.sessionId,
      pred.gameId,
      pred.targetSpinIndex,
      pred.createdAt,
      pred.predictedScatterProb,
      pred.predictedWinProb,
      pred.predictedExpectedRtp ?? null,
      pred.recommendedStatus,
      pred.currentBet,
      pred.suggestedBet,
      pred.confidence,
      pred.dataAdequacy,
      JSON.stringify(pred.basis ?? {})
    );
    return this.getPrediction(pred.predictionId);
  }

  /**
   * @param {string} predictionId
   */
  getPrediction(predictionId) {
    const row = this.db.prepare('SELECT * FROM predictions WHERE prediction_id = ?').get(predictionId);
    if (!row) return null;
    return {
      predictionId: row.prediction_id,
      sessionId: row.session_id,
      gameId: row.game_id,
      targetSpinIndex: row.target_spin_index,
      createdAt: row.created_at,
      predictedScatterProb: row.predicted_scatter_prob,
      predictedWinProb: row.predicted_win_prob,
      predictedExpectedRtp: row.predicted_expected_rtp,
      recommendedStatus: row.recommended_status,
      currentBet: row.current_bet,
      suggestedBet: row.suggested_bet,
      confidence: row.confidence,
      dataAdequacy: row.data_adequacy,
      basis: JSON.parse(row.basis_json),
      status: row.status
    };
  }

  /**
   * @param {string} sessionId
   * @param {number} spinIndex
   */
  getPendingPredictionsForSpin(sessionId, spinIndex) {
    const rows = this.db.prepare(`
      SELECT prediction_id FROM predictions
      WHERE session_id = ? AND target_spin_index = ? AND status = 'PENDING'
      ORDER BY created_at ASC
    `).all(sessionId, spinIndex);
    return rows.map((r) => this.getPrediction(r.prediction_id));
  }

  /**
   * @param {Object} outcome
   */
  insertPredictionOutcome(outcome) {
    this.db.exec('BEGIN');
    try {
      this.db.prepare(`
        INSERT INTO prediction_outcomes (
          prediction_id, session_id, game_id, target_spin_index, evaluated_at,
          actual_scatter_hit, actual_win_hit, actual_win_amount, actual_bet_amount,
          actual_rtp, brier_scatter, brier_win, calibration_abs_error,
          within_expected_risk, outcome_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        outcome.predictionId,
        outcome.sessionId,
        outcome.gameId,
        outcome.targetSpinIndex,
        outcome.evaluatedAt,
        outcome.actualScatterHit ? 1 : 0,
        outcome.actualWinHit ? 1 : 0,
        outcome.actualWinAmount,
        outcome.actualBetAmount,
        outcome.actualRtp,
        outcome.brierScatter,
        outcome.brierWin,
        outcome.calibrationAbsError,
        outcome.withinExpectedRisk ? 1 : 0,
        JSON.stringify(outcome)
      );

      this.db.prepare(`
        UPDATE predictions SET status = 'EVALUATED' WHERE prediction_id = ?
      `).run(outcome.predictionId);

      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Returns all evaluated prediction-outcome pairs strictly for `gameId`.
   * @param {string} gameId
   */
  getEvaluatedOutcomesByGame(gameId) {
    const rows = this.db.prepare(`
      SELECT
        o.*,
        p.predicted_scatter_prob,
        p.predicted_win_prob,
        p.recommended_status,
        p.confidence
      FROM prediction_outcomes o
      JOIN predictions p ON p.prediction_id = o.prediction_id
      WHERE o.game_id = ?
      ORDER BY o.evaluated_at ASC
    `).all(gameId);

    return rows.map((r) => ({
      predictionId: r.prediction_id,
      sessionId: r.session_id,
      gameId: r.game_id,
      targetSpinIndex: r.target_spin_index,
      evaluatedAt: r.evaluated_at,
      predictedScatterProb: r.predicted_scatter_prob,
      predictedWinProb: r.predicted_win_prob,
      recommendedStatus: r.recommended_status,
      confidence: r.confidence,
      actualScatterHit: Boolean(r.actual_scatter_hit),
      actualWinHit: Boolean(r.actual_win_hit),
      actualWinAmount: r.actual_win_amount,
      actualBetAmount: r.actual_bet_amount,
      actualRtp: r.actual_rtp,
      brierScatter: r.brier_scatter,
      brierWin: r.brier_win,
      calibrationAbsError: r.calibration_abs_error,
      withinExpectedRisk: Boolean(r.within_expected_risk)
    }));
  }

  /**
   * @param {string} gameId
   */
  getGameProfile(gameId) {
    const row = this.db.prepare('SELECT * FROM game_profiles WHERE game_id = ?').get(gameId);
    if (!row) return null;
    return this._mapGameProfile(row);
  }

  listGameProfiles() {
    const rows = this.db.prepare('SELECT * FROM game_profiles ORDER BY updated_at DESC').all();
    return rows.map((r) => this._mapGameProfile(r));
  }

  _mapGameProfile(row) {
    const totalBet = Number(row.total_bet);
    const totalWin = Number(row.total_win);
    const totalSpins = Number(row.total_spins);
    const totalBuyCost = Number(row.total_buy_cost);
    const totalBuyWin = Number(row.total_buy_win);
    return {
      gameId: row.game_id,
      gameName: row.game_name,
      provider: row.provider,
      theoreticalRtp: row.theoretical_rtp,
      theoreticalScatterProb: row.theoretical_scatter_prob,
      hasBuyFeature:
        row.has_buy_feature === null || row.has_buy_feature === undefined
          ? null
          : Boolean(row.has_buy_feature),
      totalSessions: Number(row.total_sessions),
      totalSpins,
      totalBet,
      totalWin,
      observedRtp: totalBet > 0 ? totalWin / totalBet : null,
      totalScatters: Number(row.total_scatters),
      totalScatterHits: Number(row.total_scatter_hits),
      observedScatterHitRate: totalSpins > 0 ? Number(row.total_scatter_hits) / totalSpins : null,
      totalFreeSpins: Number(row.total_free_spins),
      totalBonusTriggers: Number(row.total_bonus_triggers),
      totalBuyFeatures: Number(row.total_buy_features),
      totalBuyCost,
      totalBuyWin,
      observedBuyFeatureRoi: totalBuyCost > 0 ? (totalBuyWin - totalBuyCost) / totalBuyCost : null,
      updatedAt: Number(row.updated_at)
    };
  }

  /**
   * Exports all spins of a session to an atomic JSONL file.
   * @param {string} sessionId
   * @param {string} filePath
   */
  exportSessionToJsonl(sessionId, filePath) {
    const spins = this.getSessionSpins(sessionId);
    const abs = path.resolve(filePath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.tmp`;
    const content = spins.map((s) => JSON.stringify(s)).join('\n') + (spins.length ? '\n' : '');
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, abs);
    return { filePath: abs, count: spins.length };
  }

  /**
   * Parses spins from a JSONL file without writing directly to DB.
   * @param {string} filePath
   * @returns {Array<Object>}
   */
  static readSpinsFromJsonl(filePath) {
    const raw = fs.readFileSync(path.resolve(filePath), 'utf8');
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  close() {
    this.db.close();
  }
}
