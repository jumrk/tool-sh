import { describe, it, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from '../src/server.js';
import { RECOMMENDATION_STATUSES } from '../../core/src/index.js';
import { VisionPipeline, SPIN_STATES } from '../../vision/src/index.js';
import { renderSlotFrame } from '../../vision/test/helpers/slot-renderer.js';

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

describe('@slot-intel/server-ui HTTP + SSE + Vision Integration', () => {
  it('serves health, static Vietnamese dashboard UI, and backtest status', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'slot-intel-bt-'));
    const reportPath = path.join(tmpDir, 'validation-report.json');
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    const srv = await bootTestServer({ backtestReportPath: reportPath });

    // Health check
    const health = await fetchJson(`${srv.url}/api/health`);
    assert.equal(health.status, 200);
    assert.equal(health.data.ok, true);
    assert.equal(health.data.service, '@slot-intel/server-ui');
    assert.equal(health.data.coreReady, true);
    assert.equal(health.data.visionReady, true);

    // Static HTML + CSS + JS
    const htmlRes = await fetch(`${srv.url}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /SLOT INTEL/);
    assert.match(html, /QUYẾT ĐỊNH NHANH CHO BẠN/);
    assert.match(html, /Tự động đọc Web Game thời gian thực/);
    assert.match(html, /Chỉ cần mở web game — hệ thống tự tìm cửa sổ, tự đọc số dư\/cược\/thắng và tự ghi dữ liệu/);
    assert.match(html, /Cơ chế hoạt động \(3 bước\)/);
    assert.match(html, /Bảng phân tích quyết định AI/);
    assert.match(html, /Thông tin phiên chơi/);
    assert.match(html, /Phân tích Buy Bonus/);
    assert.match(html, /Dự đoán lượt tiếp theo/);
    assert.match(html, /Tỉ lệ ăn của từng hình ảnh trong game/);
    assert.match(html, /Tỉ lệ ăn khi có hình/);
    assert.match(html, /Thắng TB khi có hình/);
    assert.match(html, /Lịch sử từng vòng quay/);
    assert.match(html, /Cược bao nhiêu/);
    assert.match(html, /Các hình nổi bật/);
    assert.match(html, /apple-mobile-web-app-capable/);
    assert.match(html, /rel="icon"[^>]*href="\/logo\.png"/);
    assert.match(html, /rel="apple-touch-icon"[^>]*href="\/logo\.png"/);
    assert.match(html, /<img[^>]*src="\/logo\.png"/);
    assert.match(html, /href="\/sample-slot\.html"/);
    assert.match(html, /manifest\.webmanifest/);
    assert.match(html, /lanUrlText/);

    const sampleRes = await fetch(`${srv.url}/sample-slot.html`);
    assert.equal(sampleRes.status, 200);
    assert.match(sampleRes.headers.get('content-type'), /text\/html/);
    const sampleHtml = await sampleRes.text();
    assert.match(sampleHtml, /NỔ HŨ MẪU/);
    assert.match(sampleHtml, /Quay \(Spin\)/);
    assert.match(sampleHtml, /Số dư/);

    const logoRes = await fetch(`${srv.url}/logo.png`);
    assert.equal(logoRes.status, 200);
    assert.match(logoRes.headers.get('content-type'), /image\/png/);
    const logoBytes = new Uint8Array(await logoRes.arrayBuffer());
    assert.ok(logoBytes.length > 1000, 'Expected non-empty logo.png');

    const manifestRes = await fetch(`${srv.url}/manifest.webmanifest`);
    assert.equal(manifestRes.status, 200);
    assert.match(manifestRes.headers.get('content-type'), /manifest\+json/);
    const manifestJson = await manifestRes.json();
    assert.equal(manifestJson.display, 'standalone');
    assert.ok(Array.isArray(manifestJson.icons) && manifestJson.icons.some((i) => i.src === '/logo.png'));

    const netRes = await fetchJson(`${srv.url}/api/network`);
    assert.equal(netRes.status, 200);
    assert.equal(netRes.data.ok, true);
    assert.equal(typeof netRes.data.port, 'number');
    assert.ok(Array.isArray(netRes.data.lanUrls));

    // Verify manual quick-log spin entry UI is completely removed
    assert.doesNotMatch(html, /Ghi nhanh 1 vòng/);
    assert.doesNotMatch(html, /manualQuickForm/);
    assert.doesNotMatch(html, /quickInputBet/);
    assert.doesNotMatch(html, /quickInputWin/);
    assert.doesNotMatch(html, /quickInputScatter/);

    // Verify remaining <input type="number"> controls pass HTML5 step/min/value constraints
    const numberInputs = [...html.matchAll(/<input\b[^>]*type="number"[^>]*>/g)].map((m) => m[0]);
    assert.ok(numberInputs.length >= 2, 'Expected at least 2 numeric inputs');
    for (const tag of numberInputs) {
      const id = tag.match(/\bid="([^"]+)"/)?.[1] ?? 'unknown';
      const step = tag.match(/\bstep="([^"]+)"/)?.[1] ?? '1';
      const minStr = tag.match(/\bmin="([^"]+)"/)?.[1];
      const valStr = tag.match(/\bvalue="([^"]+)"/)?.[1];
      assert.ok(valStr !== undefined, `Numeric input "${id}" should have a default value`);
      const val = Number(valStr);
      const min = minStr !== undefined ? Number(minStr) : 0;
      assert.ok(val >= min, `Numeric input "${id}" default value (${val}) < min (${min})`);
      if (step !== 'any') {
        const stepNum = Number(step);
        assert.ok(Number.isFinite(stepNum) && stepNum > 0, `Invalid step "${step}" on "${id}"`);
        const rem = Math.abs((val - min) % stepNum);
        assert.ok(rem < 1e-9 || Math.abs(rem - stepNum) < 1e-9, `HTML5 stepMismatch on "${id}": value=${val}, min=${min}, step=${step}`);
      }
    }
    assert.match(html, /id="inputBaseBet"[^>]*step="any"/);
    assert.match(html, /id="inputBankroll"[^>]*step="any"/);

    const cssRes = await fetch(`${srv.url}/styles.css`);
    assert.equal(cssRes.status, 200);
    assert.match(cssRes.headers.get('content-type'), /text\/css/);

    const jsRes = await fetch(`${srv.url}/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get('content-type'), /javascript/);

    // Backtest absent initially
    const btMissing = await fetchJson(`${srv.url}/api/backtest/latest`);
    assert.equal(btMissing.status, 200);
    assert.equal(btMissing.data.available, false);

    // Backtest present
    fs.writeFileSync(reportPath, JSON.stringify({ generatedAt: '2026-11-27', summary: { totalSpins: 300 } }));
    const btFound = await fetchJson(`${srv.url}/api/backtest/latest`);
    assert.equal(btFound.status, 200);
    assert.equal(btFound.data.available, true);
    assert.equal(btFound.data.report.summary.totalSpins, 300);
  });

  it('creates sessions, logs pre-outcome predictions, ingests spins, and isolates games', async () => {
    const srv = await bootTestServer();

    // Create Game A session (note percentage theoreticalRtp normalization & hasBuyFeature: false)
    const createA = await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-mahjong-1',
        gameId: 'PG-Mahjong',
        gameName: 'Mahjong Ways 2',
        provider: 'PG Soft',
        bankroll: 10000,
        baseBet: 100,
        theoreticalRtp: 96.95,
        hasBuyFeature: false,
      }),
    });
    assert.equal(createA.status, 201);
    assert.equal(createA.data.ok, true);
    assert.equal(createA.data.session.gameId, 'PG-Mahjong');
    assert.equal(createA.data.session.theoreticalRtpPct, 96.95);
    assert.ok(RECOMMENDATION_STATUSES.includes(createA.data.analysis.recommendation.status));
    assert.ok(createA.data.analysis.simpleDecision);
    assert.equal(createA.data.analysis.simpleDecision.buyBonusDecision, 'GAME KHÔNG CÓ MUA HŨ');
    assert.equal(createA.data.analysis.simpleDecision.maxSafeBuyPrice, 0);

    // Explicitly log pre-outcome prediction before spin 1
    const pred1 = await fetchJson(`${srv.url}/api/sessions/sess-mahjong-1/predict`, {
      method: 'POST',
      body: JSON.stringify({ betAmount: 100, spinIndex: 1 }),
    });
    assert.equal(pred1.status, 201);
    assert.ok(pred1.data.prediction.predictionId);
    assert.equal(pred1.data.prediction.status, 'PENDING');

    // Ingest spin 1 referencing predictionId
    const spin1 = await fetchJson(`${srv.url}/api/sessions/sess-mahjong-1/spins`, {
      method: 'POST',
      body: JSON.stringify({
        predictionId: pred1.data.prediction.predictionId,
        spinIndex: 1,
        betAmount: 100,
        winAmount: 250,
        balanceBefore: 10000,
        balanceAfter: 10150,
        scatterCount: 2,
        wildCount: 1,
        bonusCount: 0,
        freeSpinCount: 0,
        symbolsDetected: { S1: 4, S2: 3, Scatter: 2, Wild: 1 },
        source: 'replay',
      }),
    });
    assert.equal(spin1.status, 201);
    assert.equal(spin1.data.evaluation.predictionId, pred1.data.prediction.predictionId);
    assert.equal(spin1.data.evaluation.actualWinHit, true);
    assert.equal(spin1.data.evaluation.actualScatterHit, true);
    assert.equal(spin1.data.session.totalSpins, 1);
    assert.equal(spin1.data.session.currentBankroll, 10150);

    // Check analysis schema thoroughly
    const analysisRes = await fetchJson(`${srv.url}/api/sessions/sess-mahjong-1/analysis`);
    assert.equal(analysisRes.status, 200);
    const a = analysisRes.data;
    assert.ok(RECOMMENDATION_STATUSES.includes(a.recommendation.status));
    assert.ok(a.simpleDecision);
    assert.ok(['NÂNG TIỀN', 'GIẢM TIỀN', 'GIỮ NGUYÊN', 'DỪNG CHƠI'].includes(a.simpleDecision.betAction));
    assert.equal(typeof a.simpleDecision.recommendedBetAmount, 'number');
    assert.ok(a.simpleDecision.safeBetRange && typeof a.simpleDecision.safeBetRange.min === 'number' && typeof a.simpleDecision.safeBetRange.max === 'number');
    assert.equal(a.simpleDecision.buyBonusDecision, 'GAME KHÔNG CÓ MUA HŨ');
    assert.equal(a.simpleDecision.maxSafeBuyPrice, 0);
    assert.equal(typeof a.simpleDecision.plainReason, 'string');
    assert.ok(a.recommendation.simpleDecision);
    assert.ok(Array.isArray(a.recommendation.indeterminableFactors));
    assert.ok(a.recommendation.indeterminableFactors.length >= 1);
    assert.ok(Array.isArray(a.symbolStats) && a.symbolStats.length >= 5);
    assert.ok(a.scatterBonus.hypothesisTest);
    assert.ok(a.buyFeature);
    assert.ok(a.rtpVolatility);
    assert.equal(a.calibration.evaluatedCount, 1);
    assert.ok(Array.isArray(a.charts.balanceRtpSeries));
    assert.equal(a.charts.balanceRtpSeries.length, 1);

    // Verify perSymbolStats, spinHistory, and nextSpinForecast
    assert.ok(Array.isArray(a.perSymbolStats) && a.perSymbolStats.length >= 4);
    const s1Stat = a.perSymbolStats.find((s) => s.symbol === 'S1');
    assert.ok(s1Stat);
    assert.equal(s1Stat.appearances, 1);
    assert.equal(s1Stat.winRateWhenPresentPct, 100);
    assert.equal(s1Stat.avgWinWhenPresent, 250);
    assert.equal(s1Stat.avgNetWhenPresent, 150);

    assert.ok(Array.isArray(a.spinHistory) && a.spinHistory.length === 1);
    assert.equal(a.spinHistory[0].outcomeLabel, 'ĂN');
    assert.equal(a.spinHistory[0].betAmount, 100);
    assert.equal(a.spinHistory[0].winAmount, 250);
    assert.equal(a.spinHistory[0].netAmount, 150);
    assert.ok(a.spinHistory[0].symbolsPresent.includes('S1'));

    assert.ok(a.nextSpinForecast);
    assert.equal(typeof a.nextSpinForecast.estimatedWinProbPct, 'number');
    assert.equal(typeof a.nextSpinForecast.estimatedScatterProbPct, 'number');
    assert.equal(typeof a.nextSpinForecast.expectedPayoutMultiplier, 'number');
    assert.equal(typeof a.nextSpinForecast.uncertaintyNote, 'string');

    // Cross-game contamination check: cannot post JILI-SuperAce spin into PG-Mahjong session
    const contaminated = await fetchJson(`${srv.url}/api/sessions/sess-mahjong-1/spins`, {
      method: 'POST',
      body: JSON.stringify({
        gameId: 'JILI-SuperAce',
        spinIndex: 2,
        betAmount: 100,
        winAmount: 0,
      }),
    });
    assert.equal(contaminated.status, 400);
    assert.equal(contaminated.data.code, 'VALIDATION_ERROR');

    // Create Game B and verify /api/games isolates both
    await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-superace-1',
        gameId: 'JILI-SuperAce',
        gameName: 'Super Ace',
        provider: 'JILI',
        bankroll: 5000,
        baseBet: 50,
        theoreticalRtp: 0.97,
      }),
    });
    await fetchJson(`${srv.url}/api/sessions/sess-superace-1/spins`, {
      method: 'POST',
      body: JSON.stringify({
        betAmount: 50,
        winAmount: 0,
        balanceBefore: 5000,
        balanceAfter: 4950,
        scatterCount: 0,
      }),
    });

    const gamesRes = await fetchJson(`${srv.url}/api/games`);
    assert.equal(gamesRes.status, 200);
    assert.equal(gamesRes.data.games.length, 2);
    const mahjong = gamesRes.data.games.find((g) => g.gameId === 'PG-Mahjong');
    const superAce = gamesRes.data.games.find((g) => g.gameId === 'JILI-SuperAce');
    assert.equal(mahjong.totalSpins, 1);
    assert.equal(superAce.totalSpins, 1);
  });

  it('streams real-time SSE events on spin_update, symbol_stats, recommendation, and scatter_alert', async () => {
    const srv = await bootTestServer();

    await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-sse-1',
        gameId: 'PP-Gates',
        gameName: 'Gates of Olympus',
        bankroll: 10000,
        baseBet: 100,
      }),
    });

    const abortController = new AbortController();
    const sseRes = await fetch(`${srv.url}/api/stream?sessionId=sess-sse-1`, {
      signal: abortController.signal,
    });
    assert.equal(sseRes.status, 200);
    assert.match(sseRes.headers.get('content-type'), /text\/event-stream/);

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
          const lines = block.split('\n');
          let eventName = 'message';
          let dataStr = '';
          for (const line of lines) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataStr += line.slice(5).trim();
          }
          if (dataStr) {
            events.push({ event: eventName, data: JSON.parse(dataStr) });
          }
        }
      }
    };

    // Initial connected event
    await pumpUntil(1);
    assert.equal(events[0].event, 'connected');

    // Trigger spin with 3 Scatters to emit spin_update + symbol_stats + recommendation + scatter_alert
    const spinRes = await fetchJson(`${srv.url}/api/sessions/sess-sse-1/spins`, {
      method: 'POST',
      body: JSON.stringify({
        betAmount: 100,
        winAmount: 1500,
        balanceBefore: 10000,
        balanceAfter: 11400,
        scatterCount: 3,
        freeSpinCount: 10,
        source: 'windows',
      }),
    });
    assert.equal(spinRes.status, 201);

    await pumpUntil(5);
    const names = events.map((e) => e.event);
    assert.ok(names.includes('spin_update'), `Missing spin_update in ${names.join(',')}`);
    assert.ok(names.includes('symbol_stats'), `Missing symbol_stats in ${names.join(',')}`);
    assert.ok(names.includes('recommendation'), `Missing recommendation in ${names.join(',')}`);
    assert.ok(names.includes('scatter_alert'), `Missing scatter_alert in ${names.join(',')}`);
    const spinEv = events.find((e) => e.event === 'spin_update');
    const symEv = events.find((e) => e.event === 'symbol_stats');
    const recEv = events.find((e) => e.event === 'recommendation');
    assert.ok(spinEv.data.simpleDecision, 'Expected simpleDecision on SSE spin_update');
    assert.ok(Array.isArray(spinEv.data.perSymbolStats), 'Expected perSymbolStats on SSE spin_update');
    assert.ok(Array.isArray(spinEv.data.spinHistory), 'Expected spinHistory on SSE spin_update');
    assert.ok(spinEv.data.nextSpinForecast, 'Expected nextSpinForecast on SSE spin_update');
    assert.ok(Array.isArray(symEv.data.perSymbolStats), 'Expected perSymbolStats on SSE symbol_stats');
    assert.ok(recEv.data.simpleDecision, 'Expected simpleDecision on SSE recommendation');

    abortController.abort();
    await reader.cancel().catch(() => {});
  });

  it('processes PNG frames via POST /api/vision/frame and ingests settled SpinObservation into core', async () => {
    const visionPipeline = new VisionPipeline({
      extractorOptions: { settleFramesRequired: 1 },
    });
    const srv = await bootTestServer({ visionPipeline });

    // Reject unsupported platform
    const badPlatform = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({ platform: 'xbox', frameBase64: 'AAAA' }),
    });
    assert.equal(badPlatform.status, 400);
    assert.equal(badPlatform.data.code, 'INVALID_PLATFORM');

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

    // 1. IDLE frame
    const idlePng = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: idleGrid,
      betText: '10.00',
      winText: '0.00',
      balanceText: '1,000.00',
      buyCostText: '500.00',
      asPng: true,
    });
    const r1 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-vision-http',
        platform: 'windows',
        format: 'png',
        frameBase64: idlePng.toString('base64'),
        windowTitle: 'Classic Fortune 5x3',
        timestamp: '2026-11-27T07:00:00.000Z',
      }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.state, SPIN_STATES.IDLE);
    assert.equal(r1.data.observation, null);

    // 2. SPINNING frame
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
    const r2 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-vision-http',
        platform: 'ios',
        format: 'png',
        frameBase64: spinPng.toString('base64'),
        windowTitle: 'Classic Fortune 5x3',
        timestamp: '2026-11-27T07:00:00.200Z',
      }),
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.data.state, SPIN_STATES.SPINNING);
    assert.equal(r2.data.observation, null);

    // 3. First landed PNG frame -> transitions SPINNING -> SETTLING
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
    const r3a = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-vision-http',
        platform: 'android',
        format: 'png',
        frameBase64: landedPng.toString('base64'),
        windowTitle: 'Classic Fortune 5x3',
        timestamp: '2026-11-27T07:00:00.800Z',
      }),
    });
    assert.equal(r3a.status, 200);
    assert.equal(r3a.data.state, SPIN_STATES.SETTLING);
    assert.equal(r3a.data.observation, null);

    // 4. Confirmation landed PNG frame -> emits SpinObservation -> auto-ingests into core -> returns analysis
    const r3 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-vision-http',
        platform: 'android',
        format: 'png',
        frameBase64: landedPng.toString('base64'),
        windowTitle: 'Classic Fortune 5x3',
        timestamp: '2026-11-27T07:00:01.000Z',
      }),
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.data.state, SPIN_STATES.BONUS_POPUP);
    assert.ok(r3.data.observation);
    assert.equal(r3.data.observation.betAmount, 10);
    assert.equal(r3.data.observation.winAmount, 125.5);
    assert.equal(r3.data.observation.scatterCount, 3);
    assert.equal(r3.data.observation.source, 'android');
    assert.ok(r3.data.analysis);
    assert.equal(r3.data.analysis.session.totalSpins, 1);
    assert.ok(RECOMMENDATION_STATUSES.includes(r3.data.analysis.recommendation.status));
    assert.ok(r3.data.analysis.simpleDecision);

    // 5. Verify gameHint and roiOverrides forwarding on POST /api/vision/frame
    const customRoiRes = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-vision-hint',
        platform: 'windows',
        format: 'png',
        frameBase64: idlePng.toString('base64'),
        windowTitle: 'Random Browser Tab Title',
        gameHint: 'classic-fortune-5x3',
        roiOverrides: {
          betAmount: { x: 0.12, y: 0.87, width: 0.18, height: 0.09 },
        },
        timestamp: '2026-11-27T07:05:00.000Z',
      }),
    });
    assert.equal(customRoiRes.status, 200);
    assert.equal(customRoiRes.data.game.gameId, 'classic-fortune-5x3');
    assert.equal(customRoiRes.data.game.matchDetails.hinted, true);
    assert.equal(customRoiRes.data.game.roiOverridesApplied, true);
  });

  it('supports GET /api/watcher/status, POST /api/watcher/control, and AutoWatcher auto-OCR spin ingestion', async () => {
    const idleGrid = [
      ['S1', 'S2', 'S3', 'S4', 'S5'],
      ['S6', 'S7', 'S8', 'S1', 'S2'],
      ['S3', 'S4', 'S5', 'S6', 'S7'],
    ];
    const frame1Png = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: idleGrid,
      betText: '10.00',
      winText: '0.00',
      balanceText: '1,000.00',
      asPng: true,
    });
    const frame2Png = renderSlotFrame({
      gameId: 'classic-fortune-5x3',
      grid: idleGrid,
      betText: '10.00',
      winText: '125.50',
      balanceText: '1,115.50',
      asPng: true,
    });

    let captureCall = 0;
    const mockBridge = {
      async listCandidateWindows() {
        return [
          {
            hwnd: '9001',
            title: 'Classic Fortune 5x3 - Google Chrome',
            x: 0,
            y: 0,
            width: 1280,
            height: 720,
            score: 85,
          },
        ];
      },
      async captureWindowWithOcr(hwnd) {
        captureCall += 1;
        const isSecond = captureCall >= 2;
        return {
          hwnd: String(hwnd || '9001'),
          windowTitle: 'Classic Fortune 5x3 - Google Chrome',
          width: 1280,
          height: 720,
          frameBuffer: isSecond ? frame2Png : frame1Png,
          frameBase64: (isSecond ? frame2Png : frame1Png).toString('base64'),
          ocrLines: isSecond
            ? [
                { text: 'Số dư 1,115.50', x: 900, y: 650, width: 220, height: 30 },
                { text: 'Cược 10.00', x: 160, y: 650, width: 150, height: 30 },
                { text: 'Thắng 125.50', x: 520, y: 650, width: 180, height: 30 },
              ]
            : [
                { text: 'Số dư 1,000.00', x: 900, y: 650, width: 220, height: 30 },
                { text: 'Cược 10.00', x: 160, y: 650, width: 150, height: 30 },
                { text: 'Thắng 0.00', x: 520, y: 650, width: 150, height: 30 },
              ],
        };
      },
    };

    const srv = await bootTestServer({
      watcherBridge: mockBridge,
      autoWatch: false,
      watcherIntervalMs: 5000,
    });

    // 1. Initial watcher status (disabled by default in tests)
    const initialStatus = await fetchJson(`${srv.url}/api/watcher/status?refresh=1`);
    assert.equal(initialStatus.status, 200);
    assert.equal(initialStatus.data.ok, true);
    assert.equal(initialStatus.data.enabled, false);
    assert.equal(initialStatus.data.detectedWindows.length, 1);
    assert.equal(initialStatus.data.detectedWindows[0].hwnd, '9001');

    // 2. Enable watcher via POST /api/watcher/control (captures frame 1 baseline)
    const enabledRes = await fetchJson(`${srv.url}/api/watcher/control`, {
      method: 'POST',
      body: JSON.stringify({ enabled: true, hwnd: '9001' }),
    });
    assert.equal(enabledRes.status, 200);
    assert.equal(enabledRes.data.enabled, true);

    // Ensure baseline tick finished, then trigger frame 2 tick with balance/win delta
    await srv.autoWatcher.tick();
    if (srv.autoWatcher.spinsIngested === 0) {
      await srv.autoWatcher.tick();
    }

    const afterStatus = await fetchJson(`${srv.url}/api/watcher/status`);
    assert.equal(afterStatus.status, 200);
    assert.equal(afterStatus.data.attachedWindow.hwnd, '9001');
    assert.equal(afterStatus.data.sessionId, 'auto-classic-fortune-5x3');
    assert.equal(afterStatus.data.spinsIngested, 1);
    assert.equal(afterStatus.data.liveReadout.balance, 1115.5);
    assert.equal(afterStatus.data.liveReadout.betAmount, 10);
    assert.equal(afterStatus.data.liveReadout.winAmount, 125.5);

    // 3. Verify auto-created session has 1 spin + evaluated pre-outcome prediction
    const analysisRes = await fetchJson(`${srv.url}/api/sessions/auto-classic-fortune-5x3/analysis`);
    assert.equal(analysisRes.status, 200);
    assert.equal(analysisRes.data.session.totalSpins, 1);
    assert.equal(analysisRes.data.calibration.evaluatedCount, 1);
    assert.ok(analysisRes.data.simpleDecision);

    // 4. Pause watcher via POST /api/watcher/control
    const pausedRes = await fetchJson(`${srv.url}/api/watcher/control`, {
      method: 'POST',
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(pausedRes.status, 200);
    assert.equal(pausedRes.data.enabled, false);
  });

  it('accepts lightweight iOS format="ocr" payloads without frameBase64 on POST /api/vision/frame', async () => {
    const srv = await bootTestServer();

    const missingLines = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        platform: 'ios',
        format: 'ocr',
        width: 1179,
        height: 2556,
      }),
    });
    assert.equal(missingLines.status, 400);
    assert.equal(missingLines.data.code, 'MISSING_OCR_LINES');

    // Frame 1: iOS ReplayKit OCR baseline
    const r1 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-ios-ocr-1',
        platform: 'ios',
        format: 'ocr',
        width: 1179,
        height: 2556,
        windowTitle: 'PG Soft - Mahjong Ways 2',
        gameHint: 'PG-Mahjong',
        ocrLines: [
          { text: 'Số dư 100,000', x: 760, y: 2150, width: 320, height: 48 },
          { text: 'Cược 1,000', x: 120, y: 2150, width: 240, height: 48 },
          { text: 'Thắng 0', x: 440, y: 2150, width: 220, height: 48 },
        ],
        timestamp: '2026-11-27T08:40:00.000Z',
      }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.data.ok, true);
    assert.equal(r1.data.game.gameId, 'PG-Mahjong');
    assert.equal(r1.data.observation, null);

    // Frame 2: iOS ReplayKit OCR balance/win delta -> emits SpinObservation
    const r2 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-ios-ocr-1',
        platform: 'ios',
        format: 'ocr',
        width: 1179,
        height: 2556,
        windowTitle: 'PG Soft - Mahjong Ways 2',
        gameHint: 'PG-Mahjong',
        ocrLines: [
          { text: 'Số dư 103,500', x: 760, y: 2150, width: 320, height: 48 },
          { text: 'Cược 1,000', x: 120, y: 2150, width: 240, height: 48 },
          { text: 'Thắng 4,500', x: 440, y: 2150, width: 240, height: 48 },
        ],
        timestamp: '2026-11-27T08:40:01.200Z',
      }),
    });
    assert.equal(r2.status, 200);
    assert.ok(r2.data.observation, 'Expected SpinObservation from lightweight iOS format="ocr" frames');
    assert.equal(r2.data.observation.betAmount, 1000);
    assert.equal(r2.data.observation.winAmount, 4500);
    assert.equal(r2.data.observation.balanceAfter, 103500);
    assert.ok(r2.data.analysis?.simpleDecision);
    assert.equal(r2.data.analysis.simpleDecision.buyBonusDecision, 'GAME KHÔNG CÓ MUA HŨ');
  });

  it('supports universal-slot arbitrary game frames and spin flow without pre-registration', async () => {
    const srv = await bootTestServer();

    // Unlisted arbitrary slot game OCR sequence (with no specific game profile selected)
    const f1 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-universal-1',
        platform: 'windows',
        format: 'ocr',
        width: 1280,
        height: 720,
        windowTitle: 'Google Chrome',
        ocrLines: [
          { text: 'Số dư 50k', x: 920, y: 650, width: 220, height: 34 },
          { text: 'Cược 1k', x: 140, y: 650, width: 180, height: 34 },
          { text: 'Thắng 0', x: 520, y: 650, width: 160, height: 34 },
        ],
        timestamp: '2026-11-28T06:40:00.000Z',
      }),
    });
    assert.equal(f1.status, 200);
    assert.equal(f1.data.ok, true);
    assert.equal(f1.data.game.recognized, true);
    assert.equal(f1.data.game.gameId, 'universal-slot');

    const f2 = await fetchJson(`${srv.url}/api/vision/frame`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-universal-1',
        platform: 'windows',
        format: 'ocr',
        width: 1280,
        height: 720,
        windowTitle: 'Google Chrome',
        ocrLines: [
          { text: 'Số dư 52.5k', x: 920, y: 650, width: 220, height: 34 },
          { text: 'Cược 1k', x: 140, y: 650, width: 180, height: 34 },
          { text: 'Thắng 3.5k', x: 520, y: 650, width: 180, height: 34 },
        ],
        timestamp: '2026-11-28T06:40:01.000Z',
      }),
    });
    assert.equal(f2.status, 200);
    assert.ok(f2.data.observation, 'Expected SpinObservation for unlisted universal-slot game');
    assert.equal(f2.data.observation.gameId, 'universal-slot');
    assert.equal(f2.data.observation.betAmount, 1000);
    assert.equal(f2.data.observation.winAmount, 3500);
    assert.ok(f2.data.analysis?.simpleDecision);
    assert.equal(f2.data.analysis.simpleDecision.buyBonusDecision, 'CHƯA ĐỦ DỮ LIỆU MUA HŨ');
    assert.ok(Array.isArray(f2.data.analysis.spinHistory) && f2.data.analysis.spinHistory.length === 1);
    assert.equal(f2.data.analysis.spinHistory[0].outcomeLabel, 'ĂN');
    assert.ok(f2.data.analysis.nextSpinForecast);

    // Also verify direct universal-slot session + spin API with unknown hasBuyFeature
    const sessRes = await fetchJson(`${srv.url}/api/sessions`, {
      method: 'POST',
      body: JSON.stringify({
        sessionId: 'sess-universal-direct',
        gameId: 'universal-slot',
        gameName: 'Nổ Hũ (Tự động)',
        bankroll: 100000,
        baseBet: 1000,
      }),
    });
    assert.equal(sessRes.status, 201);
    assert.equal(sessRes.data.analysis.simpleDecision.buyBonusDecision, 'CHƯA ĐỦ DỮ LIỆU MUA HŨ');
  });
});
