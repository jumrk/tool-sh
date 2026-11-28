import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  GameDetector,
  RoadmapRecognizer,
  OcrEngine,
  drawBitmapText,
} from '../src/index.js';
import { renderBaccaratFrame } from './helpers/baccarat-renderer.js';

// Build a deterministic 43-hand sequence with exact B:21, P:17, T:5
const SAMPLE_43_HANDS = [
  'B', 'B', 'P', 'T', 'B', 'P', 'P', 'B', 'B', 'B',
  'P', 'B', 'T', 'P', 'P', 'B', 'B', 'P', 'B', 'T',
  'P', 'P', 'B', 'B', 'P', 'B', 'B', 'P', 'T', 'B',
  'P', 'B', 'B', 'P', 'P', 'B', 'B', 'P', 'T', 'B',
  'P', 'B', 'P',
]; // B: 21, P: 17, T: 5 -> Total 43

describe('GameDetector (Baccarat), RoadmapRecognizer, and OcrEngine', () => {
  it('identifies Baccarat tables, supports universal B/P/T fallback & roiOverrides, and rejects promo lobbies', () => {
    const detector = new GameDetector();
    const dummyOcrFrame = { width: 1280, height: 720, channels: 4, data: null, format: 'ocr' };

    // 1. Named tables via title / OCR / hint
    const c07 = detector.detect(dummyOcrFrame, { windowTitle: 'SHBET - Baccarat C07 - Google Chrome' });
    assert.equal(c07.recognized, true);
    assert.equal(c07.tableId, 'baccarat-c07');
    assert.equal(c07.isCommissionFree, false);

    const sexy = detector.detect(dummyOcrFrame, { windowTitle: 'AE Sexy Baccarat' });
    assert.equal(sexy.recognized, true);
    assert.equal(sexy.tableId, 'sexy-baccarat');

    const super6 = detector.detect(dummyOcrFrame, { ocrLines: [{ text: 'No Commission Baccarat Super 6', x: 300, y: 30 }] });
    assert.equal(super6.recognized, true);
    assert.equal(super6.tableId, 'super6-baccarat');
    assert.equal(super6.isCommissionFree, true);

    // 2. Custom unlisted Baccarat table auto-discovery
    const vip = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-vip',
      ocrLines: [{ text: 'Baccarat VIP 9', x: 200, y: 30 }],
    });
    assert.equal(vip.recognized, true);
    assert.equal(vip.tableId, 'baccarat-vip-9');

    // Preserve active table when title banner is omitted on subsequent frame
    const vipNext = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-vip',
      ocrLines: [{ text: 'Số dư: 100,000', x: 800, y: 650 }],
    });
    assert.equal(vipNext.recognized, true);
    assert.equal(vipNext.preservedFromPrevious, true);
    assert.equal(vipNext.tableId, 'baccarat-vip-9');

    // 3. Universal Baccarat fallback via B/P/T scoreboard cues & roiOverrides
    const customRois = { beadPlate: { x: 0.05, y: 0.70, width: 0.30, height: 0.22 } };
    const universal = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-univ',
      windowTitle: 'SHBET - Navigation - Chrome',
      roiOverrides: customRois,
      ocrLines: [
        { text: 'B 21 P 17 T 5 Total 43', x: 100, y: 660 },
        { text: 'Số dư: 400.1K', x: 900, y: 660 },
      ],
    });
    assert.equal(universal.recognized, true);
    assert.equal(universal.tableId, 'universal-baccarat');
    assert.equal(universal.roiOverridesApplied, true);
    assert.deepEqual(universal.rois.beadPlate, customRois.beadPlate);

    // 4. Visual roadmap pixels on pixel frame without title
    const baccPngFrame = renderBaccaratFrame({ outcomes: SAMPLE_43_HANDS });
    const visualTable = detector.detect(baccPngFrame, { sessionId: 'sess-vis' });
    assert.equal(visualTable.recognized, true);
    assert.equal(visualTable.tableId, 'universal-baccarat');

    // 5. Promo-only lobby & blank screens stay unknown
    const promo = detector.detect(dummyOcrFrame, {
      sessionId: 'sess-promo',
      windowTitle: 'SHBET - Khuyến Mãi - Chrome',
      ocrLines: [
        { text: 'Tân Thủ Khởi Động', x: 300, y: 80 },
        { text: 'Lì Xì 1000 Tỷ', x: 320, y: 140 },
      ],
    });
    assert.equal(promo.recognized, false);
    assert.equal(promo.tableId, 'unknown');

    const blankFrame = {
      width: 640,
      height: 360,
      channels: 4,
      data: new Uint8Array(640 * 360 * 4).fill(210),
    };
    const blankRes = detector.detect(blankFrame);
    assert.equal(blankRes.recognized, false);
    assert.equal(blankRes.tableId, 'unknown');
  });

  it('recognizes 43-hand Bead Plate (B=21, P=17, T=5) + Big Road hollow rings & Tie slashes via HSV CV', () => {
    const recognizer = new RoadmapRecognizer();
    const frame = renderBaccaratFrame({ outcomes: SAMPLE_43_HANDS });

    const res = recognizer.recognize(frame);
    assert.equal(res.isBlurred, false);
    assert.equal(res.counts.B, 21);
    assert.equal(res.counts.P, 17);
    assert.equal(res.counts.T, 5);
    assert.equal(res.detectedTotalFromBeadPlate, 43);
    assert.equal(res.bigRoadHandCount, 43);
    assert.deepEqual(res.beadPlateSequence, SAMPLE_43_HANDS);
    assert.ok(res.confidence >= 0.80, `Expected high roadmap confidence, got ${res.confidence}`);

    // Verify Tie slash detection on Big Road entry (index 2 'P' followed by index 3 'T')
    assert.equal(res.bigRoadColumns[1].side, 'P');
    assert.equal(res.bigRoadColumns[1].entries[0].tieCount, 1);
    assert.equal(res.bigRoadColumns[1].entries[0].isHollow, true);

    // Verify diff detection when hand 44 ('B') lands
    const frame44 = renderBaccaratFrame({ outcomes: [...SAMPLE_43_HANDS, 'B'] });
    const res44 = recognizer.recognize(frame44);
    const diff = RoadmapRecognizer.diff(res, res44);
    assert.equal(diff.beadDelta, 1);
    assert.equal(diff.bigRoadDelta, 1);
    assert.deepEqual(diff.newOutcomes, ['B']);
  });

  it('extracts Baccarat HUD & scoreboard fields from Windows.Media.Ocr lines and pixel ROIs', async () => {
    const ocr = new OcrEngine();

    const lines = [
      { text: 'Baccarat C07', x: 60, y: 24, width: 140, height: 22 },
      { text: '27401 / 44', x: 240, y: 24, width: 110, height: 22 },
      { text: 'B 21', x: 60, y: 660, width: 55, height: 20 },
      { text: 'P 17', x: 140, y: 660, width: 55, height: 20 },
      { text: 'T 5', x: 220, y: 660, width: 45, height: 20 },
      { text: 'Total 43', x: 290, y: 660, width: 80, height: 20 },
      { text: 'Số dư: 400.1K', x: 960, y: 660, width: 150, height: 22 },
      { text: 'Cược: 1k', x: 560, y: 660, width: 100, height: 22 },
      { text: 'Thắng: 2.000đ', x: 720, y: 660, width: 130, height: 22 },
      { text: 'Cards: A 7 K 9', x: 480, y: 140, width: 150, height: 20 },
    ];
    const res = ocr.extractBaccaratFieldsFromOcrLines(lines, 1280, 720);
    assert.equal(res.values.tableName, 'Baccarat C07');
    assert.equal(res.values.shoeHandLabel, '27401 / 44');
    assert.equal(res.values.shoeId, '27401');
    assert.equal(res.values.handNumber, 44);
    assert.equal(res.values.bankerCount, 21);
    assert.equal(res.values.playerCount, 17);
    assert.equal(res.values.tieCount, 5);
    assert.equal(res.values.totalHands, 43);
    assert.equal(res.values.balance, 400100);
    assert.equal(res.values.betAmount, 1000);
    assert.equal(res.values.winAmount, 2000);
    assert.deepEqual(res.values.cardsObserved, [1, 7, 13, 9]);

    // Light background pixel OCR sanity check
    const lightFrame = {
      width: 240,
      height: 60,
      channels: 4,
      data: new Uint8Array(240 * 60 * 4).fill(240),
    };
    drawBitmapText(lightFrame, '$100,000', 14, 16, { scale: 3, color: [15, 20, 30], spacing: 3 });
    const px = await ocr.recognizeField(lightFrame, { x: 0, y: 0, width: 240, height: 60 });
    assert.equal(px.value, 100000);
  });
});
