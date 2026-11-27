import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  PngCodec,
  BmpCodec,
  decodeImageFrame,
  ScreenCaptureManager,
  BufferCaptureSource,
  WindowsPowerShellCaptureSource,
  WindowsOcrBridge,
  scoreWindowTitle,
} from '../src/index.js';

function createBmp24(width, height, pixelsRgb) {
  const rowStride = Math.floor((24 * width + 31) / 32) * 4;
  const pixelBytes = rowStride * height;
  const buf = Buffer.alloc(54 + pixelBytes);
  buf.write('BM', 0, 2, 'ascii');
  buf.writeUInt32LE(54 + pixelBytes, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // bottom-up
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(0, 30);

  for (let y = 0; y < height; y++) {
    const bmpRow = height - 1 - y;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * 3;
      const d = 54 + bmpRow * rowStride + x * 3;
      buf[d] = pixelsRgb[s + 2];     // B
      buf[d + 1] = pixelsRgb[s + 1]; // G
      buf[d + 2] = pixelsRgb[s];     // R
    }
  }
  return buf;
}

describe('PngCodec, BmpCodec, and ScreenCaptureManager', () => {
  it('encodes and decodes RGBA PNG buffers losslessly', () => {
    const width = 16;
    const height = 12;
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4;
        data[i] = (x * 17) & 0xff;
        data[i + 1] = (y * 21) & 0xff;
        data[i + 2] = ((x + y) * 11) & 0xff;
        data[i + 3] = 255;
      }
    }

    const png = PngCodec.encode({ width, height, data });
    assert.equal(PngCodec.isPng(png), true);

    const decoded = PngCodec.decode(png);
    assert.equal(decoded.width, width);
    assert.equal(decoded.height, height);
    assert.equal(decoded.channels, 4);
    assert.deepEqual(decoded.data, data);

    // Base64 data URL decoding
    const fromB64 = decodeImageFrame(`data:image/png;base64,${png.toString('base64')}`);
    assert.deepEqual(fromB64.data, data);
  });

  it('rejects PNG buffers with corrupted CRC', () => {
    const png = PngCodec.encode({
      width: 4,
      height: 4,
      data: new Uint8Array(4 * 4 * 4).fill(128),
    });
    const corrupted = Buffer.from(png);
    corrupted[corrupted.length - 15] ^= 0xff;
    assert.throws(() => PngCodec.decode(corrupted), /CRC mismatch|Incomplete|Inflated/i);
  });

  it('decodes 24-bit bottom-up BMP buffers accurately', () => {
    const rgb = new Uint8Array([
      255, 0, 0,    0, 255, 0,    0, 0, 255,
      10, 20, 30,   40, 50, 60,   70, 80, 90,
    ]);
    const bmp = createBmp24(3, 2, rgb);
    assert.equal(BmpCodec.isBmp(bmp), true);
    const decoded = decodeImageFrame(bmp);
    assert.equal(decoded.width, 3);
    assert.equal(decoded.height, 2);
    assert.equal(decoded.data[0], 255);
    assert.equal(decoded.data[1], 0);
    assert.equal(decoded.data[2], 0);
    assert.equal(decoded.data[4], 0);
    assert.equal(decoded.data[5], 255);
    assert.equal(decoded.data[(1 * 3 + 2) * 4], 70);
  });

  it('supports BufferCaptureSource replay, ROI cropping, and frame deduplication', async () => {
    const manager = new ScreenCaptureManager({ dedupeEnabled: true, dedupeMaxGapMs: 5000 });
    const source = new BufferCaptureSource({ id: 'replay-1', platform: 'ios' });
    manager.registerSource(source);

    const dataA = new Uint8Array(20 * 20 * 4).fill(200);
    const pngA = PngCodec.encode({ width: 20, height: 20, data: dataA });
    const dataB = new Uint8Array(20 * 20 * 4).fill(40);
    const pngB = PngCodec.encode({ width: 20, height: 20, data: dataB });

    source.loadReplaySequence([
      { payload: pngA, metadata: { timestamp: 1000 } },
      { payload: pngA, metadata: { timestamp: 1500 } }, // duplicate
      { payload: pngB, metadata: { timestamp: 2000, roi: { x: 2, y: 2, width: 10, height: 10 } } },
    ]);

    const f1 = await manager.captureFromSource('replay-1');
    const f2 = await manager.captureFromSource('replay-1');
    const f3 = await manager.captureFromSource('replay-1');
    const f4 = await manager.captureFromSource('replay-1');

    assert.equal(f1.duplicate, false);
    assert.equal(f1.platform, 'ios');
    assert.equal(f2.duplicate, true);
    assert.equal(f3.duplicate, false);
    assert.equal(f3.cropped, true);
    assert.equal(f3.frame.width, 10);
    assert.equal(f3.frame.height, 10);
    assert.equal(f4, null);
  });

  it('integrates WindowsPowerShellCaptureSource via mocked PowerShell execution', async () => {
    const sample = PngCodec.encode({
      width: 8,
      height: 8,
      data: new Uint8Array(8 * 8 * 4).fill(99),
    });

    const psSource = new WindowsPowerShellCaptureSource({
      windowTitlePattern: 'Classic Fortune',
      execFileFn: async (exe, args) => {
        assert.equal(exe, 'powershell.exe');
        assert.ok(args.some((a) => a.includes('Classic Fortune')));
        return { stdout: `Classic Fortune 5x3 - Chrome|${sample.toString('base64')}\n` };
      },
    });

    const captured = await psSource.captureFrame();
    assert.equal(captured.metadata.windowTitle, 'Classic Fortune 5x3 - Chrome');
    assert.equal(captured.metadata.platform, 'windows');
    const decoded = decodeImageFrame(captured.payload);
    assert.equal(decoded.width, 8);
    assert.equal(decoded.height, 8);
  });

  it('ranks candidate browser/game windows and parses WindowsOcrBridge capture output', async () => {
    assert.equal(scoreWindowTitle('Slot Intel - Dashboard'), -1);
    assert.ok(scoreWindowTitle('Đường Mạt Chược 2 - SHBET - Google Chrome') > scoreWindowTitle('Notepad'));

    const samplePng = PngCodec.encode({
      width: 16,
      height: 16,
      data: new Uint8Array(16 * 16 * 4).fill(110),
    });

    const bridge = new WindowsOcrBridge({
      platform: 'win32',
      execFileFn: async (exe, args) => {
        const b64Script = args[args.indexOf('-EncodedCommand') + 1];
        const script = Buffer.from(b64Script, 'base64').toString('utf16le');
        if (script.includes('WinEnum')) {
          return {
            stdout: JSON.stringify([
              { hwnd: '101', title: 'Slot Intel - Trợ Lý AI', x: 0, y: 0, width: 800, height: 600 },
              { hwnd: '202', title: 'Notepad', x: 0, y: 0, width: 700, height: 500 },
              { hwnd: '303', title: 'SHBET - Đường Mạt Chược 2 - Google Chrome', x: 10, y: 10, width: 1280, height: 720 },
            ]),
          };
        }
        return {
          stdout: JSON.stringify({
            ok: true,
            hwnd: '303',
            windowTitle: 'SHBET - Đường Mạt Chược 2 - Google Chrome',
            width: 16,
            height: 16,
            frameBase64: samplePng.toString('base64'),
            ocrLines: [
              { text: 'Số dư: 14.13', x: 4, y: 12, width: 80, height: 14 },
              { text: 'Cược: 1.000đ', x: 90, y: 12, width: 80, height: 14 },
            ],
          }),
        };
      },
    });

    const windows = await bridge.listCandidateWindows();
    assert.equal(windows.length, 2); // Excluded Slot Intel
    assert.equal(windows[0].hwnd, '303');

    const cap = await bridge.captureWindowWithOcr();
    assert.equal(cap.hwnd, '303');
    assert.equal(cap.ocrLines.length, 2);
    assert.ok(Buffer.isBuffer(cap.frameBuffer));
    assert.equal(PngCodec.isPng(cap.frameBuffer), true);
  });
});
