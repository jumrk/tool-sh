/**
 * @fileoverview Atomic SQLite persistence (via built-in `node:sqlite`) + JSONL export/import
 * for Baccarat sessions, hand observations, pre-outcome predictions, outcomes, and table profiles.
 * Enforces strict tableId & shoeId isolation.
 */

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { ValidationError } from '../types.js';

export class BaccaratDatabase {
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
        table_id TEXT NOT NULL,
        table_name TEXT NOT NULL,
        provider TEXT NOT NULL,
        shoe_id TEXT NOT NULL,
        initial_bankroll REAL NOT NULL,
        current_bankroll REAL NOT NULL,
        base_bet REAL NOT NULL,
        is_commission_free INTEGER NOT NULL DEFAULT 0,
        stop_loss_pct REAL NOT NULL,
        take_profit_pct REAL,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_sessions_table_id ON sessions(table_id);

      CREATE TABLE IF NOT EXISTS hand_observations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hand_id TEXT NOT NULL,
        session_id TEXT NOT NULL,
        table_id TEXT NOT NULL,
        table_name TEXT NOT NULL,
        shoe_id TEXT NOT NULL,
        hand_index INTEGER NOT NULL,
        timestamp INTEGER NOT NULL,
        outcome TEXT NOT NULL,
        bet_side TEXT,
        bet_amount REAL NOT NULL,
        win_amount REAL NOT NULL,
        balance_before REAL NOT NULL,
        balance_after REAL NOT NULL,
        is_commission_free INTEGER NOT NULL,
        side_events_json TEXT NOT NULL,
        cards_observed_json TEXT NOT NULL,
        recognition_confidence REAL NOT NULL,
        source TEXT NOT NULL,
        UNIQUE(session_id, hand_index),
        FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_hands_session_idx ON hand_observations(session_id, hand_index);
      CREATE INDEX IF NOT EXISTS idx_hands_table_shoe ON hand_observations(table_id, shoe_id);

      CREATE TABLE IF NOT EXISTS predictions (
        prediction_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        table_id TEXT NOT NULL,
        shoe_id TEXT NOT NULL,
        target_hand_index INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        predicted_banker_prob REAL NOT NULL,
        predicted_player_prob REAL NOT NULL,
        predicted_tie_prob REAL NOT NULL,
        recommended_status TEXT NOT NULL,
        recommended_side TEXT,
        current_bet REAL NOT NULL,
        suggested_bet REAL NOT NULL,
        confidence REAL NOT NULL,
        data_adequacy TEXT NOT NULL,
        basis_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        FOREIGN KEY(session_id) REFERENCES sessions(session_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_predictions_lookup ON predictions(session_id, target_hand_index, status);
      CREATE INDEX IF NOT EXISTS idx_predictions_table ON predictions(table_id);

      CREATE TABLE IF NOT EXISTS prediction_outcomes (
        prediction_id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        table_id TEXT NOT NULL,
        shoe_id TEXT NOT NULL,
        target_hand_index INTEGER NOT NULL,
        evaluated_at INTEGER NOT NULL,
        actual_outcome TEXT NOT NULL,
        actual_bet_side TEXT,
        actual_bet_amount REAL NOT NULL,
        actual_win_amount REAL NOT NULL,
        brier_multi_class REAL NOT NULL,
        brier_banker REAL NOT NULL,
        brier_player REAL NOT NULL,
        calibration_abs_error REAL NOT NULL,
        within_expected_risk INTEGER NOT NULL,
        outcome_json TEXT NOT NULL,
        FOREIGN KEY(prediction_id) REFERENCES predictions(prediction_id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_outcomes_table ON prediction_outcomes(table_id);

      CREATE TABLE IF NOT EXISTS table_profiles (
        table_id TEXT PRIMARY KEY,
        table_name TEXT NOT NULL,
        provider TEXT NOT NULL,
        is_commission_free INTEGER NOT NULL DEFAULT 0,
        total_sessions INTEGER NOT NULL DEFAULT 0,
        total_hands INTEGER NOT NULL DEFAULT 0,
        total_banker INTEGER NOT NULL DEFAULT 0,
        total_player INTEGER NOT NULL DEFAULT 0,
        total_tie INTEGER NOT NULL DEFAULT 0,
        total_bet REAL NOT NULL DEFAULT 0,
        total_win REAL NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL
      );
    `);
  }

  /**
   * @param {Object} session
   */
  createSession(session) {
    const now = session.createdAt ?? Date.now();
    const commFreeInt = session.isCommissionFree ? 1 : 0;

    this.db.prepare(`
      INSERT INTO sessions (
        session_id, table_id, table_name, provider, shoe_id,
        initial_bankroll, current_bankroll, base_bet, is_commission_free,
        stop_loss_pct, take_profit_pct, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
    `).run(
      session.sessionId,
      session.tableId,
      session.tableName,
      session.provider,
      session.shoeId,
      session.bankroll,
      session.bankroll,
      session.baseBet,
      commFreeInt,
      session.stopLossPct ?? 0.3,
      session.takeProfitPct ?? null,
      now,
      now
    );

    this.db.prepare(`
      INSERT INTO table_profiles (
        table_id, table_name, provider, is_commission_free, total_sessions, updated_at
      ) VALUES (?, ?, ?, ?, 1, ?)
      ON CONFLICT(table_id) DO UPDATE SET
        table_name = COALESCE(excluded.table_name, table_profiles.table_name),
        provider = COALESCE(excluded.provider, table_profiles.provider),
        is_commission_free = excluded.is_commission_free,
        total_sessions = table_profiles.total_sessions + 1,
        updated_at = excluded.updated_at
    `).run(
      session.tableId,
      session.tableName,
      session.provider,
      commFreeInt,
      now
    );

    return this.getSession(session.sessionId);
  }

  _mapSession(row) {
    return {
      sessionId: row.session_id,
      tableId: row.table_id,
      tableName: row.table_name,
      provider: row.provider,
      shoeId: row.shoe_id,
      initialBankroll: row.initial_bankroll,
      currentBankroll: row.current_bankroll,
      baseBet: row.base_bet,
      isCommissionFree: Boolean(row.is_commission_free),
      stopLossPct: row.stop_loss_pct,
      takeProfitPct: row.take_profit_pct,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  /**
   * @param {string} sessionId
   */
  getSession(sessionId) {
    const row = this.db.prepare('SELECT * FROM sessions WHERE session_id = ?').get(sessionId);
    return row ? this._mapSession(row) : null;
  }

  /**
   * @param {Object} [filter]
   * @param {string} [filter.tableId]
   */
  listSessions(filter = {}) {
    const rows = filter.tableId
      ? this.db.prepare('SELECT * FROM sessions WHERE table_id = ? ORDER BY created_at ASC').all(filter.tableId)
      : this.db.prepare('SELECT * FROM sessions ORDER BY created_at ASC').all();
    return rows.map((r) => this._mapSession(r));
  }

  /**
   * Inserts a validated BaccaratHandObservation and updates session bankroll + table profile.
   * @param {import('../types.js').BaccaratHandObservation} obs
   */
  insertHandObservation(obs) {
    const existing = this.db.prepare(
      'SELECT id FROM hand_observations WHERE session_id = ? AND hand_index = ?'
    ).get(obs.sessionId, obs.handIndex);

    if (existing) {
      throw new ValidationError(
        `Hand index ${obs.handIndex} already exists in session "${obs.sessionId}"`,
        'handIndex'
      );
    }

    const now = Date.now();
    this.db.exec('BEGIN');
    try {
      this.db.prepare(`
        INSERT INTO hand_observations (
          hand_id, session_id, table_id, table_name, shoe_id,
          hand_index, timestamp, outcome, bet_side, bet_amount, win_amount,
          balance_before, balance_after, is_commission_free,
          side_events_json, cards_observed_json, recognition_confidence, source
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        obs.handId,
        obs.sessionId,
        obs.tableId,
        obs.tableName,
        obs.shoeId,
        obs.handIndex,
        obs.timestamp,
        obs.outcome,
        obs.betSide,
        obs.betAmount,
        obs.winAmount,
        obs.balanceBefore,
        obs.balanceAfter,
        obs.isCommissionFree ? 1 : 0,
        JSON.stringify(obs.sideEvents ?? {}),
        JSON.stringify(obs.cardsObserved ?? []),
        obs.recognitionConfidence,
        obs.source
      );

      this.db.prepare(`
        UPDATE sessions SET current_bankroll = ?, shoe_id = ?, updated_at = ? WHERE session_id = ?
      `).run(obs.balanceAfter, obs.shoeId, now, obs.sessionId);

      const bInc = obs.outcome === 'B' ? 1 : 0;
      const pInc = obs.outcome === 'P' ? 1 : 0;
      const tInc = obs.outcome === 'T' ? 1 : 0;

      this.db.prepare(`
        INSERT INTO table_profiles (
          table_id, table_name, provider, is_commission_free,
          total_sessions, total_hands, total_banker, total_player, total_tie,
          total_bet, total_win, updated_at
        ) VALUES (?, ?, 'unknown', ?, 0, 1, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(table_id) DO UPDATE SET
          total_hands = table_profiles.total_hands + 1,
          total_banker = table_profiles.total_banker + excluded.total_banker,
          total_player = table_profiles.total_player + excluded.total_player,
          total_tie = table_profiles.total_tie + excluded.total_tie,
          total_bet = table_profiles.total_bet + excluded.total_bet,
          total_win = table_profiles.total_win + excluded.total_win,
          updated_at = excluded.updated_at
      `).run(
        obs.tableId,
        obs.tableName,
        obs.isCommissionFree ? 1 : 0,
        bInc,
        pInc,
        tInc,
        obs.betAmount,
        obs.winAmount,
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
   * @returns {Array<import('../types.js').BaccaratHandObservation>}
   */
  getSessionHands(sessionId) {
    const rows = this.db.prepare(
      'SELECT * FROM hand_observations WHERE session_id = ? ORDER BY hand_index ASC'
    ).all(sessionId);

    return rows.map((row) => ({
      handId: row.hand_id,
      sessionId: row.session_id,
      tableId: row.table_id,
      tableName: row.table_name,
      shoeId: row.shoe_id,
      handIndex: row.hand_index,
      timestamp: row.timestamp,
      outcome: row.outcome,
      betSide: row.bet_side,
      betAmount: row.bet_amount,
      winAmount: row.win_amount,
      balanceBefore: row.balance_before,
      balanceAfter: row.balance_after,
      isCommissionFree: Boolean(row.is_commission_free),
      sideEvents: JSON.parse(row.side_events_json),
      cardsObserved: JSON.parse(row.cards_observed_json),
      recognitionConfidence: row.recognition_confidence,
      source: row.source
    }));
  }

  /**
   * @param {string} sessionId
   * @returns {number}
   */
  getMaxHandIndex(sessionId) {
    const row = this.db.prepare(
      'SELECT MAX(hand_index) AS max_idx FROM hand_observations WHERE session_id = ?'
    ).get(sessionId);
    return row && row.max_idx !== null && row.max_idx !== undefined ? Number(row.max_idx) : -1;
  }

  /**
   * @param {string} sessionId
   * @param {number} handIndex
   * @returns {boolean}
   */
  hasHandOutcome(sessionId, handIndex) {
    const row = this.db.prepare(
      'SELECT 1 AS found FROM hand_observations WHERE session_id = ? AND hand_index = ?'
    ).get(sessionId, handIndex);
    return Boolean(row);
  }

  /**
   * Returns session summaries strictly isolated to `tableId`.
   * @param {string} tableId
   */
  getSessionSummariesByTable(tableId) {
    const rows = this.db.prepare(`
      SELECT
        s.session_id,
        s.table_id,
        s.table_name,
        s.provider,
        s.shoe_id,
        s.initial_bankroll,
        s.current_bankroll,
        s.created_at,
        COUNT(h.id) AS total_hands,
        COALESCE(SUM(CASE WHEN h.outcome = 'B' THEN 1 ELSE 0 END), 0) AS total_banker,
        COALESCE(SUM(CASE WHEN h.outcome = 'P' THEN 1 ELSE 0 END), 0) AS total_player,
        COALESCE(SUM(CASE WHEN h.outcome = 'T' THEN 1 ELSE 0 END), 0) AS total_tie,
        COALESCE(SUM(h.bet_amount), 0) AS total_bet,
        COALESCE(SUM(h.win_amount), 0) AS total_win
      FROM sessions s
      LEFT JOIN hand_observations h ON s.session_id = h.session_id
      WHERE s.table_id = ?
      GROUP BY s.session_id
      ORDER BY s.created_at ASC
    `).all(tableId);

    return rows.map((r) => ({
      sessionId: r.session_id,
      tableId: r.table_id,
      tableName: r.table_name,
      provider: r.provider,
      shoeId: r.shoe_id,
      startBalance: r.initial_bankroll,
      endBalance: r.current_bankroll,
      createdAt: r.created_at,
      totalHands: Number(r.total_hands),
      totalBanker: Number(r.total_banker),
      totalPlayer: Number(r.total_player),
      totalTie: Number(r.total_tie),
      totalBet: Number(r.total_bet),
      totalWin: Number(r.total_win)
    }));
  }

  /**
   * @param {Object} pred
   */
  insertPrediction(pred) {
    this.db.prepare(`
      INSERT INTO predictions (
        prediction_id, session_id, table_id, shoe_id, target_hand_index, created_at,
        predicted_banker_prob, predicted_player_prob, predicted_tie_prob,
        recommended_status, recommended_side, current_bet, suggested_bet,
        confidence, data_adequacy, basis_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
    `).run(
      pred.predictionId,
      pred.sessionId,
      pred.tableId,
      pred.shoeId,
      pred.targetHandIndex,
      pred.createdAt,
      pred.predictedBankerProb,
      pred.predictedPlayerProb,
      pred.predictedTieProb,
      pred.recommendedStatus,
      pred.recommendedSide ?? null,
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
      tableId: row.table_id,
      shoeId: row.shoe_id,
      targetHandIndex: row.target_hand_index,
      createdAt: row.created_at,
      predictedBankerProb: row.predicted_banker_prob,
      predictedPlayerProb: row.predicted_player_prob,
      predictedTieProb: row.predicted_tie_prob,
      recommendedStatus: row.recommended_status,
      recommendedSide: row.recommended_side,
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
   * @param {number} handIndex
   */
  getPendingPredictionsForHand(sessionId, handIndex) {
    const rows = this.db.prepare(`
      SELECT prediction_id FROM predictions
      WHERE session_id = ? AND target_hand_index = ? AND status = 'PENDING'
      ORDER BY created_at ASC
    `).all(sessionId, handIndex);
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
          prediction_id, session_id, table_id, shoe_id, target_hand_index, evaluated_at,
          actual_outcome, actual_bet_side, actual_bet_amount, actual_win_amount,
          brier_multi_class, brier_banker, brier_player, calibration_abs_error,
          within_expected_risk, outcome_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        outcome.predictionId,
        outcome.sessionId,
        outcome.tableId,
        outcome.shoeId,
        outcome.targetHandIndex,
        outcome.evaluatedAt,
        outcome.actualOutcome,
        outcome.actualBetSide ?? null,
        outcome.actualBetAmount,
        outcome.actualWinAmount,
        outcome.brierMultiClass,
        outcome.brierBanker,
        outcome.brierPlayer,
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
   * Strictly isolated to `tableId` (and optionally `shoeId`).
   * @param {string} tableId
   * @param {string|null} [shoeId=null]
   */
  getEvaluatedOutcomesByTable(tableId, shoeId = null) {
    const rows = shoeId
      ? this.db.prepare(`
          SELECT o.*, p.predicted_banker_prob, p.predicted_player_prob, p.predicted_tie_prob,
                 p.recommended_status, p.recommended_side, p.confidence
          FROM prediction_outcomes o
          JOIN predictions p ON p.prediction_id = o.prediction_id
          WHERE o.table_id = ? AND o.shoe_id = ?
          ORDER BY o.evaluated_at ASC
        `).all(tableId, shoeId)
      : this.db.prepare(`
          SELECT o.*, p.predicted_banker_prob, p.predicted_player_prob, p.predicted_tie_prob,
                 p.recommended_status, p.recommended_side, p.confidence
          FROM prediction_outcomes o
          JOIN predictions p ON p.prediction_id = o.prediction_id
          WHERE o.table_id = ?
          ORDER BY o.evaluated_at ASC
        `).all(tableId);

    return rows.map((r) => ({
      predictionId: r.prediction_id,
      sessionId: r.session_id,
      tableId: r.table_id,
      shoeId: r.shoe_id,
      targetHandIndex: r.target_hand_index,
      evaluatedAt: r.evaluated_at,
      predictedBankerProb: r.predicted_banker_prob,
      predictedPlayerProb: r.predicted_player_prob,
      predictedTieProb: r.predicted_tie_prob,
      recommendedStatus: r.recommended_status,
      recommendedSide: r.recommended_side,
      confidence: r.confidence,
      actualOutcome: r.actual_outcome,
      actualBetSide: r.actual_bet_side,
      actualBetAmount: r.actual_bet_amount,
      actualWinAmount: r.actual_win_amount,
      brierMultiClass: r.brier_multi_class,
      brierBanker: r.brier_banker,
      brierPlayer: r.brier_player,
      calibrationAbsError: r.calibration_abs_error,
      withinExpectedRisk: Boolean(r.within_expected_risk)
    }));
  }

  /**
   * @param {string} tableId
   */
  getTableProfile(tableId) {
    const row = this.db.prepare('SELECT * FROM table_profiles WHERE table_id = ?').get(tableId);
    return row ? this._mapTableProfile(row) : null;
  }

  listTableProfiles() {
    const rows = this.db.prepare('SELECT * FROM table_profiles ORDER BY updated_at DESC').all();
    return rows.map((r) => this._mapTableProfile(r));
  }

  _mapTableProfile(row) {
    const totalHands = Number(row.total_hands);
    return {
      tableId: row.table_id,
      tableName: row.table_name,
      provider: row.provider,
      isCommissionFree: Boolean(row.is_commission_free),
      totalSessions: Number(row.total_sessions),
      totalHands,
      totalBanker: Number(row.total_banker),
      totalPlayer: Number(row.total_player),
      totalTie: Number(row.total_tie),
      bankerRate: totalHands > 0 ? Number(row.total_banker) / totalHands : null,
      playerRate: totalHands > 0 ? Number(row.total_player) / totalHands : null,
      tieRate: totalHands > 0 ? Number(row.total_tie) / totalHands : null,
      totalBet: Number(row.total_bet),
      totalWin: Number(row.total_win),
      updatedAt: Number(row.updated_at)
    };
  }

  /**
   * Exports all hands of a session to an atomic JSONL file.
   * @param {string} sessionId
   * @param {string} filePath
   */
  exportSessionToJsonl(sessionId, filePath) {
    const hands = this.getSessionHands(sessionId);
    const abs = path.resolve(filePath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    const tmp = `${abs}.tmp`;
    const content = hands.map((h) => JSON.stringify(h)).join('\n') + (hands.length ? '\n' : '');
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, abs);
    return { filePath: abs, count: hands.length };
  }

  /**
   * @param {string} filePath
   * @returns {Array<Object>}
   */
  static readHandsFromJsonl(filePath) {
    const raw = fs.readFileSync(path.resolve(filePath), 'utf8');
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  }

  close() {
    try {
      if (this.dbPath !== ':memory:') {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      }
    } catch {
      // ignore if already closed
    }
    this.db.close();
  }
}
