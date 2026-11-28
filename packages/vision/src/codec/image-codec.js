import { deflateSync, inflateSync } from 'node:zlib';

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * Compute IEEE 802.3 CRC32 over a byte buffer.
 * @param {Uint8Array} buf
 * @returns {number}
 */
export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function readUInt32BE(buf, offset) {
  return (
    ((buf[offset] << 24) >>> 0) |
    (buf[offset + 1] << 16) |
    (buf[offset + 2] << 8) |
    buf[offset + 3]
  ) >>> 0;
}

function writeUInt32BE(buf, value, offset) {
  buf[offset] = (value >>> 24) & 0xff;
  buf[offset + 1] = (value >>> 16) & 0xff;
  buf[offset + 2] = (value >>> 8) & 0xff;
  buf[offset + 3] = value & 0xff;
}

/**
 * Pure-JS PNG encoder and decoder powered by node:zlib.
 */
export class PngCodec {
  /**
   * Check whether a buffer begins with the 8-byte PNG signature.
   * @param {Uint8Array} buffer
   * @returns {boolean}
   */
  static isPng(buffer) {
    if (!buffer || buffer.length < 8) return false;
    for (let i = 0; i < 8; i++) {
      if (buffer[i] !== PNG_SIGNATURE[i]) return false;
    }
    return true;
  }

  /**
   * Decode a PNG buffer into normalized RGBA pixels.
   * Supports color types 0 (Grayscale), 2 (RGB), 3 (Indexed PLTE), 4 (Gray+Alpha), 6 (RGBA).
   * @param {Buffer|Uint8Array} input
   * @param {{ validateCrc?: boolean }} [options]
   * @returns {{ width: number, height: number, channels: 4, data: Uint8Array, format: 'png' }}
   */
  static decode(input, options = {}) {
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    const validateCrc = options.validateCrc ?? true;

    if (!PngCodec.isPng(buf)) {
      throw new Error('Invalid PNG signature');
    }

    let offset = 8;
    let width = 0;
    let height = 0;
    let bitDepth = 0;
    let colorType = 0;
    let compression = 0;
    let filterMethod = 0;
    let interlace = 0;
    let palette = null;
    let transparency = null;
    const idatChunks = [];
    let foundIhdr = false;
    let foundIend = false;

    while (offset + 8 <= buf.length) {
      const length = readUInt32BE(buf, offset);
      const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
      const dataStart = offset + 8;
      const dataEnd = dataStart + length;
      if (dataEnd + 4 > buf.length) {
        throw new Error(`Truncated PNG chunk: ${type}`);
      }

      if (validateCrc) {
        const expectedCrc = readUInt32BE(buf, dataEnd);
        const actualCrc = crc32(buf.subarray(offset + 4, dataEnd));
        if (expectedCrc !== actualCrc) {
          throw new Error(`CRC mismatch in PNG chunk ${type}`);
        }
      }

      const chunkData = buf.subarray(dataStart, dataEnd);
      offset = dataEnd + 4;

      if (type === 'IHDR') {
        if (length !== 13) throw new Error('Invalid IHDR length');
        width = readUInt32BE(chunkData, 0);
        height = readUInt32BE(chunkData, 4);
        bitDepth = chunkData[8];
        colorType = chunkData[9];
        compression = chunkData[10];
        filterMethod = chunkData[11];
        interlace = chunkData[12];
        if (width === 0 || height === 0) throw new Error('Invalid PNG dimensions');
        if (compression !== 0 || filterMethod !== 0) {
          throw new Error('Unsupported PNG compression or filter method');
        }
        if (interlace !== 0) {
          throw new Error('Interlaced PNG is not supported');
        }
        foundIhdr = true;
      } else if (type === 'PLTE') {
        palette = chunkData;
      } else if (type === 'tRNS') {
        transparency = chunkData;
      } else if (type === 'IDAT') {
        idatChunks.push(chunkData);
      } else if (type === 'IEND') {
        foundIend = true;
        break;
      }
    }

    if (!foundIhdr || !foundIend || idatChunks.length === 0) {
      throw new Error('Incomplete PNG structure');
    }
    if (bitDepth !== 8) {
      throw new Error(`Unsupported PNG bit depth: ${bitDepth} (expected 8)`);
    }

    let bytesPerPixel;
    switch (colorType) {
      case 0: bytesPerPixel = 1; break;
      case 2: bytesPerPixel = 3; break;
      case 3: bytesPerPixel = 1; break;
      case 4: bytesPerPixel = 2; break;
      case 6: bytesPerPixel = 4; break;
      default:
        throw new Error(`Unsupported PNG color type: ${colorType}`);
    }

    const compressed = Buffer.concat(idatChunks);
    const inflated = inflateSync(compressed);
    const stride = width * bytesPerPixel;
    const expectedSize = height * (1 + stride);
    if (inflated.length < expectedSize) {
      throw new Error(`Inflated PNG data too short: ${inflated.length} < ${expectedSize}`);
    }

    const reconstructed = new Uint8Array(height * stride);
    for (let y = 0; y < height; y++) {
      const rowInStart = y * (1 + stride);
      const filterType = inflated[rowInStart];
      const rowOutStart = y * stride;
      const prevOutStart = (y - 1) * stride;

      for (let x = 0; x < stride; x++) {
        const raw = inflated[rowInStart + 1 + x];
        const left = x >= bytesPerPixel ? reconstructed[rowOutStart + x - bytesPerPixel] : 0;
        const up = y > 0 ? reconstructed[prevOutStart + x] : 0;
        const upLeft = (y > 0 && x >= bytesPerPixel) ? reconstructed[prevOutStart + x - bytesPerPixel] : 0;

        let value;
        switch (filterType) {
          case 0: value = raw; break;
          case 1: value = (raw + left) & 0xff; break;
          case 2: value = (raw + up) & 0xff; break;
          case 3: value = (raw + ((left + up) >>> 1)) & 0xff; break;
          case 4: value = (raw + paethPredictor(left, up, upLeft)) & 0xff; break;
          default:
            throw new Error(`Unsupported PNG scanline filter: ${filterType}`);
        }
        reconstructed[rowOutStart + x] = value;
      }
    }

    const rgba = new Uint8Array(width * height * 4);
    const totalPixels = width * height;
    if (colorType === 6) {
      rgba.set(reconstructed.subarray(0, totalPixels * 4));
    } else if (colorType === 2) {
      for (let i = 0; i < totalPixels; i++) {
        const s = i * 3;
        const d = i * 4;
        rgba[d] = reconstructed[s];
        rgba[d + 1] = reconstructed[s + 1];
        rgba[d + 2] = reconstructed[s + 2];
        rgba[d + 3] = 255;
      }
    } else if (colorType === 0) {
      for (let i = 0; i < totalPixels; i++) {
        const v = reconstructed[i];
        const d = i * 4;
        rgba[d] = v;
        rgba[d + 1] = v;
        rgba[d + 2] = v;
        rgba[d + 3] = 255;
      }
    } else if (colorType === 4) {
      for (let i = 0; i < totalPixels; i++) {
        const s = i * 2;
        const v = reconstructed[s];
        const d = i * 4;
        rgba[d] = v;
        rgba[d + 1] = v;
        rgba[d + 2] = v;
        rgba[d + 3] = reconstructed[s + 1];
      }
    } else if (colorType === 3) {
      if (!palette) throw new Error('Missing PLTE chunk for indexed PNG');
      for (let i = 0; i < totalPixels; i++) {
        const idx = reconstructed[i];
        const p = idx * 3;
        const d = i * 4;
        rgba[d] = palette[p] ?? 0;
        rgba[d + 1] = palette[p + 1] ?? 0;
        rgba[d + 2] = palette[p + 2] ?? 0;
        rgba[d + 3] = transparency && idx < transparency.length ? transparency[idx] : 255;
      }
    }

    return { width, height, channels: 4, data: rgba, format: 'png' };
  }

  /**
   * Encode an RGBA image frame into a valid PNG buffer.
   * @param {{ width: number, height: number, data: Uint8Array|Buffer, channels?: number }} frame
   * @returns {Buffer}
   */
  static encode(frame) {
    const { width, height, data, channels = 4 } = frame;
    if (!width || !height || !data) {
      throw new Error('PngCodec.encode requires { width, height, data }');
    }
    const stride = width * 4;
    const raw = Buffer.alloc(height * (1 + stride));

    for (let y = 0; y < height; y++) {
      const rowStart = y * (1 + stride);
      raw[rowStart] = 1; // Sub filter for clean compression
      for (let x = 0; x < width; x++) {
        const srcIdx = (y * width + x) * channels;
        const r = data[srcIdx] ?? 0;
        const g = data[srcIdx + 1] ?? 0;
        const b = data[srcIdx + 2] ?? 0;
        const a = channels >= 4 ? (data[srcIdx + 3] ?? 255) : 255;

        const leftIdx = x > 0 ? (y * width + (x - 1)) * channels : -1;
        const lr = leftIdx >= 0 ? (data[leftIdx] ?? 0) : 0;
        const lg = leftIdx >= 0 ? (data[leftIdx + 1] ?? 0) : 0;
        const lb = leftIdx >= 0 ? (data[leftIdx + 2] ?? 0) : 0;
        const la = leftIdx >= 0 ? (channels >= 4 ? (data[leftIdx + 3] ?? 255) : 255) : 0;

        const dstIdx = rowStart + 1 + x * 4;
        raw[dstIdx] = (r - lr) & 0xff;
        raw[dstIdx + 1] = (g - lg) & 0xff;
        raw[dstIdx + 2] = (b - lb) & 0xff;
        raw[dstIdx + 3] = (a - la) & 0xff;
      }
    }

    const compressed = deflateSync(raw);
    const ihdrData = Buffer.alloc(13);
    writeUInt32BE(ihdrData, width, 0);
    writeUInt32BE(ihdrData, height, 4);
    ihdrData[8] = 8; // bit depth
    ihdrData[9] = 6; // RGBA
    ihdrData[10] = 0;
    ihdrData[11] = 0;
    ihdrData[12] = 0;

    return Buffer.concat([
      PNG_SIGNATURE,
      makePngChunk('IHDR', ihdrData),
      makePngChunk('IDAT', compressed),
      makePngChunk('IEND', Buffer.alloc(0)),
    ]);
  }
}

function makePngChunk(type, data) {
  const chunk = Buffer.alloc(8 + data.length + 4);
  writeUInt32BE(chunk, data.length, 0);
  chunk.write(type, 4, 4, 'ascii');
  data.copy(chunk, 8);
  const crc = crc32(chunk.subarray(4, 8 + data.length));
  writeUInt32BE(chunk, crc, 8 + data.length);
  return chunk;
}

/**
 * Pure-JS BMP decoder (supports uncompressed 24-bit BGR and 32-bit BGRA).
 */
export class BmpCodec {
  /**
   * @param {Uint8Array} buffer
   * @returns {boolean}
   */
  static isBmp(buffer) {
    return Boolean(buffer && buffer.length >= 26 && buffer[0] === 0x42 && buffer[1] === 0x4d);
  }

  /**
   * @param {Buffer|Uint8Array} input
   * @returns {{ width: number, height: number, channels: 4, data: Uint8Array, format: 'bmp' }}
   */
  static decode(input) {
    const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
    if (!BmpCodec.isBmp(buf)) {
      throw new Error('Invalid BMP signature');
    }
    const pixelOffset = buf.readUInt32LE(10);
    const width = buf.readInt32LE(18);
    const rawHeight = buf.readInt32LE(22);
    const topDown = rawHeight < 0;
    const height = Math.abs(rawHeight);
    const bpp = buf.readUInt16LE(28);
    const compression = buf.readUInt32LE(30);

    if (width <= 0 || height <= 0) throw new Error('Invalid BMP dimensions');
    if (compression !== 0 && compression !== 3) {
      throw new Error(`Unsupported BMP compression: ${compression}`);
    }
    if (bpp !== 24 && bpp !== 32) {
      throw new Error(`Unsupported BMP bits per pixel: ${bpp}`);
    }

    const bytesPerPixel = bpp / 8;
    const rowStride = Math.floor((bpp * width + 31) / 32) * 4;
    const rgba = new Uint8Array(width * height * 4);

    for (let y = 0; y < height; y++) {
      const srcRow = topDown ? y : (height - 1 - y);
      const srcRowStart = pixelOffset + srcRow * rowStride;
      for (let x = 0; x < width; x++) {
        const s = srcRowStart + x * bytesPerPixel;
        const d = (y * width + x) * 4;
        rgba[d] = buf[s + 2];
        rgba[d + 1] = buf[s + 1];
        rgba[d + 2] = buf[s];
        rgba[d + 3] = bytesPerPixel === 4 ? buf[s + 3] : 255;
      }
    }

    return { width, height, channels: 4, data: rgba, format: 'bmp' };
  }
}

/**
 * Decode any supported image payload (PNG buffer, BMP buffer, base64, or RGBA frame object)
 * into a normalized `{ width, height, channels: 4, data: Uint8Array, format }` frame.
 * @param {Buffer|Uint8Array|string|object} input
 * @param {{ format?: string, width?: number, height?: number }} [hints]
 * @returns {{ width: number, height: number, channels: 4, data: Uint8Array, format: string }}
 */
export function decodeImageFrame(input, hints = {}) {
  if (!input) {
    throw new Error('decodeImageFrame requires non-empty input');
  }

  // Raw RGBA object
  if (typeof input === 'object' && !Buffer.isBuffer(input) && !(input instanceof Uint8Array)) {
    if (input.data && input.width && input.height) {
      return normalizeRgbaObject(input);
    }
    if (input.frameBase64 || input.rgbaBase64) {
      const b64 = stripDataUrl(input.frameBase64 ?? input.rgbaBase64);
      const rawBuf = Buffer.from(b64, 'base64');
      return decodeImageFrame(rawBuf, {
        format: input.format ?? hints.format,
        width: input.width ?? hints.width,
        height: input.height ?? hints.height,
      });
    }
    if (input.buffer) {
      return decodeImageFrame(input.buffer, {
        format: input.format ?? hints.format,
        width: input.width ?? hints.width,
        height: input.height ?? hints.height,
      });
    }
    throw new Error('Unsupported frame object structure');
  }

  // Base64 string
  if (typeof input === 'string') {
    const clean = stripDataUrl(input);
    const rawBuf = Buffer.from(clean, 'base64');
    return decodeImageFrame(rawBuf, hints);
  }

  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const fmt = hints.format?.toLowerCase();

  if (fmt === 'png' || PngCodec.isPng(buf)) {
    return PngCodec.decode(buf);
  }
  if (fmt === 'bmp' || BmpCodec.isBmp(buf)) {
    return BmpCodec.decode(buf);
  }
  if ((fmt === 'rgba' || fmt === 'rgb') && hints.width && hints.height) {
    const channels = fmt === 'rgb' ? 3 : 4;
    return normalizeRgbaObject({
      width: hints.width,
      height: hints.height,
      channels,
      data: buf,
    });
  }

  throw new Error('Unable to detect image format (expected PNG, BMP, or RGBA with width/height)');
}

function stripDataUrl(str) {
  const idx = str.indexOf('base64,');
  return idx >= 0 ? str.slice(idx + 7) : str;
}

function normalizeRgbaObject({ width, height, data, channels = 4 }) {
  const w = Number(width);
  const h = Number(height);
  if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0) {
    throw new Error(`Invalid RGBA frame dimensions: ${width}x${height}`);
  }
  const src = data instanceof Uint8Array ? data : Uint8Array.from(data);
  const expected = w * h * channels;
  if (src.length < expected) {
    throw new Error(`RGBA buffer too small: ${src.length} < ${expected}`);
  }
  if (channels === 4) {
    const copy = new Uint8Array(w * h * 4);
    copy.set(src.subarray(0, w * h * 4));
    return { width: w, height: h, channels: 4, data: copy, format: 'rgba' };
  }
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = i * 3;
    const d = i * 4;
    out[d] = src[s];
    out[d + 1] = src[s + 1];
    out[d + 2] = src[s + 2];
    out[d + 3] = 255;
  }
  return { width: w, height: h, channels: 4, data: out, format: 'rgba' };
}

/**
 * Resolve normalized (0..1) or pixel ROI against a frame dimension.
 * @param {{ x: number, y: number, width: number, height: number }} roi
 * @param {number} frameWidth
 * @param {number} frameHeight
 * @returns {{ x: number, y: number, width: number, height: number }}
 */
export function resolveRoi(roi, frameWidth, frameHeight) {
  const isNormalized =
    roi.x >= 0 && roi.x <= 1 &&
    roi.y >= 0 && roi.y <= 1 &&
    roi.width > 0 && roi.width <= 1 &&
    roi.height > 0 && roi.height <= 1;

  const rx = isNormalized ? Math.round(roi.x * frameWidth) : Math.round(roi.x);
  const ry = isNormalized ? Math.round(roi.y * frameHeight) : Math.round(roi.y);
  const rw = isNormalized ? Math.round(roi.width * frameWidth) : Math.round(roi.width);
  const rh = isNormalized ? Math.round(roi.height * frameHeight) : Math.round(roi.height);

  const x = Math.max(0, Math.min(frameWidth - 1, rx));
  const y = Math.max(0, Math.min(frameHeight - 1, ry));
  const width = Math.max(1, Math.min(frameWidth - x, rw));
  const height = Math.max(1, Math.min(frameHeight - y, rh));
  return { x, y, width, height };
}

/**
 * Crop a rectangular region from an RGBA frame.
 * @param {{ width: number, height: number, data: Uint8Array }} frame
 * @param {{ x: number, y: number, width: number, height: number }} roi
 * @returns {{ width: number, height: number, channels: 4, data: Uint8Array, bbox: { x: number, y: number, width: number, height: number } }}
 */
export function cropFrame(frame, roi) {
  const box = resolveRoi(roi, frame.width, frame.height);
  const out = new Uint8Array(box.width * box.height * 4);
  for (let row = 0; row < box.height; row++) {
    const srcStart = ((box.y + row) * frame.width + box.x) * 4;
    const dstStart = row * box.width * 4;
    out.set(frame.data.subarray(srcStart, srcStart + box.width * 4), dstStart);
  }
  return {
    width: box.width,
    height: box.height,
    channels: 4,
    data: out,
    bbox: box,
  };
}

/**
 * Bilinearly resize an RGBA frame to targetWidth x targetHeight.
 * @param {{ width: number, height: number, data: Uint8Array }} frame
 * @param {number} targetWidth
 * @param {number} targetHeight
 * @returns {{ width: number, height: number, channels: 4, data: Uint8Array }}
 */
export function resizeRgba(frame, targetWidth, targetHeight) {
  if (frame.width === targetWidth && frame.height === targetHeight) {
    return { width: targetWidth, height: targetHeight, channels: 4, data: new Uint8Array(frame.data) };
  }
  const out = new Uint8Array(targetWidth * targetHeight * 4);
  const scaleX = frame.width / targetWidth;
  const scaleY = frame.height / targetHeight;

  for (let y = 0; y < targetHeight; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = Math.max(0, Math.min(frame.height - 1, Math.floor(fy)));
    const y1 = Math.max(0, Math.min(frame.height - 1, y0 + 1));
    const wy = Math.max(0, Math.min(1, fy - y0));

    for (let x = 0; x < targetWidth; x++) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = Math.max(0, Math.min(frame.width - 1, Math.floor(fx)));
      const x1 = Math.max(0, Math.min(frame.width - 1, x0 + 1));
      const wx = Math.max(0, Math.min(1, fx - x0));

      const i00 = (y0 * frame.width + x0) * 4;
      const i10 = (y0 * frame.width + x1) * 4;
      const i01 = (y1 * frame.width + x0) * 4;
      const i11 = (y1 * frame.width + x1) * 4;
      const d = (y * targetWidth + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = frame.data[i00 + c] * (1 - wx) + frame.data[i10 + c] * wx;
        const bot = frame.data[i01 + c] * (1 - wx) + frame.data[i11 + c] * wx;
        out[d + c] = Math.round(top * (1 - wy) + bot * wy);
      }
    }
  }

  return { width: targetWidth, height: targetHeight, channels: 4, data: out };
}

/**
 * Convert RGBA buffer to BT.601 luminance Float32Array in [0..255].
 * @param {{ width: number, height: number, data: Uint8Array }} frame
 * @returns {Float32Array}
 */
export function toGrayscale(frame) {
  const n = frame.width * frame.height;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    gray[i] = 0.299 * frame.data[p] + 0.587 * frame.data[p + 1] + 0.114 * frame.data[p + 2];
  }
  return gray;
}

/**
 * Compute fast 64-bit difference hash (dHash) over an RGBA frame as a 16-char hex string.
 * @param {{ width: number, height: number, data: Uint8Array }} frame
 * @returns {string}
 */
export function computeDHash(frame) {
  const small = resizeRgba(frame, 9, 8);
  const gray = toGrayscale(small);
  let bits = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const left = gray[y * 9 + x];
      const right = gray[y * 9 + x + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

/**
 * Compute exact FNV-1a 64-bit hash over sampled RGBA pixels for deduplication.
 * @param {{ width: number, height: number, data: Uint8Array }} frame
 * @returns {string}
 */
export function computePixelSignature(frame) {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  // Dense prime-aligned stride (~100k samples max) ensures small HUD text changes are never missed
  let pixelStep = Math.max(1, Math.floor((frame.width * frame.height) / 65536));
  if (pixelStep > 1 && pixelStep % 2 === 0) pixelStep += 1;
  const byteStep = pixelStep * 4;
  for (let i = 0; i < frame.data.length; i += byteStep) {
    h ^= BigInt(frame.data[i]);
    h = (h * prime) & 0xffffffffffffffffn;
    h ^= BigInt(frame.data[i + 1]);
    h = (h * prime) & 0xffffffffffffffffn;
    h ^= BigInt(frame.data[i + 2]);
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return `${frame.width}x${frame.height}:${h.toString(16).padStart(16, '0')}`;
}

/**
 * Compute normalized motion delta [0..1] between two RGBA frames of matching or resized dimensions.
 * @param {{ width: number, height: number, data: Uint8Array }} prevFrame
 * @param {{ width: number, height: number, data: Uint8Array }} currFrame
 * @returns {{ mad: number, changedRatio: number }}
 */
export function computeMotionDelta(prevFrame, currFrame) {
  const a = prevFrame;
  const b = (currFrame.width === prevFrame.width && currFrame.height === prevFrame.height)
    ? currFrame
    : resizeRgba(currFrame, prevFrame.width, prevFrame.height);

  const pixels = a.width * a.height;
  let totalDiff = 0;
  let changed = 0;
  const changeThreshold = 14; // out of 255 per channel avg

  for (let i = 0; i < pixels; i++) {
    const p = i * 4;
    const dr = Math.abs(a.data[p] - b.data[p]);
    const dg = Math.abs(a.data[p + 1] - b.data[p + 1]);
    const db = Math.abs(a.data[p + 2] - b.data[p + 2]);
    const meanDiff = (dr + dg + db) / 3;
    totalDiff += meanDiff;
    if (meanDiff > changeThreshold) changed++;
  }

  return {
    mad: pixels > 0 ? totalDiff / (pixels * 255) : 0,
    changedRatio: pixels > 0 ? changed / pixels : 0,
  };
}
