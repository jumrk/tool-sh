import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SlotIntelligenceService,
  SlotDatabase,
  ValidationError
} from '../src/index.js';

describe('SlotIntelligenceService, Pre-Outcome Logging & Game Isolation', () => {
  it('enforces pre-outcome prediction logging invariant and computes Brier/ECE reconciliation', () => {
    const svc = new SlotIntelligenceService();
    svc.startSession({
      sessionId: 'sess-cal-1',
      gameId: 'PG-Mahjong',
      gameName: 'Mahjong Ways 2',
      provider: 'PG',
      bankroll: 2000,
      baseBet: 10,
      theoreticalRtp: 0.969,
      theoreticalScatterProb: 0.07
    });

    let balance = 2000;
    for (let i = 0; i < 15; i += 1) {
      // Log prediction BEFORE spin i outcome is revealed
      const { prediction } = svc.logPreOutcomePrediction('sess-cal-1', { spinIndex: i });
      assert.equal(prediction.status, 'PENDING');
      assert.equal(prediction.targetSpinIndex, i);

      const win = i % 3 === 0 ? 25 : 0;
      const scatter = i === 7 ? 2 : 0;
      const before = balance;
      balance = before - 10 + win;

      const ingested = svc.ingestSpin({
        sessionId: 'sess-cal-1',
        gameId: 'PG-Mahjong',
        spinIndex: i,
        betAmount: 10,
        winAmount: win,
        balanceBefore: before,
        balanceAfter: balance,
        scatterCount: scatter,
        source: 'backtest'
      });

      assert.ok(ingested.evaluation);
      assert.equal(ingested.evaluation.predictionId, prediction.predictionId);
      assert.ok(ingested.evaluation.brierWin >= 0 && ingested.evaluation.brierWin <= 1);
      assert.ok(ingested.evaluation.brierScatter >= 0 && ingested.evaluation.brierScatter <= 1);

      // Trying to log a prediction AFTER spin i has been observed MUST fail!
      assert.throws(
        () => svc.logPreOutcomePrediction('sess-cal-1', { spinIndex: i }),
        ValidationError
      );
    }

    const analysis = svc.analyzeSession('sess-cal-1');
    assert.equal(analysis.calibration.evaluatedCount, 15);
    assert.ok(analysis.calibration.brierWin !== null);
    assert.ok(analysis.calibration.calibrationError !== null);
    assert.equal(analysis.calibration.reliabilityBins.length, 5);

    svc.close();
  });

  it('strictly isolates gameId profiles, histories, and calibration metrics (Game A != Game B)', () => {
    const svc = new SlotIntelligenceService();

    // Game A: high payouts & frequent scatters
    svc.startSession({
      sessionId: 'sess-a1',
      gameId: 'GAME-A',
      gameName: 'Game Alpha',
      bankroll: 5000,
      baseBet: 10,
      theoreticalRtp: 0.97
    });

    let balA = 5000;
    for (let i = 0; i < 25; i += 1) {
      svc.logPreOutcomePrediction('sess-a1', { spinIndex: i });
      const win = 50; // huge 500% RTP
      const before = balA;
      balA = before - 10 + win;
      svc.ingestSpin({
        sessionId: 'sess-a1',
        gameId: 'GAME-A',
        spinIndex: i,
        betAmount: 10,
        winAmount: win,
        balanceBefore: before,
        balanceAfter: balA,
        scatterCount: 3
      });
    }

    // Game B: completely separate gameId
    svc.startSession({
      sessionId: 'sess-b1',
      gameId: 'GAME-B',
      gameName: 'Game Beta',
      bankroll: 1000,
      baseBet: 10,
      theoreticalRtp: 0.94
    });

    // Rejects ingesting a GAME-A spin into GAME-B session
    assert.throws(
      () =>
        svc.ingestSpin({
          sessionId: 'sess-b1',
          gameId: 'GAME-A',
          spinIndex: 0,
          betAmount: 10,
          winAmount: 0,
          balanceBefore: 1000,
          balanceAfter: 990
        }),
      ValidationError
    );

    svc.logPreOutcomePrediction('sess-b1', { spinIndex: 0 });
    const resB = svc.ingestSpin({
      sessionId: 'sess-b1',
      gameId: 'GAME-B',
      spinIndex: 0,
      betAmount: 10,
      winAmount: 0,
      balanceBefore: 1000,
      balanceAfter: 990,
      scatterCount: 0
    });

    // Verify zero contamination from GAME-A
    assert.equal(resB.analysis.session.gameId, 'GAME-B');
    assert.equal(resB.analysis.sessionHistory.crossSessionComparison.priorSessionsCount, 0);
    assert.equal(resB.analysis.probability.bySymbol.Scatter.empirical.probability, 0);
    assert.equal(resB.analysis.calibration.evaluatedCount, 1);
    assert.equal(resB.analysis.calibration.gameId, 'GAME-B');
    assert.equal(resB.analysis.recommendation.dataAdequacy, 'INSUFFICIENT');

    const profileA = svc.getGameProfile('GAME-A');
    const profileB = svc.getGameProfile('GAME-B');
    assert.equal(profileA.totalSpins, 25);
    assert.equal(profileA.observedRtp, 5);
    assert.equal(profileB.totalSpins, 1);
    assert.equal(profileB.observedRtp, 0);

    svc.close();
  });

  it('persists to disk SQLite and exports valid JSONL', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slot-core-test-'));
    const dbPath = path.join(tmpDir, 'intel.sqlite');
    const jsonlPath = path.join(tmpDir, 'session.jsonl');

    try {
      const svc1 = new SlotIntelligenceService({ dbPath });
      svc1.startSession({
        sessionId: 'persist-1',
        gameId: 'JILI-SuperAce',
        gameName: 'Super Ace',
        provider: 'JILI',
        bankroll: 1000,
        baseBet: 10
      });

      svc1.ingestSpin({
        sessionId: 'persist-1',
        gameId: 'JILI-SuperAce',
        spinIndex: 0,
        betAmount: 10,
        winAmount: 30,
        balanceBefore: 1000,
        balanceAfter: 1020,
        scatterCount: 1
      });
      svc1.exportSessionJsonl('persist-1', jsonlPath);
      svc1.close();

      // Re-open from disk
      const svc2 = new SlotIntelligenceService({ dbPath });
      const analysis = svc2.analyzeSession('persist-1');
      assert.equal(analysis.session.currentBankroll, 1020);
      assert.equal(analysis.rtpVolatility.totalSpins, 1);
      assert.equal(analysis.scatterBonus.totalScatters, 1);
      svc2.close();

      const rows = SlotDatabase.readSpinsFromJsonl(jsonlPath);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].winAmount, 30);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('persists hasBuyFeature=false and surfaces simpleDecision at top level of analyzeSession', () => {
    const svc = new SlotIntelligenceService();
    const started = svc.startSession({
      sessionId: 'mw2-session',
      gameId: 'PG-MahjongWays2',
      gameName: 'Đường Mạt Chược 2',
      provider: 'PG',
      bankroll: 500000,
      baseBet: 2000,
      theoreticalRtp: 0.9695,
      hasBuyFeature: false
    });

    assert.equal(started.session.hasBuyFeature, false);
    assert.ok(started.analysis.simpleDecision);
    assert.equal(started.analysis.simpleDecision.buyBonusDecision, 'GAME KHÔNG CÓ MUA HŨ');
    assert.equal(started.analysis.simpleDecision.recommendedBetAmount, 2000);
    assert.ok(started.analysis.simpleDecision.safeBetRange.min > 0);
    assert.ok(started.analysis.simpleDecision.safeBetRange.max >= started.analysis.simpleDecision.safeBetRange.min);

    // Stop-loss triggers DỪNG CHƠI with recommendedBetAmount === 0
    const res = svc.ingestSpin({
      sessionId: 'mw2-session',
      gameId: 'PG-MahjongWays2',
      spinIndex: 0,
      betAmount: 2000,
      winAmount: 0,
      balanceBefore: 500000,
      balanceAfter: 100000
    });
    assert.equal(res.analysis.recommendation.status, 'DỪNG PHIÊN');
    assert.equal(res.analysis.simpleDecision.betAction, 'DỪNG CHƠI');
    assert.equal(res.analysis.simpleDecision.recommendedBetAmount, 0);
    assert.ok(Array.isArray(res.analysis.perSymbolStats));
    assert.ok(Array.isArray(res.analysis.spinHistory));
    assert.equal(res.analysis.spinHistory.length, 1);
    assert.equal(res.analysis.spinHistory[0].outcomeLabel, 'KHÔNG ĂN');
    assert.ok(res.analysis.nextSpinForecast);
    assert.ok(res.analysis.nextSpinForecast.estimatedWinProbPct > 0);

    svc.close();
  });

  it('supports Universal Any-Slot Mode (arbitrary universal-slot / slot-domain) with zero pre-registration', () => {
    const svc = new SlotIntelligenceService();

    // Start arbitrary unlisted slot game without theoreticalRtp or hasBuyFeature
    const started = svc.startSession({
      sessionId: 'uni-session-1',
      gameId: 'universal-slot',
      gameName: 'Nổ Hũ (Tự động)',
      bankroll: 500000,
      baseBet: 5000
    });
    assert.equal(started.session.gameId, 'universal-slot');
    assert.equal(started.session.hasBuyFeature, null);
    assert.equal(started.analysis.simpleDecision.buyBonusDecision, 'CHƯA ĐỦ DỮ LIỆU MUA HŨ');
    assert.equal(started.analysis.recommendation.status, 'GIỮ NGUYÊN');

    // Run 25 multi-spin observations with arbitrary domain gameId as well via autoCreateSession
    let bal = 500000;
    for (let i = 0; i < 25; i += 1) {
      const win = i % 4 === 0 ? 15000 : i % 7 === 0 ? 5000 : 0;
      const before = bal;
      bal = Math.max(0, before - 5000 + win);
      const res = svc.ingestSpin({
        sessionId: 'uni-session-1',
        gameId: 'universal-slot',
        spinIndex: i,
        betAmount: 5000,
        winAmount: win,
        balanceBefore: before,
        balanceAfter: bal,
        scatterCount: i === 12 ? 2 : 0,
        symbolsDetected: {
          'IMG-Vàng': i % 2 === 0 ? 3 : 1,
          'IMG-Đỏ': i % 3 === 0 ? 2 : 0
        },
        source: 'vision'
      });

      assert.ok(res.analysis.simpleDecision);
      assert.equal(res.analysis.simpleDecision.buyBonusDecision, 'CHƯA ĐỦ DỮ LIỆU MUA HŨ');
      assert.ok(['NÂNG TIỀN', 'GIẢM TIỀN', 'GIỮ NGUYÊN', 'DỪNG CHƠI'].includes(res.analysis.simpleDecision.betAction));
      assert.ok(res.analysis.simpleDecision.safeBetRange.min > 0);
      assert.ok(Array.isArray(res.analysis.perSymbolStats));
      assert.ok(Array.isArray(res.analysis.spinHistory));
      assert.ok(res.analysis.nextSpinForecast);
    }

    const finalAnalysis = svc.analyzeSession('uni-session-1');
    assert.equal(finalAnalysis.rtpVolatility.totalSpins, 25);
    assert.equal(finalAnalysis.spinHistory.length, 25);
    assert.ok(finalAnalysis.perSymbolStatsMap['IMG-Vàng']);
    assert.ok(finalAnalysis.perSymbolStatsMap['IMG-Đỏ']);
    assert.ok(finalAnalysis.nextSpinForecast.estimatedWinProbPct > 0);
    assert.ok(!Number.isNaN(finalAnalysis.recommendation.confidence));

    // Also verify instant auto-create on arbitrary slot-<domain> gameId
    const domainRes = svc.ingestSpin(
      {
        sessionId: 'domain-sess-1',
        gameId: 'slot-demo.example.com',
        gameName: 'Slot Demo',
        spinIndex: 0,
        betAmount: 1000,
        winAmount: 3000,
        balanceBefore: 100000,
        balanceAfter: 102000,
        symbolsDetected: { 'IMG-Ngọc': 2 }
      },
      { autoCreateSession: true }
    );
    assert.equal(domainRes.session.gameId, 'slot-demo.example.com');
    assert.equal(domainRes.analysis.simpleDecision.buyBonusDecision, 'CHƯA ĐỦ DỮ LIỆU MUA HŨ');
    assert.equal(domainRes.analysis.spinHistory[0].outcomeLabel, 'ĂN');

    svc.close();
  });
});
