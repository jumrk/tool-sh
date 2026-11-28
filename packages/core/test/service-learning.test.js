import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BaccaratIntelligenceService,
  BaccaratDatabase,
  ValidationError
} from '../src/index.js';

describe('BaccaratIntelligenceService, Pre-Outcome Calibration & Table Isolation', () => {
  it('enforces pre-outcome prediction logging invariant and computes multi-class Brier/ECE reconciliation', () => {
    const svc = new BaccaratIntelligenceService();
    svc.startSession({
      sessionId: 'bac-cal-1',
      tableId: 'Baccarat-C07',
      tableName: 'Baccarat C07',
      shoeId: 'shoe-1',
      bankroll: 10000,
      baseBet: 100
    });

    const seq = ['B', 'P', 'B', 'B', 'T', 'P', 'B', 'P', 'B', 'B', 'P', 'B'];
    let balance = 10000;

    for (let i = 0; i < seq.length; i += 1) {
      const { prediction } = svc.logPreOutcomePrediction('bac-cal-1', { handIndex: i });
      assert.equal(prediction.status, 'PENDING');
      assert.equal(prediction.targetHandIndex, i);

      const outcome = seq[i];
      const betSide = 'B';
      const betAmount = 100;
      const winAmount = outcome === 'B' ? 195 : outcome === 'T' ? 100 : 0;
      const before = balance;
      balance = before - betAmount + winAmount;

      const ingested = svc.ingestHand({
        sessionId: 'bac-cal-1',
        tableId: 'Baccarat-C07',
        shoeId: 'shoe-1',
        handIndex: i,
        outcome,
        betSide,
        betAmount,
        winAmount,
        balanceBefore: before,
        balanceAfter: balance,
        source: 'backtest'
      });

      assert.ok(ingested.evaluation);
      assert.equal(ingested.evaluation.predictionId, prediction.predictionId);
      assert.ok(ingested.evaluation.brierMultiClass >= 0 && ingested.evaluation.brierMultiClass <= 2);
      assert.ok(ingested.evaluation.brierBanker >= 0 && ingested.evaluation.brierBanker <= 1);

      // Trying to log pre-outcome prediction AFTER hand i has been observed MUST throw ValidationError
      assert.throws(
        () => svc.logPreOutcomePrediction('bac-cal-1', { handIndex: i }),
        ValidationError
      );
    }

    const analysis = svc.analyzeSession('bac-cal-1');
    assert.equal(analysis.calibration.evaluatedCount, 12);
    assert.ok(analysis.calibration.brierMultiClass !== null);
    assert.ok(analysis.calibration.brierBanker !== null);
    assert.ok(analysis.calibration.calibrationError !== null);
    assert.equal(analysis.calibration.reliabilityBins.length, 5);
    assert.equal(analysis.handHistory.length, 12);
    assert.equal(analysis.roadmap.counts.banker, 7);
    assert.equal(analysis.roadmap.counts.player, 4);
    assert.equal(analysis.roadmap.counts.tie, 1);

    svc.close();
  });

  it('strictly isolates tableId profiles, histories, and calibration metrics (Table A != Table B)', () => {
    const svc = new BaccaratIntelligenceService();

    svc.startSession({
      sessionId: 'tbl-a-1',
      tableId: 'TABLE-A',
      tableName: 'Speed Baccarat A',
      shoeId: 'shoe-a1',
      bankroll: 50000,
      baseBet: 500
    });

    for (let i = 0; i < 15; i += 1) {
      svc.logPreOutcomePrediction('tbl-a-1', { handIndex: i });
      svc.ingestHand({
        sessionId: 'tbl-a-1',
        tableId: 'TABLE-A',
        shoeId: 'shoe-a1',
        handIndex: i,
        outcome: 'B',
        betSide: 'B',
        betAmount: 500,
        winAmount: 975,
        balanceBefore: 50000,
        balanceAfter: 50475
      });
    }

    svc.startSession({
      sessionId: 'tbl-b-1',
      tableId: 'TABLE-B',
      tableName: 'Baccarat B',
      shoeId: 'shoe-b1',
      bankroll: 10000,
      baseBet: 100
    });

    // Rejects cross-table hand ingestion
    assert.throws(
      () =>
        svc.ingestHand({
          sessionId: 'tbl-b-1',
          tableId: 'TABLE-A',
          handIndex: 0,
          outcome: 'P'
        }),
      ValidationError
    );

    svc.logPreOutcomePrediction('tbl-b-1', { handIndex: 0 });
    const resB = svc.ingestHand({
      sessionId: 'tbl-b-1',
      tableId: 'TABLE-B',
      shoeId: 'shoe-b1',
      handIndex: 0,
      outcome: 'P',
      betSide: 'B',
      betAmount: 100,
      winAmount: 0,
      balanceBefore: 10000,
      balanceAfter: 9900
    });

    assert.equal(resB.analysis.session.tableId, 'TABLE-B');
    assert.equal(resB.analysis.sessionHistory.priorSessionsCount, 0);
    assert.equal(resB.analysis.shoeProbability.empiricalTableHistory.historicalHands, 1);
    assert.equal(resB.analysis.calibration.evaluatedCount, 1);
    assert.equal(resB.analysis.calibration.tableId, 'TABLE-B');

    const profileA = svc.getTableProfile('TABLE-A');
    const profileB = svc.getTableProfile('TABLE-B');
    assert.equal(profileA.totalHands, 15);
    assert.equal(profileA.totalBanker, 15);
    assert.equal(profileB.totalHands, 1);
    assert.equal(profileB.totalPlayer, 1);

    svc.close();
  });

  it('persists to disk SQLite, exports valid JSONL, and supports arbitrary universal-baccarat tables', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'baccarat-core-test-'));
    const dbPath = path.join(tmpDir, 'baccarat.sqlite');
    const jsonlPath = path.join(tmpDir, 'session.jsonl');

    try {
      const svc1 = new BaccaratIntelligenceService({ dbPath });
      const res = svc1.ingestHand(
        {
          sessionId: 'uni-bac-1',
          tableId: 'universal-baccarat',
          tableName: 'Bàn Baccarat Tự Động',
          handIndex: 0,
          outcome: 'B',
          betSide: 'B',
          betAmount: 100,
          winAmount: 195,
          balanceBefore: 10000,
          balanceAfter: 10095,
          cardsObserved: [1, 8, 2, 4]
        },
        { autoCreateSession: true }
      );

      assert.equal(res.analysis.shoeProbability.shoeComposition.cardCountingActive, true);
      assert.equal(res.analysis.simpleDecision.betAction, 'ĐẶT NHÀ CÁI (B)');
      svc1.exportSessionJsonl('uni-bac-1', jsonlPath);
      svc1.close();

      // Re-open from disk
      const svc2 = new BaccaratIntelligenceService({ dbPath });
      const analysis = svc2.analyzeSession('uni-bac-1');
      assert.equal(analysis.session.currentBankroll, 10095);
      assert.equal(analysis.roadmap.counts.banker, 1);
      assert.equal(analysis.shoeProbability.shoeComposition.cardsSeenCount, 4);
      svc2.close();

      const rows = BaccaratDatabase.readHandsFromJsonl(jsonlPath);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].outcome, 'B');
    } finally {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
      } catch {
        // Windows antivirus/WAL handle release delay
      }
    }
  });

  it('derives running balanceBefore/balanceAfter from session bankroll when omitted (#111 regression)', () => {
    const svc = new BaccaratIntelligenceService();
    svc.startSession({
      sessionId: 'omit-bal-1',
      tableId: 'Baccarat-C07',
      bankroll: 10000,
      baseBet: 100
    });

    // 10 hands matching #111 repro: 6 Banker wins (+95 each = +570), 3 losses (-100 each = -300), 1 Tie (0) => 10270
    const seq = ['B', 'B', 'P', 'B', 'T', 'B', 'P', 'B', 'P', 'B'];
    let lastRes = null;
    for (let i = 0; i < seq.length; i += 1) {
      const outcome = seq[i];
      const winAmount = outcome === 'B' ? 195 : outcome === 'T' ? 100 : 0;
      lastRes = svc.ingestHand({
        sessionId: 'omit-bal-1',
        tableId: 'Baccarat-C07',
        handIndex: i,
        outcome,
        betSide: 'B',
        betAmount: 100,
        winAmount
        // Intentionally omit balanceBefore and balanceAfter
      });
    }

    assert.equal(lastRes.session.currentBankroll, 10270);
    assert.equal(lastRes.analysis.recommendation.status, 'ĐẶT NHÀ CÁI (BANKER)');
    assert.equal(lastRes.analysis.simpleDecision.betAction, 'ĐẶT NHÀ CÁI (B)');
    assert.equal(lastRes.analysis.simpleDecision.recommendedBetAmount, 100);
    svc.close();
  });
});
