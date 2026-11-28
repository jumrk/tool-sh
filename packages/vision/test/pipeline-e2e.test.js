import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { VisionPipeline, PngCodec, SPIN_STATES } from '../src/index.js';
import { renderSlotFrame } from './helpers/slot-renderer.js';

describe('VisionPipeline end-to-end Spin Lifecycle & Rejection', () => {
  it('tracks IDLE -> SPINNING -> SETTLING -> BONUS_POPUP across PNG frames and emits valid SpinObservation', async () => {
    const pipeline = new VisionPipeline({
      sessionId: 'sess-e2e-1',
      extractorOptions: { settleFramesRequired: 1 },
    });

    const idleGrid = [
      ['S1', 'S2', 'S3', 'S4', 'S5'],
      ['S6', 'S7', 'S8', 'S1', 'S2'],
      ['S3', 'S4', 'S5', 'S6', 'S7'],
    ];

    const landedGrid = [
      ['Scatter', 'Wild', 'S3', 'Bonus', 'S5'],
      ['S2', 'Scatter', 'S6', 'S4', 'S7'],
      ['S8', 'S1', 'FreeSpin', 'S2', 'Scatter'],
    ];

    // 1. Baseline IDLE PNG frame
    const idlePng = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: idleGrid,
      betText: '10.00',
      winText: '0.00',
      balanceText: '1,000.00',
      buyCostText: '500.00',
      asPng: true,
    });
    const r1 = await pipeline.processFrame({
      sessionId: 'sess-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: idlePng.toString('base64'),
      windowTitle: 'Classic Fortune 5x3',
      timestamp: '2026-11-27T07:00:00.000Z',
    });
    assert.equal(r1.state, SPIN_STATES.IDLE);
    assert.equal(r1.observation, null);
    assert.equal(r1.game.gameId, 'classic-fortune-5x3');

    // 2. Spinning frame (vertically blurred + shifted reels)
    const spinPng = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: idleGrid,
      shiftReelsY: 18,
      blurReels: true,
      blurRadius: 16,
      betText: '10.00',
      winText: '0.00',
      balanceText: '990.00',
      buyCostText: '500.00',
      asPng: true,
    });
    const r2 = await pipeline.processFrame({
      sessionId: 'sess-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: spinPng.toString('base64'),
      windowTitle: 'Classic Fortune 5x3',
      timestamp: '2026-11-27T07:00:00.200Z',
    });
    assert.equal(r2.state, SPIN_STATES.SPINNING);
    assert.equal(r2.observation, null);

    // 3. First landed frame -> transitions SPINNING -> SETTLING
    const landedPng = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: landedGrid,
      betText: '10.00',
      winText: '125.50',
      balanceText: '1,115.50',
      freeSpinText: '8/15',
      buyCostText: '500.00',
      asPng: true,
    });
    const r3a = await pipeline.processFrame({
      sessionId: 'sess-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: landedPng.toString('base64'),
      windowTitle: 'Classic Fortune 5x3',
      timestamp: '2026-11-27T07:00:00.800Z',
    });
    assert.equal(r3a.state, SPIN_STATES.SETTLING);
    assert.equal(r3a.observation, null);

    // 4. Confirmation landed frame (motion stopped) -> BONUS_POPUP + emits SpinObservation
    const r3 = await pipeline.processFrame({
      sessionId: 'sess-e2e-1',
      platform: 'windows',
      format: 'png',
      frameBase64: landedPng.toString('base64'),
      windowTitle: 'Classic Fortune 5x3',
      timestamp: '2026-11-27T07:00:01.000Z',
    });

    assert.equal(r3.state, SPIN_STATES.BONUS_POPUP);
    assert.equal(r3.extraction.accepted, true);
    assert.ok(r3.observation, 'Expected SpinObservation to be emitted');

    const obs = r3.observation;
    assert.equal(obs.sessionId, 'sess-e2e-1');
    assert.equal(obs.gameId, 'classic-fortune-5x3');
    assert.equal(obs.gameName, 'Classic Fortune 5x3');
    assert.equal(obs.provider, 'SlotIntel-Demo');
    assert.equal(obs.spinIndex, 1);
    assert.equal(obs.betAmount, 10);
    assert.equal(obs.winAmount, 125.5);
    assert.equal(obs.balanceBefore, 1000);
    assert.equal(obs.balanceAfter, 1115.5);
    assert.deepEqual(obs.reelGrid, landedGrid);
    assert.equal(obs.scatterCount, 3);
    assert.equal(obs.wildCount, 1);
    assert.equal(obs.bonusCount, 1);
    assert.equal(obs.freeSpinCount, 8);
    assert.equal(obs.isFreeSpin, true);
    assert.equal(obs.buyFeatureCost, 500);
    assert.equal(obs.isBuyFeature, false);
    assert.equal(obs.source, 'windows');
    assert.ok(obs.recognitionConfidence >= 0.8);

    // 4. Next spin using Buy Feature (balance drops by buyFeatureCost 500 - win 320 = 180 -> 935.50)
    const spin2Png = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: landedGrid,
      shiftReelsY: 16,
      blurReels: true,
      blurRadius: 15,
      betText: '10.00',
      winText: '0.00',
      balanceText: '615.50',
      buyCostText: '500.00',
      asPng: true,
    });
    const r4 = await pipeline.processFrame(spin2Png, {
      sessionId: 'sess-e2e-1',
      platform: 'android',
      windowTitle: 'Classic Fortune 5x3',
      timestamp: '2026-11-27T07:00:03.000Z',
    });
    assert.equal(r4.state, SPIN_STATES.SPINNING);

    const noBonusGrid = [
      ['S1', 'S2', 'S3', 'S4', 'S5'],
      ['S6', 'S7', 'S8', 'Wild', 'S2'],
      ['S3', 'S4', 'S5', 'S6', 'S7'],
    ];
    const buyLandedPng = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: noBonusGrid,
      betText: '10.00',
      winText: '320.00',
      balanceText: '935.50',
      buyCostText: '500.00',
      asPng: true,
    });
    const r5a = await pipeline.processFrame(buyLandedPng, {
      sessionId: 'sess-e2e-1',
      platform: 'android',
      windowTitle: 'Classic Fortune 5x3',
      timestamp: '2026-11-27T07:00:03.800Z',
    });
    assert.equal(r5a.state, SPIN_STATES.SETTLING);

    const r5 = await pipeline.processFrame(buyLandedPng, {
      sessionId: 'sess-e2e-1',
      platform: 'android',
      windowTitle: 'Classic Fortune 5x3',
      timestamp: '2026-11-27T07:00:04.000Z',
    });
    assert.equal(r5.state, SPIN_STATES.RESULT_READY);
    assert.equal(r5.observation.spinIndex, 2);
    assert.equal(r5.observation.isBuyFeature, true);
    assert.equal(r5.observation.balanceBefore, 1115.5);
    assert.equal(r5.observation.balanceAfter, 935.5);
    assert.equal(r5.observation.winAmount, 320);
  });

  it('rejects corrupted or low-confidence frames instead of emitting polluted SpinObservations', async () => {
    const pipeline = new VisionPipeline({
      sessionId: 'sess-reject',
      extractorOptions: { settleFramesRequired: 1 },
    });

    const baseline = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      betText: '5.00',
      balanceText: '500.00',
      asPng: true,
    });
    await pipeline.processFrame(baseline, {
      sessionId: 'sess-reject',
      windowTitle: 'Classic Fortune',
      timestamp: 1000,
    });

    // Spin blur
    const spinBlur = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      blurReels: true,
      shiftReelsY: 16,
      asPng: true,
    });
    await pipeline.processFrame(spinBlur, {
      sessionId: 'sess-reject',
      windowTitle: 'Classic Fortune',
      timestamp: 1200,
    });

    // Corrupted settled frame: missing OCR HUD + still slightly blurred reels
    const corruptedSettled = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      blurReels: true,
      blurRadius: 12,
      corruptOcr: true,
      asPng: true,
    });
    await pipeline.processFrame(corruptedSettled, {
      sessionId: 'sess-reject',
      windowTitle: 'Classic Fortune',
      timestamp: 1400,
    });
    const res = await pipeline.processFrame(corruptedSettled, {
      sessionId: 'sess-reject',
      windowTitle: 'Classic Fortune',
      timestamp: 1500,
    });

    assert.equal(res.extraction.accepted, false);
    assert.equal(res.extraction.rejected, true);
    assert.equal(res.observation, null);
    assert.ok(res.extraction.qualityFlags.includes('motion_blur_detected'));
    assert.ok(res.extraction.qualityFlags.includes('invalid_bet_ocr'));
  });

  it('aggregates multi-wave tumble/cascade wins into ONE SpinObservation and supports roiOverrides + 4-5-5-5-4 layout', async () => {
    const pipeline = new VisionPipeline({
      sessionId: 'sess-cascade-1',
    });

    const customRois = {
      reelGrid: { x: 0.18, y: 0.16, width: 0.64, height: 0.60 },
      betAmount: { x: 0.08, y: 0.85, width: 0.20, height: 0.10 },
      winAmount: { x: 0.39, y: 0.85, width: 0.22, height: 0.10 },
      balance: { x: 0.70, y: 0.85, width: 0.24, height: 0.10 },
    };

    const wave1Grid = [
      ['S1', 'S2', 'Scatter', 'S4', 'S5'],
      ['S6', 'Wild', 'S3', 'S7', 'S8'],
      ['S1', 'S2', 'S3', 'S4', 'S5'],
      ['S6', 'S7', 'S8', 'S1', 'S2'],
      ['', 'S3', 'S4', 'S5', ''],
    ];

    const wave2Grid = [
      ['S2', 'Scatter', 'Scatter', 'S5', 'S6'],
      ['S7', 'S8', 'Wild', 'S1', 'S3'],
      ['S4', 'S5', 'S6', 'S7', 'S8'],
      ['S1', 'S2', 'S3', 'S4', 'S5'],
      ['', 'S6', 'S7', 'S8', ''],
    ];

    const commonMeta = {
      sessionId: 'sess-cascade-1',
      platform: 'windows',
      gameHint: 'PG-MahjongWays2',
      roiOverrides: customRois,
    };

    // 1. Baseline IDLE frame at 800x480 browser resolution (with non-default bg to prove roiOverrides + gameHint work)
    const idleFrame = renderSlotFrame({
      gameId: 'PG-Mahjong',
      width: 800,
      height: 480,
      skipAnchors: true,
      bgRgb: [28, 32, 42],
      roiOverrides: customRois,
      grid: wave1Grid,
      betText: '10.00',
      winText: '0.00',
      balanceText: '1,000.00',
      asPng: true,
    });
    const rIdle = await pipeline.processFrame(idleFrame, { ...commonMeta, timestamp: 1000 });
    assert.equal(rIdle.state, SPIN_STATES.IDLE);
    assert.equal(rIdle.game.gameId, 'PG-Mahjong');
    assert.equal(rIdle.game.reelLayout, '4-5-5-5-4');
    assert.equal(rIdle.game.hasBuyFeature, false);
    assert.equal(rIdle.observation, null);

    // 2. Initial spin blur
    const spinFrame = renderSlotFrame({
      gameId: 'PG-Mahjong',
      width: 800,
      height: 480,
      skipAnchors: true,
      bgRgb: [28, 32, 42],
      roiOverrides: customRois,
      grid: wave1Grid,
      shiftReelsY: 16,
      blurReels: true,
      blurRadius: 16,
      betText: '10.00',
      winText: '0.00',
      balanceText: '990.00',
      asPng: true,
    });
    const rSpin = await pipeline.processFrame(spinFrame, { ...commonMeta, timestamp: 1200 });
    assert.equal(rSpin.state, SPIN_STATES.SPINNING);
    assert.equal(rSpin.observation, null);

    // 3. Wave 1 lands (win = 20.00, 1 Scatter) -> enters SETTLING debounce without emitting yet
    const wave1Frame = renderSlotFrame({
      gameId: 'PG-Mahjong',
      width: 800,
      height: 480,
      skipAnchors: true,
      bgRgb: [28, 32, 42],
      roiOverrides: customRois,
      grid: wave1Grid,
      betText: '10.00',
      winText: '20.00',
      balanceText: '990.00',
      asPng: true,
    });
    const rWave1 = await pipeline.processFrame(wave1Frame, { ...commonMeta, timestamp: 1500 });
    assert.equal(rWave1.state, SPIN_STATES.SETTLING);
    assert.equal(rWave1.observation, null);

    // 4. Tumble wave 2 starts before settle debounce expires -> enters CASCADING (same spin!)
    const tumbleFrame = renderSlotFrame({
      gameId: 'PG-Mahjong',
      width: 800,
      height: 480,
      skipAnchors: true,
      bgRgb: [28, 32, 42],
      roiOverrides: customRois,
      grid: wave2Grid,
      shiftReelsY: 14,
      blurReels: true,
      blurRadius: 14,
      betText: '10.00',
      winText: '20.00',
      balanceText: '990.00',
      asPng: true,
    });
    const rTumble = await pipeline.processFrame(tumbleFrame, { ...commonMeta, timestamp: 1700 });
    assert.equal(rTumble.state, SPIN_STATES.CASCADING);
    assert.equal(rTumble.extraction.isCascading, true);
    assert.equal(rTumble.observation, null);

    // 5. Wave 2 lands (cumulative win = 75.00, balance = 1065.00, 2 Scatters) -> SETTLING
    const wave2Frame = renderSlotFrame({
      gameId: 'PG-Mahjong',
      width: 800,
      height: 480,
      skipAnchors: true,
      bgRgb: [28, 32, 42],
      roiOverrides: customRois,
      grid: wave2Grid,
      betText: '10.00',
      winText: '75.00',
      balanceText: '1,065.00',
      asPng: true,
    });
    const rWave2a = await pipeline.processFrame(wave2Frame, { ...commonMeta, timestamp: 2000 });
    assert.equal(rWave2a.state, SPIN_STATES.SETTLING);
    assert.equal(rWave2a.observation, null);

    // 6. Debounce frame 1 (motion stopped)
    const rWave2b = await pipeline.processFrame(wave2Frame, { ...commonMeta, timestamp: 2200 });
    assert.equal(rWave2b.state, SPIN_STATES.SETTLING);
    assert.equal(rWave2b.observation, null);

    // 7. Debounce frame 2 (confirmed settled) -> emits ONE aggregated SpinObservation!
    const rFinal = await pipeline.processFrame(wave2Frame, { ...commonMeta, timestamp: 2400 });
    assert.equal(rFinal.state, SPIN_STATES.RESULT_READY);
    assert.equal(rFinal.extraction.accepted, true);
    assert.ok(rFinal.extraction.qualityFlags.includes('cascade_aggregated'));
    assert.ok(rFinal.observation);

    const obs = rFinal.observation;
    assert.equal(obs.spinIndex, 1);
    assert.equal(obs.gameId, 'PG-Mahjong');
    assert.equal(obs.betAmount, 10);
    assert.equal(obs.winAmount, 75);
    assert.equal(obs.balanceBefore, 1000);
    assert.equal(obs.balanceAfter, 1065);
    assert.equal(obs.scatterCount, 2);
    assert.equal(obs.wildCount, 1);
    assert.equal(obs.isBuyFeature, false);
    assert.ok(obs.cascadeCount >= 2, `Expected cascadeCount >= 2, got ${obs.cascadeCount}`);
    assert.deepEqual(obs.reelGrid, wave2Grid);
  });

  it('auto-emits SpinObservation with source=auto-ocr from Windows.Media.Ocr ocrLines and balance/win delta', async () => {
    const pipeline = new VisionPipeline({
      sessionId: 'sess-auto-ocr',
    });

    // Simulate a real live web game frame (sharp textured canvas without canonical symbol art)
    const makeLiveWebPng = (seed) => {
      const w = 640;
      const h = 360;
      const data = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          const stripe = ((x + seed * 17) % 24 < 12) ^ ((y + seed * 9) % 24 < 12);
          data[i] = stripe ? 32 : 98;
          data[i + 1] = stripe ? 64 : 152;
          data[i + 2] = stripe ? 48 : 112;
          data[i + 3] = 255;
        }
      }
      return PngCodec.encode({ width: w, height: h, data });
    };

    // 1. Baseline frame with ocrLines
    const rBase = await pipeline.processFrame({
      sessionId: 'sess-auto-ocr',
      platform: 'windows',
      format: 'png',
      frameBase64: makeLiveWebPng(1).toString('base64'),
      windowTitle: 'SHBET - Đường Mạt Chược 2 - Google Chrome',
      timestamp: 1000,
      ocrLines: [
        { text: 'Số dư: 100.00', x: 440, y: 315, width: 120, height: 18 },
        { text: 'Cược: 2.00', x: 80, y: 315, width: 90, height: 18 },
        { text: 'Thắng: 0.00', x: 260, y: 315, width: 90, height: 18 },
      ],
    });
    assert.equal(rBase.state, SPIN_STATES.IDLE);
    assert.equal(rBase.game.gameId, 'PG-Mahjong');
    assert.equal(rBase.observation, null);

    // 2. Subsequent frame shows settled balance + win delta (fast spin captured without intermediate blur)
    const rWin = await pipeline.processFrame({
      sessionId: 'sess-auto-ocr',
      platform: 'windows',
      format: 'png',
      frameBase64: makeLiveWebPng(2).toString('base64'),
      windowTitle: 'SHBET - Đường Mạt Chược 2 - Google Chrome',
      timestamp: 2000,
      ocrLines: [
        { text: 'Số dư: 112.50', x: 440, y: 315, width: 120, height: 18 },
        { text: 'Cược: 2.00', x: 80, y: 315, width: 90, height: 18 },
        { text: 'Thắng: 14.50', x: 260, y: 315, width: 90, height: 18 },
      ],
    });
    assert.equal(rWin.extraction.accepted, true);
    assert.ok(rWin.observation, 'Expected SpinObservation emitted from balance/win delta');
    assert.equal(rWin.observation.source, 'auto-ocr');
    assert.equal(rWin.observation.spinIndex, 1);
    assert.equal(rWin.observation.betAmount, 2);
    assert.equal(rWin.observation.winAmount, 14.5);
    assert.equal(rWin.observation.balanceBefore, 100);
    assert.equal(rWin.observation.balanceAfter, 112.5);
  });

  it('processes pixel-free format=ocr iOS ReplayKit multi-frame sequence (IDLE -> SPINNING -> RESULT_READY)', async () => {
    const pipeline = new VisionPipeline({
      sessionId: 'sess-ios-replaykit',
    });

    // 1. IDLE baseline frame (no frameBase64, portrait iPhone 1170x2532)
    const rIdle = await pipeline.processFrame({
      sessionId: 'sess-ios-replaykit',
      platform: 'ios',
      format: 'ocr',
      width: 1170,
      height: 2532,
      windowTitle: 'Safari',
      timestamp: 1000,
      ocrLines: [
        { text: 'Đường Mạt Chược 2', x: 350, y: 180, width: 470, height: 42 },
        { text: 'Số dư: 1,000.00', x: 760, y: 2200, width: 320, height: 36 },
        { text: 'Cược: 10.00', x: 80, y: 2200, width: 220, height: 36 },
        { text: 'Thắng: 0.00', x: 430, y: 2200, width: 240, height: 36 },
      ],
    });
    assert.equal(rIdle.state, SPIN_STATES.IDLE);
    assert.equal(rIdle.game.recognized, true);
    assert.equal(rIdle.game.gameId, 'PG-Mahjong');
    assert.equal(rIdle.observation, null);

    // 2. SPINNING frame (bet 10.00 deducted while spinning)
    const rSpin = await pipeline.processFrame({
      sessionId: 'sess-ios-replaykit',
      platform: 'ios',
      format: 'ocr',
      width: 1170,
      height: 2532,
      windowTitle: 'Safari',
      timestamp: 1600,
      ocrLines: [
        { text: 'Đường Mạt Chược 2', x: 350, y: 180, width: 470, height: 42 },
        { text: 'Số dư: 990.00', x: 760, y: 2200, width: 320, height: 36 },
        { text: 'Cược: 10.00', x: 80, y: 2200, width: 220, height: 36 },
        { text: 'Thắng: 0.00', x: 430, y: 2200, width: 240, height: 36 },
      ],
    });
    assert.equal(rSpin.state, SPIN_STATES.SPINNING);
    assert.equal(rSpin.observation, null);

    // 3. RESULT_READY frame (payout credited: win 55.00, balance 1045.00)
    const rResult = await pipeline.processFrame({
      sessionId: 'sess-ios-replaykit',
      platform: 'ios',
      format: 'ocr',
      width: 1170,
      height: 2532,
      windowTitle: 'Safari',
      timestamp: 2400,
      ocrLines: [
        { text: 'Đường Mạt Chược 2', x: 350, y: 180, width: 470, height: 42 },
        { text: 'Số dư: 1,045.00', x: 760, y: 2200, width: 320, height: 36 },
        { text: 'Cược: 10.00', x: 80, y: 2200, width: 220, height: 36 },
        { text: 'Thắng: 55.00', x: 430, y: 2200, width: 240, height: 36 },
      ],
    });
    assert.equal(rResult.state, SPIN_STATES.RESULT_READY);
    assert.equal(rResult.extraction.accepted, true);
    assert.ok(rResult.observation, 'Expected SpinObservation from iOS format=ocr sequence');
    assert.equal(rResult.observation.source, 'ios-ocr');
    assert.equal(rResult.observation.gameId, 'PG-Mahjong');
    assert.equal(rResult.observation.spinIndex, 1);
    assert.equal(rResult.observation.betAmount, 10);
    assert.equal(rResult.observation.winAmount, 55);
    assert.equal(rResult.observation.balanceBefore, 1000);
    assert.equal(rResult.observation.balanceAfter, 1045);
    assert.ok(rResult.observation.recognitionConfidence >= 0.8);
  });

  it('handles Universal Any-Slot Mode with 10k OCR shorthand and visual reel-motion fallback', async () => {
    const pipeline = new VisionPipeline({
      sessionId: 'sess-universal-motion',
      extractorOptions: { settleFramesRequired: 1 },
    });

    // Helper: draw custom unlisted slot reel canvas (non-canonical art, sharp high-contrast blocks)
    const makeUnlistedSlotPng = (seed, blurred = false) => {
      const w = 640;
      const h = 360;
      const data = new Uint8Array(w * h * 4);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = (y * w + x) * 4;
          if (blurred) {
            // Vertical motion streaks in reel area
            const colBand = (x + seed * 11) % 32 < 16;
            data[i] = colBand ? 90 : 120;
            data[i + 1] = colBand ? 75 : 100;
            data[i + 2] = colBand ? 110 : 135;
          } else {
            const tile = (((x + seed * 19) >> 4) + ((y + seed * 13) >> 4)) % 4;
            const ring = ((x + seed) % 6 < 3) ^ ((y + seed) % 6 < 3);
            const colors = [
              [220, 175, 40],
              [35, 160, 120],
              [200, 55, 70],
              [45, 95, 210],
            ];
            const c = colors[tile];
            const shade = ring ? 1.0 : 0.55;
            data[i] = Math.round(c[0] * shade);
            data[i + 1] = Math.round(c[1] * shade);
            data[i + 2] = Math.round(c[2] * shade);
          }
          data[i + 3] = 255;
        }
      }
      return PngCodec.encode({ width: w, height: h, data });
    };

    // 1. IDLE baseline frame on brand-new unlisted slot game with 10k/500k OCR
    const r1 = await pipeline.processFrame({
      sessionId: 'sess-universal-motion',
      platform: 'windows',
      format: 'png',
      frameBase64: makeUnlistedSlotPng(1, false).toString('base64'),
      windowTitle: 'SHBET - Navigation - Google Chrome',
      timestamp: 1000,
      ocrLines: [
        { text: 'Vốn: 500k', x: 440, y: 315, width: 120, height: 18 },
        { text: 'Tổng cược: 10k', x: 80, y: 315, width: 110, height: 18 },
        { text: 'Tổng thắng: 0', x: 260, y: 315, width: 110, height: 18 },
      ],
    });
    assert.equal(r1.state, SPIN_STATES.IDLE);
    assert.equal(r1.game.recognized, true);
    assert.equal(r1.game.gameId, 'universal-slot');
    assert.ok(r1.game.confidence >= 0.70);

    // 2. SPINNING frame (visual reel motion/blur, NO ocrLines passed)
    const r2 = await pipeline.processFrame({
      sessionId: 'sess-universal-motion',
      platform: 'windows',
      format: 'png',
      frameBase64: makeUnlistedSlotPng(2, true).toString('base64'),
      windowTitle: 'Google Chrome',
      timestamp: 1400,
    });
    assert.equal(r2.state, SPIN_STATES.SPINNING);
    assert.equal(r2.observation, null);

    // 3. First settled frame -> SETTLING
    const settledPng = makeUnlistedSlotPng(3, false).toString('base64');
    const r3 = await pipeline.processFrame({
      sessionId: 'sess-universal-motion',
      platform: 'windows',
      format: 'png',
      frameBase64: settledPng,
      windowTitle: 'Google Chrome',
      timestamp: 1900,
    });
    assert.equal(r3.state, SPIN_STATES.SETTLING);

    // 4. Confirmation settled frame (NO ocrLines on settled frame -> visual motion fallback emits!)
    const r4 = await pipeline.processFrame({
      sessionId: 'sess-universal-motion',
      platform: 'windows',
      format: 'png',
      frameBase64: settledPng,
      windowTitle: 'Google Chrome',
      timestamp: 2200,
    });
    assert.equal(r4.state, SPIN_STATES.RESULT_READY);
    assert.equal(r4.extraction.accepted, true);
    assert.ok(r4.extraction.qualityFlags.includes('visual_motion_fallback'));
    assert.ok(r4.observation);
    assert.equal(r4.observation.gameId, 'universal-slot');
    assert.equal(r4.observation.betAmount, 10000);
    assert.equal(r4.observation.balanceBefore, 500000);
    assert.equal(r4.observation.balanceAfter, 490000);
    assert.equal(r4.observation.source, 'vision-motion');
  });
});
