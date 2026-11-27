import {
  PngCodec,
  drawBitmapText,
  renderCanonicalSymbol,
  resizeRgba,
  resolveRoi,
  DEFAULT_GAME_PROFILES,
} from '../../src/index.js';

function fillRectRgba(frame, x0, y0, w, h, rgb) {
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

function blitRgba(dst, src, dx, dy) {
  for (let y = 0; y < src.height; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dst.height) continue;
    for (let x = 0; x < src.width; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dst.width) continue;
      const s = (y * src.width + x) * 4;
      const d = (ty * dst.width + tx) * 4;
      dst.data[d] = src.data[s];
      dst.data[d + 1] = src.data[s + 1];
      dst.data[d + 2] = src.data[s + 2];
      dst.data[d + 3] = src.data[s + 3];
    }
  }
}

/**
 * Apply strong vertical motion blur inside a rectangular ROI to simulate spinning reels.
 */
function applyVerticalMotionBlur(frame, box, radius = 14) {
  const copy = new Uint8Array(frame.data);
  for (let y = box.y; y < box.y + box.height; y++) {
    for (let x = box.x; x < box.x + box.width; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let count = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        const sy = Math.max(box.y, Math.min(box.y + box.height - 1, y + dy));
        const s = (sy * frame.width + x) * 4;
        r += copy[s];
        g += copy[s + 1];
        b += copy[s + 2];
        count++;
      }
      const d = (y * frame.width + x) * 4;
      frame.data[d] = Math.round(r / count);
      frame.data[d + 1] = Math.round(g / count);
      frame.data[d + 2] = Math.round(b / count);
    }
  }
}

/**
 * Render a realistic synthetic slot frame for a known game profile.
 * @param {{
 *   gameId?: string,
 *   width?: number,
 *   height?: number,
 *   grid?: string[][],
 *   betText?: string,
 *   winText?: string,
 *   balanceText?: string,
 *   freeSpinText?: string,
 *   buyCostText?: string,
 *   blurReels?: boolean,
 *   blurRadius?: number,
 *   corruptOcr?: boolean,
 *   shiftReelsY?: number,
 *   asPng?: boolean
 * }} [options]
 */
export function renderSlotFrame(options = {}) {
  const width = options.width ?? 640;
  const height = options.height ?? 360;
  const gameId = options.gameId ?? 'classic-fortune-5x3';
  const profile = DEFAULT_GAME_PROFILES.find((p) => p.gameId === gameId) ?? DEFAULT_GAME_PROFILES[0];
  const rois = { ...profile.rois, ...(options.roiOverrides ?? {}) };

  const frame = {
    width,
    height,
    channels: 4,
    data: new Uint8Array(width * height * 4),
  };

  // Base dark background
  fillRectRgba(frame, 0, 0, width, height, options.bgRgb ?? [18, 16, 28]);

  // Paint visual signature anchors unless skipped
  if (!options.skipAnchors) {
    for (const anchor of profile.visualSignature?.colorAnchors ?? []) {
      const box = resolveRoi(anchor.roi, width, height);
      fillRectRgba(frame, box.x, box.y, box.width, box.height, anchor.rgb);
    }
  }

  // Draw reel grid cells
  const gridBox = resolveRoi(rois.reelGrid, width, height);
  fillRectRgba(frame, gridBox.x - 4, gridBox.y - 4, gridBox.width + 8, gridBox.height + 8, [30, 22, 44]);

  const { cols, rows, rowCounts } = profile.layout;
  const maxRows = Array.isArray(rowCounts) && rowCounts.length === cols ? Math.max(...rowCounts) : rows;
  const defaultGrid = [
    ['S1', 'Wild', 'Scatter', 'S4', 'S5'],
    ['S2', 'S3', 'S6', 'Bonus', 'S7'],
    ['Scatter', 'S8', 'S1', 'S2', 'Scatter'],
    ['S4', 'S5', 'S6', 'S7', 'S8'],
    ['', 'S1', 'S2', 'S3', ''],
  ];
  const grid = options.grid ?? defaultGrid;

  const cellW = Math.floor(gridBox.width / cols);
  const padX = Math.max(2, Math.floor(cellW * 0.04));

  for (let c = 0; c < cols; c++) {
    const rowsInCol = rowCounts?.[c] ?? maxRows;
    const cellH = Math.floor(gridBox.height / rowsInCol);
    const padY = Math.max(2, Math.floor(cellH * 0.04));
    for (let r = 0; r < rowsInCol; r++) {
      const label = grid[r]?.[c] || 'S1';
      const icon = renderCanonicalSymbol(
        label,
        Math.max(8, cellW - 2 * padX),
        Math.max(8, cellH - 2 * padY)
      );
      const dx = Math.round(gridBox.x + c * (gridBox.width / cols) + padX);
      const dy = Math.round(gridBox.y + r * (gridBox.height / rowsInCol) + padY + (options.shiftReelsY ?? 0));
      blitRgba(frame, icon, dx, dy);
    }
  }

  if (options.blurReels) {
    applyVerticalMotionBlur(frame, gridBox, options.blurRadius ?? 16);
  }

  // Render OCR HUD fields inside profile ROIs
  if (!options.corruptOcr) {
    const drawInRoi = (roi, text, color = [255, 240, 170]) => {
      if (!roi || text === undefined || text === null || text === '') return;
      const box = resolveRoi(roi, width, height);
      fillRectRgba(frame, box.x, box.y, box.width, box.height, [14, 16, 26]);
      drawBitmapText(frame, text, box.x + 4, box.y + Math.max(2, Math.floor((box.height - 14) / 2)), {
        scale: 2,
        color,
        spacing: 2,
      });
    };

    drawInRoi(rois.betAmount, options.betText ?? '10.00', [255, 255, 255]);
    drawInRoi(rois.winAmount, options.winText ?? '0.00', [120, 255, 160]);
    drawInRoi(rois.balance, options.balanceText ?? '1000.00', [255, 220, 110]);
    if (options.freeSpinText) {
      drawInRoi(rois.freeSpinCounter, options.freeSpinText, [140, 240, 255]);
    }
    if (options.buyCostText) {
      drawInRoi(rois.buyFeatureCost, options.buyCostText, [255, 195, 70]);
    }
  }

  if (options.asPng) {
    return PngCodec.encode(frame);
  }
  return frame;
}
