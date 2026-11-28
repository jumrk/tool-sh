import { cropFrame, resolveRoi, toGrayscale } from '../codec/image-codec.js';

/**
 * Convert 0..255 RGB to HSV ({ h: 0..360, s: 0..1, v: 0..1 }).
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {{ h: number, s: number, v: number }}
 */
export function rgbToHsv(r, g, b) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const d = max - min;
  const v = max;
  const s = max === 0 ? 0 : d / max;

  let h = 0;
  if (d !== 0) {
    if (max === rn) {
      h = 60 * (((gn - bn) / d) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / d + 2);
    } else {
      h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;
  }
  return { h, s, v };
}

function classifyHsvColor(r, g, b) {
  const { h, s, v } = rgbToHsv(r, g, b);
  if (s < 0.28 || v < 0.20) return null;
  if (h >= 325 || h <= 24) return 'B';
  if (h >= 190 && h <= 262) return 'P';
  if (h >= 82 && h <= 168) return 'T';
  return null;
}

function computeRegionSharpness(crop) {
  const gray = toGrayscale(crop);
  const w = crop.width;
  const h = crop.height;
  let gxSum = 0;
  let gySum = 0;
  let count = 0;
  const stepX = Math.max(1, Math.floor(w / 64));
  const stepY = Math.max(1, Math.floor(h / 32));
  for (let y = 1; y < h - 1; y += stepY) {
    for (let x = 1; x < w - 1; x += stepX) {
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
  return {
    sharpness: (gxMean + gyMean) * 0.5,
    gxMean,
    gyMean,
    directionalBlur: gxMean > 1.5 && (gyMean / gxMean) < 0.52,
  };
}

function analyzeCellColors(frame, bbox, padRatio = 0.14) {
  const padX = Math.max(1, Math.floor(bbox.width * padRatio));
  const padY = Math.max(1, Math.floor(bbox.height * padRatio));
  const x0 = Math.max(0, bbox.x + padX);
  const y0 = Math.max(0, bbox.y + padY);
  const x1 = Math.min(frame.width, bbox.x + bbox.width - padX);
  const y1 = Math.min(frame.height, bbox.y + bbox.height - padY);

  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const total = w * h;

  let bCount = 0;
  let pCount = 0;
  let tCount = 0;
  let coreColored = 0;
  let ringColored = 0;
  let coreTotal = 0;
  let ringTotal = 0;

  const cx = x0 + w / 2;
  const cy = y0 + h / 2;
  const rx = Math.max(1, w / 2);
  const ry = Math.max(1, h / 2);

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const idx = (y * frame.width + x) * 4;
      const cls = classifyHsvColor(frame.data[idx], frame.data[idx + 1], frame.data[idx + 2]);
      if (cls === 'B') bCount++;
      else if (cls === 'P') pCount++;
      else if (cls === 'T') tCount++;

      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const dist2 = nx * nx + ny * ny;
      if (dist2 <= 0.22) {
        coreTotal++;
        if (cls) coreColored++;
      } else if (dist2 <= 0.92) {
        ringTotal++;
        if (cls) ringColored++;
      }
    }
  }

  // Corner pair indicators (top-left = Banker Pair red, bottom-right = Player Pair blue)
  const cornerW = Math.max(2, Math.floor(bbox.width * 0.25));
  const cornerH = Math.max(2, Math.floor(bbox.height * 0.25));
  let tlRed = 0;
  for (let y = bbox.y; y < Math.min(frame.height, bbox.y + cornerH); y++) {
    for (let x = bbox.x; x < Math.min(frame.width, bbox.x + cornerW); x++) {
      const idx = (y * frame.width + x) * 4;
      if (classifyHsvColor(frame.data[idx], frame.data[idx + 1], frame.data[idx + 2]) === 'B') tlRed++;
    }
  }
  let brBlue = 0;
  for (let y = Math.max(0, bbox.y + bbox.height - cornerH); y < Math.min(frame.height, bbox.y + bbox.height); y++) {
    for (let x = Math.max(0, bbox.x + bbox.width - cornerW); x < Math.min(frame.width, bbox.x + bbox.width); x++) {
      const idx = (y * frame.width + x) * 4;
      if (classifyHsvColor(frame.data[idx], frame.data[idx + 1], frame.data[idx + 2]) === 'P') brBlue++;
    }
  }

  const cornerArea = cornerW * cornerH;
  return {
    bFrac: bCount / total,
    pFrac: pCount / total,
    tFrac: tCount / total,
    coreFrac: coreTotal > 0 ? coreColored / coreTotal : 0,
    ringFrac: ringTotal > 0 ? ringColored / ringTotal : 0,
    bankerPairDot: cornerArea > 0 && (tlRed / cornerArea) >= 0.20,
    playerPairDot: cornerArea > 0 && (brBlue / cornerArea) >= 0.20,
  };
}

/**
 * Baccarat Bead Plate + Big Road Computer Vision Recognizer.
 * Classifies Red ('B'), Blue ('P'), and Green ('T' / Tie slashes) cells in HSV color space.
 */
export class RoadmapRecognizer {
  /**
   * @param {{
   *   beadPlateMinFrac?: number,
   *   bigRoadMinFrac?: number,
   *   tieSlashMinFrac?: number,
   *   minSharpness?: number
   * }} [options]
   */
  constructor(options = {}) {
    this.beadPlateMinFrac = options.beadPlateMinFrac ?? 0.16;
    this.bigRoadMinFrac = options.bigRoadMinFrac ?? 0.075;
    this.tieSlashMinFrac = options.tieSlashMinFrac ?? 0.045;
    this.minSharpness = options.minSharpness ?? 5.2;
  }

  /**
   * Scan Bead Plate and Big Road regions from a decoded RGBA frame.
   * @param {{ width: number, height: number, data: Uint8Array }} frame
   * @param {{
   *   rois?: { beadPlate?: object, bigRoad?: object },
   *   layout?: { beadPlate?: { cols: number, rows: number }, bigRoad?: { cols: number, rows: number } }
   * }} [options]
   */
  recognize(frame, options = {}) {
    if (!frame?.data) {
      throw new Error('RoadmapRecognizer.recognize requires a pixel RGBA frame');
    }

    const beadRoi = options.rois?.beadPlate ?? { x: 0.02, y: 0.72, width: 0.34, height: 0.20 };
    const bigRoadRoi = options.rois?.bigRoad ?? { x: 0.37, y: 0.72, width: 0.61, height: 0.20 };
    const beadLayout = options.layout?.beadPlate ?? { rows: 6, cols: 8 };
    const bigRoadLayout = options.layout?.bigRoad ?? { rows: 6, cols: 28 };

    const beadResult = this.#scanBeadPlate(frame, beadRoi, beadLayout);
    const bigRoadResult = this.#scanBigRoad(frame, bigRoadRoi, bigRoadLayout);

    const detectedTotalFromBeadPlate = beadResult.sequence.length;
    const detectedTotalFromBigRoad = bigRoadResult.handCount;
    const detectedTotalFromGrid = detectedTotalFromBeadPlate > 0
      ? detectedTotalFromBeadPlate
      : detectedTotalFromBigRoad;

    const meanSharpness = Number(
      ((beadResult.sharpnessInfo.sharpness + bigRoadResult.sharpnessInfo.sharpness) / 2).toFixed(2)
    );
    const directionalBlur = beadResult.sharpnessInfo.directionalBlur || bigRoadResult.sharpnessInfo.directionalBlur;
    const isBlurred = meanSharpness < this.minSharpness || directionalBlur;

    const confs = [...beadResult.confidences, ...bigRoadResult.confidences];
    const meanConfidence = confs.length > 0
      ? Number((confs.reduce((a, b) => a + b, 0) / confs.length).toFixed(4))
      : 0;

    return {
      beadPlate: beadResult.grid,
      beadPlateSequence: beadResult.sequence,
      beadPlateCells: beadResult.cells,
      counts: beadResult.counts,
      bigRoadGrid: bigRoadResult.grid,
      bigRoadColumns: bigRoadResult.columns,
      bigRoadHandCount: detectedTotalFromBigRoad,
      detectedTotalFromBeadPlate,
      detectedTotalFromBigRoad,
      detectedTotalFromGrid,
      meanSharpness,
      isBlurred,
      confidence: meanConfidence,
    };
  }

  /**
   * Compare two consecutive RoadmapRecognizer outputs to detect newly added hands.
   * @param {object|null} prev
   * @param {object} curr
   */
  static diff(prev, curr) {
    if (!prev || !curr) {
      return {
        beadDelta: curr?.detectedTotalFromBeadPlate ?? 0,
        bigRoadDelta: curr?.bigRoadHandCount ?? 0,
        newOutcomes: curr?.beadPlateSequence ?? [],
      };
    }
    const prevLen = prev.beadPlateSequence?.length ?? 0;
    const currLen = curr.beadPlateSequence?.length ?? 0;
    const beadDelta = currLen - prevLen;
    const bigRoadDelta = (curr.bigRoadHandCount ?? 0) - (prev.bigRoadHandCount ?? 0);
    const newOutcomes = beadDelta > 0
      ? curr.beadPlateSequence.slice(prevLen)
      : [];

    return {
      beadDelta,
      bigRoadDelta,
      newOutcomes,
    };
  }

  #scanBeadPlate(frame, roi, layout) {
    const box = resolveRoi(roi, frame.width, frame.height);
    const sharpnessInfo = computeRegionSharpness(cropFrame(frame, box));
    const rows = layout.rows ?? 6;
    const cols = layout.cols ?? 8;
    const cellW = box.width / cols;
    const cellH = box.height / rows;

    const grid = Array.from({ length: rows }, () => new Array(cols).fill(null));
    const cells = [];
    const sequence = [];
    const counts = { B: 0, P: 0, T: 0 };
    const confidences = [];

    // Bead Plate fills column-major: col 0 (rows 0..5), col 1 (rows 0..5), ...
    for (let col = 0; col < cols; col++) {
      for (let row = 0; row < rows; row++) {
        const bbox = {
          x: Math.round(box.x + col * cellW),
          y: Math.round(box.y + row * cellH),
          width: Math.max(4, Math.round(cellW)),
          height: Math.max(4, Math.round(cellH)),
        };
        const stats = analyzeCellColors(frame, bbox, 0.14);
        const candidates = [
          { side: 'B', frac: stats.bFrac },
          { side: 'P', frac: stats.pFrac },
          { side: 'T', frac: stats.tFrac },
        ].sort((a, b) => b.frac - a.frac);

        const best = candidates[0];
        const second = candidates[1];
        let outcome = null;
        let confidence = 0;

        if (best.frac >= this.beadPlateMinFrac && best.frac - second.frac >= 0.06) {
          outcome = best.side;
          const purity = best.frac / Math.max(best.frac + second.frac, 1e-4);
          confidence = Number(Math.min(0.99, 0.55 + 0.30 * Math.min(1, best.frac / 0.45) + 0.14 * purity).toFixed(4));
          grid[row][col] = outcome;
          sequence.push(outcome);
          counts[outcome] += 1;
          confidences.push(confidence);
        }

        cells.push({
          row,
          col,
          outcome,
          confidence,
          bbox,
          bankerPair: outcome ? stats.bankerPairDot : false,
          playerPair: outcome ? stats.playerPairDot : false,
        });
      }
    }

    return { grid, sequence, cells, counts, confidences, sharpnessInfo };
  }

  #scanBigRoad(frame, roi, layout) {
    const box = resolveRoi(roi, frame.width, frame.height);
    const sharpnessInfo = computeRegionSharpness(cropFrame(frame, box));
    const rows = layout.rows ?? 6;
    const cols = layout.cols ?? 16;
    const cellW = box.width / cols;
    const cellH = box.height / rows;

    const grid = Array.from({ length: rows }, () => new Array(cols).fill(null));
    const columns = [];
    const confidences = [];
    let handCount = 0;

    for (let col = 0; col < cols; col++) {
      const colEntries = [];
      for (let row = 0; row < rows; row++) {
        const bbox = {
          x: Math.round(box.x + col * cellW),
          y: Math.round(box.y + row * cellH),
          width: Math.max(4, Math.round(cellW)),
          height: Math.max(4, Math.round(cellH)),
        };
        const stats = analyzeCellColors(frame, bbox, 0.10);

        let side = null;
        let tieCount = 0;
        let confidence = 0;

        if (stats.bFrac >= this.bigRoadMinFrac && stats.bFrac > stats.pFrac + 0.03) {
          side = 'B';
          confidence = Number(Math.min(0.98, 0.60 + 0.38 * Math.min(1, stats.bFrac / 0.28)).toFixed(4));
        } else if (stats.pFrac >= this.bigRoadMinFrac && stats.pFrac > stats.bFrac + 0.03) {
          side = 'P';
          confidence = Number(Math.min(0.98, 0.60 + 0.38 * Math.min(1, stats.pFrac / 0.28)).toFixed(4));
        }

        if (side) {
          if (stats.tFrac >= this.tieSlashMinFrac) {
            tieCount = 1;
          }
          const isHollow = stats.ringFrac > stats.coreFrac;
          const entry = { side, tieCount, row, col, isHollow, confidence };
          grid[row][col] = entry;
          colEntries.push(entry);
          confidences.push(confidence);
          handCount += 1 + tieCount;
        } else if (stats.tFrac >= this.bigRoadMinFrac) {
          const entry = { side: 'T', tieCount: 1, row, col, isHollow: false, confidence: 0.78 };
          grid[row][col] = entry;
          colEntries.push(entry);
          confidences.push(0.78);
          handCount += 1;
        }
      }
      if (colEntries.length > 0) {
        columns.push({
          col,
          side: colEntries[0].side,
          entries: colEntries,
        });
      }
    }

    return { grid, columns, handCount, confidences, sharpnessInfo };
  }
}
