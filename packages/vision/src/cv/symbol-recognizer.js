import { cropFrame, resizeRgba, resolveRoi, toGrayscale } from '../codec/image-codec.js';

export const SYMBOL_LABELS = [
  'Scatter',
  'Wild',
  'Bonus',
  'FreeSpin',
  'S1',
  'S2',
  'S3',
  'S4',
  'S5',
  'S6',
  'S7',
  'S8',
];

const TEMPLATE_SIZE = 24;

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function getSymbolCategory(label) {
  if (label === 'Scatter' || label === 'Wild' || label === 'Bonus' || label === 'FreeSpin') {
    return 'special';
  }
  if (label === 'UNKNOWN') return 'unknown';
  return 'paying';
}

/**
 * Draw a filled pixel onto an RGBA canvas safely.
 */
function setPx(data, w, h, x, y, r, g, b, a = 255) {
  const ix = Math.round(x);
  const iy = Math.round(y);
  if (ix < 0 || ix >= w || iy < 0 || iy >= h) return;
  const idx = (iy * w + ix) * 4;
  data[idx] = r;
  data[idx + 1] = g;
  data[idx + 2] = b;
  data[idx + 3] = a;
}

function fillRect(data, w, h, x0, y0, rw, rh, rgb) {
  const [r, g, b] = rgb;
  for (let y = Math.floor(y0); y < Math.ceil(y0 + rh); y++) {
    for (let x = Math.floor(x0); x < Math.ceil(x0 + rw); x++) {
      setPx(data, w, h, x, y, r, g, b);
    }
  }
}

function fillCircle(data, w, h, cx, cy, radius, rgb) {
  const [r, g, b] = rgb;
  const r2 = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        setPx(data, w, h, x, y, r, g, b);
      }
    }
  }
}

function drawLine(data, w, h, x0, y0, x1, y1, thickness, rgb) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1) * 2;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = x0 + (x1 - x0) * t;
    const y = y0 + (y1 - y0) * t;
    fillCircle(data, w, h, x, y, thickness * 0.5, rgb);
  }
}

/**
 * Procedurally render crisp canonical symbol icon into an RGBA frame.
 * Used both for default CV templates and deterministic synthetic test rendering.
 * @param {string} label
 * @param {number} [width]
 * @param {number} [height]
 * @returns {{ width: number, height: number, channels: 4, data: Uint8Array }}
 */
export function renderCanonicalSymbol(label, width = 48, height = 48) {
  const w = TEMPLATE_SIZE;
  const h = TEMPLATE_SIZE;
  const data = new Uint8Array(w * h * 4);

  const specs = {
    Scatter: { bg: [46, 16, 78], fg: [255, 215, 40], accent: [255, 110, 220] },
    Wild: { bg: [14, 48, 84], fg: [45, 235, 255], accent: [255, 220, 90] },
    Bonus: { bg: [76, 18, 22], fg: [255, 175, 35], accent: [255, 245, 175] },
    FreeSpin: { bg: [16, 68, 44], fg: [90, 255, 140], accent: [240, 255, 120] },
    S1: { bg: [68, 26, 26], fg: [245, 75, 75], accent: [255, 190, 190] },
    S2: { bg: [24, 38, 80], fg: [90, 155, 255], accent: [200, 230, 255] },
    S3: { bg: [22, 62, 36], fg: [70, 215, 115], accent: [200, 255, 215] },
    S4: { bg: [64, 52, 16], fg: [245, 200, 50], accent: [255, 245, 170] },
    S5: { bg: [54, 24, 68], fg: [215, 105, 245], accent: [248, 205, 255] },
    S6: { bg: [18, 58, 66], fg: [60, 225, 225], accent: [200, 255, 255] },
    S7: { bg: [68, 36, 16], fg: [255, 135, 45], accent: [255, 220, 170] },
    S8: { bg: [42, 46, 56], fg: [220, 226, 238], accent: [145, 165, 215] },
  };

  const spec = specs[label] ?? specs.S8;
  fillRect(data, w, h, 0, 0, w, h, spec.bg);
  // Subtle inner frame border
  drawLine(data, w, h, 1, 1, w - 2, 1, 1, spec.accent);
  drawLine(data, w, h, 1, h - 2, w - 2, h - 2, 1, spec.accent);

  if (label === 'Scatter') {
    // 8-ray radiant star
    drawLine(data, w, h, 12, 3, 12, 20, 2, spec.fg);
    drawLine(data, w, h, 3, 12, 20, 12, 2, spec.fg);
    drawLine(data, w, h, 5, 5, 18, 18, 1.8, spec.fg);
    drawLine(data, w, h, 18, 5, 5, 18, 1.8, spec.fg);
    fillCircle(data, w, h, 12, 12, 4.2, spec.accent);
  } else if (label === 'Wild') {
    // Bold 'W' + diamond top
    drawLine(data, w, h, 4, 6, 7, 18, 2.2, spec.fg);
    drawLine(data, w, h, 7, 18, 12, 10, 2.2, spec.fg);
    drawLine(data, w, h, 12, 10, 16, 18, 2.2, spec.fg);
    drawLine(data, w, h, 16, 18, 19, 6, 2.2, spec.fg);
    fillCircle(data, w, h, 12, 5, 2.2, spec.accent);
  } else if (label === 'Bonus') {
    // Crown / chest shape
    fillRect(data, w, h, 5, 12, 14, 7, spec.fg);
    drawLine(data, w, h, 5, 12, 6, 5, 2, spec.accent);
    drawLine(data, w, h, 12, 12, 12, 4, 2, spec.accent);
    drawLine(data, w, h, 18, 12, 17, 5, 2, spec.accent);
    fillRect(data, w, h, 10, 14, 4, 3, spec.bg);
  } else if (label === 'FreeSpin') {
    // Lightning bolt
    drawLine(data, w, h, 14, 4, 7, 12, 2.4, spec.fg);
    drawLine(data, w, h, 7, 12, 16, 12, 2.4, spec.fg);
    drawLine(data, w, h, 16, 12, 9, 20, 2.4, spec.accent);
  } else if (label === 'S1') {
    // Hollow ring
    fillCircle(data, w, h, 12, 12, 7.5, spec.fg);
    fillCircle(data, w, h, 12, 12, 4.0, spec.bg);
  } else if (label === 'S2') {
    // Upward triangle
    drawLine(data, w, h, 12, 4, 5, 19, 2.2, spec.fg);
    drawLine(data, w, h, 5, 19, 19, 19, 2.2, spec.fg);
    drawLine(data, w, h, 19, 19, 12, 4, 2.2, spec.fg);
    fillCircle(data, w, h, 12, 14, 2.2, spec.accent);
  } else if (label === 'S3') {
    // Plus / Cross
    fillRect(data, w, h, 10, 4, 4, 16, spec.fg);
    fillRect(data, w, h, 4, 10, 16, 4, spec.fg);
  } else if (label === 'S4') {
    // Diamond
    drawLine(data, w, h, 12, 4, 19, 12, 2.2, spec.fg);
    drawLine(data, w, h, 19, 12, 12, 20, 2.2, spec.fg);
    drawLine(data, w, h, 12, 20, 4, 12, 2.2, spec.fg);
    drawLine(data, w, h, 4, 12, 12, 4, 2.2, spec.fg);
    fillCircle(data, w, h, 12, 12, 2.5, spec.accent);
  } else if (label === 'S5') {
    // Diagonal X
    drawLine(data, w, h, 5, 5, 18, 18, 2.4, spec.fg);
    drawLine(data, w, h, 18, 5, 5, 18, 2.4, spec.fg);
  } else if (label === 'S6') {
    // Three horizontal bars
    fillRect(data, w, h, 5, 5, 14, 3, spec.fg);
    fillRect(data, w, h, 5, 10, 14, 3, spec.accent);
    fillRect(data, w, h, 5, 15, 14, 3, spec.fg);
  } else if (label === 'S7') {
    // Chevron '7'
    drawLine(data, w, h, 6, 6, 18, 6, 2.5, spec.fg);
    drawLine(data, w, h, 18, 6, 9, 19, 2.5, spec.fg);
  } else {
    // S8: Double vertical pillars + circle
    fillRect(data, w, h, 5, 5, 3, 14, spec.fg);
    fillRect(data, w, h, 16, 5, 3, 14, spec.fg);
    fillCircle(data, w, h, 12, 12, 3.2, spec.accent);
  }

  const base = { width: w, height: h, channels: 4, data };
  if (width === w && height === h) return base;
  return resizeRgba(base, width, height);
}

/**
 * Compute normalized 48-bin RGB histogram (16 bins per R, G, B channel).
 */
function computeRgbHistogram(frame) {
  const bins = new Float32Array(48);
  const n = frame.width * frame.height;
  if (n === 0) return bins;
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    const rBin = frame.data[p] >> 4;
    const gBin = frame.data[p + 1] >> 4;
    const bBin = frame.data[p + 2] >> 4;
    bins[rBin] += 1;
    bins[16 + gBin] += 1;
    bins[32 + bBin] += 1;
  }
  let norm = 0;
  for (let i = 0; i < 48; i++) norm += bins[i] * bins[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < 48; i++) bins[i] /= norm;
  return bins;
}

function cosineSimilarity(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return clamp01(dot);
}

/**
 * Compute 8x8 perceptual average block hash (64 bits as BigInt).
 */
function computeBlockAHash(frame) {
  const small = resizeRgba(frame, 8, 8);
  const gray = toGrayscale(small);
  let mean = 0;
  for (let i = 0; i < 64; i++) mean += gray[i];
  mean /= 64;
  let bits = 0n;
  for (let i = 0; i < 64; i++) {
    bits = (bits << 1n) | (gray[i] >= mean ? 1n : 0n);
  }
  return bits;
}

function hashSimilarity(h1, h2) {
  let x = h1 ^ h2;
  let dist = 0;
  while (x > 0n) {
    dist += Number(x & 1n);
    x >>= 1n;
  }
  return 1 - dist / 64;
}

/**
 * Compute Zero-Mean Normalized Cross-Correlation over RGB channels.
 */
function computeRgbZncc(rgbA, rgbB) {
  const n = rgbA.length;
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += rgbA[i];
    meanB += rgbB[i];
  }
  meanA /= n;
  meanB /= n;

  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = rgbA[i] - meanA;
    const db = rgbB[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  if (den < 1e-6) return 0;
  return num / den;
}

function extractRgbVector(frame) {
  const n = frame.width * frame.height;
  const vec = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = i * 4;
    const d = i * 3;
    vec[d] = frame.data[s];
    vec[d + 1] = frame.data[s + 1];
    vec[d + 2] = frame.data[s + 2];
  }
  return vec;
}

function computeCellSharpness(frame) {
  const gray = toGrayscale(frame);
  const w = frame.width;
  const h = frame.height;
  let gxSum = 0;
  let gySum = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
      const gy = Math.abs(gray[idx + w] - gray[idx - w]);
      gxSum += gx;
      gySum += gy;
      count++;
    }
  }
  if (count === 0) return { sharpness: 0, gxMean: 0, gyMean: 0, directionalBlur: true };
  const gxMean = gxSum / count;
  const gyMean = gySum / count;
  const directionalBlur = gxMean > 4 && (gyMean / gxMean) < 0.48;
  return {
    sharpness: (gxMean + gyMean) / 2,
    gxMean,
    gyMean,
    directionalBlur,
  };
}

function buildFeatureDescriptor(label, rgbaFrame) {
  const norm = resizeRgba(rgbaFrame, TEMPLATE_SIZE, TEMPLATE_SIZE);
  return {
    label,
    category: getSymbolCategory(label),
    rgbVec: extractRgbVector(norm),
    histogram: computeRgbHistogram(norm),
    aHash: computeBlockAHash(norm),
  };
}

/**
 * Pixel-level Computer Vision engine combining ZNCC template matching,
 * RGB histogram similarity, and perceptual block hashing on reel grid cells.
 */
export class SymbolRecognizer {
  /**
   * @param {{
   *   minCellConfidence?: number,
   *   minSharpness?: number,
   *   useDefaultTemplates?: boolean
   * }} [options]
   */
  constructor(options = {}) {
    this.minCellConfidence = options.minCellConfidence ?? 0.56;
    this.minSharpness = options.minSharpness ?? 10;
    this.defaultTemplates = new Map();
    this.gameTemplates = new Map();

    if (options.useDefaultTemplates !== false) {
      for (const label of SYMBOL_LABELS) {
        const icon = renderCanonicalSymbol(label, TEMPLATE_SIZE, TEMPLATE_SIZE);
        this.defaultTemplates.set(label, buildFeatureDescriptor(label, icon));
      }
    }
  }

  /**
   * Register a template image for a symbol label (globally or scoped to gameId).
   * @param {string} label
   * @param {{ width: number, height: number, data: Uint8Array }} frame
   * @param {string} [gameId]
   */
  registerTemplate(label, frame, gameId = null) {
    const desc = buildFeatureDescriptor(label, frame);
    if (gameId) {
      if (!this.gameTemplates.has(gameId)) {
        this.gameTemplates.set(gameId, new Map());
      }
      this.gameTemplates.get(gameId).set(label, desc);
    } else {
      this.defaultTemplates.set(label, desc);
    }
  }

  /**
   * Recognize all symbols inside the reel grid ROI of a frame.
   * @param {{ width: number, height: number, data: Uint8Array }} frame
   * @param {{
   *   layout: { cols: number, rows: number },
   *   reelGridRoi: { x: number, y: number, width: number, height: number },
   *   gameId?: string,
   *   cellPaddingRatio?: number
   * }} options
   */
  recognizeGrid(frame, options) {
    const { layout, reelGridRoi, gameId = null, cellPaddingRatio = 0.04 } = options;
    if (!layout || !layout.cols || !layout.rows) {
      throw new Error('SymbolRecognizer.recognizeGrid requires layout { cols, rows }');
    }

    const gridBox = resolveRoi(reelGridRoi, frame.width, frame.height);
    const maxRows = Array.isArray(layout.rowCounts) && layout.rowCounts.length === layout.cols
      ? Math.max(...layout.rowCounts)
      : layout.rows;
    const cellW = gridBox.width / layout.cols;

    const templates = this.#getTemplatesForGame(gameId);
    const cells = [];
    const reelGrid = Array.from({ length: maxRows }, (_, r) =>
      Array.from({ length: layout.cols }, (__, c) => {
        const rowsInCol = layout.rowCounts?.[c] ?? layout.rows;
        return r < rowsInCol ? 'UNKNOWN' : '';
      })
    );
    const symbolsDetected = {};

    let confSum = 0;
    let minConfidence = 1;
    let sharpnessSum = 0;
    let blurredCells = 0;

    for (let row = 0; row < maxRows; row++) {
      for (let col = 0; col < layout.cols; col++) {
        const rowsInCol = layout.rowCounts?.[col] ?? layout.rows;
        if (row >= rowsInCol) continue;
        const cellH = gridBox.height / rowsInCol;
        const padX = cellW * cellPaddingRatio;
        const padY = cellH * cellPaddingRatio;
        const bbox = {
          x: Math.round(gridBox.x + col * cellW + padX),
          y: Math.round(gridBox.y + row * cellH + padY),
          width: Math.max(4, Math.round(cellW - 2 * padX)),
          height: Math.max(4, Math.round(cellH - 2 * padY)),
        };

        const cellCrop = cropFrame(frame, bbox);
        const normCell = resizeRgba(cellCrop, TEMPLATE_SIZE, TEMPLATE_SIZE);
        const sharpnessInfo = computeCellSharpness(normCell);
        const rgbVec = extractRgbVector(normCell);
        const histogram = computeRgbHistogram(normCell);
        const aHash = computeBlockAHash(normCell);

        let bestLabel = 'UNKNOWN';
        let bestScore = 0;
        let bestMetrics = { zncc: 0, histSim: 0, hashSim: 0 };

        for (const [label, tpl] of templates.entries()) {
          const zncc = computeRgbZncc(rgbVec, tpl.rgbVec);
          const histSim = cosineSimilarity(histogram, tpl.histogram);
          const hashSim = hashSimilarity(aHash, tpl.aHash);

          // Combine normalized cross-correlation, RGB histogram, and perceptual hash
          const znccNorm = clamp01((zncc + 1) / 2);
          let combined = 0.52 * znccNorm + 0.28 * histSim + 0.20 * hashSim;

          // Gate low structural correlation so uniform color noise cannot spoof a match
          if (zncc < 0.25) {
            combined *= 0.45;
          }

          if (combined > bestScore) {
            bestScore = combined;
            bestLabel = label;
            bestMetrics = {
              zncc: Number(zncc.toFixed(4)),
              histSim: Number(histSim.toFixed(4)),
              hashSim: Number(hashSim.toFixed(4)),
            };
          }
        }

        const cellSharp = sharpnessInfo.sharpness;
        const cellBlurred = cellSharp < this.minSharpness || sharpnessInfo.directionalBlur;
        if (cellBlurred) {
          blurredCells++;
          bestScore *= 0.6;
        }

        const confidence = Number(clamp01(bestScore).toFixed(4));
        const acceptedLabel = (confidence >= this.minCellConfidence && !cellBlurred)
          ? bestLabel
          : 'UNKNOWN';

        reelGrid[row][col] = acceptedLabel;
        symbolsDetected[acceptedLabel] = (symbolsDetected[acceptedLabel] ?? 0) + 1;

        confSum += confidence;
        if (confidence < minConfidence) minConfidence = confidence;
        sharpnessSum += cellSharp;

        cells.push({
          col,
          row,
          symbol: acceptedLabel,
          rawCandidate: bestLabel,
          category: getSymbolCategory(acceptedLabel),
          confidence,
          bbox,
          blurred: cellBlurred,
          metrics: {
            ...bestMetrics,
            sharpness: Number(cellSharp.toFixed(2)),
          },
        });
      }
    }

    const totalCells = cells.length;
    const meanConfidence = totalCells > 0 ? Number((confSum / totalCells).toFixed(4)) : 0;
    const meanSharpness = totalCells > 0 ? Number((sharpnessSum / totalCells).toFixed(2)) : 0;
    const blurRatio = totalCells > 0 ? blurredCells / totalCells : 1;
    const isBlurred = blurRatio > 0.25 || meanSharpness < this.minSharpness;

    return {
      gridBbox: gridBox,
      layout: { ...layout },
      reelGrid,
      cells,
      symbolsDetected,
      counts: {
        scatterCount: symbolsDetected.Scatter ?? 0,
        wildCount: symbolsDetected.Wild ?? 0,
        bonusCount: symbolsDetected.Bonus ?? 0,
        freeSpinSymbolCount: symbolsDetected.FreeSpin ?? 0,
        unknownCount: symbolsDetected.UNKNOWN ?? 0,
      },
      meanConfidence,
      minConfidence: Number(minConfidence.toFixed(4)),
      meanSharpness,
      blurScore: Number(blurRatio.toFixed(4)),
      isBlurred,
    };
  }

  #getTemplatesForGame(gameId) {
    if (gameId && this.gameTemplates.has(gameId)) {
      const merged = new Map(this.defaultTemplates);
      for (const [k, v] of this.gameTemplates.get(gameId).entries()) {
        merged.set(k, v);
      }
      return merged;
    }
    return this.defaultTemplates;
  }
}
