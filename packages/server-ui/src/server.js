import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SlotIntelligenceService,
  ValidationError,
} from '../../core/src/index.js';
import { VisionPipeline } from '../../vision/src/index.js';
import { SseHub } from './sse-hub.js';
import { presentAnalysis, presentGameProfile } from './presenter.js';
import { AutoWatcher } from './auto-watcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PACKAGE_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PACKAGE_ROOT, 'public');
const DEFAULT_BACKTEST_REPORT = path.resolve(
  PACKAGE_ROOT,
  '..',
  'backtest',
  'reports',
  'validation-report.json',
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function getLanUrls(port) {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const entries of Object.values(ifaces)) {
    if (!Array.isArray(entries)) continue;
    for (const info of entries) {
      if (info && info.family === 'IPv4' && !info.internal && info.address) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

const VALID_PLATFORMS = new Set(['windows', 'ios', 'android', 'local', 'replay', 'api']);

class HttpError extends Error {
  constructor(status, message, code = 'BAD_REQUEST') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(body);
}

async function readJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new HttpError(413, `Request payload exceeds ${maxBytes} bytes`, 'PAYLOAD_TOO_LARGE');
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON request body', 'INVALID_JSON');
  }
}

function normalizeSymbolsDetected(input) {
  if (!input) return undefined;
  if (Array.isArray(input)) {
    const map = {};
    for (const sym of input) {
      const key = String(sym);
      map[key] = (map[key] ?? 0) + 1;
    }
    return map;
  }
  return input;
}

function normalizeTheoreticalRtp(val) {
  if (val === undefined || val === null || val === '') return undefined;
  const num = Number(val);
  if (!Number.isFinite(num)) return val;
  return num > 1.5 ? num / 100 : num;
}

function serveStaticFile(res, reqPathname) {
  const relPath = reqPathname === '/' ? 'index.html' : reqPathname.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, relPath);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, 'index.html')) {
    sendJson(res, 403, { ok: false, error: 'Forbidden' });
    return true;
  }
  if (!fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
    return false;
  }
  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const content = fs.readFileSync(resolved);
  res.writeHead(200, {
    'Content-Type': mime,
    'Content-Length': content.length,
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
  });
  res.end(content);
  return true;
}

/**
 * Emits telemetry updates onto the SSE bus after a spin observation is ingested.
 */
function broadcastSpinTelemetry(sseHub, sessionId, ingestResult, presentedAnalysis) {
  const { observation, evaluation } = ingestResult;
  sseHub.broadcast(
    'spin_update',
    {
      sessionId,
      observation,
      evaluation,
      session: presentedAnalysis.session,
      simpleDecision: presentedAnalysis.simpleDecision,
      perSymbolStats: presentedAnalysis.perSymbolStats,
      spinHistory: presentedAnalysis.spinHistory,
      nextSpinForecast: presentedAnalysis.nextSpinForecast,
      analysis: presentedAnalysis,
      timestamp: new Date().toISOString(),
    },
    sessionId,
  );

  sseHub.broadcast(
    'symbol_stats',
    {
      sessionId,
      symbolStats: presentedAnalysis.symbolStats,
      perSymbolStats: presentedAnalysis.perSymbolStats,
      nextSpinForecast: presentedAnalysis.nextSpinForecast,
      timestamp: new Date().toISOString(),
    },
    sessionId,
  );

  sseHub.broadcast(
    'recommendation',
    {
      sessionId,
      recommendation: presentedAnalysis.recommendation,
      simpleDecision: presentedAnalysis.simpleDecision,
      timestamp: new Date().toISOString(),
    },
    sessionId,
  );

  const drought = presentedAnalysis.scatterBonus?.spinsSinceLastScatter ?? 0;
  if (observation.scatterCount > 0 || drought >= 20) {
    sseHub.broadcast(
      'scatter_alert',
      {
        sessionId,
        scatterCount: observation.scatterCount,
        spinsSinceLastScatter: drought,
        verdict: presentedAnalysis.scatterBonus?.hypothesisTest?.verdict,
        message:
          observation.scatterCount > 0
            ? `Phát hiện ${observation.scatterCount} Scatter tại vòng #${observation.spinIndex}`
            : `Đã ${drought} vòng chưa ra Scatter (RNG phi trí nhớ, không thể khẳng định sắp nổ)`,
        timestamp: new Date().toISOString(),
      },
      sessionId,
    );
  }
}

/**
 * Shared ingestion pipeline for settled VisionPipeline SpinObservations (used by /api/vision/frame & AutoWatcher).
 */
function ingestVisionObservation({ coreService, sseHub, visionResult, requestedSessionId, platform }) {
  const obs = { ...visionResult.observation, source: visionResult.observation.source || platform };
  let activeSessionId = requestedSessionId || null;
  const existingSession = activeSessionId ? coreService.getSession(activeSessionId) : null;
  let ingestResult;

  if (existingSession) {
    if (existingSession.gameId !== obs.gameId) {
      throw new HttpError(
        409,
        `Game isolation violation: session "${activeSessionId}" belongs to "${existingSession.gameId}", frame detected "${obs.gameId}"`,
        'GAME_ISOLATION_VIOLATION',
      );
    }
    const maxIdx = coreService.db.getMaxSpinIndex(activeSessionId);
    obs.sessionId = activeSessionId;
    if (obs.spinIndex <= maxIdx) {
      obs.spinIndex = maxIdx + 1;
    }
    const pending = coreService.db.getPendingPredictionsForSpin(activeSessionId, obs.spinIndex);
    if (pending.length === 0) {
      coreService.logPreOutcomePrediction(activeSessionId, {
        betAmount: obs.betAmount,
        isBuyFeature: obs.isBuyFeature,
        buyFeatureCost: obs.buyFeatureCost,
        spinIndex: obs.spinIndex,
      });
    }
    ingestResult = coreService.ingestSpin(obs, { autoCreateSession: false });
  } else {
    const targetSessionId = activeSessionId ?? `${obs.gameId}-vision`;
    obs.sessionId = targetSessionId;
    const createdOrExisting = coreService.getSession(targetSessionId);
    let createdNew = false;
    if (!createdOrExisting) {
      const startBankroll = obs.balanceBefore > 0 ? obs.balanceBefore : obs.balanceAfter + obs.betAmount;
      coreService.startSession({
        sessionId: targetSessionId,
        gameId: obs.gameId,
        gameName: obs.gameName,
        provider: obs.provider,
        bankroll: Math.max(startBankroll, obs.betAmount || 1),
        baseBet: obs.betAmount > 0 ? obs.betAmount : 1,
        theoreticalRtp: visionResult.game?.theoreticalRtp ?? undefined,
        hasBuyFeature: visionResult.game?.hasBuyFeature ?? undefined,
      });
      createdNew = true;
    }
    const maxIdx = coreService.db.getMaxSpinIndex(targetSessionId);
    if (obs.spinIndex <= maxIdx) {
      obs.spinIndex = maxIdx + 1;
    }
    coreService.logPreOutcomePrediction(targetSessionId, {
      betAmount: obs.betAmount,
      isBuyFeature: obs.isBuyFeature,
      buyFeatureCost: obs.buyFeatureCost,
      spinIndex: obs.spinIndex,
    });
    ingestResult = coreService.ingestSpin(obs, { autoCreateSession: false });
    activeSessionId = targetSessionId;
    if (createdNew) {
      const initialAnalysis = presentAnalysis(ingestResult.analysis, coreService);
      sseHub.broadcast(
        'session_started',
        {
          sessionId: activeSessionId,
          session: initialAnalysis.session,
          analysis: initialAnalysis,
          timestamp: new Date().toISOString(),
        },
        activeSessionId,
      );
    }
  }

  const presentedAnalysis = presentAnalysis(ingestResult.analysis, coreService);
  broadcastSpinTelemetry(sseHub, activeSessionId, ingestResult, presentedAnalysis);
  return { activeSessionId, ingestResult, presentedAnalysis };
}

/**
 * Creates the Slot Intel HTTP + SSE server without automatically listening.
 * @param {Object} [options]
 * @param {string} [options.dbPath]
 * @param {SlotIntelligenceService} [options.coreService]
 * @param {VisionPipeline} [options.visionPipeline]
 * @param {string} [options.backtestReportPath]
 * @param {number} [options.heartbeatMs]
 * @param {boolean} [options.autoWatch=false]
 * @param {any} [options.watcherBridge]
 * @param {number} [options.watcherIntervalMs]
 */
export function createApp(options = {}) {
  const ownsCore = !options.coreService;
  const coreService =
    options.coreService ??
    new SlotIntelligenceService({
      dbPath: options.dbPath ?? ':memory:',
    });
  const visionPipeline = options.visionPipeline ?? new VisionPipeline();
  const sseHub = new SseHub({ heartbeatMs: options.heartbeatMs ?? 15000 });
  const backtestReportPath = options.backtestReportPath ?? DEFAULT_BACKTEST_REPORT;
  const startedAtMs = Date.now();

  const autoWatcher = new AutoWatcher({
    visionPipeline,
    sseHub,
    bridge: options.watcherBridge,
    intervalMs: options.watcherIntervalMs ?? 800,
    ingestVisionResult: (visionResult, { sessionId, platform }) =>
      ingestVisionObservation({
        coreService,
        sseHub,
        visionResult,
        requestedSessionId: sessionId,
        platform,
      }),
  });

  if (options.autoWatch === true) {
    autoWatcher.start();
  }

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method || 'GET';
      const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      if (method === 'OPTIONS') {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        });
        res.end();
        return;
      }

      // 1. SSE Stream
      if (method === 'GET' && pathname === '/api/stream') {
        const sessionId = urlObj.searchParams.get('sessionId');
        sseHub.addClient(res, sessionId);
        return;
      }

      // 2. Health check
      if (method === 'GET' && pathname === '/api/health') {
        const sessions = coreService.listSessions();
        sendJson(res, 200, {
          ok: true,
          service: '@slot-intel/server-ui',
          uptimeSeconds: Number(((Date.now() - startedAtMs) / 1000).toFixed(2)),
          activeSessions: sessions.length,
          sseClients: sseHub.clientCount,
          coreReady: true,
          visionReady: true,
          autoWatchEnabled: autoWatcher.enabled,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // 2b. Auto-Watcher Status & Control
      if (method === 'GET' && pathname === '/api/watcher/status') {
        if (urlObj.searchParams.get('refresh') === '1') {
          await autoWatcher.refreshWindows();
        }
        sendJson(res, 200, { ok: true, ...autoWatcher.getStatus() });
        return;
      }

      if (method === 'POST' && pathname === '/api/watcher/control') {
        const body = await readJsonBody(req);
        const status = await autoWatcher.control({
          enabled: body.enabled,
          hwnd: body.hwnd,
          gameHint: body.gameHint,
        });
        sendJson(res, 200, { ok: true, ...status });
        return;
      }

      // 2c. Network / LAN URLs for iPhone Safari & ReplayKit companion
      if (method === 'GET' && pathname === '/api/network') {
        const addr = server.address();
        const activePort = typeof addr === 'object' && addr ? addr.port : Number(process.env.PORT) || 3456;
        const activeHost = typeof addr === 'object' && addr ? addr.address : '127.0.0.1';
        sendJson(res, 200, {
          ok: true,
          host: activeHost,
          port: activePort,
          lanUrls: getLanUrls(activePort),
        });
        return;
      }

      // 3. Isolated per-game stats & calibration summaries
      if (method === 'GET' && pathname === '/api/games') {
        const games = coreService.listGames().map(presentGameProfile);
        sendJson(res, 200, { ok: true, games });
        return;
      }

      // 4. Backtest latest report
      if (method === 'GET' && pathname === '/api/backtest/latest') {
        if (!fs.existsSync(backtestReportPath)) {
          sendJson(res, 200, {
            ok: true,
            available: false,
            report: null,
            message: 'Chưa có báo cáo backtest (validation-report.json).',
          });
          return;
        }
        const raw = fs.readFileSync(backtestReportPath, 'utf8');
        const report = JSON.parse(raw);
        sendJson(res, 200, {
          ok: true,
          available: true,
          report,
          ...report,
        });
        return;
      }

      // 5. List sessions
      if (method === 'GET' && pathname === '/api/sessions') {
        const gameId = urlObj.searchParams.get('gameId') || undefined;
        const sessions = coreService.listSessions(gameId ? { gameId } : {}).map((s) => {
          const spins = coreService.db.getSessionSpins(s.sessionId);
          const totalBet = spins.reduce((acc, item) => acc + item.betAmount, 0);
          const totalWin = spins.reduce((acc, item) => acc + item.winAmount, 0);
          return {
            ...s,
            startedAt: new Date(s.createdAt).toISOString(),
            totalSpins: spins.length,
            totalBet,
            totalWin,
            theoreticalRtpPct:
              s.theoreticalRtp !== null && s.theoreticalRtp !== undefined
                ? Number((s.theoreticalRtp * 100).toFixed(2))
                : null,
          };
        });
        sendJson(res, 200, { ok: true, sessions });
        return;
      }

      // 6. Create / Resume session
      if (method === 'POST' && pathname === '/api/sessions') {
        const body = await readJsonBody(req);
        const existed = body.sessionId ? Boolean(coreService.getSession(body.sessionId)) : false;
        const result = coreService.startSession({
          ...body,
          theoreticalRtp: normalizeTheoreticalRtp(body.theoreticalRtp),
        });
        const analysis = presentAnalysis(result.analysis, coreService);
        sseHub.broadcast(
          'session_started',
          {
            sessionId: result.session.sessionId,
            session: analysis.session,
            analysis,
            timestamp: new Date().toISOString(),
          },
          result.session.sessionId,
        );
        sendJson(res, existed ? 200 : 201, {
          ok: true,
          session: analysis.session,
          analysis,
        });
        return;
      }

      // 7. Session detail & analysis & predict & spins
      const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)(?:\/(analysis|spins|predict))?$/);
      if (sessionMatch) {
        const sessionId = decodeURIComponent(sessionMatch[1]);
        const subRoute = sessionMatch[2] || null;
        const session = coreService.getSession(sessionId);
        if (!session) {
          throw new HttpError(404, `Session "${sessionId}" not found`, 'SESSION_NOT_FOUND');
        }

        if (method === 'GET' && !subRoute) {
          const rawAnalysis = coreService.analyzeSession(sessionId);
          const analysis = presentAnalysis(rawAnalysis, coreService);
          const spins = coreService.db.getSessionSpins(sessionId);
          sendJson(res, 200, {
            ok: true,
            session: analysis.session,
            spins,
            analysis,
          });
          return;
        }

        if (method === 'GET' && subRoute === 'analysis') {
          const rawAnalysis = coreService.analyzeSession(sessionId);
          const analysis = presentAnalysis(rawAnalysis, coreService);
          sendJson(res, 200, {
            ok: true,
            ...analysis,
          });
          return;
        }

        if (method === 'POST' && subRoute === 'predict') {
          const body = await readJsonBody(req);
          const predResult = coreService.logPreOutcomePrediction(sessionId, {
            betAmount: body.betAmount,
            isBuyFeature: body.isBuyFeature,
            buyFeatureCost: body.buyFeatureCost,
            spinIndex: body.spinIndex,
          });
          sendJson(res, 201, {
            ok: true,
            sessionId,
            ...predResult,
          });
          return;
        }

        if (method === 'POST' && subRoute === 'spins') {
          const body = await readJsonBody(req);
          const maxIdx = coreService.db.getMaxSpinIndex(sessionId);
          const spinIndex =
            body.spinIndex !== undefined && body.spinIndex !== null
              ? Number(body.spinIndex)
              : maxIdx + 1;

          // Ensure a pre-outcome prediction exists before outcome ingestion (unless disabled or already logged)
          const existingPending = coreService.db.getPendingPredictionsForSpin(sessionId, spinIndex);
          if (!body.predictionId && existingPending.length === 0 && body.autoPredict !== false) {
            coreService.logPreOutcomePrediction(sessionId, {
              betAmount: body.betAmount ?? session.baseBet,
              isBuyFeature: Boolean(body.isBuyFeature),
              buyFeatureCost: body.buyFeatureCost,
              spinIndex,
            });
          }

          const observationInput = {
            ...body,
            sessionId,
            gameId: body.gameId ?? session.gameId,
            gameName: body.gameName ?? session.gameName,
            provider: body.provider ?? session.provider,
            spinIndex,
            symbolsDetected: normalizeSymbolsDetected(body.symbolsDetected),
          };

          const ingestResult = coreService.ingestSpin(observationInput, {
            predictionId: body.predictionId,
            autoCreateSession: false,
          });
          const analysis = presentAnalysis(ingestResult.analysis, coreService);
          broadcastSpinTelemetry(sseHub, sessionId, ingestResult, analysis);

          sendJson(res, 201, {
            ok: true,
            observation: ingestResult.observation,
            evaluation: ingestResult.evaluation,
            evaluations: ingestResult.evaluations,
            session: analysis.session,
            analysis,
          });
          return;
        }
      }

      // 8. Vision Frame / Lightweight OCR Ingestion
      if (method === 'POST' && pathname === '/api/vision/frame') {
        const body = await readJsonBody(req);
        const platform = String(body.platform ?? 'local').toLowerCase();
        if (!VALID_PLATFORMS.has(platform)) {
          throw new HttpError(
            400,
            `Unsupported platform "${body.platform}". Expected windows|ios|android`,
            'INVALID_PLATFORM',
          );
        }
        const format = String(body.format ?? '').toLowerCase();
        const hasFramePayload = Boolean(body.frameBase64 || body.rgbaBase64 || body.buffer || body.data);
        if (format === 'ocr') {
          if (!Array.isArray(body.ocrLines)) {
            throw new HttpError(400, 'Missing ocrLines array for format="ocr"', 'MISSING_OCR_LINES');
          }
        } else if (!hasFramePayload) {
          throw new HttpError(400, 'Missing frameBase64 or rgbaBase64 payload', 'MISSING_FRAME');
        }

        const visionResult = await visionPipeline.processFrame(body, {
          platform,
          sessionId: body.sessionId,
          roiOverrides: body.roiOverrides,
          gameHint: body.gameHint,
          ocrLines: body.ocrLines,
        });

        sseHub.broadcast(
          'vision_state',
          {
            sessionId: visionResult.sessionId,
            platform,
            state: visionResult.state,
            game: visionResult.game,
            duplicate: visionResult.duplicate,
            timestamp: new Date().toISOString(),
          },
          body.sessionId || null,
        );

        let ingestResult = null;
        let presentedAnalysis = null;
        let activeSessionId = body.sessionId || null;

        if (visionResult.observation) {
          const ingested = ingestVisionObservation({
            coreService,
            sseHub,
            visionResult,
            requestedSessionId: activeSessionId,
            platform,
          });
          activeSessionId = ingested.activeSessionId;
          ingestResult = ingested.ingestResult;
          presentedAnalysis = ingested.presentedAnalysis;
        }

        sendJson(res, 200, {
          ok: true,
          platform,
          state: visionResult.state,
          duplicate: visionResult.duplicate,
          game: visionResult.game,
          extraction: visionResult.extraction,
          observation: ingestResult?.observation ?? visionResult.observation ?? null,
          evaluation: ingestResult?.evaluation ?? null,
          sessionId: activeSessionId,
          analysis: presentedAnalysis,
        });
        return;
      }

      // 9. Static UI Assets
      if (method === 'GET' && !pathname.startsWith('/api/')) {
        if (serveStaticFile(res, pathname)) {
          return;
        }
      }

      sendJson(res, 404, { ok: false, error: `Route not found: ${method} ${pathname}` });
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.status, { ok: false, code: err.code, error: err.message });
        return;
      }
      if (err instanceof ValidationError) {
        sendJson(res, 400, { ok: false, code: 'VALIDATION_ERROR', field: err.field, error: err.message });
        return;
      }
      sendJson(res, 500, { ok: false, code: 'INTERNAL_ERROR', error: err?.message || 'Internal Server Error' });
    }
  });

  const close = async () => {
    autoWatcher.stop();
    sseHub.closeAll();
    if (server.listening) {
      await new Promise((resolve) => server.close(() => resolve()));
    }
    if (ownsCore) {
      coreService.close();
    }
  };

  return {
    server,
    coreService,
    visionPipeline,
    sseHub,
    autoWatcher,
    close,
  };
}

/**
 * Starts the HTTP + SSE server on host:port (defaults: 127.0.0.1:3456).
 * @param {Object} [options]
 */
export async function startServer(options = {}) {
  const port = options.port ?? (process.env.PORT !== undefined ? Number(process.env.PORT) : 3456);
  const host = options.host ?? process.env.HOST ?? '127.0.0.1';
  const defaultDb = path.join(PACKAGE_ROOT, 'data', 'slot-intel.sqlite');
  const app = createApp({
    dbPath: options.dbPath ?? process.env.SLOT_INTEL_DB ?? defaultDb,
    ...options,
  });

  await new Promise((resolve, reject) => {
    app.server.once('error', reject);
    app.server.listen(port, host, () => {
      app.server.off('error', reject);
      resolve();
    });
  });

  const address = app.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const url = `http://${host}:${actualPort}`;

  return {
    ...app,
    host,
    port: actualPort,
    url,
  };
}

const isMainModule = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMainModule) {
  const cliHost = process.env.HOST ?? '0.0.0.0';
  startServer({
    host: cliHost,
    autoWatch: process.env.SLOT_INTEL_AUTO_WATCH !== '0',
  })
    .then(({ url, port, close }) => {
      console.log(`Slot Intel server listening at ${url}`);
      const lanUrls = getLanUrls(port);
      if (lanUrls.length > 0) {
        console.log(`iPhone / LAN companion URLs: ${lanUrls.join(', ')}`);
      }
      const shutdown = async () => {
        await close();
        process.exit(0);
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((err) => {
      console.error('Failed to start Slot Intel server:', err);
      process.exit(1);
    });
}
