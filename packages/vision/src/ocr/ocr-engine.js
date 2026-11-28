import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { cropFrame, resizeRgba, toGrayscale } from '../codec/image-codec.js';

const execFileAsync = promisify(execFile);

/**
 * 5x7 crisp bitmap glyphs for pixel-level OCR matching and synthetic rendering.
 */
export const BITMAP_FONT_5X7 = {
  '0': [
    '01110',
    '10001',
    '10011',
    '10101',
    '11001',
    '10001',
    '01110',
  ],
  '1': [
    '00100',
    '01100',
    '00100',
    '00100',
    '00100',
    '00100',
    '01110',
  ],
  '2': [
    '01110',
    '10001',
    '00001',
    '00110',
    '01000',
    '10000',
    '11111',
  ],
  '3': [
    '11110',
    '00001',
    '00001',
    '01110',
    '00001',
    '00001',
    '11110',
  ],
  '4': [
    '00010',
    '00110',
    '01010',
    '10010',
    '11111',
    '00010',
    '00010',
  ],
  '5': [
    '11111',
    '10000',
    '11110',
    '00001',
    '00001',
    '10001',
    '01110',
  ],
  '6': [
    '00110',
    '01000',
    '10000',
    '11110',
    '10001',
    '10001',
    '01110',
  ],
  '7': [
    '11111',
    '00001',
    '00010',
    '00100',
    '01000',
    '01000',
    '01000',
  ],
  '8': [
    '01110',
    '10001',
    '10001',
    '01110',
    '10001',
    '10001',
    '01110',
  ],
  '9': [
    '01110',
    '10001',
    '10001',
    '01111',
    '00001',
    '00010',
    '01100',
  ],
  '.': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '01100',
    '01100',
  ],
  ',': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00110',
    '00110',
    '01100',
  ],
  '$': [
    '00100',
    '01111',
    '10100',
    '01110',
    '00101',
    '11110',
    '00100',
  ],
  '/': [
    '00001',
    '00010',
    '00010',
    '00100',
    '01000',
    '01000',
    '10000',
  ],
  ':': [
    '00000',
    '01100',
    '01100',
    '00000',
    '01100',
    '01100',
    '00000',
  ],
  '-': [
    '00000',
    '00000',
    '00000',
    '11111',
    '00000',
    '00000',
    '00000',
  ],
  'x': [
    '00000',
    '00000',
    '10001',
    '01010',
    '00100',
    '01010',
    '10001',
  ],
  'k': [
    '10000',
    '10000',
    '10010',
    '10100',
    '11000',
    '10100',
    '10010',
  ],
  'm': [
    '00000',
    '00000',
    '11010',
    '10101',
    '10101',
    '10001',
    '10001',
  ],
};

/**
 * Helper to draw bitmap text onto an RGBA buffer (useful for UI overlays and test rendering).
 * @param {{ width: number, height: number, data: Uint8Array }} frame
 * @param {string} text
 * @param {number} startX
 * @param {number} startY
 * @param {{ scale?: number, color?: [number, number, number], spacing?: number }} [options]
 */
export function drawBitmapText(frame, text, startX, startY, options = {}) {
  const scale = options.scale ?? 2;
  const color = options.color ?? [255, 255, 255];
  const spacing = options.spacing ?? scale;
  let cursorX = Math.round(startX);
  const baseY = Math.round(startY);

  for (const ch of String(text)) {
    if (ch === ' ') {
      cursorX += 4 * scale + spacing;
      continue;
    }
    const glyph = BITMAP_FONT_5X7[ch] ?? BITMAP_FONT_5X7[ch.toLowerCase()];
    if (!glyph) {
      cursorX += 3 * scale + spacing;
      continue;
    }
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = cursorX + gx * scale + sx;
            const py = baseY + gy * scale + sy;
            if (px >= 0 && px < frame.width && py >= 0 && py < frame.height) {
              const idx = (py * frame.width + px) * 4;
              frame.data[idx] = color[0];
              frame.data[idx + 1] = color[1];
              frame.data[idx + 2] = color[2];
              frame.data[idx + 3] = 255;
            }
          }
        }
      }
    }
    cursorX += 5 * scale + spacing;
  }
}

function computeOtsuThreshold(gray) {
  const hist = new Uint32Array(256);
  let minVal = 255;
  let maxVal = 0;
  for (let i = 0; i < gray.length; i++) {
    const v = Math.max(0, Math.min(255, Math.round(gray[i])));
    hist[v]++;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }

  const total = gray.length;
  let sumAll = 0;
  for (let t = 0; t < 256; t++) sumAll += t * hist[t];

  let sumBg = 0;
  let weightBg = 0;
  let maxBetweenVar = -1;
  let bestSumT = 0;
  let bestCountT = 0;

  for (let t = 0; t < 256; t++) {
    weightBg += hist[t];
    if (weightBg === 0) continue;
    const weightFg = total - weightBg;
    if (weightFg === 0) break;

    sumBg += t * hist[t];
    const meanBg = sumBg / weightBg;
    const meanFg = (sumAll - sumBg) / weightFg;
    const betweenVar = weightBg * weightFg * (meanBg - meanFg) * (meanBg - meanFg);
    if (betweenVar > maxBetweenVar + 1e-6) {
      maxBetweenVar = betweenVar;
      bestSumT = t;
      bestCountT = 1;
    } else if (Math.abs(betweenVar - maxBetweenVar) <= 1e-6) {
      bestSumT += t;
      bestCountT += 1;
    }
  }

  const threshold = bestCountT > 0 ? bestSumT / bestCountT : (minVal + maxVal) / 2;
  return { threshold, minVal, maxVal, contrast: maxVal - minVal };
}

function detectBrightForeground(gray, w, h, threshold) {
  let borderSum = 0;
  let borderCount = 0;
  for (let x = 0; x < w; x++) {
    borderSum += gray[x] + gray[(h - 1) * w + x];
    borderCount += 2;
  }
  for (let y = 1; y < h - 1; y++) {
    borderSum += gray[y * w] + gray[y * w + (w - 1)];
    borderCount += 2;
  }
  const borderMean = borderCount > 0 ? borderSum / borderCount : 0;
  return borderMean <= threshold;
}

/**
 * Segment binarized image into character column bounding boxes.
 */
function segmentColumns(mask, w, h) {
  const colCounts = new Uint16Array(w);
  for (let x = 0; x < w; x++) {
    let c = 0;
    for (let y = 0; y < h; y++) {
      if (mask[y * w + x]) c++;
    }
    colCounts[x] = c;
  }

  const segments = [];
  let inSeg = false;
  let startX = 0;

  for (let x = 0; x < w; x++) {
    if (colCounts[x] > 0 && !inSeg) {
      inSeg = true;
      startX = x;
    } else if (colCounts[x] === 0 && inSeg) {
      inSeg = false;
      segments.push({ x0: startX, x1: x - 1 });
    }
  }
  if (inSeg) {
    segments.push({ x0: startX, x1: w - 1 });
  }

  const boxes = [];
  let globalMinY = h;
  let globalMaxY = -1;

  for (const seg of segments) {
    let minY = h;
    let maxY = -1;
    let area = 0;
    for (let y = 0; y < h; y++) {
      for (let x = seg.x0; x <= seg.x1; x++) {
        if (mask[y * w + x]) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          area++;
        }
      }
    }
    const bw = seg.x1 - seg.x0 + 1;
    const bh = maxY - minY + 1;
    if (area >= 3 && bw >= 1 && bh >= 1) {
      if (minY < globalMinY) globalMinY = minY;
      if (maxY > globalMaxY) globalMaxY = maxY;
      boxes.push({ x: seg.x0, y: minY, width: bw, height: bh, area });
    }
  }

  const lineHeight = Math.max(1, globalMaxY - globalMinY + 1);
  return { boxes, globalMinY, globalMaxY, lineHeight };
}

function buildNormalizedGlyphMask(glyphRows, targetW = 10, targetH = 14) {
  // Trim empty top/bottom/left/right rows from glyph so it matches tight bbox crops,
  // while recording its vertical profile (e.g. '.' sits low, '-' sits mid).
  const gh = glyphRows.length;
  const gw = glyphRows[0].length;
  let minY = gh;
  let maxY = -1;
  let minX = gw;
  let maxX = -1;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (glyphRows[y][x] === '1') {
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
    }
  }
  const cw = Math.max(1, maxX - minX + 1);
  const ch = Math.max(1, maxY - minY + 1);
  const mask = new Float32Array(targetW * targetH);

  for (let ty = 0; ty < targetH; ty++) {
    const sy = minY + Math.min(ch - 1, Math.floor((ty / targetH) * ch));
    for (let tx = 0; tx < targetW; tx++) {
      const sx = minX + Math.min(cw - 1, Math.floor((tx / targetW) * cw));
      mask[ty * targetW + tx] = glyphRows[sy][sx] === '1' ? 1 : 0;
    }
  }

  return {
    mask,
    aspect: cw / ch,
    heightRatio: ch / gh,
    yCenterRatio: ((minY + maxY) / 2) / (gh - 1),
  };
}

function resampleMask(srcMask, srcW, srcH, box, targetW = 10, targetH = 14) {
  const out = new Float32Array(targetW * targetH);
  for (let ty = 0; ty < targetH; ty++) {
    const sy = box.y + Math.min(box.height - 1, Math.floor((ty / targetH) * box.height));
    for (let tx = 0; tx < targetW; tx++) {
      const sx = box.x + Math.min(box.width - 1, Math.floor((tx / targetW) * box.width));
      out[ty * targetW + tx] = srcMask[sy * srcW + sx] ? 1 : 0;
    }
  }
  return out;
}

function maskSimilarity(a, b) {
  let inter = 0;
  let union = 0;
  let match = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i] > 0.5 ? 1 : 0;
    const vb = b[i] > 0.5 ? 1 : 0;
    if (va && vb) inter++;
    if (va || vb) union++;
    if (va === vb) match++;
  }
  const iou = union > 0 ? inter / union : 0;
  const pixelAcc = match / a.length;
  return 0.65 * iou + 0.35 * pixelAcc;
}

/**
 * Strip Vietnamese diacritics and lowercase for robust label matching.
 */
function normalizeLabelText(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase();
}

/**
 * Parse numeric value from recognized OCR string (supports Vietnamese `1.000đ`, `10,000.00`, `14.13`, `8/15`, `10k`).
 */
export function parseOcrValue(rawText, fieldType = 'numeric') {
  const clean = String(rawText ?? '').trim();
  if (!clean) return null;

  if (fieldType === 'freeSpinCounter') {
    const slashMatch = clean.match(/(\d+)\s*\/\s*(\d+)/);
    if (slashMatch) {
      const current = Number(slashMatch[1]);
      return Number.isFinite(current) ? current : null;
    }
  }

  // Extract first number-like token if mixed with label words
  const tokenMatch = clean.match(/[-+]?[$€£₫]?\s*\d[\d.,]*\s*[kKmM]?(?:\s*[đ₫]|(?:\s*(?:vnd|usd)))?/i);
  let s = tokenMatch ? tokenMatch[0] : clean;

  const hasVndCurrency = /[đ₫]|vnd/i.test(s);
  s = s.replace(/[$€£₫đ\s]|vnd|usd/gi, '');

  let mult = 1;
  if (/k$/i.test(s)) {
    mult = 1000;
    s = s.slice(0, -1);
  } else if (/m$/i.test(s)) {
    mult = 1_000_000;
    s = s.slice(0, -1);
  }

  if (!/\d/.test(s)) return null;

  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      // European/VN: 10.000,50
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // US/UK: 10,000.50
      s = s.replace(/,/g, '');
    }
  } else if (/^\d{1,3}(?:\.\d{3})+$/.test(s)) {
    // Dot thousands separator e.g. 1.000, 10.000, 1.000.000 (or 1.000đ)
    s = s.replace(/\./g, '');
  } else if (hasVndCurrency && /^\d+\.\d{3}$/.test(s)) {
    s = s.replace(/\./g, '');
  } else if (/^\d{1,3}(?:,\d{3})+$/.test(s)) {
    // Comma thousands separator e.g. 1,000, 10,000
    s = s.replace(/,/g, '');
  } else if (s.includes(',') && !s.includes('.')) {
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 2) {
      s = `${parts[0]}.${parts[1]}`;
    } else {
      s = s.replace(/,/g, '');
    }
  }

  const num = Number.parseFloat(s);
  if (!Number.isFinite(num)) return null;
  return Number((num * mult).toFixed(4));
}

/**
 * Pixel-level OCR engine for numeric/currency slot HUD fields with optional Windows OCR fallback.
 */
export class OcrEngine {
  /**
   * @param {{
   *   minContrast?: number,
   *   minCharConfidence?: number,
   *   enableWindowsFallback?: boolean,
   *   fallbackThreshold?: number,
   *   windowsOcrFn?: Function
   * }} [options]
   */
  constructor(options = {}) {
    this.minContrast = options.minContrast ?? 32;
    this.minCharConfidence = options.minCharConfidence ?? 0.52;
    this.enableWindowsFallback = options.enableWindowsFallback ?? false;
    this.fallbackThreshold = options.fallbackThreshold ?? 0.60;
    this.windowsOcrFn = options.windowsOcrFn ?? null;

    this.templates = new Map();
    for (const [ch, rows] of Object.entries(BITMAP_FONT_5X7)) {
      this.templates.set(ch, buildNormalizedGlyphMask(rows));
    }
  }

  /**
   * Recognize text and numeric value inside a single ROI.
   * @param {{ width: number, height: number, data: Uint8Array }} frame
   * @param {{ x: number, y: number, width: number, height: number }} roi
   * @param {{ fieldType?: string, allowedChars?: string[] }} [options]
   */
  async recognizeField(frame, roi, options = {}) {
    const fieldType = options.fieldType ?? 'numeric';
    const crop = cropFrame(frame, roi);

    // Upscale small ROIs so 5x7 glyphs become at least ~28px tall for crisp matching
    const scale = crop.height < 28 ? Math.ceil(28 / Math.max(1, crop.height)) : 1;
    const workFrame = scale > 1
      ? resizeRgba(crop, crop.width * scale, crop.height * scale)
      : crop;

    const gray = toGrayscale(workFrame);
    const { threshold, contrast } = computeOtsuThreshold(gray);

    if (contrast < this.minContrast) {
      return {
        fieldType,
        rawText: '',
        value: null,
        confidence: 0,
        charConfidences: [],
        bbox: crop.bbox,
        method: 'pixel-ocr',
        reason: 'Insufficient foreground/background contrast',
      };
    }

    const brightFg = detectBrightForeground(gray, workFrame.width, workFrame.height, threshold);
    const mask = new Uint8Array(workFrame.width * workFrame.height);
    for (let i = 0; i < gray.length; i++) {
      mask[i] = brightFg ? (gray[i] > threshold ? 1 : 0) : (gray[i] < threshold ? 1 : 0);
    }

    const { boxes, globalMinY, lineHeight } = segmentColumns(mask, workFrame.width, workFrame.height);
    if (boxes.length === 0) {
      return {
        fieldType,
        rawText: '',
        value: null,
        confidence: 0,
        charConfidences: [],
        bbox: crop.bbox,
        method: 'pixel-ocr',
        reason: 'No character components segmented',
      };
    }

    const allowed = options.allowedChars ?? this.#defaultAllowedChars(fieldType);
    let rawText = '';
    const charConfidences = [];

    for (let idx = 0; idx < boxes.length; idx++) {
      const box = boxes[idx];
      const boxMask = resampleMask(mask, workFrame.width, workFrame.height, box);
      const boxAspect = box.width / Math.max(1, box.height);
      const boxHeightRatio = box.height / lineHeight;
      const boxYCenterRatio = ((box.y - globalMinY) + box.height / 2) / lineHeight;

      let bestChar = '';
      let bestScore = 0;

      for (const ch of allowed) {
        const tpl = this.templates.get(ch);
        if (!tpl) continue;

        let sim = maskSimilarity(boxMask, tpl.mask);

        // Enforce geometric proportion checks so '.' / ',' / '-' never masquerade as full-height digits
        const aspectDiff = Math.abs(boxAspect - tpl.aspect);
        if (aspectDiff > 0.65) {
          sim *= Math.max(0.35, 1 - (aspectDiff - 0.65) * 0.5);
        }

        const isShortPunct = ch === '.' || ch === ',' || ch === '-';
        if (isShortPunct && boxHeightRatio > 0.55) {
          sim *= 0.3;
        }
        if (!isShortPunct && boxHeightRatio < 0.45 && lineHeight >= 8) {
          sim *= 0.35;
        }
        if (ch === '.' || ch === ',') {
          // Period/comma sit near the bottom of the line
          if (boxYCenterRatio < 0.6) sim *= 0.4;
        }
        if (ch === '-' && boxYCenterRatio > 0.72) {
          sim *= 0.5;
        }

        if (sim > bestScore) {
          bestScore = sim;
          bestChar = ch;
        }
      }

      if (bestScore >= this.minCharConfidence) {
        rawText += bestChar;
        charConfidences.push(Number(bestScore.toFixed(4)));
      } else {
        charConfidences.push(Number(bestScore.toFixed(4)));
      }
    }

    let meanConf = charConfidences.length > 0
      ? charConfidences.reduce((a, b) => a + b, 0) / charConfidences.length
      : 0;
    let value = parseOcrValue(rawText, fieldType);
    let method = 'pixel-ocr';

    // Optional Windows OCR CLI fallback when pixel OCR confidence is low
    if (this.enableWindowsFallback && (meanConf < this.fallbackThreshold || value === null)) {
      const fb = await this.#runWindowsOcrFallback(crop, fieldType);
      if (fb && fb.confidence > meanConf && fb.value !== null) {
        rawText = fb.rawText;
        value = fb.value;
        meanConf = fb.confidence;
        method = 'windows-ocr-fallback';
      }
    }

    return {
      fieldType,
      rawText,
      value,
      confidence: Number(meanConf.toFixed(4)),
      charConfidences,
      bbox: crop.bbox,
      method,
    };
  }

  /**
   * Extract all configured numeric/currency fields for a slot UI frame.
   * @param {{ width: number, height: number, data: Uint8Array }} frame
   * @param {Record<string, { x: number, y: number, width: number, height: number }>} rois
   */
  async extractAllFields(frame, rois) {
    const fieldNames = ['betAmount', 'winAmount', 'balance', 'freeSpinCounter', 'buyFeatureCost'];
    const fields = {};
    const confidences = [];

    for (const name of fieldNames) {
      if (!rois?.[name]) continue;
      const res = await this.recognizeField(frame, rois[name], { fieldType: name });
      fields[name] = res;
      if (['betAmount', 'winAmount', 'balance'].includes(name)) {
        confidences.push(res.confidence);
      }
    }

    const meanOcrConfidence = confidences.length > 0
      ? Number((confidences.reduce((a, b) => a + b, 0) / confidences.length).toFixed(4))
      : 0;

    return {
      fields,
      values: {
        betAmount: fields.betAmount?.value ?? null,
        winAmount: fields.winAmount?.value ?? 0,
        balance: fields.balance?.value ?? null,
        freeSpinCounter: fields.freeSpinCounter?.value ?? 0,
        buyFeatureCost: fields.buyFeatureCost?.value ?? 0,
        scatterCount: null,
      },
      meanOcrConfidence,
    };
  }

  /**
   * Extract structured slot HUD fields from OCR text lines (e.g. Windows.Media.Ocr output).
   * Supports Vietnamese & English labels (`Số dư`/`Balance`, `Cược`/`Bet`, `Thắng`/`Win`,
   * `Mua`/`Buy`, `Free Spin`, `Scatter`) with inline or adjacent spatial value pairing.
   * @param {Array<{ text: string, x?: number, y?: number, width?: number, height?: number }>} ocrLines
   * @param {number} [imageWidth]
   * @param {number} [imageHeight]
   */
  extractFieldsFromOcrLines(ocrLines = [], imageWidth = 1280, imageHeight = 720) {
    const lines = (Array.isArray(ocrLines) ? ocrLines : [])
      .map((l, idx) => ({
        idx,
        text: String(l?.text ?? '').trim(),
        norm: normalizeLabelText(l?.text ?? ''),
        x: Number(l?.x ?? 0),
        y: Number(l?.y ?? idx * 24),
        width: Number(l?.width ?? 100),
        height: Math.max(10, Number(l?.height ?? 20)),
      }))
      .filter((l) => l.text.length > 0);

    const fieldSpecs = [
      {
        name: 'balance',
        pattern: /\b(so\s*du|tien\s*con|balance|cash|credit|wallet|du|von)\b/i,
      },
      {
        name: 'betAmount',
        pattern: /\b(tong\s*cuoc|muc\s*cuoc|tien\s*cuoc|cuoc|total\s*bet|bet|stake|wager)\b/i,
      },
      {
        name: 'winAmount',
        pattern: /\b(tong\s*thang|tien\s*thang|thang|total\s*win|win|payout)\b/i,
      },
      {
        name: 'buyFeatureCost',
        pattern: /\b(mua\s*hu|mua\s*tinh\s*nang|mua\s*bonus|mua|buy\s*feature|buy\s*bonus|buy)\b/i,
      },
      {
        name: 'jackpotAmount',
        pattern: /\b(no\s*hu|jackpot|grand)\b/i,
      },
      {
        name: 'freeSpinCounter',
        pattern: /\b(free\s*spin|freespin|quay\s*mien\s*phi|mien\s*phi)\b/i,
      },
      {
        name: 'scatterCount',
        pattern: /\b(scatter)\b/i,
      },
    ];

    const usedValueLineIndices = new Set();
    const fields = {};

    const extractNumericAfterLabel = (line, pattern, fieldType) => {
      const m = line.norm.match(pattern);
      if (!m) return null;
      const afterRaw = line.text.slice(m.index + m[0].length);
      const val = parseOcrValue(afterRaw, fieldType);
      if (val !== null) return { value: val, rawText: afterRaw.trim() };
      // Fallback: check anywhere on the line if label appeared after value (e.g. "1000đ Cược")
      const fullVal = parseOcrValue(line.text, fieldType);
      if (fullVal !== null) return { value: fullVal, rawText: line.text };
      return null;
    };

    const findAdjacentNumericLine = (labelLine, fieldType) => {
      let best = null;
      let bestDist = Infinity;
      const labelCx = labelLine.x + labelLine.width / 2;
      const maxVertical = Math.max(labelLine.height * 3.5, imageHeight * 0.12);
      const maxHorizontal = Math.max(labelLine.width * 2.5, imageWidth * 0.25);

      for (const cand of lines) {
        if (cand.idx === labelLine.idx || usedValueLineIndices.has(cand.idx)) continue;
        // Skip lines that look like a different field's label without numbers
        const val = parseOcrValue(cand.text, fieldType);
        if (val === null) continue;

        const candCx = cand.x + cand.width / 2;
        const dy = cand.y - labelLine.y;
        const dx = cand.x - (labelLine.x + labelLine.width);

        // Candidate directly below label
        const isBelow = dy >= -4 && dy <= maxVertical && Math.abs(candCx - labelCx) <= maxHorizontal;
        // Candidate to the right on same row
        const isRight = dx >= -10 && dx <= maxHorizontal && Math.abs(dy) <= labelLine.height * 1.1;

        if (!isBelow && !isRight) continue;
        const dist = isRight
          ? Math.abs(dx) + Math.abs(dy) * 2
          : Math.abs(dy) + Math.abs(candCx - labelCx) * 0.6;
        if (dist < bestDist) {
          bestDist = dist;
          best = { line: cand, value: val };
        }
      }
      return best;
    };

    for (const spec of fieldSpecs) {
      for (const line of lines) {
        if (!spec.pattern.test(line.norm)) continue;
        const inline = extractNumericAfterLabel(line, spec.pattern, spec.name);
        if (inline) {
          usedValueLineIndices.add(line.idx);
          fields[spec.name] = {
            fieldType: spec.name,
            rawText: inline.rawText,
            value: inline.value,
            confidence: 0.9,
            bbox: { x: line.x, y: line.y, width: line.width, height: line.height },
            method: 'ocr-lines-inline',
          };
          break;
        }
        const adj = findAdjacentNumericLine(line, spec.name);
        if (adj) {
          usedValueLineIndices.add(adj.line.idx);
          fields[spec.name] = {
            fieldType: spec.name,
            rawText: adj.line.text,
            value: adj.value,
            confidence: 0.84,
            bbox: { x: adj.line.x, y: adj.line.y, width: adj.line.width, height: adj.line.height },
            method: 'ocr-lines-spatial',
          };
          break;
        }
      }
    }

    const coreConfs = ['betAmount', 'winAmount', 'balance']
      .map((k) => fields[k]?.confidence)
      .filter((c) => typeof c === 'number');
    const meanOcrConfidence = coreConfs.length > 0
      ? Number((coreConfs.reduce((a, b) => a + b, 0) / coreConfs.length).toFixed(4))
      : 0;

    return {
      fields,
      values: {
        betAmount: fields.betAmount?.value ?? null,
        winAmount: fields.winAmount?.value ?? 0,
        balance: fields.balance?.value ?? null,
        freeSpinCounter: fields.freeSpinCounter?.value ?? 0,
        buyFeatureCost: fields.buyFeatureCost?.value ?? 0,
        jackpotAmount: fields.jackpotAmount?.value ?? null,
        scatterCount: fields.scatterCount?.value ?? null,
      },
      meanOcrConfidence,
    };
  }

  /**
   * Pixel-level extraction of Baccarat scoreboard & HUD ROIs (`bankerCount`, `playerCount`,
   * `tieCount`, `totalHands`, `balance`, `betAmount`, `winAmount`).
   * @param {{ width: number, height: number, data: Uint8Array }} frame
   * @param {Record<string, { x: number, y: number, width: number, height: number }>} rois
   */
  async extractBaccaratFields(frame, rois) {
    const fieldNames = ['bankerCount', 'playerCount', 'tieCount', 'totalHands', 'betAmount', 'winAmount', 'balance'];
    const fields = {};
    const confidences = [];

    for (const name of fieldNames) {
      if (!rois?.[name]) continue;
      const res = await this.recognizeField(frame, rois[name], { fieldType: name });
      fields[name] = res;
      if (['bankerCount', 'playerCount', 'tieCount', 'totalHands', 'balance', 'betAmount'].includes(name) && res.value !== null) {
        confidences.push(res.confidence);
      }
    }

    const bankerCount = fields.bankerCount?.value ?? null;
    const playerCount = fields.playerCount?.value ?? null;
    const tieCount = fields.tieCount?.value ?? null;
    const inferredTotal = (bankerCount !== null && playerCount !== null && tieCount !== null)
      ? bankerCount + playerCount + tieCount
      : null;
    const totalHands = fields.totalHands?.value ?? inferredTotal;

    const meanOcrConfidence = confidences.length > 0
      ? Number((confidences.reduce((a, b) => a + b, 0) / confidences.length).toFixed(4))
      : 0;

    return {
      fields,
      values: {
        tableName: null,
        shoeId: null,
        handNumber: null,
        bankerCount,
        playerCount,
        tieCount,
        totalHands,
        betAmount: fields.betAmount?.value ?? null,
        winAmount: fields.winAmount?.value ?? 0,
        balance: fields.balance?.value ?? null,
        betSide: null,
        tieBetWarning: false,
        explicitOutcome: null,
        cardsObserved: [],
      },
      meanOcrConfidence,
    };
  }

  /**
   * Extract Baccarat scoreboard & HUD fields from OCR text lines (Windows.Media.Ocr / iOS Vision).
   * Supports `tableName` (`Baccarat C07`), `shoeHandLabel` (`27401 / 44`), `B 21 / P 17 / T 5 / Total 43`,
   * `balance` (`400.1K`, `100,000`, `14.13`), `betAmount` (`10`, `1k`, `2.000đ`), `winAmount`, and `tieBetWarning`.
   * @param {Array<{ text: string, x?: number, y?: number, width?: number, height?: number }>} ocrLines
   * @param {number} [imageWidth]
   * @param {number} [imageHeight]
   */
  extractBaccaratFieldsFromOcrLines(ocrLines = [], imageWidth = 1280, imageHeight = 720) {
    const base = this.extractFieldsFromOcrLines(ocrLines, imageWidth, imageHeight);
    const lines = (Array.isArray(ocrLines) ? ocrLines : [])
      .map((l, idx) => ({
        idx,
        text: String(l?.text ?? '').trim(),
        norm: normalizeLabelText(l?.text ?? ''),
        x: Number(l?.x ?? 0),
        y: Number(l?.y ?? idx * 24),
        width: Number(l?.width ?? 100),
        height: Math.max(10, Number(l?.height ?? 20)),
      }))
      .filter((l) => l.text.length > 0);

    let tableName = null;
    let shoeId = null;
    let handNumber = null;
    let shoeHandLabel = null;
    let bankerCount = null;
    let playerCount = null;
    let tieCount = null;
    let totalHands = null;
    let explicitOutcome = null;
    let betSide = null;
    let tieBetWarning = false;
    const cardsObserved = [];

    const baccConfs = [];

    const parseAdjacentInt = (labelLine) => {
      let best = null;
      let bestDist = Infinity;
      const labelCx = labelLine.x + labelLine.width / 2;
      const maxVert = Math.max(labelLine.height * 3.0, imageHeight * 0.10);
      const maxHoriz = Math.max(labelLine.width * 2.5, imageWidth * 0.15);

      for (const cand of lines) {
        if (cand.idx === labelLine.idx) continue;
        if (!/^\d{1,4}$/.test(cand.text)) continue;
        const val = Number.parseInt(cand.text, 10);
        const dy = cand.y - labelLine.y;
        const dx = cand.x - (labelLine.x + labelLine.width);
        const candCx = cand.x + cand.width / 2;
        const isBelow = dy >= -4 && dy <= maxVert && Math.abs(candCx - labelCx) <= maxHoriz;
        const isRight = dx >= -6 && dx <= maxHoriz && Math.abs(dy) <= labelLine.height * 1.1;
        if (!isBelow && !isRight) continue;
        const dist = isRight ? Math.abs(dx) : Math.abs(dy) + Math.abs(candCx - labelCx) * 0.5;
        if (dist < bestDist) {
          bestDist = dist;
          best = val;
        }
      }
      return best;
    };

    for (const line of lines) {
      if (!tableName) {
        const tMatch = line.text.match(/\b((?:speed\s+|sexy\s+|lightning\s+|no\s+commission\s+)?baccarat(?:\s+(?!-|google|chrome|edge|safari|firefox)[a-z0-9]{1,12}){0,2})\b/i);
        if (tMatch) {
          tableName = tMatch[1].trim();
        }
      }

      if (!shoeHandLabel) {
        const shMatch = line.text.match(/\b(\d{3,8})\s*\/\s*(\d{1,3})\b/);
        if (shMatch) {
          shoeHandLabel = `${shMatch[1]} / ${shMatch[2]}`;
          shoeId = shMatch[1];
          handNumber = Number.parseInt(shMatch[2], 10);
        }
      }

      // Scoreboard counts (can appear on one combined line like "B 21 P 17 T 5 Total 43" or separate lines)
      const bMatch = line.norm.match(/\b(?:banker|nha\s*cai|cai|b)\b\s*[:#-]?\s*(\d{1,3})\b/i);
      if (bMatch && bankerCount === null) {
        bankerCount = Number.parseInt(bMatch[1], 10);
        baccConfs.push(0.92);
      } else if (bankerCount === null && /^(?:b|banker|nha\s*cai)$/i.test(line.norm)) {
        const adj = parseAdjacentInt(line);
        if (adj !== null) {
          bankerCount = adj;
          baccConfs.push(0.86);
        }
      }

      const pMatch = line.norm.match(/\b(?:player|nha\s*con|con|p)\b\s*[:#-]?\s*(\d{1,3})\b/i);
      if (pMatch && playerCount === null) {
        playerCount = Number.parseInt(pMatch[1], 10);
        baccConfs.push(0.92);
      } else if (playerCount === null && /^(?:p|player|nha\s*con)$/i.test(line.norm)) {
        const adj = parseAdjacentInt(line);
        if (adj !== null) {
          playerCount = adj;
          baccConfs.push(0.86);
        }
      }

      const tMatchCnt = line.norm.match(/\b(?:tie|hoa|t)\b\s*[:#-]?\s*(\d{1,3})\b/i);
      if (tMatchCnt && tieCount === null) {
        tieCount = Number.parseInt(tMatchCnt[1], 10);
        baccConfs.push(0.92);
      } else if (tieCount === null && /^(?:t|tie|hoa)$/i.test(line.norm)) {
        const adj = parseAdjacentInt(line);
        if (adj !== null) {
          tieCount = adj;
          baccConfs.push(0.86);
        }
      }

      const totMatch = line.norm.match(/\b(?:total|tong)\b\s*[:#-]?\s*(\d{1,3})\b/i);
      if (totMatch && totalHands === null) {
        totalHands = Number.parseInt(totMatch[1], 10);
        baccConfs.push(0.92);
      } else if (totalHands === null && /^(?:total|tong)$/i.test(line.norm)) {
        const adj = parseAdjacentInt(line);
        if (adj !== null) {
          totalHands = adj;
          baccConfs.push(0.86);
        }
      }

      if (!explicitOutcome) {
        if (/\b(banker\s*win|nha\s*cai\s*thang|cai\s*thang)\b/i.test(line.norm)) explicitOutcome = 'B';
        else if (/\b(player\s*win|nha\s*con\s*thang|con\s*thang)\b/i.test(line.norm)) explicitOutcome = 'P';
        else if (/\b(tie\s*win|hoa\s*thang)\b/i.test(line.norm)) explicitOutcome = 'T';
      }

      if (/\b(dat\s*hoa|tie\s*bet|bet\s*tie)\b/i.test(line.norm)) {
        tieBetWarning = true;
        betSide = 'T';
      } else if (!betSide) {
        if (/\b(dat\s*(?:nha\s*)?cai|bet\s*banker)\b/i.test(line.norm)) betSide = 'B';
        else if (/\b(dat\s*(?:nha\s*)?con|bet\s*player)\b/i.test(line.norm)) betSide = 'P';
      }

      const cardsMatch = line.norm.match(/\b(?:cards?|bai)\s*[:\-]\s*([aAjJqQkK0-9,\s|]+)$/i);
      if (cardsMatch) {
        const tokens = cardsMatch[1].split(/[\s,|]+/).filter(Boolean);
        for (const tok of tokens) {
          const upper = tok.toUpperCase();
          if (upper === 'A') cardsObserved.push(1);
          else if (upper === 'J') cardsObserved.push(11);
          else if (upper === 'Q') cardsObserved.push(12);
          else if (upper === 'K') cardsObserved.push(13);
          else if (/^\d{1,2}$/.test(upper)) {
            const n = Number.parseInt(upper, 10);
            if (n >= 1 && n <= 13) cardsObserved.push(n);
          }
        }
      }
    }

    if (totalHands === null && bankerCount !== null && playerCount !== null && tieCount !== null) {
      totalHands = bankerCount + playerCount + tieCount;
    }

    const hudConfs = ['balance', 'betAmount', 'winAmount']
      .map((k) => base.fields[k]?.confidence)
      .filter((c) => typeof c === 'number');
    const allConfs = [...hudConfs, ...baccConfs];
    const meanOcrConfidence = allConfs.length > 0
      ? Number((allConfs.reduce((a, b) => a + b, 0) / allConfs.length).toFixed(4))
      : 0;

    return {
      fields: {
        ...base.fields,
        bankerCount: bankerCount !== null ? { value: bankerCount, confidence: 0.9 } : undefined,
        playerCount: playerCount !== null ? { value: playerCount, confidence: 0.9 } : undefined,
        tieCount: tieCount !== null ? { value: tieCount, confidence: 0.9 } : undefined,
        totalHands: totalHands !== null ? { value: totalHands, confidence: 0.9 } : undefined,
      },
      values: {
        tableName,
        shoeHandLabel,
        shoeId,
        handNumber,
        bankerCount,
        playerCount,
        tieCount,
        totalHands,
        betAmount: base.values.betAmount,
        winAmount: base.values.winAmount,
        balance: base.values.balance,
        betSide,
        tieBetWarning,
        explicitOutcome,
        cardsObserved,
      },
      meanOcrConfidence,
    };
  }

  #defaultAllowedChars(fieldType) {
    if (fieldType === 'freeSpinCounter') {
      return ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '/', ':', '-'];
    }
    if (['bankerCount', 'playerCount', 'tieCount', 'totalHands'].includes(fieldType)) {
      return ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
    }
    return ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', ',', '$', 'k', 'm'];
  }

  async #runWindowsOcrFallback(crop, fieldType) {
    if (this.windowsOcrFn) {
      const res = await this.windowsOcrFn(crop, fieldType);
      if (!res) return null;
      const rawText = String(res.rawText ?? res.text ?? '').trim();
      return {
        rawText,
        value: res.value ?? parseOcrValue(rawText, fieldType),
        confidence: res.confidence ?? 0.75,
      };
    }

    if (process.platform !== 'win32') return null;

    // Optional PowerShell Windows.Media.Ocr adapter interface (no external binary dependencies)
    try {
      const { stdout } = await execFileAsync('powershell.exe', [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Write-Output ""',
      ], { timeout: 1500 });
      const rawText = String(stdout ?? '').trim();
      if (!rawText) return null;
      return {
        rawText,
        value: parseOcrValue(rawText, fieldType),
        confidence: 0.7,
      };
    } catch {
      return null;
    }
  }
}
