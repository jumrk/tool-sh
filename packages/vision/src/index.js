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
import {
  GameDetector,
  DEFAULT_GAME_PROFILES,
  DEFAULT_BACCARAT_ROIS,
  DEFAULT_BACCARAT_LAYOUT,
} from './detection/game-detector.js';
import { RoadmapRecognizer, rgbToHsv } from './cv/roadmap-recognizer.js';
import {
  OcrEngine,
  BITMAP_FONT_5X7,
  drawBitmapText,
  parseOcrValue,
} from './ocr/ocr-engine.js';
import { HandDataExtractor, HAND_STATES } from './extraction/hand-extractor.js';

/**
 * End-to-end Baccarat Vision, Roadmap CV, Scoreboard OCR, and Hand Extraction pipeline.
 */
export class BaccaratVisionPipeline {
  /**
   * @param {{
   *   captureManager?: ScreenCaptureManager,
   *   gameDetector?: GameDetector,
   *   roadmapRecognizer?: RoadmapRecognizer,
   *   ocrEngine?: OcrEngine,
   *   extractorOptions?: object,
   *   sessionId?: string
   * }} [options]
   */
  constructor(options = {}) {
    this.captureManager = options.captureManager ?? new ScreenCaptureManager();
    this.gameDetector = options.gameDetector ?? new GameDetector();
    this.roadmapRecognizer = options.roadmapRecognizer ?? new RoadmapRecognizer();
    this.ocrEngine = options.ocrEngine ?? new OcrEngine();
    this.extractorOptions = options.extractorOptions ?? {};
    this.defaultSessionId = options.sessionId ?? 'default-session';
    this.extractors = new Map();
  }

  /**
   * Retrieve or create the HandDataExtractor for a given sessionId.
   * @param {string} [sessionId]
   * @returns {HandDataExtractor}
   */
  getExtractor(sessionId = this.defaultSessionId) {
    if (!this.extractors.has(sessionId)) {
      this.extractors.set(
        sessionId,
        new HandDataExtractor({
          roadmapRecognizer: this.roadmapRecognizer,
          ocrEngine: this.ocrEngine,
          sessionId,
          ...this.extractorOptions,
        })
      );
    }
    return this.extractors.get(sessionId);
  }

  /**
   * Register a custom Baccarat table profile.
   * @param {object} profile
   */
  registerTableProfile(profile) {
    this.gameDetector.registerProfile(profile);
  }

  /**
   * Process an incoming frame payload (PNG/BMP/RGBA or lightweight `format: 'ocr'`)
   * through capture -> table detection -> Roadmap CV + Baccarat OCR -> hand state machine.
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
          tableHint: frameInput.tableHint ?? frameInput.gameHint ?? metadata.tableHint ?? metadata.gameHint ?? '',
          roiOverrides: frameInput.roiOverrides ?? metadata.roiOverrides ?? null,
          timestamp: frameInput.timestamp ?? metadata.timestamp,
          sessionId: frameInput.sessionId ?? metadata.sessionId ?? this.defaultSessionId,
          roi: frameInput.roi ?? metadata.roi,
          force: frameInput.force ?? metadata.force,
          stateHint: frameInput.stateHint ?? metadata.stateHint,
          betSide: frameInput.betSide ?? metadata.betSide,
          ocrLines: frameInput.ocrLines ?? metadata.ocrLines ?? null,
        }
      : {
          sessionId: this.defaultSessionId,
          ...metadata,
        };

    const captured = this.captureManager.ingestFrame(frameInput, mergedMeta);
    const extractor = this.getExtractor(mergedMeta.sessionId);

    if (captured.duplicate && !mergedMeta.force) {
      return {
        ok: true,
        frameId: captured.frameId,
        timestamp: captured.timestamp,
        sessionId: mergedMeta.sessionId,
        duplicate: true,
        state: extractor.state,
        table: null,
        game: null,
        extraction: {
          accepted: false,
          rejected: false,
          rejectedReason: null,
          qualityFlags: ['duplicate_frame_skipped'],
          roadmap: null,
          ocr: null,
        },
        observation: null,
      };
    }

    const table = this.gameDetector.detect(captured.frame, {
      sessionId: mergedMeta.sessionId,
      windowTitle: captured.windowTitle,
      tableHint: mergedMeta.tableHint,
      roiOverrides: mergedMeta.roiOverrides,
      ocrLines: mergedMeta.ocrLines,
    });

    const extraction = await extractor.process(captured, table, {
      sessionId: mergedMeta.sessionId,
      ocrLines: mergedMeta.ocrLines,
      stateHint: mergedMeta.stateHint,
      betSide: mergedMeta.betSide,
    });

    return {
      ok: true,
      frameId: captured.frameId,
      timestamp: captured.timestamp,
      sessionId: mergedMeta.sessionId,
      duplicate: false,
      state: extraction.state,
      table,
      game: table,
      extraction: {
        accepted: extraction.accepted,
        rejected: extraction.rejected,
        rejectedReason: extraction.rejectedReason ?? null,
        qualityFlags: extraction.qualityFlags,
        roadmap: extraction.roadmap,
        ocr: extraction.ocr,
      },
      observation: extraction.observation ?? null,
    };
  }
}

export const VisionPipeline = BaccaratVisionPipeline;
export const BaccaratTableDetector = GameDetector;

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
  DEFAULT_BACCARAT_ROIS,
  DEFAULT_BACCARAT_LAYOUT,
  RoadmapRecognizer,
  rgbToHsv,
  OcrEngine,
  BITMAP_FONT_5X7,
  drawBitmapText,
  parseOcrValue,
  HandDataExtractor,
  HAND_STATES,
};
