import {
  PngCodec,
  drawBitmapText,
  resolveRoi,
  DEFAULT_BACCARAT_ROIS,
  DEFAULT_BACCARAT_LAYOUT,
} from '../../src/index.js';

function fillRect(frame, x0, y0, w, h, rgb) {
  const [r, g, b] = rgb;
  const xEnd = Math.min(frame.width, Math.round(x0 + w));
  const yEnd = Math.min(frame.height, Math.round(y0 + h));
  for (let y = Math.max(0, Math.round(y0)); y < yEnd; y++) {
    for (let x = Math.max(0, Math.round(x0)); x < xEnd; x++) {
      const idx = (y * frame.width + x) * 4;
      frame.data[idx] = r;
      frame.data[idx + 1] = g;
      frame.data[idx + 2] = b;
      frame.data[idx + 3] = 255;
    }
  }
}

function drawFilledCircle(frame, cx, cy, radius, rgb) {
  const [r, g, b] = rgb;
  const r2 = radius * radius;
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    if (y < 0 || y >= frame.height) continue;
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      if (x < 0 || x >= frame.width) continue;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) {
        const idx = (y * frame.width + x) * 4;
        frame.data[idx] = r;
        frame.data[idx + 1] = g;
        frame.data[idx + 2] = b;
        frame.data[idx + 3] = 255;
      }
    }
  }
}

function drawHollowRing(frame, cx, cy, outerR, innerR, rgb) {
  const [r, g, b] = rgb;
  const o2 = outerR * outerR;
  const i2 = innerR * innerR;
  for (let y = Math.floor(cy - outerR); y <= Math.ceil(cy + outerR); y++) {
    if (y < 0 || y >= frame.height) continue;
    for (let x = Math.floor(cx - outerR); x <= Math.ceil(cx + outerR); x++) {
      if (x < 0 || x >= frame.width) continue;
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 <= o2 && d2 >= i2) {
        const idx = (y * frame.width + x) * 4;
        frame.data[idx] = r;
        frame.data[idx + 1] = g;
        frame.data[idx + 2] = b;
        frame.data[idx + 3] = 255;
      }
    }
  }
}

function drawGreenTieSlash(frame, cx, cy, radius) {
  const r = Math.max(2, Math.floor(radius));
  for (let t = -r; t <= r; t++) {
    for (let dx = -1; dx <= 1; dx++) {
      const px = Math.round(cx - t + dx);
      const py = Math.round(cy + t);
      if (px >= 0 && px < frame.width && py >= 0 && py < frame.height) {
        const idx = (py * frame.width + px) * 4;
        frame.data[idx] = 38;
        frame.data[idx + 1] = 212;
        frame.data[idx + 2] = 98;
        frame.data[idx + 3] = 255;
      }
    }
  }
}

/**
 * Convert chronological sequence of `'B'|'P'|'T'` into Big Road cell placements.
 */
function buildBigRoadPlacements(outcomes, maxRows = 6, maxCols = 16) {
  const placements = [];
  let col = -1;
  let row = 0;
  let lastMainSide = null;

  for (const o of outcomes) {
    if (o === 'T') {
      if (placements.length > 0) {
        placements[placements.length - 1].tieCount += 1;
      } else {
        col = 0;
        placements.push({ col: 0, row: 0, side: 'T', tieCount: 1 });
      }
      continue;
    }

    if (o !== lastMainSide) {
      col += 1;
      row = 0;
      lastMainSide = o;
    } else {
      row += 1;
      if (row >= maxRows) {
        row = maxRows - 1;
        col += 1;
      }
    }
    if (col >= maxCols) break;
    placements.push({ col, row, side: o, tieCount: 0 });
  }
  return placements;
}

/**
 * Render a realistic Baccarat table screenshot with Bead Plate, Big Road, and scoreboard/HUD.
 * @param {{
 *   width?: number,
 *   height?: number,
 *   outcomes?: Array<'B'|'P'|'T'>,
 *   rois?: object,
 *   betText?: string,
 *   winText?: string,
 *   balanceText?: string,
 *   overrideCounts?: { B?: number, P?: number, T?: number, total?: number },
 *   blurAll?: boolean,
 *   asPng?: boolean
 * }} [options]
 */
export function renderBaccaratFrame(options = {}) {
  const width = options.width ?? 960;
  const height = options.height ?? 540;
  const rois = { ...DEFAULT_BACCARAT_ROIS, ...(options.rois ?? {}) };
  const outcomes = options.outcomes ?? [];

  const frame = {
    width,
    height,
    channels: 4,
    data: new Uint8Array(width * height * 4),
  };

  // Felt table background + dark header/footer
  fillRect(frame, 0, 0, width, height, [16, 46, 36]);
  fillRect(frame, 0, 0, width, Math.round(height * 0.12), [14, 18, 28]);
  fillRect(frame, 0, Math.round(height * 0.70), width, Math.round(height * 0.30), [245, 247, 250]);

  const beadBox = resolveRoi(rois.beadPlate, width, height);
  const bigBox = resolveRoi(rois.bigRoad, width, height);
  fillRect(frame, beadBox.x, beadBox.y, beadBox.width, beadBox.height, [252, 252, 254]);
  fillRect(frame, bigBox.x, bigBox.y, bigBox.width, bigBox.height, [252, 252, 254]);

  const COLORS = {
    B: [224, 48, 56],   // Red Banker
    P: [40, 108, 232],  // Blue Player
    T: [36, 188, 92],   // Green Tie
  };

  // Draw Bead Plate (column-major 6x8)
  const bpRows = DEFAULT_BACCARAT_LAYOUT.beadPlate.rows;
  const bpCols = DEFAULT_BACCARAT_LAYOUT.beadPlate.cols;
  const bpCellW = beadBox.width / bpCols;
  const bpCellH = beadBox.height / bpRows;
  const bpRad = Math.max(3, Math.min(bpCellW, bpCellH) * 0.36);

  outcomes.forEach((o, idx) => {
    const col = Math.floor(idx / bpRows);
    const row = idx % bpRows;
    if (col >= bpCols) return;
    const cx = beadBox.x + (col + 0.5) * bpCellW;
    const cy = beadBox.y + (row + 0.5) * bpCellH;
    drawFilledCircle(frame, cx, cy, bpRad, COLORS[o]);
  });

  // Draw Big Road (6x16 hollow rings + green Tie slashes)
  const brRows = DEFAULT_BACCARAT_LAYOUT.bigRoad.rows;
  const brCols = DEFAULT_BACCARAT_LAYOUT.bigRoad.cols;
  const brCellW = bigBox.width / brCols;
  const brCellH = bigBox.height / brRows;
  const brOuter = Math.max(3, Math.min(brCellW, brCellH) * 0.40);
  const brInner = Math.max(1.5, brOuter * 0.52);

  const placements = buildBigRoadPlacements(outcomes, brRows, brCols);
  for (const p of placements) {
    const cx = bigBox.x + (p.col + 0.5) * brCellW;
    const cy = bigBox.y + (p.row + 0.5) * brCellH;
    if (p.side === 'T') {
      drawHollowRing(frame, cx, cy, brOuter, brInner, COLORS.T);
    } else {
      drawHollowRing(frame, cx, cy, brOuter, brInner, COLORS[p.side]);
      if (p.tieCount > 0) {
        drawGreenTieSlash(frame, cx, cy, brOuter * 0.85);
      }
    }
  }

  // Compute counts & draw bottom scoreboard + HUD
  const bCnt = options.overrideCounts?.B ?? outcomes.filter((x) => x === 'B').length;
  const pCnt = options.overrideCounts?.P ?? outcomes.filter((x) => x === 'P').length;
  const tCnt = options.overrideCounts?.T ?? outcomes.filter((x) => x === 'T').length;
  const totCnt = options.overrideCounts?.total ?? outcomes.length;

  const drawFieldBox = (roi, text, bg = [20, 24, 34], fg = [255, 255, 255]) => {
    const box = resolveRoi(roi, width, height);
    fillRect(frame, box.x, box.y, box.width, box.height, bg);
    drawBitmapText(frame, String(text), box.x + 6, box.y + Math.max(2, Math.floor((box.height - 14) / 2)), {
      scale: 2,
      color: fg,
      spacing: 2,
    });
  };

  drawFieldBox(rois.bankerCount, String(bCnt), [42, 16, 20], [255, 110, 115]);
  drawFieldBox(rois.playerCount, String(pCnt), [16, 26, 48], [115, 175, 255]);
  drawFieldBox(rois.tieCount, String(tCnt), [16, 42, 26], [110, 240, 155]);
  drawFieldBox(rois.totalHands, String(totCnt), [22, 26, 36], [240, 245, 255]);

  drawFieldBox(rois.betAmount, options.betText ?? '100', [18, 22, 32], [255, 255, 255]);
  drawFieldBox(rois.winAmount, options.winText ?? '0', [18, 22, 32], [120, 255, 160]);
  drawFieldBox(rois.balance, options.balanceText ?? '10,000', [18, 22, 32], [255, 220, 110]);

  if (options.blurAll) {
    // Smear entire frame to simulate severely blurred/corrupted capture
    const copy = new Uint8Array(frame.data);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let r = 0, g = 0, b = 0, cnt = 0;
        for (let dy = -12; dy <= 12; dy++) {
          const sy = Math.max(0, Math.min(height - 1, y + dy));
          const s = (sy * width + x) * 4;
          r += copy[s];
          g += copy[s + 1];
          b += copy[s + 2];
          cnt++;
        }
        const d = (y * width + x) * 4;
        frame.data[d] = Math.round(r / cnt);
        frame.data[d + 1] = Math.round(g / cnt);
        frame.data[d + 2] = Math.round(b / cnt);
      }
    }
  }

  return options.asPng ? PngCodec.encode(frame) : frame;
}
