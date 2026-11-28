import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { BaccaratVisionPipeline, HAND_STATES } from '../src/index.js';
import { renderBaccaratFrame } from './helpers/baccarat-renderer.js';

const BASE_43_HANDS = [
  'B', 'B', 'P', 'T', 'B', 'P', 'P', 'B', 'B', 'B',
  'P', 'B', 'T', 'P', 'P', 'B', 'B', 'P', 'B', 'T',
  'P', 'P', 'B', 'B', 'P', 'B', 'B', 'P', 'T', 'B',
  'P', 'B', 'B', 'P', 'P', 'B', 'B', 'P', 'T', 'B',
  'P', 'B', 'P',
]; // B=21, P=17, T=5, Total=43

describe('BaccaratVisionPipeline End-to-End Hand Extraction & Rejection', () => {
  it('detects 43-hand B21/P17/T5 board -> settles hand 44 (B) and hand 45 (T) from PNG roadmaps', async () => {
    const pipeline = new BaccaratVisionPipeline({
      sessionId: 'bacc-e2e-1',
    });

    // 1. Baseline PNG at hand 43 (B=21, P=17, T=5)
    const png43 = renderBaccaratFrame({
      outcomes: BASE_43_HANDS,
      betText: '100',
      winText: '0',
      balanceText: '10,000',
      asPng: true,
    });
    const rBase = await pipeline.processFrame({
      sessionId: 'bacc-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: png43.toString('base64'),
      windowTitle: 'Baccarat C07 - Chrome',
      timestamp: 1000,
    });
    assert.equal(rBase.state, HAND_STATES.IDLE);
    assert.equal(rBase.table.tableId, 'baccarat-c07');
    assert.equal(rBase.observation, null);
    assert.equal(rBase.extraction.roadmap.counts.B, 21);
    assert.equal(rBase.extraction.roadmap.counts.P, 17);
    assert.equal(rBase.extraction.roadmap.counts.T, 5);

    // 2. Betting phase (balance drops by bet 100 -> 9,900 before hand 44 settles)
    const pngBet = renderBaccaratFrame({
      outcomes: BASE_43_HANDS,
      betText: '100',
      winText: '0',
      balanceText: '9,900',
      asPng: true,
    });
    const rBet = await pipeline.processFrame({
      sessionId: 'bacc-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: pngBet.toString('base64'),
      windowTitle: 'Baccarat C07 - Chrome',
      timestamp: 1500,
    });
    assert.equal(rBet.state, HAND_STATES.BETTING);
    assert.equal(rBet.observation, null);

    // 3. Hand 44 settles with Banker ('B') -> B=22, P=17, T=5, Total=44, Win=195, Balance=10,095
    const hands44 = [...BASE_43_HANDS, 'B'];
    const png44 = renderBaccaratFrame({
      outcomes: hands44,
      betText: '100',
      winText: '195',
      balanceText: '10,095',
      asPng: true,
    });
    const r44 = await pipeline.processFrame({
      sessionId: 'bacc-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: png44.toString('base64'),
      windowTitle: 'Baccarat C07 - Chrome',
      timestamp: 2500,
    });
    assert.equal(r44.state, HAND_STATES.SETTLED);
    assert.equal(r44.extraction.accepted, true);
    assert.ok(r44.observation);
    assert.equal(r44.observation.tableId, 'baccarat-c07');
    assert.equal(r44.observation.handIndex, 44);
    assert.equal(r44.observation.outcome, 'B');
    assert.equal(r44.observation.betAmount, 100);
    assert.equal(r44.observation.winAmount, 195);
    assert.equal(r44.observation.balanceBefore, 10000);
    assert.equal(r44.observation.balanceAfter, 10095);
    assert.equal(r44.observation.source, 'roadmap-cv');
    assert.ok(r44.observation.recognitionConfidence >= 0.8);

    // 4. Hand 45 settles with Tie ('T') -> B=22, P=17, T=6, Total=45
    const hands45 = [...hands44, 'T'];
    const png45 = renderBaccaratFrame({
      outcomes: hands45,
      betText: '100',
      winText: '100',
      balanceText: '10,095',
      asPng: true,
    });
    const r45 = await pipeline.processFrame({
      sessionId: 'bacc-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: png45.toString('base64'),
      windowTitle: 'Baccarat C07 - Chrome',
      timestamp: 4000,
    });
    assert.equal(r45.state, HAND_STATES.SETTLED);
    assert.equal(r45.observation.handIndex, 45);
    assert.equal(r45.observation.outcome, 'T');
  });

  it('rejects blurred frames and CV-vs-OCR contradictory frames without polluting observations', async () => {
    const pipeline = new BaccaratVisionPipeline({ sessionId: 'bacc-reject' });

    const png43 = renderBaccaratFrame({ outcomes: BASE_43_HANDS, asPng: true });
    await pipeline.processFrame(png43, {
      sessionId: 'bacc-reject',
      windowTitle: 'Baccarat C07',
      timestamp: 1000,
    });

    // Blurred frame
    const pngBlurred = renderBaccaratFrame({
      outcomes: [...BASE_43_HANDS, 'P'],
      blurAll: true,
      asPng: true,
    });
    const rBlur = await pipeline.processFrame(pngBlurred, {
      sessionId: 'bacc-reject',
      windowTitle: 'Baccarat C07',
      timestamp: 1500,
    });
    assert.equal(rBlur.extraction.accepted, false);
    assert.equal(rBlur.extraction.rejected, true);
    assert.equal(rBlur.observation, null);

    // Conflicting CV ('P' added on Bead Plate) vs OCR scoreboard ('B' incremented)
    const pngConflict = renderBaccaratFrame({
      outcomes: [...BASE_43_HANDS, 'P'],
      overrideCounts: { B: 22, P: 17, T: 5, total: 44 },
      asPng: true,
    });
    const rConf = await pipeline.processFrame(pngConflict, {
      sessionId: 'bacc-reject',
      windowTitle: 'Baccarat C07',
      timestamp: 2000,
    });
    assert.equal(rConf.extraction.accepted, false);
    assert.equal(rConf.extraction.rejected, true);
    assert.ok(rConf.extraction.qualityFlags.includes('cv_ocr_mismatch'));
    assert.equal(rConf.observation, null);
  });

  it('processes pixel-free format=ocr iOS ReplayKit Baccarat sequence (IDLE -> BETTING -> SETTLED)', async () => {
    const pipeline = new BaccaratVisionPipeline({ sessionId: 'bacc-ios' });

    // 1. Baseline hand 43
    const r1 = await pipeline.processFrame({
      sessionId: 'bacc-ios',
      platform: 'ios',
      format: 'ocr',
      width: 1170,
      height: 2532,
      windowTitle: 'Safari',
      timestamp: 1000,
      ocrLines: [
        { text: 'Baccarat C07', x: 100, y: 120, width: 300, height: 36 },
        { text: '27401 / 43', x: 700, y: 120, width: 220, height: 36 },
        { text: 'B 21 P 17 T 5 Total 43', x: 80, y: 2100, width: 600, height: 32 },
        { text: 'Số dư: 400.1K', x: 760, y: 2220, width: 320, height: 36 },
        { text: 'Cược: 1k', x: 80, y: 2220, width: 220, height: 36 },
      ],
    });
    assert.equal(r1.state, HAND_STATES.IDLE);
    assert.equal(r1.table.tableId, 'baccarat-c07');
    assert.equal(r1.observation, null);

    // 2. Betting / Dealing cue
    const r2 = await pipeline.processFrame({
      sessionId: 'bacc-ios',
      platform: 'ios',
      format: 'ocr',
      width: 1170,
      height: 2532,
      windowTitle: 'Safari',
      timestamp: 1600,
      ocrLines: [
        { text: 'Đang chia bài', x: 400, y: 600, width: 320, height: 40 },
        { text: 'B 21 P 17 T 5 Total 43', x: 80, y: 2100, width: 600, height: 32 },
        { text: 'Số dư: 399.1K', x: 760, y: 2220, width: 320, height: 36 },
        { text: 'Cược: 1k', x: 80, y: 2220, width: 220, height: 36 },
      ],
    });
    assert.equal(r2.state, HAND_STATES.DEALING);
    assert.equal(r2.observation, null);

    // 3. Hand 44 settles with Player ('P') -> P 18, Total 44, Win 2k, Balance 401.1K
    const r3 = await pipeline.processFrame({
      sessionId: 'bacc-ios',
      platform: 'ios',
      format: 'ocr',
      width: 1170,
      height: 2532,
      windowTitle: 'Safari',
      timestamp: 2600,
      ocrLines: [
        { text: '27401 / 44', x: 700, y: 120, width: 220, height: 36 },
        { text: 'B 21 P 18 T 5 Total 44', x: 80, y: 2100, width: 600, height: 32 },
        { text: 'Số dư: 401.1K', x: 760, y: 2220, width: 320, height: 36 },
        { text: 'Cược: 1k', x: 80, y: 2220, width: 220, height: 36 },
        { text: 'Thắng: 2k', x: 420, y: 2220, width: 220, height: 36 },
      ],
    });
    assert.equal(r3.state, HAND_STATES.SETTLED);
    assert.equal(r3.extraction.accepted, true);
    assert.ok(r3.observation);
    assert.equal(r3.observation.source, 'ios-ocr');
    assert.equal(r3.observation.shoeId, '27401');
    assert.equal(r3.observation.handIndex, 44);
    assert.equal(r3.observation.outcome, 'P');
    assert.equal(r3.observation.betAmount, 1000);
    assert.equal(r3.observation.winAmount, 2000);
    assert.equal(r3.observation.balanceBefore, 400100);
    assert.equal(r3.observation.balanceAfter, 401100);
  });
});
