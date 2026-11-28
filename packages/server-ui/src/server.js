import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BaccaratIntelligenceService,
  GeminiAdvisor,
  ValidationError,
} from '../../core/src/index.js';
import { loadDotEnv } from './load-env.js';
import { BaccaratVisionPipeline } from '../../vision/src/index.js';
import { SseHub } from './sse-hub.js';
import { presentAnalysis, presentTableProfile } from './presenter.js';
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
 * Emits Baccarat telemetry updates onto the SSE bus after a hand observation is ingested.
 */
function broadcastHandTelemetry(sseHub, sessionId, ingestResult, presentedAnalysis) {
  const { observation, evaluation } = ingestResult;
  const payload = {
    sessionId,
    observation,
    evaluation,
    session: presentedAnalysis.session,
    simpleDecision: presentedAnalysis.simpleDecision,
    roadmap: presentedAnalysis.roadmap,
    evComparison: presentedAnalysis.evComparison,
    nextHandForecast: presentedAnalysis.nextHandForecast,
    handHistory: presentedAnalysis.handHistory,
    analysis: presentedAnalysis,
    timestamp: new Date().toISOString(),
  };

  sseHub.broadcast('hand_update', payload, sessionId);
  sseHub.broadcast(
    'roadmap_update',
    {
      sessionId,
      roadmap: presentedAnalysis.roadmap,
      shoeProbability: presentedAnalysis.shoeProbability,
      nextHandForecast: presentedAnalysis.nextHandForecast,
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
}

/**
 * Shared ingestion pipeline for settled BaccaratVisionPipeline observations.
 */
function emitGeminiResolved(sseHub, sessionId, enhanced) {
  if (!enhanced) return;
  sseHub.broadcast(
    'gemini_update',
    {
      sessionId,
      geminiAdvisor: enhanced.geminiAdvisor,
      simpleDecision: enhanced.simpleDecision,
      recommendation: enhanced.recommendation,
      timestamp: new Date().toISOString(),
    },
    sessionId,
  );
  sseHub.broadcast(
    'recommendation',
    {
      sessionId,
      recommendation: enhanced.recommendation,
      simpleDecision: enhanced.simpleDecision,
      timestamp: new Date().toISOString(),
    },
    sessionId,
  );
}

async function presentWithGemini(rawAnalysis, coreService, geminiAdvisor, options = {}) {
  const presented = presentAnalysis(rawAnalysis, coreService);
  if (!geminiAdvisor) return presented;
  return geminiAdvisor.enhance(presented, {
    waitMs: options.waitMs ?? 0,
    onResolved: options.onResolved,
  });
}

function ingestVisionObservation({ coreService, sseHub, visionResult, requestedSessionId, platform, geminiAdvisor }) {
  const obs = { ...visionResult.observation, source: visionResult.observation.source || platform };
  let activeSessionId = requestedSessionId || null;
  const existingSession = activeSessionId ? coreService.getSession(activeSessionId) : null;
  let ingestResult;

  if (existingSession) {
    if (existingSession.tableId !== obs.tableId) {
      throw new HttpError(
        409,
        `Table isolation violation: session "${activeSessionId}" belongs to "${existingSession.tableId}", frame detected "${obs.tableId}"`,
        'TABLE_ISOLATION_VIOLATION',
      );
    }
    const maxIdx = coreService.db.getMaxHandIndex(activeSessionId);
    obs.sessionId = activeSessionId;
    if (obs.handIndex <= maxIdx) {
      obs.handIndex = maxIdx + 1;
    }
    const pending = coreService.db.getPendingPredictionsForHand(activeSessionId, obs.handIndex);
    if (pending.length === 0) {
      coreService.logPreOutcomePrediction(activeSessionId, {
        betAmount: obs.betAmount,
        handIndex: obs.handIndex,
      });
    }
    ingestResult = coreService.ingestHand(obs, { autoCreateSession: false });
  } else {
    const targetSessionId = activeSessionId ?? `${obs.tableId}-vision`;
    obs.sessionId = targetSessionId;
    const createdOrExisting = coreService.getSession(targetSessionId);
    let createdNew = false;
    if (!createdOrExisting) {
      const startBankroll = obs.balanceBefore > 0 ? obs.balanceBefore : obs.balanceAfter + obs.betAmount;
      coreService.startSession({
        sessionId: targetSessionId,
        tableId: obs.tableId,
        tableName: obs.tableName,
        provider: visionResult.table?.provider ?? 'Live Casino',
        shoeId: obs.shoeId,
        bankroll: Math.max(startBankroll > 0 ? startBankroll : 1000, obs.betAmount || 10),
        baseBet: obs.betAmount > 0 ? obs.betAmount : 10,
        isCommissionFree: Boolean(obs.isCommissionFree),
      });
      createdNew = true;
    }
    const maxIdx = coreService.db.getMaxHandIndex(targetSessionId);
    if (obs.handIndex <= maxIdx) {
      obs.handIndex = maxIdx + 1;
    }
    coreService.logPreOutcomePrediction(targetSessionId, {
      betAmount: obs.betAmount,
      handIndex: obs.handIndex,
    });
    ingestResult = coreService.ingestHand(obs, { autoCreateSession: false });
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
  const sessionIdForGemini = activeSessionId;
  if (geminiAdvisor) {
    geminiAdvisor
      .enhance(presentedAnalysis, {
        waitMs: 0,
        onResolved: (enhanced) => emitGeminiResolved(sseHub, sessionIdForGemini, enhanced),
      })
      .then((enhanced) => {
        presentedAnalysis.geminiAdvisor = enhanced.geminiAdvisor;
        presentedAnalysis.simpleDecision = enhanced.simpleDecision;
        presentedAnalysis.recommendation = enhanced.recommendation;
      })
      .catch(() => {});
  }
  broadcastHandTelemetry(sseHub, activeSessionId, ingestResult, presentedAnalysis);
  return { activeSessionId, ingestResult, presentedAnalysis };
}

/**
 * Creates the Baccarat Intel HTTP + SSE server without automatically listening.
 * @param {Object} [options]
 */
export function createApp(options = {}) {
  const ownsCore = !options.coreService;
  const coreService =
    options.coreService ??
    new BaccaratIntelligenceService({
      dbPath: options.dbPath ?? ':memory:',
    });
  const visionPipeline = options.visionPipeline ?? new BaccaratVisionPipeline();
  const geminiAdvisor =
    options.geminiAdvisor ??
    new GeminiAdvisor({
      apiKey:
        options.enableGemini === false
          ? ''
          : (options.geminiApiKey ?? process.env.GEMINI_API_KEY ?? ''),
      model: options.geminiModel ?? process.env.GEMINI_MODEL,
      fetchImpl: options.geminiFetch,
    });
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
        geminiAdvisor,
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
          mode: 'baccarat',
          uptimeSeconds: Number(((Date.now() - startedAtMs) / 1000).toFixed(2)),
          activeSessions: sessions.length,
          sseClients: sseHub.clientCount,
          coreReady: true,
          visionReady: true,
          gemini: geminiAdvisor.describe(),
          autoWatchEnabled: autoWatcher.enabled,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      // 2b. Gemini status / runtime config / live connectivity test (never exposes raw key)
      if (method === 'GET' && pathname === '/api/gemini/status') {
        sendJson(res, 200, {
          ok: true,
          ...geminiAdvisor.describe(),
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/settings/gemini') {
        const body = await readJsonBody(req);
        const nextConfig = {};
        if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
          nextConfig.apiKey = body.apiKey.trim();
        }
        if (typeof body.model === 'string' && body.model.trim()) {
          nextConfig.model = body.model.trim();
        }
        const gemini = geminiAdvisor.setConfig(nextConfig);
        sendJson(res, 200, {
          ok: true,
          gemini,
        });
        return;
      }

      if (method === 'POST' && pathname === '/api/gemini/test') {
        const body = await readJsonBody(req);
        const override = {};
        if (typeof body.apiKey === 'string' && body.apiKey.trim()) {
          override.apiKey = body.apiKey.trim();
        }
        if (typeof body.model === 'string' && body.model.trim()) {
          override.model = body.model.trim();
        }
        const result = await geminiAdvisor.testConnection(override);
        sendJson(res, 200, {
          ...result,
          gemini: geminiAdvisor.describe(),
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
          tableHint: body.tableHint,
          gameHint: body.gameHint,
        });
        sendJson(res, 200, { ok: true, ...status });
        return;
      }

      // 2c. Network / LAN URLs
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

      // 3. Isolated per-table stats & calibration summaries (/api/tables + /api/games alias)
      if (method === 'GET' && (pathname === '/api/tables' || pathname === '/api/games')) {
        const tables = coreService.listTables().map(presentTableProfile);
        sendJson(res, 200, { ok: true, tables, games: tables });
        return;
      }

      // 4. Backtest latest report
      if (method === 'GET' && pathname === '/api/backtest/latest') {
        if (!fs.existsSync(backtestReportPath)) {
          sendJson(res, 200, {
            ok: true,
            available: false,
            report: null,
            message: 'Chưa có báo cáo backtest Baccarat (validation-report.json).',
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
        const tableId = urlObj.searchParams.get('tableId') || urlObj.searchParams.get('gameId') || undefined;
        const sessions = coreService.listSessions(tableId ? { tableId } : {}).map((s) => {
          const hands = coreService.db.getSessionHands(s.sessionId);
          const totalBet = hands.reduce((acc, item) => acc + item.betAmount, 0);
          const totalWin = hands.reduce((acc, item) => acc + item.winAmount, 0);
          return {
            ...s,
            startedAt: new Date(s.createdAt).toISOString(),
            totalHands: hands.length,
            totalBet,
            totalWin,
          };
        });
        sendJson(res, 200, { ok: true, sessions });
        return;
      }

      // 6. Create / Resume session
      if (method === 'POST' && pathname === '/api/sessions') {
        const body = await readJsonBody(req);
        const tableId = body.tableId ?? body.gameId ?? 'universal-baccarat';
        const tableName = body.tableName ?? body.gameName ?? tableId;
        const existed = body.sessionId ? Boolean(coreService.getSession(body.sessionId)) : false;
        const result = coreService.startSession({
          ...body,
          tableId,
          tableName,
        });
        const analysis = await presentWithGemini(result.analysis, coreService, geminiAdvisor, {
          waitMs: 2500,
          onResolved: (enhanced) => emitGeminiResolved(sseHub, result.session.sessionId, enhanced),
        });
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

      // 7. Session detail, analysis, predict, and hands
      const sessionMatch = pathname.match(/^\/api\/sessions\/([^/]+)(?:\/(analysis|hands|spins|predict))?$/);
      if (sessionMatch) {
        const sessionId = decodeURIComponent(sessionMatch[1]);
        const subRoute = sessionMatch[2] || null;
        const session = coreService.getSession(sessionId);
        if (!session) {
          throw new HttpError(404, `Session "${sessionId}" not found`, 'SESSION_NOT_FOUND');
        }

        if (method === 'GET' && !subRoute) {
          const rawAnalysis = coreService.analyzeSession(sessionId);
          const analysis = await presentWithGemini(rawAnalysis, coreService, geminiAdvisor, {
            waitMs: 4500,
            onResolved: (enhanced) => emitGeminiResolved(sseHub, sessionId, enhanced),
          });
          const hands = coreService.db.getSessionHands(sessionId);
          sendJson(res, 200, {
            ok: true,
            session: analysis.session,
            hands,
            analysis,
          });
          return;
        }

        if (method === 'GET' && subRoute === 'analysis') {
          const rawAnalysis = coreService.analyzeSession(sessionId);
          const analysis = await presentWithGemini(rawAnalysis, coreService, geminiAdvisor, {
            waitMs: 4500,
            onResolved: (enhanced) => emitGeminiResolved(sseHub, sessionId, enhanced),
          });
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
            handIndex: body.handIndex,
          });
          sendJson(res, 201, {
            ok: true,
            sessionId,
            ...predResult,
          });
          return;
        }

        if (method === 'POST' && (subRoute === 'hands' || subRoute === 'spins')) {
          const body = await readJsonBody(req);
          const maxIdx = coreService.db.getMaxHandIndex(sessionId);
          const handIndex =
            body.handIndex !== undefined && body.handIndex !== null
              ? Number(body.handIndex)
              : maxIdx + 1;

          const existingPending = coreService.db.getPendingPredictionsForHand(sessionId, handIndex);
          if (!body.predictionId && existingPending.length === 0 && body.autoPredict !== false) {
            coreService.logPreOutcomePrediction(sessionId, {
              betAmount: body.betAmount ?? session.baseBet,
              handIndex,
            });
          }

          const observationInput = {
            ...body,
            sessionId,
            tableId: body.tableId ?? body.gameId ?? session.tableId,
            tableName: body.tableName ?? body.gameName ?? session.tableName,
            shoeId: body.shoeId ?? session.shoeId,
            handIndex,
          };

          const ingestResult = coreService.ingestHand(observationInput, {
            predictionId: body.predictionId,
            autoCreateSession: false,
          });
          const analysis = await presentWithGemini(ingestResult.analysis, coreService, geminiAdvisor, {
            waitMs: 3500,
            onResolved: (enhanced) => emitGeminiResolved(sseHub, sessionId, enhanced),
          });
          broadcastHandTelemetry(sseHub, sessionId, ingestResult, analysis);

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
          tableHint: body.tableHint ?? body.gameHint,
          ocrLines: body.ocrLines,
          stateHint: body.stateHint,
          betSide: body.betSide,
        });

        sseHub.broadcast(
          'vision_state',
          {
            sessionId: visionResult.sessionId,
            platform,
            state: visionResult.state,
            table: visionResult.table ?? visionResult.game,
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
            geminiAdvisor,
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
          table: visionResult.table ?? visionResult.game,
          game: visionResult.table ?? visionResult.game,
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
    geminiAdvisor,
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
  const defaultDb = path.join(PACKAGE_ROOT, 'data', 'baccarat-intel.sqlite');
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
  loadDotEnv();
  const cliHost = process.env.HOST ?? '0.0.0.0';
  startServer({
    host: cliHost,
    autoWatch: process.env.SLOT_INTEL_AUTO_WATCH !== '0',
  })
    .then(({ url, port, close }) => {
      console.log(`Baccarat Intel server listening at ${url}`);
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
      console.error('Failed to start Baccarat Intel server:', err);
      process.exit(1);
    });
}
