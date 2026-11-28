import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../src/server.js';
import { RECOMMENDATION_STATUSES } from '../../core/src/index.js';
import { BaccaratVisionPipeline, HAND_STATES } from '../../vision/src/index.js';
import { renderBaccaratFrame } from '../../vision/test/helpers/baccarat-renderer.js';

const cleanups = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    await fn();
  }
});

async function bootTestServer(options = {}) {
  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    dbPath: ':memory:',
    heartbeatMs: 0,
    enableGemini: false,
    ...options,
  });
  cleanups.push(() => srv.close());
  return srv;
}

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json();
  return { status: res.status, headers: res.headers, data };
}

const BASE_43_HANDS = [
  'B', 'B', 'P', 'T', 'B', 'P', 'P', 'B', 'B', 'B',
  'P', 'B', 'T', 'P', 'P', 'B', 'B', 'P', 'B', 'T',
  'P', 'P', 'B', 'B', 'P', 'B', 'B', 'P', 'T', 'B',
  'P', 'B', 'B', 'P', 'P', 'B', 'B', 'P', 'T', 'B',
  'P', 'B', 'P',
]; // B=21, P=17, T=5, Total=43

describe('@slot-intel/server-ui Baccarat HTTP + SSE + Vision Integration', () => {
  it('serves health, Vietnamese Baccarat dashboard UI, /sample-baccarat.html, /logo.png, and /api/network', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bacc-intel-bt-'));
    const reportPath = path.join(tmpDir, 'validation-report.json');
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const srv = await bootTestServer({ backtestReportPath: reportPath });

    const health = await fetchJson(`${srv.url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.mode, 'baccarat');
    assert.equal(health.data.coreReady, true);
    assert.equal(health.data.visionReady, true);
    assert.equal(health.data.gemini.enabled, false);

    const htmlRes = await fetch(`${srv.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /BACCARAT INTEL/);
    assert.match(html, /QUYẾT ĐỊNH NHANH CHO BẠN/);
    assert.match(html, /Tự động đọc Bàn Baccarat thời gian thực/);
    assert.match(html, /Bảng Cầu Trực Quan/);
    assert.match(html, /Dự đoán xác suất ván tới/);
    assert.match(html, /Gemini hỗ trợ đọc bảng cầu/);
    assert.match(html, /Lịch sử từng ván Baccarat/);
    assert.match(html, /href="\/sample-baccarat\.html"/);
    assert.match(html, /rel="icon"[^>]*href="\/logo\.png"/);
    assert.match(html, /<img[^>]*src="\/logo\.png"/);
    assert.match(html, /apple-mobile-web-app-capable/);

    // Ensure no legacy slot manual input remains
    assert.doesNotMatch(html, /Ghi nhanh 1 vòng/);
    assert.doesNotMatch(html, /sample-slot\.html/);

    // Verify all <input type="number"> controls pass HTML5 step/min/value constraints
    const numberInputs = [...html.matchAll(/<input\b[^>]*type="number"[^>]*>/g)].map((m) => m[0]);
    assert.ok(numberInputs.length >= 2);
    for (const tag of numberInputs) {
      const id = tag.match(/\bid="([^"]+)"/)?.[1] ?? 'unknown';
      const step = tag.match(/\bstep="([^"]+)"/)?.[1] ?? '1';
      const minStr = tag.match(/\bmin="([^"]+)"/)?.[1];
      const valStr = tag.match(/\bvalue="([^"]+)"/)?.[1];
      assert.ok(valStr !== undefined, `Missing default value on ${id}`);
      const val = Number(valStr);
      const min = minStr !== undefined ? Number(minStr) : 0;
      assert.ok(val >= min, `Value < min on ${id}`);
      if (step !== 'any') {
        const stepNum = Number(step);
        const rem = Math.abs((val - min) % stepNum);
        assert.ok(rem < 1e-9 || Math.abs(rem - stepNum) < 1e-9, `stepMismatch on ${id}`);
      }
    }

    const sampleRes = await fetch(`${srv.url}/sample-baccarat.html`);
    assert.equal(sampleRes.status, 200);
    const sampleHtml = await sampleRes.text();
    assert.match(sampleHtml, /Baccarat C07/);
    assert.match(sampleHtml, /Bead Plate/);
    assert.match(sampleHtml, /Big Road/);
    assert.match(sampleHtml, /Chia ván mẫu \(Deal\)/);

    const logoRes = await fetch(`${srv.url}/logo.png`);
    assert.equal(logoRes.status, 200);
    assert.match(logoRes.headers.get('content-type'), /image\/png/);

    const manifestRes = await fetch(`${srv.url}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    const manifestJson = await manifestRes.json();
    assert.equal(manifestJson.display, 'standalone');
    assert.ok(manifestJson.icons.some((i) => i.src === '/logo.png'));

    const netRes = await fetchJson(`${srv.url}/api/network`);
    assert.equal(netRes.status, 200);
    assert.equal(typeof netRes.data.port, 'number');
    assert.ok(Array.isArray(netRes.data.lanUrls));

    const btMissing = await fetchJson(`${srv.url}/api/backtest/latest`);
    assert.equal(btMissing.data.available, false);
    fs.writeFileSync(reportPath, JSON.stringify({ generatedAt: '2026-11-28', aggregate: { totalEvaluationHands: 400 } }));
    const btFound = await fetchJson(`${srv.url}/api/backtest/latest`);
    assert.equal(btFound.data.available, true);
    assert.equal(btFound.data.report.aggregate.totalEvaluationHands, 400);
  });

  it('creates Baccarat sessions, logs pre-outcome predictions, ingests hands with EOR, and isolates tables', async () => {
    const srv = await bootTestServer();

    const createA = await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-bacc-c07',
        tableId: 'baccarat-c07',
        tableName: 'Baccarat C07',
        provider: 'Live Casino',
        bankroll: 100000,
        baseBet: 1000,
        isCommissionFree: false,
      }),
    });
    assert.equal(createA.status, 201);
    assert.equal(createA.data.session.tableId, 'baccarat-c07');
    assert.ok(RECOMMENDATION_STATUSES.includes(createA.data.analysis.recommendation.status));
    assert.ok(createA.data.analysis.simpleDecision);
    assert.equal(createA.data.analysis.evComparison.bankerEvPct, -1.06);
    assert.equal(createA.data.analysis.evComparison.tieEvPct, -14.36);

    const pred1 = await fetchJson(`${srv.url}/api/sessions/sess-bacc-c07/predict`, {
      method: 'POST',
      body: JSON.stringify({ betAmount: 1000, handIndex: 1 }),
    });
    assert.equal(pred1.status, 201);
    assert.equal(pred1.data.prediction.status, 'PENDING');

    const hand1 = await fetchJson(`${srv.url}/api/sessions/sess-bacc-c07/hands`, {
      method: 'POST',
      body: JSON.stringify({
        predictionId: pred1.data.prediction.predictionId,
        handIndex: 1,
        outcome: 'B',
        betSide: 'B',
        betAmount: 1000,
        winAmount: 1950,
        balanceBefore: 100000,
        balanceAfter: 100950,
        cardsObserved: [6, 2, 10, 5],
        sideEvents: { bankerScore: 8, playerScore: 5, natural: true },
        source: 'replay',
      }),
    });
    assert.equal(hand1.status, 201);
    assert.equal(hand1.data.evaluation.predictionId, pred1.data.prediction.predictionId);
    assert.equal(hand1.data.session.totalHands, 1);
    assert.equal(hand1.data.session.currentBankroll, 100950);

    const aRes = await fetchJson(`${srv.url}/api/sessions/sess-bacc-c07/analysis`);
    assert.equal(aRes.status, 200);
    const a = aRes.data;
    assert.ok(RECOMMENDATION_STATUSES.includes(a.recommendation.status));
    assert.ok(a.simpleDecision);
    assert.ok(a.evComparison);
    assert.ok(a.evComparison.bankerEvPct > -1.06, 'Expected EOR shift after removing 5 & 6');
    assert.ok(a.evComparison.tieEvPct <= -14.0);
    assert.equal(a.shoeProbability.shoeComposition.cardCountingActive, true);
    assert.ok(a.roadmap.beadPlate.cells.length === 1);
    assert.ok(a.roadmap.bigRoad.gridCells.length === 1);
    assert.ok(a.roadmap.derivedRoads.bigEyeBoy);
    assert.equal(a.calibration.evaluatedCount, 1);
    assert.equal(a.handHistory.length, 1);
    assert.equal(a.handHistory[0].outcome, 'B');
    assert.equal(a.handHistory[0].outcomeLabel, 'THẮNG');
    assert.equal(a.nextHandForecast.cardCountingActive, true);

    // Table isolation violation check
    const contaminated = await fetchJson(`${srv.url}/api/sessions/sess-bacc-c07/hands`, {
      method: 'POST',
      body: JSON.stringify({
        tableId: 'sexy-baccarat',
        handIndex: 2,
        outcome: 'P',
        betAmount: 1000,
        winAmount: 0,
      }),
    });
    assert.equal(contaminated.status, 400);
    assert.equal(contaminated.data.code, 'VALIDATION_ERROR');

    // Table B isolated stats
    await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-super6',
        tableId: 'baccarat-super6',
        tableName: 'Super 6',
        bankroll: 50000,
        baseBet: 500,
        isCommissionFree: true,
      }),
    });
    await fetchJson(`${srv.url}/api/sessions/sess-super6/hands`, {
      method: 'POST',
      body: JSON.stringify({
        outcome: 'P',
        betSide: 'P',
        betAmount: 500,
        winAmount: 1000,
        balanceBefore: 50000,
        balanceAfter: 50500,
      }),
    });

    const tablesRes = await fetchJson(`${srv.url}/api/tables`);
    assert.equal(tablesRes.status, 200);
    assert.equal(tablesRes.data.tables.length, 2);
  });

  it('streams real-time SSE events (hand_update, roadmap_update, recommendation)', async () => {
    const srv = await bootTestServer();

    await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-sse-bacc',
        tableId: 'universal-baccarat',
        tableName: 'Baccarat Live',
        bankroll: 100000,
        baseBet: 1000,
      }),
    });

    const abortController = new AbortController();
    const sseRes = await fetch(`${srv.url}/api/stream?sessionId=sess-sse-bacc`, {
      signal: abortController.signal,
    });
    assert.equal(sseRes.status, 200);
    const reader = sseRes.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const events = [];

    const pumpUntil = async (targetCount, timeoutMs = 3000) => {
      const deadline = Date.now() + timeoutMs;
      while (events.length < targetCount && Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split('\n\n');
        buffer = blocks.pop() || '';
        for (const block of blocks) {
          let eventName = 'message';
          let dataStr = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (dataStr) events.push({ event: eventName, data: JSON.parse(dataStr) });
        }
      }
    };

    await pumpUntil(1);
    assert.equal(events[0].event, 'connected');

    const handRes = await fetchJson(`${srv.url}/api/sessions/sess-sse-bacc/hands`, {
      method: 'POST',
      body: JSON.stringify({
        outcome: 'P',
        betSide: 'P',
        betAmount: 1000,
        winAmount: 2000,
        balanceBefore: 100000,
        balanceAfter: 101000,
        source: 'windows',
      }),
    });
    assert.equal(handRes.status, 201);

    await pumpUntil(4);
    const names = events.map((e) => e.event);
    assert.ok(names.includes('hand_update'));
    assert.ok(names.includes('roadmap_update'));
    assert.ok(names.includes('recommendation'));
    const handEv = events.find((e) => e.event === 'hand_update');
    assert.ok(handEv.data.simpleDecision);
    assert.ok(handEv.data.roadmap);

    abortController.abort();
    await reader.cancel().catch(() => {});
  });

  it('processes Baccarat PNG roadmap frames via POST /api/vision/frame and ingests settled hand into core', async () => {
    const srv = await bootTestServer();

    const badPlatform = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({ platform: 'xbox', frameBase64: 'AAAA' }),
    });
    assert.equal(badPlatform.status, 400);
    assert.equal(badPlatform.data.code, 'INVALID_PLATFORM');

    const png43 = renderBaccaratFrame({
      outcomes: BASE_43_HANDS,
      betText: '100',
      winText: '0',
      balanceText: '10,000',
      asPng: true,
    });
    const r1 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-bacc-png',
        platform: 'windows',
        format: 'png',
        frameBase64: png43.toString('base64'),
        windowTitle: 'Baccarat C07 - Chrome',
        timestamp: 1000,
      }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.state, HAND_STATES.IDLE);
    assert.equal(r1.data.table.tableId, 'baccarat-c07');

    const pngBet = renderBaccaratFrame({
      outcomes: BASE_43_HANDS,
      betText: '100',
      winText: '0',
      balanceText: '9,900',
      asPng: true,
    });
    const r2 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-bacc-png',
        platform: 'windows',
        format: 'png',
        frameBase64: pngBet.toString('base64'),
        windowTitle: 'Baccarat C07 - Chrome',
        timestamp: 1500,
      }),
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.data.state, HAND_STATES.BETTING);

    const png44 = renderBaccaratFrame({
      outcomes: [...BASE_43_HANDS, 'B'],
      betText: '100',
      winText: '195',
      balanceText: '10,095',
      asPng: true,
    });
    const r3 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-bacc-png',
        platform: 'android',
        format: 'png',
        frameBase64: png44.toString('base64'),
        windowTitle: 'Baccarat C07 - Chrome',
        timestamp: 2500,
      }),
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.data.state, HAND_STATES.SETTLED);
    assert.ok(r3.data.observation);
    assert.equal(r3.data.observation.outcome, 'B');
    assert.equal(r3.data.observation.winAmount, 195);
    assert.ok(r3.data.analysis?.simpleDecision);
    assert.ok(r3.data.analysis?.roadmap);
  });

  it('supports GET /api/watcher/status, POST /api/watcher/control, and AutoWatcher auto-OCR hand ingestion', async () => {
    const png43 = renderBaccaratFrame({
      outcomes: BASE_43_HANDS,
      betText: '100',
      winText: '0',
      balanceText: '10,000',
      asPng: true,
    });
    const png44 = renderBaccaratFrame({
      outcomes: [...BASE_43_HANDS, 'B'],
      betText: '100',
      winText: '195',
      balanceText: '10,095',
      asPng: true,
    });

    let capCount = 0;
    const mockBridge = {
      async listCandidateWindows() {
        return [
          {
            hwnd: '9001',
            title: 'Baccarat C07 - Google Chrome',
            x: 0,
            y: 0,
            width: 1280,
            height: 720,
            score: 90,
          },
        ];
      },
      async captureWindowWithOcr(hwnd) {
        capCount += 1;
        const second = capCount >= 2;
        return {
          hwnd: String(hwnd || '9001'),
          windowTitle: 'Baccarat C07 - Google Chrome',
          width: 1280,
          height: 720,
          frameBuffer: second ? png44 : png43,
          frameBase64: (second ? png44 : png43).toString('base64'),
          ocrLines: second
            ? [
                { text: 'Baccarat C07', x: 40, y: 20, width: 200, height: 30 },
                { text: 'B 22', x: 40, y: 660, width: 80, height: 30 },
                { text: 'P 17', x: 140, y: 660, width: 80, height: 30 },
                { text: 'T 5', x: 240, y: 660, width: 80, height: 30 },
                { text: 'Total 44', x: 340, y: 660, width: 120, height: 30 },
                { text: 'Cược 100', x: 640, y: 660, width: 140, height: 30 },
                { text: 'Thắng 195', x: 800, y: 660, width: 140, height: 30 },
                { text: 'Số dư 10,095', x: 960, y: 660, width: 200, height: 30 },
              ]
            : [
                { text: 'Baccarat C07', x: 40, y: 20, width: 200, height: 30 },
                { text: 'B 21', x: 40, y: 660, width: 80, height: 30 },
                { text: 'P 17', x: 140, y: 660, width: 80, height: 30 },
                { text: 'T 5', x: 240, y: 660, width: 80, height: 30 },
                { text: 'Total 43', x: 340, y: 660, width: 120, height: 30 },
                { text: 'Cược 100', x: 640, y: 660, width: 140, height: 30 },
                { text: 'Số dư 10,000', x: 960, y: 660, width: 200, height: 30 },
              ],
        };
      },
    };

    const srv = await bootTestServer({
      watcherBridge: mockBridge,
      autoWatch: false,
      watcherIntervalMs: 5000,
    });

    const st0 = await fetchJson(`${srv.url}/api/watcher/status?refresh=1`);
    assert.equal(st0.status, 200);
    assert.equal(st0.data.enabled, false);
    assert.equal(st0.data.detectedWindows[0].hwnd, '9001');

    const ctrlOn = await fetchJson(`${srv.url}/api/watcher/control`, {
      method: 'POST',
      body: JSON.stringify({ enabled: true, hwnd: '9001' }),
    });
    assert.equal(ctrlOn.status, 200);
    assert.equal(ctrlOn.data.enabled, true);

    await srv.autoWatcher.tick();

    const st1 = await fetchJson(`${srv.url}/api/watcher/status`);
    assert.equal(st1.data.sessionId, 'auto-baccarat-c07');
    assert.equal(st1.data.handsIngested, 1);
    assert.equal(st1.data.liveReadout.balance, 10095);
    assert.equal(st1.data.liveReadout.totalHands, 44);

    const aRes = await fetchJson(`${srv.url}/api/sessions/auto-baccarat-c07/analysis`);
    assert.equal(aRes.status, 200);
    assert.equal(aRes.data.session.totalHands, 1);
    assert.equal(aRes.data.calibration.evaluatedCount, 1);
  });

  it('accepts lightweight iOS format="ocr" Baccarat payloads without frameBase64', async () => {
    const srv = await bootTestServer();

    const missingLines = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({ platform: 'ios', format: 'ocr', width: 1179, height: 2556 }),
    });
    assert.equal(missingLines.status, 400);
    assert.equal(missingLines.data.code, 'MISSING_OCR_LINES');

    const r1 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-ios-bacc',
        platform: 'ios',
        format: 'ocr',
        width: 1179,
        height: 2556,
        windowTitle: 'Google Chrome',
        ocrLines: [
          { text: 'B 10', x: 60, y: 2150, width: 120, height: 44 },
          { text: 'P 8', x: 200, y: 2150, width: 120, height: 44 },
          { text: 'T 2', x: 340, y: 2150, width: 120, height: 44 },
          { text: 'Total 20', x: 480, y: 2150, width: 180, height: 44 },
          { text: 'Số dư 50k', x: 820, y: 2150, width: 260, height: 44 },
          { text: 'Cược 1k', x: 640, y: 2150, width: 160, height: 44 },
        ],
        timestamp: 1000,
      }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.table.recognized, true);
    assert.equal(r1.data.observation, null);

    const r2 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-ios-bacc',
        platform: 'ios',
        format: 'ocr',
        width: 1179,
        height: 2556,
        windowTitle: 'Google Chrome',
        ocrLines: [
          { text: 'B 10', x: 60, y: 2150, width: 120, height: 44 },
          { text: 'P 9', x: 200, y: 2150, width: 120, height: 44 },
          { text: 'T 2', x: 340, y: 2150, width: 120, height: 44 },
          { text: 'Total 21', x: 480, y: 2150, width: 180, height: 44 },
          { text: 'Số dư 51k', x: 820, y: 2150, width: 260, height: 44 },
          { text: 'Cược 1k', x: 640, y: 2150, width: 160, height: 44 },
          { text: 'Thắng 2k', x: 480, y: 2080, width: 200, height: 44 },
        ],
        timestamp: 2500,
      }),
    });
    assert.equal(r2.status, 200);
    assert.ok(r2.data.observation);
    assert.equal(r2.data.observation.outcome, 'P');
    assert.equal(r2.data.observation.betAmount, 1000);
    assert.equal(r2.data.observation.winAmount, 2000);
    assert.equal(r2.data.observation.source, 'ios-ocr');
    assert.ok(r2.data.analysis?.simpleDecision);
    assert.ok(r2.data.analysis?.roadmap);
  });

  it('enhances analysis with mocked Gemini 3.5 Flash Lite JSON and supports runtime settings/test without leaking key', async () => {
    const geminiFetch = async (_url, init) => {
      const payloadText = JSON.parse(init?.body || '{}')?.contents?.[0]?.parts?.[0]?.text || '';
      if (payloadText.includes('{"ok":true}')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ ok: true }) }],
                },
              },
            ],
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      suggestedSide: 'B',
                      confidence: 0.6,
                      patternRead: 'Big Road đang bệt B',
                      vietnameseReason: 'Ưu tiên Nhà Cái theo EV và cầu hiện tại, không cược Hòa.',
                      followStreak: true,
                      caution: 'Không đảm bảo trúng',
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    };

    const initialSecret = 'test-gemini-key-secret-123456';
    const rotatedSecret = 'rotated-gemini-key-987654321';

    const srv = await bootTestServer({
      enableGemini: true,
      geminiApiKey: initialSecret,
      geminiModel: 'gemini-3.5-flash-lite',
      geminiFetch,
    });

    const health = await fetchJson(`${srv.url}/api/health`);
    assert.equal(health.data.gemini.enabled, true);
    assert.equal(health.data.gemini.preferredModel, 'gemini-3.5-flash-lite');
    assert.equal(JSON.stringify(health.data).includes(initialSecret), false);

    const statusBefore = await fetchJson(`${srv.url}/api/gemini/status`);
    assert.equal(statusBefore.status, 200);
    assert.equal(statusBefore.data.preferredModel, 'gemini-3.5-flash-lite');
    assert.equal(JSON.stringify(statusBefore.data).includes(initialSecret), false);

    const updated = await fetchJson(`${srv.url}/api/settings/gemini`, {
      method: 'POST',
      body: JSON.stringify({
        apiKey: rotatedSecret,
        model: 'gemini-flash-lite-latest',
      }),
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.data.ok, true);
    assert.equal(updated.data.gemini.preferredModel, 'gemini-flash-lite-latest');
    assert.equal(JSON.stringify(updated.data).includes(rotatedSecret), false);

    const healthAfter = await fetchJson(`${srv.url}/api/health`);
    assert.equal(healthAfter.data.gemini.preferredModel, 'gemini-flash-lite-latest');
    assert.equal(JSON.stringify(healthAfter.data).includes(rotatedSecret), false);

    const tested = await fetchJson(`${srv.url}/api/gemini/test`, {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-3.5-flash-lite' }),
    });
    assert.equal(tested.status, 200);
    assert.equal(tested.data.ok, true);
    assert.equal(tested.data.model, 'gemini-3.5-flash-lite');
    assert.equal(JSON.stringify(tested.data).includes(rotatedSecret), false);

    const created = await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-gemini-1',
        tableId: 'baccarat-c07',
        tableName: 'Baccarat C07',
        bankroll: 20000,
        baseBet: 200,
      }),
    });
    assert.equal(created.status, 201);

    await fetchJson(`${srv.url}/api/sessions/sess-gemini-1/hands`, {
      method: 'POST',
      body: JSON.stringify({
        outcome: 'B',
        betSide: 'B',
        betAmount: 200,
        winAmount: 390,
        balanceBefore: 20000,
        balanceAfter: 20190,
      }),
    });
    await fetchJson(`${srv.url}/api/sessions/sess-gemini-1/hands`, {
      method: 'POST',
      body: JSON.stringify({
        outcome: 'B',
        betSide: 'B',
        betAmount: 200,
        winAmount: 390,
        balanceBefore: 20190,
        balanceAfter: 20380,
      }),
    });

    const analysis = await fetchJson(`${srv.url}/api/sessions/sess-gemini-1/analysis`);
    assert.equal(analysis.status, 200);
    assert.equal(analysis.data.geminiAdvisor.enabled, true);
    assert.equal(analysis.data.geminiAdvisor.suggestedSide, 'B');
    assert.notEqual(analysis.data.simpleDecision.betSide, 'T');
    assert.equal(analysis.data.geminiAdvisor.guarantee, false);
    assert.match(analysis.data.simpleDecision.plainReason, /Gemini|Nhà Cái|EV/i);
  });
});
