import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  decodeImageFrame,
  cropFrame,
  computeDHash,
  computePixelSignature,
} from '../codec/image-codec.js';

const execFileAsync = promisify(execFile);

/**
 * Abstract base class for screen capture sources (local buffers, replay sequences,
 * Windows PowerShell/.NET screen grabber, or mobile/desktop streamed frames).
 */
export class ScreenCaptureSource {
  /**
   * @param {{ id?: string, platform?: 'windows'|'ios'|'android'|'replay'|'local' }} [options]
   */
  constructor(options = {}) {
    this.id = options.id ?? `source-${Date.now()}`;
    this.platform = options.platform ?? 'local';
    this.active = false;
  }

  async start() {
    this.active = true;
  }

  async stop() {
    this.active = false;
  }

  /**
   * Capture or pull the next raw frame payload.
   * @returns {Promise<{ payload: any, metadata?: object } | null>}
   */
  async captureFrame() {
    throw new Error('ScreenCaptureSource.captureFrame() must be implemented by subclass');
  }
}

/**
 * Capture source fed by local PNG/BMP/RGBA buffers or replay frame sequences
 * (for Windows/iOS/Android client ingestion or deterministic test/replay playback).
 */
export class BufferCaptureSource extends ScreenCaptureSource {
  /**
   * @param {{ id?: string, platform?: 'windows'|'ios'|'android'|'replay'|'local', maxQueue?: number }} [options]
   */
  constructor(options = {}) {
    super({ id: options.id ?? 'buffer-source', platform: options.platform ?? 'local' });
    this.maxQueue = options.maxQueue ?? 120;
    this.queue = [];
  }

  /**
   * Push a raw frame (PNG/BMP Buffer, base64 string, or RGBA object) into the queue.
   * @param {Buffer|Uint8Array|string|object} payload
   * @param {object} [metadata]
   */
  pushFrame(payload, metadata = {}) {
    if (this.queue.length >= this.maxQueue) {
      this.queue.shift();
    }
    this.queue.push({ payload, metadata });
  }

  /**
   * Load an ordered replay list of frames.
   * @param {Array<{ payload: any, metadata?: object }>} frames
   */
  loadReplaySequence(frames) {
    for (const item of frames) {
      this.pushFrame(item.payload ?? item, item.metadata ?? {});
    }
  }

  /**
   * @returns {Promise<{ payload: any, metadata: object } | null>}
   */
  async captureFrame() {
    if (this.queue.length === 0) return null;
    const item = this.queue.shift();
    return {
      payload: item.payload,
      metadata: {
        platform: this.platform,
        ...item.metadata,
      },
    };
  }

  get pendingCount() {
    return this.queue.length;
  }
}

/**
 * Optional Windows PowerShell / .NET screen-grab adapter for live Windows window capture.
 * Uses standard Win32 GetWindowRect + System.Drawing.Graphics.CopyFromScreen (observation-only).
 */
export class WindowsPowerShellCaptureSource extends ScreenCaptureSource {
  /**
   * @param {{
   *   id?: string,
   *   windowTitlePattern?: string,
   *   timeoutMs?: number,
   *   execFileFn?: Function
   * }} [options]
   */
  constructor(options = {}) {
    super({ id: options.id ?? 'windows-ps-capture', platform: 'windows' });
    this.windowTitlePattern = options.windowTitlePattern ?? '';
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.execFileFn = options.execFileFn ?? execFileAsync;
  }

  /**
   * Build the PowerShell script that locates the matching visible window and
   * writes a base64 PNG to stdout.
   * @param {string} titlePattern
   * @returns {string}
   */
  static buildCaptureScript(titlePattern = '') {
    const escaped = String(titlePattern).replace(/'/g, "''");
    return `
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms
Add-Type @"
using System;
using System.Runtime.InteropServices;
public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
public static class Win32Cap {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
}
"@
$pattern = '${escaped}'
$proc = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -ne '' -and ($pattern -eq '' -or $_.MainWindowTitle -like "*$pattern*") } | Select-Object -First 1
if (-not $proc) {
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $title = 'PrimaryScreen'
  $x = $bounds.X; $y = $bounds.Y; $w = $bounds.Width; $h = $bounds.Height
} else {
  if ([Win32Cap]::IsIconic($proc.MainWindowHandle)) { throw "Target window is minimized" }
  $rect = New-Object RECT
  [Win32Cap]::GetWindowRect($proc.MainWindowHandle, [ref]$rect) | Out-Null
  $x = $rect.Left; $y = $rect.Top
  $w = [Math]::Max(1, $rect.Right - $rect.Left)
  $h = [Math]::Max(1, $rect.Bottom - $rect.Top)
  $title = $proc.MainWindowTitle
}
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
$gfx.CopyFromScreen($x, $y, 0, 0, $bmp.Size)
$ms = New-Object System.IO.MemoryStream
$bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
$b64 = [Convert]::ToBase64String($ms.ToArray())
$gfx.Dispose(); $bmp.Dispose(); $ms.Dispose()
Write-Output "$title|$b64"
`.trim();
  }

  /**
   * Capture a live Windows frame via powershell.exe (only works on Windows with desktop session).
   * @param {{ windowTitlePattern?: string }} [options]
   * @returns {Promise<{ payload: Buffer, metadata: object } | null>}
   */
  async captureFrame(options = {}) {
    if (process.platform !== 'win32' && this.execFileFn === execFileAsync) {
      throw new Error('WindowsPowerShellCaptureSource requires win32 platform');
    }
    const pattern = options.windowTitlePattern ?? this.windowTitlePattern;
    const script = WindowsPowerShellCaptureSource.buildCaptureScript(pattern);
    const { stdout } = await this.execFileFn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { timeout: this.timeoutMs, maxBuffer: 32 * 1024 * 1024 }
    );
    const trimmed = String(stdout ?? '').trim();
    const sep = trimmed.indexOf('|');
    if (sep < 0) return null;
    const windowTitle = trimmed.slice(0, sep);
    const base64 = trimmed.slice(sep + 1);
    return {
      payload: Buffer.from(base64, 'base64'),
      metadata: {
        platform: 'windows',
        format: 'png',
        windowTitle,
        timestamp: new Date().toISOString(),
      },
    };
  }
}

/**
 * Manages capture sources, frame decoding, ROI cropping, timestamping, and deduplication.
 */
export class ScreenCaptureManager {
  /**
   * @param {{
   *   dedupeEnabled?: boolean,
   *   dedupeMaxGapMs?: number,
   *   defaultRoi?: { x: number, y: number, width: number, height: number } | null
   * }} [options]
   */
  constructor(options = {}) {
    this.dedupeEnabled = options.dedupeEnabled ?? true;
    this.dedupeMaxGapMs = options.dedupeMaxGapMs ?? 2000;
    this.defaultRoi = options.defaultRoi ?? null;
    this.sources = new Map();
    this.frameCounter = 0;
    this.lastSignature = null;
    this.lastDHash = null;
    this.lastTimestampMs = 0;
  }

  /**
   * @param {ScreenCaptureSource} source
   */
  registerSource(source) {
    this.sources.set(source.id, source);
    return source;
  }

  /**
   * @param {string} id
   * @returns {ScreenCaptureSource | undefined}
   */
  getSource(id) {
    return this.sources.get(id);
  }

  /**
   * Pull one frame from a registered source and ingest it.
   * @param {string} sourceId
   * @param {object} [overrideMetadata]
   */
  async captureFromSource(sourceId, overrideMetadata = {}) {
    const source = this.sources.get(sourceId);
    if (!source) {
      throw new Error(`Unknown capture source: ${sourceId}`);
    }
    const captured = await source.captureFrame(overrideMetadata);
    if (!captured) return null;
    return this.ingestFrame(captured.payload, {
      ...captured.metadata,
      ...overrideMetadata,
      sourceId,
    });
  }

  /**
   * Normalize, crop, timestamp, and deduplicate an incoming image frame.
   * @param {Buffer|Uint8Array|string|object} input
   * @param {{
   *   platform?: 'windows'|'ios'|'android'|'replay'|'local',
   *   format?: string,
   *   width?: number,
   *   height?: number,
   *   windowTitle?: string,
   *   timestamp?: string|number,
   *   sessionId?: string,
   *   roi?: { x: number, y: number, width: number, height: number },
   *   force?: boolean
   * }} [metadata]
   */
  ingestFrame(input, metadata = {}) {
    const isOcrOnly =
      metadata.format === 'ocr' ||
      (input && typeof input === 'object' && !Buffer.isBuffer(input) && !(input instanceof Uint8Array) &&
        input.format === 'ocr' && Array.isArray(input.ocrLines));

    let frame;
    let cropped = false;
    let cropBox = null;

    if (isOcrOnly) {
      const w = Number(input?.width ?? metadata.width) || 1170;
      const h = Number(input?.height ?? metadata.height) || 2532;
      frame = { width: w, height: h, channels: 4, data: null, format: 'ocr' };
    } else {
      frame = decodeImageFrame(input, {
        format: metadata.format,
        width: metadata.width,
        height: metadata.height,
      });

      const roi = metadata.roi ?? this.defaultRoi;
      if (roi) {
        const croppedResult = cropFrame(frame, roi);
        frame = {
          width: croppedResult.width,
          height: croppedResult.height,
          channels: 4,
          data: croppedResult.data,
          format: frame.format,
        };
        cropped = true;
        cropBox = croppedResult.bbox;
      }
    }

    const tsMs = metadata.timestamp
      ? (typeof metadata.timestamp === 'number' ? metadata.timestamp : Date.parse(metadata.timestamp))
      : Date.now();
    const safeTsMs = Number.isFinite(tsMs) ? tsMs : Date.now();
    const timestamp = new Date(safeTsMs).toISOString();

    const ocrLines = input?.ocrLines ?? metadata.ocrLines;
    const signature = isOcrOnly
      ? `ocr:${frame.width}x${frame.height}:${(ocrLines ?? []).map((l) => `${l?.text ?? ''}@${l?.x ?? 0},${l?.y ?? 0}`).join('|')}`
      : computePixelSignature(frame);
    const dHash = isOcrOnly ? '0000000000000000' : computeDHash(frame);

    const isDuplicate = Boolean(
      this.dedupeEnabled &&
      !metadata.force &&
      this.lastSignature === signature &&
      (safeTsMs - this.lastTimestampMs) <= this.dedupeMaxGapMs
    );

    this.frameCounter += 1;
    const frameId = `frame-${this.frameCounter}`;

    if (!isDuplicate) {
      this.lastSignature = signature;
      this.lastDHash = dHash;
      this.lastTimestampMs = safeTsMs;
    }

    return {
      frameId,
      frame,
      duplicate: isDuplicate,
      signature,
      dHash,
      timestamp,
      timestampMs: safeTsMs,
      platform: metadata.platform ?? 'local',
      windowTitle: metadata.windowTitle ?? '',
      sessionId: metadata.sessionId ?? null,
      cropped,
      cropBox,
    };
  }

  resetDeduplication() {
    this.lastSignature = null;
    this.lastDHash = null;
    this.lastTimestampMs = 0;
  }
}
