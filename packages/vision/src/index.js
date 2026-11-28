import {
  PngCodec,
  BmpCodec,
  decodeImageFrame,
  cropFrame,
  resizeRgba,
  toGrayscale,
  computeDHash,
  computeMotionDelta,
  resolveRoi,
} from './codec/image-codec.js';
import {
  ScreenCaptureSource,
  BufferCaptureSource,
  WindowsPowerShellCaptureSource,
  ScreenCaptureManager,
} from './capture/screen-capture.js';
import {
  WindowsOcrBridge,
  listCandidateWindows,
  captureWindowWithOcr,
  scoreWindowTitle,
} from './capture/windows-ocr-bridge.js';
import { GameDetector, DEFAULT_GAME_PROFILES } from './detection/game-detector.js';
import {
  SymbolRecognizer,
  SYMBOL_LABELS,
  renderCanonicalSymbol,
} from './cv/symbol-recognizer.js';
import {
  OcrEngine,
  BITMAP_FONT_5X7,
  drawBitmapText,
  parseOcrValue,
} from './ocr/ocr-engine.js';
import { SpinDataExtractor, SPIN_STATES } from './extraction/spin-extractor.js';

/**
 * End-to-end Vision, CV, OCR, and Spin Extraction pipeline.
 */
export class VisionPipeline {
  /**
   * @param {{
   *   captureManager?: ScreenCaptureManager,
   *   gameDetector?: GameDetector,
   *   symbolRecognizer?: SymbolRecognizer,
   *   ocrEngine?: OcrEngine,
   *   extractorOptions?: object,
   *   sessionId?: string
   * }} [options]
   */
  constructor(options = {}) {
    this.captureManager = options.captureManager ?? new ScreenCaptureManager();
    this.gameDetector = options.gameDetector ?? new GameDetector();
    this.symbolRecognizer = options.symbolRecognizer ?? new SymbolRecognizer();
    this.ocrEngine = options.ocrEngine ?? new OcrEngine();
    this.extractorOptions = options.extractorOptions ?? {};
    this.defaultSessionId = options.sessionId ?? 'default-session';
    this.extractors = new Map();
  }

  /**
   * Retrieve or create the SpinDataExtractor for a given sessionId.
   * @param {string} [sessionId]
   * @returns {SpinDataExtractor}
   */
  getExtractor(sessionId = this.defaultSessionId) {
    if (!this.extractors.has(sessionId)) {
      this.extractors.set(
        sessionId,
        new SpinDataExtractor({
          symbolRecognizer: this.symbolRecognizer,
          ocrEngine: this.ocrEngine,
          sessionId,
          ...this.extractorOptions,
        })
      );
    }
    return this.extractors.get(sessionId);
  }

  /**
   * Register a custom slot game profile and optional per-game symbol templates.
   * @param {object} profile
   * @param {Record<string, { width: number, height: number, data: Uint8Array }>} [templates]
   */
  registerGameProfile(profile, templates = null) {
    this.gameDetector.registerProfile(profile);
    if (templates) {
      for (const [label, frame] of Object.entries(templates)) {
        this.symbolRecognizer.registerTemplate(label, frame, profile.gameId);
      }
    }
  }

  /**
   * Process an incoming frame payload (Buffer, RGBA object, base64, or API request object)
   * through capture -> game detection -> CV + OCR -> spin state machine.
   * @param {Buffer|Uint8Array|string|object} frameInput
   * @param {object} [metadata]
   */
  async processFrame(frameInput, metadata = {}) {
    const isRequestEnvelope =
      frameInput &&
      typeof frameInput === 'object' &&
      !Buffer.isBuffer(frameInput) &&
      !(frameInput instanceof Uint8Array) &&
      (
        frameInput.frameBase64 ||
        frameInput.rgbaBase64 ||
        frameInput.buffer ||
        frameInput.data ||
        (frameInput.format === 'ocr' && Array.isArray(frameInput.ocrLines))
      );

    const mergedMeta = isRequestEnvelope
      ? {
          platform: frameInput.platform ?? metadata.platform ?? 'local',
          format: frameInput.format ?? metadata.format,
          width: frameInput.width ?? metadata.width,
          height: frameInput.height ?? metadata.height,
          windowTitle: frameInput.windowTitle ?? metadata.windowTitle ?? '',
          gameHint: frameInput.gameHint ?? frameInput.hintedGameId ?? metadata.gameHint ?? metadata.hintedGameId ?? '',
          roiOverrides: frameInput.roiOverrides ?? metadata.roiOverrides ?? null,
          timestamp: frameInput.timestamp ?? metadata.timestamp,
          sessionId: frameInput.sessionId ?? metadata.sessionId ?? this.defaultSessionId,
          roi: frameInput.roi ?? metadata.roi,
          force: frameInput.force ?? metadata.force,
          forceEvaluate: frameInput.forceEvaluate ?? metadata.forceEvaluate,
          isBuyFeature: frameInput.isBuyFeature ?? metadata.isBuyFeature,
          isCascading: frameInput.isCascading ?? metadata.isCascading,
          isSpinning: frameInput.isSpinning ?? metadata.isSpinning,
          stateHint: frameInput.stateHint ?? metadata.stateHint,
          settleFramesRequired: frameInput.settleFramesRequired ?? metadata.settleFramesRequired,
          ocrLines: frameInput.ocrLines ?? metadata.ocrLines ?? null,
        }
      : {
          sessionId: this.defaultSessionId,
          ...metadata,
        };

    const captured = this.captureManager.ingestFrame(frameInput, mergedMeta);
    const extractor = this.getExtractor(mergedMeta.sessionId);

    const midSpin =
      extractor.state === SPIN_STATES.SPINNING ||
      extractor.state === SPIN_STATES.SETTLING ||
      extractor.state === SPIN_STATES.CASCADING;
    if (captured.duplicate && !mergedMeta.forceEvaluate && !midSpin) {
      return {
        ok: true,
        frameId: captured.frameId,
        timestamp: captured.timestamp,
        sessionId: mergedMeta.sessionId,
        duplicate: true,
        state: extractor.state,
        game: null,
        extraction: {
          accepted: false,
          rejected: false,
          rejectedReason: null,
          qualityFlags: ['duplicate_frame_skipped'],
          isCascading: extractor.state === SPIN_STATES.CASCADING,
          cascadeCount: extractor.activeCascade?.waves ?? 0,
          motionDelta: null,
          symbols: null,
          ocr: null,
        },
        observation: null,
      };
    }

    const game = this.gameDetector.detect(captured.frame, {
      sessionId: mergedMeta.sessionId,
      windowTitle: captured.windowTitle,
      gameHint: mergedMeta.gameHint,
      roiOverrides: mergedMeta.roiOverrides,
      ocrLines: mergedMeta.ocrLines,
    });

    const extraction = await extractor.process(captured, game, {
      sessionId: mergedMeta.sessionId,
      forceEvaluate: mergedMeta.forceEvaluate,
      isBuyFeature: mergedMeta.isBuyFeature,
      isCascading: mergedMeta.isCascading,
      isSpinning: mergedMeta.isSpinning,
      stateHint: mergedMeta.stateHint,
      settleFramesRequired: mergedMeta.settleFramesRequired,
      ocrLines: mergedMeta.ocrLines,
    });

    return {
      ok: true,
      frameId: captured.frameId,
      timestamp: captured.timestamp,
      sessionId: mergedMeta.sessionId,
      duplicate: false,
      state: extraction.state,
      game,
      extraction: {
        accepted: extraction.accepted,
        rejected: extraction.rejected,
        rejectedReason: extraction.rejectedReason ?? null,
        qualityFlags: extraction.qualityFlags,
        isCascading: extraction.isCascading ?? false,
        cascadeCount: extraction.cascadeCount ?? 0,
        motionDelta: extraction.motionDelta,
        symbols: extraction.symbols,
        ocr: extraction.ocr,
      },
      observation: extraction.observation ?? null,
    };
  }
}

export {
  PngCodec,
  BmpCodec,
  decodeImageFrame,
  cropFrame,
  resizeRgba,
  toGrayscale,
  computeDHash,
  computeMotionDelta,
  resolveRoi,
  ScreenCaptureSource,
  BufferCaptureSource,
  WindowsPowerShellCaptureSource,
  ScreenCaptureManager,
  WindowsOcrBridge,
  listCandidateWindows,
  captureWindowWithOcr,
  scoreWindowTitle,
  GameDetector,
  DEFAULT_GAME_PROFILES,
  SymbolRecognizer,
  SYMBOL_LABELS,
  renderCanonicalSymbol,
  OcrEngine,
  BITMAP_FONT_5X7,
  drawBitmapText,
  parseOcrValue,
  SpinDataExtractor,
  SPIN_STATES,
};
