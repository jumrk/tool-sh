import { WindowsOcrBridge } from '../../vision/src/index.js';

/**
 * Continuously scans Windows browser/slot game windows, captures frames + Windows.Media.Ocr lines,
 * feeds VisionPipeline, auto-creates game sessions (`auto-<gameId>`), ingests SpinObservations,
 * and broadcasts SSE updates (`watcher_status`, `vision_state`, `spin_update`, etc.).
 */
export class AutoWatcher {
  /**
   * @param {{
   *   visionPipeline: import('../../vision/src/index.js').VisionPipeline,
   *   sseHub: import('./sse-hub.js').SseHub,
   *   ingestVisionResult: (visionResult: any, opts: { sessionId?: string, platform?: string }) => any,
   *   bridge?: WindowsOcrBridge,
   *   intervalMs?: number,
   *   windowScanEveryTicks?: number,
   * }} options
   */
  constructor(options) {
    this.visionPipeline = options.visionPipeline;
    this.sseHub = options.sseHub;
    this.ingestVisionResult = options.ingestVisionResult;
    this.bridge = options.bridge ?? new WindowsOcrBridge();
    this.intervalMs = options.intervalMs ?? 800;
    this.windowScanEveryTicks = options.windowScanEveryTicks ?? 4;

    this.enabled = false;
    this.timer = null;
    this.inFlight = false;
    this.activeTickPromise = null;
    this.tickCount = 0;

    this.selectedHwnd = null;
    this.gameHint = null;
    this.detectedWindows = [];
    this.attachedWindow = null;
    this.sessionId = null;

    this.framesProcessed = 0;
    this.spinsIngested = 0;
    this.lastError = null;
    this.liveReadout = {
      balance: null,
      betAmount: null,
      winAmount: null,
      spinState: 'IDLE',
      gameId: null,
      gameName: null,
      confidence: null,
      updatedAt: null,
    };
  }

  start() {
    if (this.timer) return;
    this.enabled = true;
    this.lastError = null;
    this.broadcastStatus();
    // Kick off first scan immediately without blocking caller
    void this.tick();
    this.timer = setInterval(() => {
      if (!this.inFlight) {
        void this.tick();
      }
    }, this.intervalMs);
    this.timer.unref?.();
  }

  stop() {
    this.enabled = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.broadcastStatus();
  }

  /**
   * Refreshes the candidate window list via WindowsOcrBridge.
   */
  async refreshWindows() {
    try {
      const list = await this.bridge.listCandidateWindows();
      this.detectedWindows = Array.isArray(list) ? list : [];
      this.lastError = null;
    } catch (err) {
      this.lastError = err?.message || 'Window enumeration failed';
    }
    return this.detectedWindows;
  }

  /**
   * Updates watcher controls (`enabled`, `hwnd`, `gameHint`).
   * @param {{ enabled?: boolean, hwnd?: string|null, gameHint?: string|null }} params
   */
  async control(params = {}) {
    if (params.hwnd !== undefined) {
      this.selectedHwnd = params.hwnd ? String(params.hwnd) : null;
      if (!this.selectedHwnd) {
        this.attachedWindow = null;
      }
    }
    if (params.gameHint !== undefined) {
      this.gameHint = params.gameHint && params.gameHint !== 'auto' ? String(params.gameHint) : null;
    }

    if (params.enabled === true && !this.enabled) {
      this.start();
      if (this.activeTickPromise) {
        await this.activeTickPromise;
      }
    } else if (params.enabled === false && this.enabled) {
      this.stop();
    } else {
      await this.refreshWindows();
      if (this.enabled) {
        await this.tick();
      } else {
        this.broadcastStatus();
      }
    }
    return this.getStatus();
  }

  /**
   * Runs one scan -> capture -> OCR -> VisionPipeline -> Core ingestion cycle.
   */
  async tick() {
    if (!this.enabled) return this.getStatus();
    if (this.inFlight && this.activeTickPromise) {
      return this.activeTickPromise;
    }
    this.inFlight = true;
    const run = (async () => {
    try {
      this.tickCount += 1;
      if (
        this.detectedWindows.length === 0 ||
        !this.attachedWindow ||
        this.tickCount % this.windowScanEveryTicks === 1
      ) {
        await this.refreshWindows();
      }

      let targetHwnd = this.selectedHwnd;
      if (targetHwnd && this.detectedWindows.length > 0) {
        const stillExists = this.detectedWindows.some((w) => w.hwnd === targetHwnd);
        if (!stillExists) {
          targetHwnd = null;
        }
      }
      if (!targetHwnd && this.detectedWindows.length > 0) {
        targetHwnd = this.detectedWindows[0].hwnd || this.detectedWindows[0].title;
      }

      if (!targetHwnd) {
        this.attachedWindow = null;
        this.broadcastStatus();
        return this.getStatus();
      }

      const cap = await this.bridge.captureWindowWithOcr(targetHwnd);
      if (!cap || (!cap.frameBuffer && !cap.frameBase64)) {
        this.attachedWindow = null;
        this.broadcastStatus();
        return this.getStatus();
      }

      const matchedMeta = this.detectedWindows.find((w) => w.hwnd === cap.hwnd);
      this.attachedWindow = {
        hwnd: cap.hwnd || String(targetHwnd),
        title: cap.windowTitle || matchedMeta?.title || 'Web Game Window',
        width: cap.width,
        height: cap.height,
        score: matchedMeta?.score ?? null,
      };

      const extractorSessionKey = `auto-win-${this.attachedWindow.hwnd}`;
      const visionResult = await this.visionPipeline.processFrame(
        {
          sessionId: extractorSessionKey,
          platform: 'windows',
          format: 'png',
          width: cap.width,
          height: cap.height,
          frameBase64: cap.frameBase64 ?? cap.frameBuffer?.toString('base64'),
          windowTitle: this.attachedWindow.title,
          gameHint: this.gameHint || undefined,
          ocrLines: cap.ocrLines,
          timestamp: new Date().toISOString(),
        },
        {
          platform: 'windows',
          sessionId: extractorSessionKey,
          gameHint: this.gameHint || undefined,
          ocrLines: cap.ocrLines,
        },
      );

      this.framesProcessed += 1;
      this.lastError = null;

      const ocrValues = visionResult.extraction?.ocr?.values || {};
      const gameObj = visionResult.game;
      if (gameObj?.recognized && gameObj.gameId && gameObj.gameId !== 'unknown') {
        this.sessionId = `auto-${gameObj.gameId}`;
      }

      this.liveReadout = {
        balance: ocrValues.balance ?? this.liveReadout.balance,
        betAmount: ocrValues.betAmount ?? this.liveReadout.betAmount,
        winAmount: ocrValues.winAmount ?? this.liveReadout.winAmount,
        spinState: visionResult.state || 'IDLE',
        gameId: gameObj?.recognized ? gameObj.gameId : this.liveReadout.gameId,
        gameName: gameObj?.recognized ? gameObj.gameName : this.liveReadout.gameName,
        confidence:
          visionResult.extraction?.ocr?.meanOcrConfidence ??
          gameObj?.confidence ??
          this.liveReadout.confidence,
        updatedAt: new Date().toISOString(),
      };

      this.sseHub.broadcast(
        'vision_state',
        {
          sessionId: this.sessionId,
          platform: 'windows',
          state: visionResult.state,
          game: gameObj,
          duplicate: visionResult.duplicate,
          ocrValues,
          timestamp: new Date().toISOString(),
        },
        null,
      );

      if (visionResult.observation) {
        const obsGameId = visionResult.observation.gameId || gameObj?.gameId || 'unknown';
        const targetSessionId = `auto-${obsGameId}`;
        this.sessionId = targetSessionId;
        this.ingestVisionResult(visionResult, {
          sessionId: targetSessionId,
          platform: 'windows',
        });
        this.spinsIngested += 1;
      }

      this.broadcastStatus();
    } catch (err) {
      this.lastError = err?.message || 'Auto-watcher cycle error';
      this.broadcastStatus();
    } finally {
      this.inFlight = false;
      this.activeTickPromise = null;
    }
    return this.getStatus();
    })();
    this.activeTickPromise = run;
    return run;
  }

  broadcastStatus() {
    this.sseHub.broadcast('watcher_status', this.getStatus(), null);
  }

  getStatus() {
    return {
      enabled: this.enabled,
      intervalMs: this.intervalMs,
      selectedHwnd: this.selectedHwnd,
      gameHint: this.gameHint,
      attachedWindow: this.attachedWindow,
      detectedWindows: this.detectedWindows,
      sessionId: this.sessionId,
      liveReadout: this.liveReadout,
      framesProcessed: this.framesProcessed,
      spinsIngested: this.spinsIngested,
      lastError: this.lastError,
      timestamp: new Date().toISOString(),
    };
  }
}
