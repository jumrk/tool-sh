import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GameDetector,
  SymbolRecognizer,
  OcrEngine,
  drawBitmapText,
} from '../src/index.js';
import { renderSlotFrame } from './helpers/slot-renderer.js';

describe('GameDetector, SymbolRecognizer, and OcrEngine', () => {
  it('identifies active games accurately and returns unknown on unrecognized or conflicting frames', () => {
    const detector = new GameDetector();

    // 1. Visual + title match for Classic Fortune 5x3
    const classicFrame = renderSlotFrame({ gameId: 'classic-fortune-5x3' });
    const classicRes = detector.detect(classicFrame, { windowTitle: 'Classic Fortune 5x3 - Browser' });
    assert.equal(classicRes.recognized, true);
    assert.equal(classicRes.gameId, 'classic-fortune-5x3');
    assert.deepEqual(classicRes.layout, { cols: 5, rows: 3 });
    assert.ok(classicRes.confidence >= 0.85);

    // 2. Visual-only match for PP-Gates (6x5)
    const gatesFrame = renderSlotFrame({
      gameId: 'PP-Gates',
      grid: Array.from({ length: 5 }, () => ['Scatter', 'S1', 'S2', 'S3', 'Wild', 'S4']),
    });
    const gatesRes = detector.detect(gatesFrame);
    assert.equal(gatesRes.recognized, true);
    assert.equal(gatesRes.gameId, 'PP-Gates');
    assert.deepEqual(gatesRes.layout, { cols: 6, rows: 5 });

    // 3. Unrecognized blank/random screen must return unknown with low confidence
    const unknownFrame = {
      width: 640,
      height: 360,
      channels: 4,
      data: new Uint8Array(640 * 360 * 4).fill(210),
    };
    const unknownRes = detector.detect(unknownFrame);
    assert.equal(unknownRes.recognized, false);
    assert.equal(unknownRes.gameId, 'unknown');
    assert.ok(unknownRes.confidence < 0.5);

    // 4. Cross-game conflict: title says PP-Gates but visual frame is PG-Mahjong
    const mahjongFrame = renderSlotFrame({
      gameId: 'PG-Mahjong',
      grid: [
        ['S1', 'S2', 'Scatter', 'Wild', 'S3'],
        ['S4', 'S5', 'S6', 'S7', 'S8'],
        ['S1', 'S2', 'S3', 'S4', 'S5'],
        ['S6', 'S7', 'S8', 'S1', 'S2'],
        ['', 'S3', 'S4', 'S5', ''],
      ],
    });
    const conflictRes = detector.detect(mahjongFrame, { windowTitle: 'Gates of Olympus' });
    assert.equal(conflictRes.recognized, false);
    assert.equal(conflictRes.gameId, 'unknown');

    // 5. Game metadata (reelLayout, hasBuyFeature, aliases) & roiOverrides
    const customRois = {
      reelGrid: { x: 0.22, y: 0.15, width: 0.56, height: 0.62 },
      betAmount: { x: 0.10, y: 0.88, width: 0.16, height: 0.08 },
    };
    const mahjongHintRes = detector.detect(mahjongFrame, {
      gameHint: 'PG-MahjongWays2',
      roiOverrides: customRois,
    });
    assert.equal(mahjongHintRes.recognized, true);
    assert.equal(mahjongHintRes.gameId, 'PG-Mahjong');
    assert.equal(mahjongHintRes.reelLayout, '4-5-5-5-4');
    assert.equal(mahjongHintRes.hasBuyFeature, false);
    assert.equal(mahjongHintRes.isCascadingGame, true);
    assert.equal(mahjongHintRes.roiOverridesApplied, true);
    assert.deepEqual(mahjongHintRes.rois.reelGrid, customRois.reelGrid);
    assert.deepEqual(mahjongHintRes.rois.betAmount, customRois.betAmount);
    assert.equal(gatesRes.reelLayout, '6x5');
    assert.equal(gatesRes.hasBuyFeature, true);
    assert.equal(detector.getProfile('JILI-SuperAce').reelLayout, '5x4');
  });

  it('recognizes 13+ popular slot titles, auto-derives auto-<slug> for new titles, and preserves active game when title banner disappears', () => {
    const detector = new GameDetector();
    const dummyOcrFrame = { width: 1280, height: 720, channels: 4, data: null, format: 'ocr' };

    const expectedCases = [
      { input: { windowTitle: 'Mahjong Ways 1 - Chrome' }, gameId: 'PG-MahjongWays1' },
      { input: { windowTitle: 'Đường Mạt Chược 2 - Chrome' }, gameId: 'PG-Mahjong' },
      { input: { gameHint: 'PP-Gates' }, gameId: 'PP-Gates' },
      { input: { ocrLines: [{ text: 'Sweet Bonanza', x: 400, y: 40 }] }, gameId: 'PP-SweetBonanza' },
      { input: { windowTitle: 'Starlight Princess - Edge' }, gameId: 'PP-StarlightPrincess' },
      { input: { windowTitle: 'Super Ace - JILI' }, gameId: 'JILI-SuperAce' },
      { input: { ocrLines: [{ text: 'Fortune Tiger', x: 400, y: 40 }] }, gameId: 'PG-FortuneTiger' },
      { input: { windowTitle: 'Fortune Ox' }, gameId: 'PG-FortuneOx' },
      { input: { windowTitle: 'Fortune Rabbit' }, gameId: 'PG-FortuneRabbit' },
      { input: { windowTitle: 'Wild Bandito' }, gameId: 'PG-WildBandito' },
      { input: { ocrLines: [{ text: 'Kho Báu Aztec', x: 400, y: 40 }] }, gameId: 'PG-TreasuresOfAztec' },
      { input: { windowTitle: 'Sugar Rush' }, gameId: 'PP-SugarRush' },
      { input: { windowTitle: 'Boxing King' }, gameId: 'JILI-BoxingKing' },
    ];

    for (const tc of expectedCases) {
      const res = detector.detect(dummyOcrFrame, tc.input);
      assert.equal(res.recognized, true, `Failed to recognize ${tc.gameId}`);
      assert.equal(res.gameId, tc.gameId);
    }

    // Promo/lobby-only banners without slot HUD cues or reel grid must stay unknown
    const promoOnly = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-promo',
      windowTitle: 'SHBET - Khuyến Mãi - Google Chrome',
      ocrLines: [
        { text: 'Tân Thủ Khởi Động', x: 300, y: 80 },
        { text: 'Lì Xì 1000 Tỷ', x: 340, y: 140 },
      ],
    });
    assert.equal(promoOnly.recognized, false);
    assert.equal(promoOnly.gameId, 'unknown');

    // Unlisted arbitrary slot game with HUD cues (balance/bet) activates universal-slot immediately (>=0.70)
    const universalHudOnly = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-universal',
      windowTitle: 'SHBET - Navigation - Google Chrome',
      ocrLines: [
        { text: 'Dư: 500k', x: 800, y: 650 },
        { text: 'Mức cược: 10k', x: 140, y: 650 },
      ],
    });
    assert.equal(universalHudOnly.recognized, true);
    assert.equal(universalHudOnly.gameId, 'universal-slot');
    assert.equal(universalHudOnly.hasBuyFeature, null);
    assert.ok(universalHudOnly.confidence >= 0.70, `Expected >= 0.70, got ${universalHudOnly.confidence}`);

    const newGame = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-new-game',
      windowTitle: 'SHBET - Navigation - Google Chrome',
      ocrLines: [
        { text: 'Số dư', x: 800, y: 640 },
        { text: 'Lucky Neko Deluxe', x: 460, y: 50 },
        { text: 'Cược: 10.00', x: 120, y: 640 },
      ],
    });
    assert.equal(newGame.recognized, true);
    assert.equal(newGame.autoDiscovered, true);
    assert.equal(newGame.gameId, 'auto-lucky-neko-deluxe');
    assert.equal(newGame.gameName, 'Lucky Neko Deluxe');
    assert.ok(newGame.confidence >= 0.70 && newGame.confidence <= 0.85);

    // Preserve active recognized game when subsequent spin frame omits the title banner
    const spinNoTitle = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-new-game',
      windowTitle: 'Google Chrome',
      ocrLines: [
        { text: 'Số dư: 990.00', x: 800, y: 640 },
        { text: 'Cược: 10.00', x: 120, y: 640 },
      ],
    });
    assert.equal(spinNoTitle.recognized, true);
    assert.equal(spinNoTitle.preservedFromPrevious, true);
    assert.equal(spinNoTitle.gameId, 'auto-lucky-neko-deluxe');
    assert.equal(spinNoTitle.gameName, 'Lucky Neko Deluxe');
  });

  it('recognizes Scatter, Wild, Bonus, FreeSpin, and S1..S8 symbols with bounding boxes and rejects blurred grids', () => {
    const recognizer = new SymbolRecognizer();
    const expectedGrid = [
      ['Scatter', 'Wild', 'Bonus', 'FreeSpin', 'S1'],
      ['S2', 'S3', 'S4', 'S5', 'S6'],
      ['S7', 'S8', 'Scatter', 'Wild', 'S1'],
    ];

    const crispFrame = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: expectedGrid,
    });
    const detector = new GameDetector();
    const game = detector.detect(crispFrame, { windowTitle: 'Classic Fortune' });

    const cvRes = recognizer.recognizeGrid(crispFrame, {
      layout: game.layout,
      reelGridRoi: game.rois.reelGrid,
      gameId: game.gameId,
    });

    assert.equal(cvRes.isBlurred, false);
    assert.deepEqual(cvRes.reelGrid, expectedGrid);
    assert.equal(cvRes.counts.scatterCount, 2);
    assert.equal(cvRes.counts.wildCount, 2);
    assert.equal(cvRes.counts.bonusCount, 1);
    assert.equal(cvRes.counts.freeSpinSymbolCount, 1);
    assert.equal(cvRes.counts.unknownCount, 0);
    assert.ok(cvRes.meanConfidence >= 0.85, `Expected high confidence, got ${cvRes.meanConfidence}`);
    assert.equal(cvRes.cells.length, 15);
    assert.ok(cvRes.cells[0].bbox.width > 20 && cvRes.cells[0].bbox.height > 20);

    // Motion-blurred grid must be flagged as blurred
    const blurredFrame = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: expectedGrid,
      blurReels: true,
      blurRadius: 18,
    });
    const blurRes = recognizer.recognizeGrid(blurredFrame, {
      layout: game.layout,
      reelGridRoi: game.rois.reelGrid,
      gameId: game.gameId,
    });
    assert.equal(blurRes.isBlurred, true);
  });

  it('performs pixel-level OCR for currency/numeric fields, dark/light polarity, and fallback', async () => {
    const ocr = new OcrEngine();

    // Light background + dark digits test
    const lightFrame = {
      width: 240,
      height: 60,
      channels: 4,
      data: new Uint8Array(240 * 60 * 4).fill(240),
    };
    drawBitmapText(lightFrame, '$1,250.75', 14, 16, { scale: 3, color: [15, 20, 30], spacing: 3 });

    const lightRes = await ocr.recognizeField(
      lightFrame,
      { x: 0, y: 0, width: 240, height: 60 },
      { fieldType: 'balance' }
    );
    assert.equal(lightRes.value, 1250.75);
    assert.ok(lightRes.confidence >= 0.8);

    // FreeSpin counter "8/15"
    const fsFrame = {
      width: 140,
      height: 44,
      channels: 4,
      data: new Uint8Array(140 * 44 * 4).fill(20),
    };
    drawBitmapText(fsFrame, '8/15', 16, 12, { scale: 2, color: [140, 255, 190], spacing: 2 });
    const fsRes = await ocr.recognizeField(
      fsFrame,
      { x: 0, y: 0, width: 140, height: 44 },
      { fieldType: 'freeSpinCounter' }
    );
    assert.equal(fsRes.rawText, '8/15');
    assert.equal(fsRes.value, 8);

    // Low-contrast blank ROI returns null and 0 confidence
    const blankFrame = {
      width: 100,
      height: 40,
      channels: 4,
      data: new Uint8Array(100 * 40 * 4).fill(50),
    };
    const blankRes = await ocr.recognizeField(blankFrame, { x: 0, y: 0, width: 100, height: 40 });
    assert.equal(blankRes.value, null);
    assert.equal(blankRes.confidence, 0);

    // Optional Windows OCR fallback when pixel OCR cannot read
    const fallbackOcr = new OcrEngine({
      enableWindowsFallback: true,
      windowsOcrFn: async () => ({ rawText: '99.50', confidence: 0.88 }),
    });
    const noiseFrame = {
      width: 80,
      height: 30,
      channels: 4,
      data: new Uint8Array(80 * 30 * 4).map((_, i) => (i % 4 === 3 ? 255 : (i * 37) % 255)),
    };
    const fbRes = await fallbackOcr.recognizeField(noiseFrame, { x: 0, y: 0, width: 80, height: 30 });
    assert.equal(fbRes.method, 'windows-ocr-fallback');
    assert.equal(fbRes.value, 99.5);
  });

  it('extracts Vietnamese and English slot HUD fields from Windows.Media.Ocr lines', () => {
    const ocr = new OcrEngine();

    // 1. Vietnamese inline HUD with mixed decimals & VN dot-thousands currency
    const vnLines = [
      { text: 'Số dư: 14.13', x: 820, y: 650, width: 140, height: 22 },
      { text: 'Cược: 1.000đ', x: 140, y: 650, width: 130, height: 22 },
      { text: 'Thắng: 10.000đ', x: 480, y: 650, width: 150, height: 22 },
      { text: 'Mua hũ 100.000đ', x: 40, y: 260, width: 140, height: 22 },
      { text: 'Free Spin: 8/15', x: 980, y: 30, width: 140, height: 22 },
    ];
    const vnRes = ocr.extractFieldsFromOcrLines(vnLines, 1280, 720);
    assert.equal(vnRes.values.balance, 14.13);
    assert.equal(vnRes.values.betAmount, 1000);
    assert.equal(vnRes.values.winAmount, 10000);
    assert.equal(vnRes.values.buyFeatureCost, 100000);
    assert.equal(vnRes.values.freeSpinCounter, 8);
    assert.ok(vnRes.meanOcrConfidence >= 0.85);

    // 2. English stacked & adjacent HUD labels
    const enLines = [
      { text: 'BALANCE', x: 860, y: 635, width: 90, height: 18 },
      { text: '$10,000.00', x: 855, y: 660, width: 110, height: 22 },
      { text: 'BET', x: 160, y: 655, width: 45, height: 18 },
      { text: '1,000', x: 215, y: 655, width: 70, height: 20 },
      { text: 'TOTAL WIN', x: 500, y: 635, width: 100, height: 18 },
      { text: '250.50', x: 515, y: 660, width: 75, height: 22 },
      { text: 'Scatter x3', x: 600, y: 120, width: 95, height: 20 },
    ];
    const enRes = ocr.extractFieldsFromOcrLines(enLines, 1280, 720);
    assert.equal(enRes.values.balance, 10000);
    assert.equal(enRes.values.betAmount, 1000);
    assert.equal(enRes.values.winAmount, 250.5);
    assert.equal(enRes.values.scatterCount, 3);
    assert.ok(enRes.meanOcrConfidence >= 0.8);

    // 3. Expanded Vietnamese shorthand labels (`Dư`, `Vốn`, `Mức cược`, `Tổng thắng`, `Nổ hũ`, `10k`)
    const shortLines = [
      { text: 'Dư: 500k', x: 820, y: 650, width: 120, height: 20 },
      { text: 'Mức cược: 10k', x: 140, y: 650, width: 130, height: 20 },
      { text: 'Tổng thắng: 25.5k', x: 480, y: 650, width: 150, height: 20 },
      { text: 'Nổ hũ: 1.5m', x: 520, y: 40, width: 130, height: 20 },
    ];
    const shortRes = ocr.extractFieldsFromOcrLines(shortLines, 1280, 720);
    assert.equal(shortRes.values.balance, 500000);
    assert.equal(shortRes.values.betAmount, 10000);
    assert.equal(shortRes.values.winAmount, 25500);
    assert.equal(shortRes.values.jackpotAmount, 1500000);
  });
});
