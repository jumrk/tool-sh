import { cropFrame } from '../codec/image-codec.js';

const DEFAULT_FALLBACK_ROIS = {
  reelGrid: { x: 0.14, y: 0.18, width: 0.72, height: 0.62 },
  betAmount: { x: 0.12, y: 0.87, width: 0.18, height: 0.09 },
  winAmount: { x: 0.41, y: 0.87, width: 0.18, height: 0.09 },
  balance: { x: 0.70, y: 0.87, width: 0.20, height: 0.09 },
  freeSpinCounter: { x: 0.78, y: 0.03, width: 0.16, height: 0.07 },
};

/**
 * Default slot game profiles (14 profiles covering PG Soft, Pragmatic Play, JILI, and demo)
 * with window title patterns, visual color-layout fingerprints, reel grid dimensions,
 * mechanics metadata, and normalized UI ROIs.
 */
export const DEFAULT_GAME_PROFILES = [
  {
    gameId: 'classic-fortune-5x3',
    gameName: 'Classic Fortune 5x3',
    provider: 'SlotIntel-Demo',
    layout: { cols: 5, rows: 3 },
    reelLayout: '5x3',
    hasBuyFeature: true,
    isCascadingGame: false,
    aliases: ['classic-fortune'],
    theoreticalRtp: 0.965,
    windowTitlePatterns: [/classic\s*fortune/i, /fortune\s*5x3/i, /slot-demo/i],
    visualSignature: {
      minAspect: 1.2,
      maxAspect: 2.2,
      colorAnchors: [
        { roi: { x: 0.05, y: 0.02, width: 0.9, height: 0.08 }, rgb: [22, 28, 64], tolerance: 55 },
        { roi: { x: 0.05, y: 0.86, width: 0.9, height: 0.12 }, rgb: [18, 22, 34], tolerance: 55 },
        { roi: { x: 0.16, y: 0.16, width: 0.68, height: 0.04 }, rgb: [42, 24, 58], tolerance: 65 },
      ],
    },
    rois: {
      reelGrid: { x: 0.16, y: 0.20, width: 0.68, height: 0.60 },
      betAmount: { x: 0.12, y: 0.87, width: 0.18, height: 0.09 },
      winAmount: { x: 0.41, y: 0.87, width: 0.18, height: 0.09 },
      balance: { x: 0.70, y: 0.87, width: 0.20, height: 0.09 },
      freeSpinCounter: { x: 0.78, y: 0.03, width: 0.16, height: 0.07 },
      buyFeatureCost: { x: 0.02, y: 0.35, width: 0.12, height: 0.14 },
    },
  },
  {
    gameId: 'PG-MahjongWays1',
    gameName: 'Mahjong Ways',
    provider: 'PG Soft',
    layout: { cols: 5, rows: 5, rowCounts: [4, 5, 5, 5, 4] },
    reelLayout: '4-5-5-5-4',
    hasBuyFeature: false,
    isCascadingGame: true,
    aliases: ['Mahjong Ways 1', 'Đường Mạt Chược 1', 'DuongMatChuoc1'],
    theoreticalRtp: 0.9692,
    windowTitlePatterns: [
      /mahjong\s*ways\s*1\b/i,
      /đường\s*mạt\s*chược\s*1\b/i,
      /duong\s*mat\s*chuoc\s*1\b/i,
      /pg-mahjongways1/i,
    ],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
  {
    gameId: 'PG-Mahjong',
    gameName: 'Mahjong Ways 2',
    provider: 'PG Soft',
    layout: { cols: 5, rows: 5, rowCounts: [4, 5, 5, 5, 4] },
    reelLayout: '4-5-5-5-4',
    hasBuyFeature: false,
    isCascadingGame: true,
    aliases: ['PG-MahjongWays2', 'MahjongWays2', 'Đường Mạt Chược 2', 'DuongMatChuoc2'],
    theoreticalRtp: 0.9695,
    windowTitlePatterns: [
      /mahjong\s*ways\s*2/i,
      /đường\s*mạt\s*chược\s*2/i,
      /duong\s*mat\s*chuoc\s*2/i,
      /mahjong\s*ways(?!\s*1\b)/i,
      /đường\s*mạt\s*chược(?!\s*1\b)/i,
      /pg\s*soft.*mahjong/i,
      /pg-mahjong(?!ways1)/i,
    ],
    visualSignature: {
      minAspect: 0.45,
      maxAspect: 2.1,
      colorAnchors: [
        { roi: { x: 0.1, y: 0.02, width: 0.8, height: 0.08 }, rgb: [16, 78, 56], tolerance: 60 },
        { roi: { x: 0.05, y: 0.86, width: 0.9, height: 0.12 }, rgb: [14, 34, 28], tolerance: 60 },
      ],
    },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
  {
    gameId: 'PP-Gates',
    gameName: 'Gates of Olympus',
    provider: 'Pragmatic Play',
    layout: { cols: 6, rows: 5 },
    reelLayout: '6x5',
    hasBuyFeature: true,
    isCascadingGame: true,
    aliases: ['PP-GatesOfOlympus', 'gates-of-olympus', 'Gates of Olympus'],
    theoreticalRtp: 0.965,
    windowTitlePatterns: [/gates\s*of\s*olympus/i, /pragmatic.*olympus/i, /pp-gates/i],
    visualSignature: {
      minAspect: 1.25,
      maxAspect: 2.2,
      colorAnchors: [
        { roi: { x: 0.1, y: 0.02, width: 0.8, height: 0.08 }, rgb: [74, 38, 112], tolerance: 60 },
        { roi: { x: 0.05, y: 0.86, width: 0.9, height: 0.12 }, rgb: [26, 20, 42], tolerance: 60 },
      ],
    },
    rois: {
      reelGrid: { x: 0.18, y: 0.14, width: 0.64, height: 0.68 },
      betAmount: { x: 0.14, y: 0.87, width: 0.17, height: 0.09 },
      winAmount: { x: 0.41, y: 0.87, width: 0.18, height: 0.09 },
      balance: { x: 0.69, y: 0.87, width: 0.20, height: 0.09 },
      freeSpinCounter: { x: 0.82, y: 0.03, width: 0.15, height: 0.08 },
      buyFeatureCost: { x: 0.02, y: 0.28, width: 0.14, height: 0.16 },
    },
  },
  {
    gameId: 'PP-SweetBonanza',
    gameName: 'Sweet Bonanza',
    provider: 'Pragmatic Play',
    layout: { cols: 6, rows: 5 },
    reelLayout: '6x5',
    hasBuyFeature: true,
    isCascadingGame: true,
    aliases: ['Sweet Bonanza', 'sweet-bonanza'],
    theoreticalRtp: 0.9648,
    windowTitlePatterns: [/sweet\s*bonanza/i, /pp-sweetbonanza/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: {
      ...DEFAULT_FALLBACK_ROIS,
      buyFeatureCost: { x: 0.02, y: 0.28, width: 0.14, height: 0.16 },
    },
  },
  {
    gameId: 'PP-StarlightPrincess',
    gameName: 'Starlight Princess',
    provider: 'Pragmatic Play',
    layout: { cols: 6, rows: 5 },
    reelLayout: '6x5',
    hasBuyFeature: true,
    isCascadingGame: true,
    aliases: ['Starlight Princess', 'Công Chúa Ánh Sao'],
    theoreticalRtp: 0.965,
    windowTitlePatterns: [/starlight\s*princess/i, /công\s*chúa\s*ánh\s*sao/i, /pp-starlightprincess/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: {
      ...DEFAULT_FALLBACK_ROIS,
      buyFeatureCost: { x: 0.02, y: 0.28, width: 0.14, height: 0.16 },
    },
  },
  {
    gameId: 'JILI-SuperAce',
    gameName: 'Super Ace',
    provider: 'JILI',
    layout: { cols: 5, rows: 4 },
    reelLayout: '5x4',
    hasBuyFeature: false,
    isCascadingGame: true,
    aliases: ['SuperAce', 'Super Ace', 'jili-super-ace'],
    theoreticalRtp: 0.97,
    windowTitlePatterns: [/super\s*ace/i, /jili.*ace/i, /jili-superace/i],
    visualSignature: {
      minAspect: 0.5,
      maxAspect: 2.1,
      colorAnchors: [
        { roi: { x: 0.1, y: 0.02, width: 0.8, height: 0.08 }, rgb: [96, 18, 28], tolerance: 60 },
        { roi: { x: 0.05, y: 0.86, width: 0.9, height: 0.12 }, rgb: [30, 14, 20], tolerance: 60 },
      ],
    },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
  {
    gameId: 'PG-FortuneTiger',
    gameName: 'Fortune Tiger',
    provider: 'PG Soft',
    layout: { cols: 3, rows: 3 },
    reelLayout: '3x3',
    hasBuyFeature: false,
    isCascadingGame: false,
    aliases: ['Fortune Tiger', 'Hổ Tài Lộc'],
    theoreticalRtp: 0.9681,
    windowTitlePatterns: [/fortune\s*tiger/i, /hổ\s*tài\s*lộc/i, /pg-fortunetiger/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
  {
    gameId: 'PG-FortuneOx',
    gameName: 'Fortune Ox',
    provider: 'PG Soft',
    layout: { cols: 3, rows: 4, rowCounts: [3, 4, 3] },
    reelLayout: '3-4-3',
    hasBuyFeature: false,
    isCascadingGame: false,
    aliases: ['Fortune Ox', 'Trâu Tài Lộc'],
    theoreticalRtp: 0.9675,
    windowTitlePatterns: [/fortune\s*ox/i, /trâu\s*tài\s*lộc/i, /pg-fortuneox/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
  {
    gameId: 'PG-FortuneRabbit',
    gameName: 'Fortune Rabbit',
    provider: 'PG Soft',
    layout: { cols: 3, rows: 4, rowCounts: [3, 4, 3] },
    reelLayout: '3-4-3',
    hasBuyFeature: false,
    isCascadingGame: false,
    aliases: ['Fortune Rabbit', 'Thỏ Tài Lộc'],
    theoreticalRtp: 0.9675,
    windowTitlePatterns: [/fortune\s*rabbit/i, /thỏ\s*tài\s*lộc/i, /pg-fortunerabbit/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
  {
    gameId: 'PG-WildBandito',
    gameName: 'Wild Bandito',
    provider: 'PG Soft',
    layout: { cols: 5, rows: 4 },
    reelLayout: '5x4',
    hasBuyFeature: false,
    isCascadingGame: true,
    aliases: ['Wild Bandito'],
    theoreticalRtp: 0.9673,
    windowTitlePatterns: [/wild\s*bandito/i, /pg-wildbandito/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
  {
    gameId: 'PG-TreasuresOfAztec',
    gameName: 'Treasures of Aztec',
    provider: 'PG Soft',
    layout: { cols: 6, rows: 5 },
    reelLayout: '6x5',
    hasBuyFeature: true,
    isCascadingGame: true,
    aliases: ['Treasures of Aztec', 'Kho Báu Aztec', 'Kho Bau Aztec'],
    theoreticalRtp: 0.9671,
    windowTitlePatterns: [/treasures\s*of\s*aztec/i, /kho\s*báu\s*aztec/i, /kho\s*bau\s*aztec/i, /pg-treasuresofaztec/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: {
      ...DEFAULT_FALLBACK_ROIS,
      buyFeatureCost: { x: 0.02, y: 0.28, width: 0.14, height: 0.16 },
    },
  },
  {
    gameId: 'PP-SugarRush',
    gameName: 'Sugar Rush',
    provider: 'Pragmatic Play',
    layout: { cols: 7, rows: 7 },
    reelLayout: '7x7',
    hasBuyFeature: true,
    isCascadingGame: true,
    aliases: ['Sugar Rush'],
    theoreticalRtp: 0.965,
    windowTitlePatterns: [/sugar\s*rush/i, /pp-sugarrush/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: {
      ...DEFAULT_FALLBACK_ROIS,
      buyFeatureCost: { x: 0.02, y: 0.28, width: 0.14, height: 0.16 },
    },
  },
  {
    gameId: 'JILI-BoxingKing',
    gameName: 'Boxing King',
    provider: 'JILI',
    layout: { cols: 5, rows: 4 },
    reelLayout: '5x4',
    hasBuyFeature: false,
    isCascadingGame: true,
    aliases: ['Boxing King', 'Quyền Vương'],
    theoreticalRtp: 0.965,
    windowTitlePatterns: [/boxing\s*king/i, /quyền\s*vương/i, /jili-boxingking/i],
    visualSignature: { minAspect: 0.4, maxAspect: 2.2, colorAnchors: [] },
    rois: { ...DEFAULT_FALLBACK_ROIS },
  },
];

const GENERIC_TITLE_IGNORE_PATTERNS = [
  /^(google\s*chrome|chrome|microsoft\s*edge|edge|safari|mozilla\s*firefox|firefox|brave|opera|cốc\s*cốc|coccoc)$/i,
  /^(navigation|new\s*tab|tab\s*mới|untitled|about:blank|loading|home|menu|settings?|slot\s*intel)$/i,
  /^(shbet|hi88|jun88|789bet|kubet|go88|sunwin|casino|nổ\s*hũ|no\s*hu|slot)$/i,
  /^(số\s*dư|so\s*du|dư|du|vốn|von|balance|cash|credit|wallet|cược|cuoc|mức\s*cược|muc\s*cuoc|tổng\s*cược|tong\s*cuoc|bet|total\s*bet|stake|thắng|thang|tổng\s*thắng|tong\s*thang|win|total\s*win|mua|buy|free\s*spin|freespin|scatter|wild|bonus|spin|quay|auto|autoplay|turbo|grand|major|minor|mini|jackpot)$/i,
  /\b(tan\s*thu|khoi\s*dong|khui\s*dong|khuyen\s*mai|khuyen\s*ma|li\s*xi|tri\s*an|hoi\s*vien|hoan\s*tra|hong\s*bao|may\s*man|merry\s*christmas|trang\s*chu|cskh|tai\s*khoan|dang\s*nhap|dang\s*ky|nap\s*tien|rut\s*tien|diem\s*danh|gio\s*vang|su\s*kien|ho\s*tro|1000\s*ty)\b/i,
];

const SLOT_HUD_CUE_RE = /\b(so\s*du|du|von|balance|cash|credit|wallet|cuoc|muc\s*cuoc|tong\s*cuoc|bet|total\s*bet|stake|thang|tong\s*thang|win|total\s*win|no\s*hu|jackpot|free\s*spin|scatter)\b/i;

const WINDOW_BROWSER_SUFFIX_RE = /\s*[-–|]\s*(google\s*chrome|microsoft\s*edge|mozilla\s*firefox|safari|brave|opera|cốc\s*cốc|coccoc)\b.*$/i;
const WINDOW_PORTAL_PREFIX_RE = /^(shbet|hi88|jun88|789bet|kubet|go88|sunwin|navigation)\s*[-–|:]\s*/i;

function normalizeFold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .trim();
}

function slugifyTitle(text) {
  return normalizeFold(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function isGenericOrNoiseLine(rawText) {
  const clean = String(rawText ?? '').trim();
  if (!clean || clean.length < 3) return true;
  // Pure numbers, currency, percentages, timestamps, multipliers
  if (/^[\d.,:$€£₫đkKmMxX/\s%+-]+$/.test(clean)) return true;
  if (/^\d{1,2}:\d{2}(\s*[ap]m)?$/i.test(clean)) return true;
  if (/^(https?:\/\/|localhost\b|\d+\.\d+\.\d+\.\d+)/i.test(clean)) return true;

  const letterCount = (normalizeFold(clean).match(/[a-zA-Z]/g) ?? []).length;
  if (letterCount < 3) return true;

  for (const pat of GENERIC_TITLE_IGNORE_PATTERNS) {
    if (pat.test(clean) || pat.test(normalizeFold(clean))) return true;
  }
  if (/^(số\s*dư|so\s*du|dư|du|vốn|von|balance|cược|cuoc|mức\s*cược|muc\s*cuoc|tổng\s*cược|tong\s*cuoc|bet|thắng|thang|tổng\s*thắng|tong\s*thang|win|mua|buy|free\s*spin|nổ\s*hũ|no\s*hu|jackpot)\s*[:\-]?\s*[\d.,]/i.test(clean)) {
    return true;
  }
  return false;
}

function hasSlotHudCues(ocrLines) {
  if (!Array.isArray(ocrLines) || ocrLines.length === 0) return false;
  let numericCount = 0;
  for (const line of ocrLines) {
    const raw = String(line?.text ?? '').trim();
    if (!raw) continue;
    const norm = normalizeFold(raw);
    if (SLOT_HUD_CUE_RE.test(norm) && /\d/.test(raw)) {
      return true;
    }
    if (/\b(so\s*du|balance|cuoc|bet|thang|win)\b/i.test(norm)) {
      return true;
    }
    if (/^\s*[$€£₫]?\s*\d[\d.,]*\s*[kKmMđ₫]?\s*$/.test(raw)) {
      numericCount++;
    }
  }
  return numericCount >= 2;
}

function hasValidReelStructure(frame) {
  if (!frame?.data || frame.format === 'ocr' || isUniformFrame(frame)) return false;
  const crop = cropFrame(frame, DEFAULT_FALLBACK_ROIS.reelGrid);
  const w = crop.width;
  const h = crop.height;
  if (w < 40 || h < 30) return false;

  // Measure luminance contrast and edge density inside reel grid ROI
  let minL = 255;
  let maxL = 0;
  let edges = 0;
  let samples = 0;
  const stepX = Math.max(1, Math.floor(w / 48));
  const stepY = Math.max(1, Math.floor(h / 36));
  for (let y = stepY; y < h - stepY; y += stepY) {
    for (let x = stepX; x < w - stepX; x += stepX) {
      const idx = (y * w + x) * 4;
      const l = 0.299 * crop.data[idx] + 0.587 * crop.data[idx + 1] + 0.114 * crop.data[idx + 2];
      const idxR = (y * w + (x + 1)) * 4;
      const lr = 0.299 * crop.data[idxR] + 0.587 * crop.data[idxR + 1] + 0.114 * crop.data[idxR + 2];
      if (l < minL) minL = l;
      if (l > maxL) maxL = l;
      if (Math.abs(l - lr) > 16) edges++;
      samples++;
    }
  }
  const contrast = maxL - minL;
  const edgeRatio = samples > 0 ? edges / samples : 0;
  return contrast >= 45 && edgeRatio >= 0.04;
}

function cleanWindowTitleCandidate(windowTitle) {
  let s = String(windowTitle ?? '').trim();
  if (!s) return '';
  s = s.replace(WINDOW_BROWSER_SUFFIX_RE, '').trim();
  // Strip repeated portal/generic segments like "SHBET - Navigation - ..."
  const parts = s.split(/\s*[-–|]\s*/).map((p) => p.trim()).filter(Boolean);
  const meaningful = parts.filter((p) => !isGenericOrNoiseLine(p));
  if (meaningful.length === 0) return '';
  // Prefer the longest meaningful segment or first non-generic segment
  return meaningful[0].replace(WINDOW_PORTAL_PREFIX_RE, '').trim();
}

function isUniformFrame(frame) {
  if (!frame?.data || frame.format === 'ocr') return false;
  const pixels = Math.floor(frame.data.length / 4);
  if (pixels < 4) return true;
  const r0 = frame.data[0];
  const g0 = frame.data[1];
  const b0 = frame.data[2];
  // Prime-aligned pixel stride avoids moire aliasing on periodic test stripes
  let pixelStep = Math.max(1, Math.floor(pixels / 251));
  if (pixelStep % 2 === 0) pixelStep += 1;
  for (let p = 0; p < pixels; p += pixelStep) {
    const i = p * 4;
    if (
      Math.abs(frame.data[i] - r0) > 4 ||
      Math.abs(frame.data[i + 1] - g0) > 4 ||
      Math.abs(frame.data[i + 2] - b0) > 4
    ) {
      return false;
    }
  }
  return true;
}

function computeMeanRgb(frame, roi) {
  const crop = cropFrame(frame, roi);
  const pixels = crop.width * crop.height;
  if (pixels === 0) return [0, 0, 0];
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < pixels; i++) {
    const p = i * 4;
    r += crop.data[p];
    g += crop.data[p + 1];
    b += crop.data[p + 2];
  }
  return [r / pixels, g / pixels, b / pixels];
}

function colorSimilarity(rgbA, rgbB, tolerance = 60) {
  const dr = rgbA[0] - rgbB[0];
  const dg = rgbA[1] - rgbB[1];
  const db = rgbA[2] - rgbB[2];
  const dist = Math.sqrt(dr * dr + dg * dg + db * db);
  if (dist <= tolerance * 0.25) return 1;
  const sigma = Math.max(tolerance * 0.55, 1);
  return Math.exp(-(dist * dist) / (2 * sigma * sigma));
}

function isValidRoiBox(box) {
  return Boolean(
    box &&
    typeof box === 'object' &&
    Number.isFinite(box.x) &&
    Number.isFinite(box.y) &&
    Number.isFinite(box.width) &&
    Number.isFinite(box.height) &&
    box.width > 0 &&
    box.height > 0 &&
    box.x >= 0 &&
    box.y >= 0
  );
}

function mergeRois(baseRois, roiOverrides) {
  const merged = { ...(baseRois ?? {}) };
  let applied = false;
  if (roiOverrides && typeof roiOverrides === 'object') {
    for (const [key, box] of Object.entries(roiOverrides)) {
      if (isValidRoiBox(box)) {
        merged[key] = {
          x: Number(box.x),
          y: Number(box.y),
          width: Number(box.width),
          height: Number(box.height),
        };
        applied = true;
      }
    }
  }
  return { rois: merged, applied };
}

/**
 * Identifies active slot games from window title patterns, OCR text lines, and visual color-layout
 * fingerprints, auto-derives `auto-<slug>` IDs for new unrecognized slot titles, preserves active
 * games across spin frames omitting the title banner, and supports explicit `gameHint` + `roiOverrides`.
 */
export class GameDetector {
  /**
   * @param {{
   *   profiles?: Array<object>,
   *   minConfidence?: number,
   *   minMargin?: number,
   *   useDefaultProfiles?: boolean
   * }} [options]
   */
  constructor(options = {}) {
    this.minConfidence = options.minConfidence ?? 0.58;
    this.minMargin = options.minMargin ?? 0.10;
    this.profiles = new Map();
    this.aliasMap = new Map();
    this.activeGamesBySession = new Map();

    if (options.useDefaultProfiles !== false) {
      for (const p of DEFAULT_GAME_PROFILES) {
        this.registerProfile(p);
      }
    }
    if (Array.isArray(options.profiles)) {
      for (const p of options.profiles) {
        this.registerProfile(p);
      }
    }
  }

  /**
   * @param {object} profile
   */
  registerProfile(profile) {
    if (!profile?.gameId || !profile?.layout) {
      throw new Error('Game profile requires gameId and layout { cols, rows }');
    }
    const normalized = {
      reelLayout: `${profile.layout.cols}x${profile.layout.rows}`,
      hasBuyFeature: true,
      isCascadingGame: false,
      ...profile,
    };
    this.profiles.set(normalized.gameId, normalized);
    this.aliasMap.set(normalized.gameId.toLowerCase(), normalized.gameId);
    if (normalized.gameName) {
      this.aliasMap.set(normalized.gameName.toLowerCase(), normalized.gameId);
    }
    if (Array.isArray(normalized.aliases)) {
      for (const alias of normalized.aliases) {
        this.aliasMap.set(String(alias).toLowerCase(), normalized.gameId);
      }
    }
  }

  /**
   * @param {string} gameIdOrAlias
   */
  getProfile(gameIdOrAlias) {
    if (!gameIdOrAlias) return null;
    if (this.profiles.has(gameIdOrAlias)) {
      return this.profiles.get(gameIdOrAlias);
    }
    const canonical = this.aliasMap.get(String(gameIdOrAlias).trim().toLowerCase());
    return canonical ? (this.profiles.get(canonical) ?? null) : null;
  }

  /**
   * Clear remembered active game state (optionally scoped by sessionId).
   * @param {string} [sessionId]
   */
  resetActiveGame(sessionId = null) {
    if (sessionId) {
      this.activeGamesBySession.delete(sessionId);
    } else {
      this.activeGamesBySession.clear();
    }
  }

  /**
   * Detect the active slot game for a decoded RGBA or OCR frame.
   * @param {{ width: number, height: number, data: Uint8Array|null, format?: string }} frame
   * @param {{
   *   windowTitle?: string,
   *   gameHint?: string,
   *   hintedGameId?: string,
   *   roiOverrides?: Record<string, object>,
   *   ocrLines?: Array<{ text: string, x?: number, y?: number, width?: number, height?: number }>,
   *   sessionId?: string,
   *   previousGame?: object,
   *   preservePrevious?: boolean
   * }} [context]
   */
  detect(frame, context = {}) {
    const windowTitle = String(context.windowTitle ?? '').trim();
    const ocrLines = Array.isArray(context.ocrLines) ? context.ocrLines : [];
    const ocrText = ocrLines.map((l) => String(l?.text ?? '')).join(' ');
    const titleAndPageText = [windowTitle, ocrText].filter(Boolean).join(' ');
    const rawHint = String(context.gameHint ?? context.hintedGameId ?? '').trim();
    const roiOverrides = context.roiOverrides ?? null;
    const sessionKey = context.sessionId ?? '__default__';
    const aspect = frame.height > 0 ? frame.width / frame.height : 0;

    // 1. Explicit user game selection (including 'universal-slot')
    if (rawHint && rawHint.toLowerCase() !== 'auto' && rawHint.toLowerCase() !== 'unknown') {
      if (rawHint.toLowerCase() === 'universal-slot') {
        const { rois, applied } = mergeRois(DEFAULT_FALLBACK_ROIS, roiOverrides);
        const res = {
          recognized: true,
          autoDiscovered: true,
          universalMode: true,
          gameId: 'universal-slot',
          gameName: 'Nổ Hũ (Tự động)',
          provider: 'universal',
          layout: { cols: 5, rows: 3 },
          reelLayout: '5x3',
          hasBuyFeature: null,
          isCascadingGame: false,
          theoreticalRtp: null,
          rois,
          roiOverridesApplied: applied,
          confidence: 0.78,
          matchDetails: { hinted: true, gameHint: rawHint },
        };
        this.activeGamesBySession.set(sessionKey, res);
        return res;
      }
      const hintedProfile = this.getProfile(rawHint);
      if (hintedProfile) {
        const visualResult = this.#scoreVisual(hintedProfile, frame, aspect);
        const { rois, applied } = mergeRois(hintedProfile.rois, roiOverrides);
        const conf = Number((0.72 + 0.28 * visualResult.score).toFixed(4));
        const res = {
          recognized: true,
          autoDiscovered: false,
          gameId: hintedProfile.gameId,
          gameName: hintedProfile.gameName,
          provider: hintedProfile.provider,
          layout: { ...hintedProfile.layout },
          reelLayout: hintedProfile.reelLayout,
          hasBuyFeature: Boolean(hintedProfile.hasBuyFeature),
          isCascadingGame: Boolean(hintedProfile.isCascadingGame),
          theoreticalRtp: hintedProfile.theoreticalRtp ?? null,
          rois,
          roiOverridesApplied: applied,
          confidence: conf,
          matchDetails: {
            hinted: true,
            gameHint: rawHint,
            visualScore: Number(visualResult.score.toFixed(4)),
            margin: 1,
          },
        };
        this.activeGamesBySession.set(sessionKey, res);
        return res;
      }
    }

    // 2. Known profile matching via title + ocrLines + visual anchors
    const candidates = [];
    for (const profile of this.profiles.values()) {
      const titleScore = this.#scoreTitle(profile, titleAndPageText);
      const visualResult = this.#scoreVisual(profile, frame, aspect);

      let combined;
      const conflict = false;

      if (titleAndPageText.length > 0) {
        if (titleScore >= 0.85) {
          combined = visualResult.anchorCount > 0
            ? Math.max(0.68, 0.62 * titleScore + 0.38 * visualResult.score)
            : titleScore;
        } else if (visualResult.anchorCount > 0) {
          combined = 0.52 * titleScore + 0.48 * visualResult.score;
        } else {
          combined = titleScore;
        }
      } else {
        combined = visualResult.anchorCount > 0 ? visualResult.score * 0.92 : 0;
      }

      const aspectAllowed = visualResult.aspectOk || Boolean(roiOverrides?.reelGrid && titleScore >= 0.8);
      candidates.push({
        profile,
        score: Number(combined.toFixed(4)),
        titleScore: Number(titleScore.toFixed(4)),
        visualScore: Number(visualResult.score.toFixed(4)),
        anchorCount: visualResult.anchorCount,
        aspectOk: aspectAllowed,
        conflict,
      });
    }

    const maxVisual = candidates.reduce((m, c) => (c.visualScore > m.visualScore ? c : m), candidates[0]);
    for (const c of candidates) {
      if (
        c.titleScore >= 0.8 &&
        c.anchorCount > 0 &&
        maxVisual &&
        maxVisual.profile.gameId !== c.profile.gameId &&
        maxVisual.visualScore >= 0.55 &&
        maxVisual.visualScore - c.visualScore >= 0.25
      ) {
        c.conflict = true;
        c.score = 0.25;
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const second = candidates[1];
    const conflicted = candidates.find((c) => c.conflict);

    if (conflicted) {
      return this.#unknownResult(
        Math.min(best?.score ?? 0.25, 0.49),
        'Window title and visual layout fingerprint conflict',
        candidates
      );
    }

    if (best && best.aspectOk && best.score >= this.minConfidence) {
      const margin = second ? best.score - second.score : 1;
      if (margin < this.minMargin) {
        return this.#unknownResult(
          best.score * 0.5,
          `Ambiguous game match between ${best.profile.gameId} and ${second.profile.gameId}`,
          candidates
        );
      }

      const { rois, applied } = mergeRois(best.profile.rois, roiOverrides);
      const res = {
        recognized: true,
        autoDiscovered: false,
        gameId: best.profile.gameId,
        gameName: best.profile.gameName,
        provider: best.profile.provider,
        layout: { ...best.profile.layout },
        reelLayout: best.profile.reelLayout,
        hasBuyFeature: Boolean(best.profile.hasBuyFeature),
        isCascadingGame: Boolean(best.profile.isCascadingGame),
        theoreticalRtp: best.profile.theoreticalRtp ?? null,
        rois,
        roiOverridesApplied: applied,
        confidence: best.score,
        matchDetails: {
          titleScore: best.titleScore,
          visualScore: best.visualScore,
          margin: Number(margin.toFixed(4)),
        },
      };
      this.activeGamesBySession.set(sessionKey, res);
      return res;
    }

    // 3. Preserve active recognized game when no new title matched (e.g. spin frame omits title banner),
    //    or auto-discover a new title / universal-slot when slot HUD cues or valid reel grid appear.
    const knownTitleMatched = candidates.some((c) => c.titleScore >= 0.8);
    const hudCuesPresent = hasSlotHudCues(ocrLines);
    const reelStructurePresent = hasValidReelStructure(frame);
    const prevGame = context.previousGame ?? this.activeGamesBySession.get(sessionKey) ?? null;
    const hasSessionOrHudSignal = Boolean(
      context.previousGame ||
      context.sessionId ||
      ocrLines.length > 0
    );

    const specificDiscovered = !knownTitleMatched
      ? this.#autoDiscoverSpecificTitle(frame, windowTitle, ocrLines, roiOverrides, {
          hudCuesPresent,
          reelStructurePresent,
        })
      : null;
    if (specificDiscovered) {
      this.activeGamesBySession.set(sessionKey, specificDiscovered);
      return specificDiscovered;
    }

    if (
      context.preservePrevious !== false &&
      prevGame?.recognized &&
      hasSessionOrHudSignal &&
      !isUniformFrame(frame)
    ) {
      const { rois, applied } = mergeRois(prevGame.rois, roiOverrides);
      return {
        ...prevGame,
        rois,
        roiOverridesApplied: applied || prevGame.roiOverridesApplied,
        preservedFromPrevious: true,
        confidence: Number(Math.max(0.70, prevGame.confidence * 0.94).toFixed(4)),
        matchDetails: {
          ...(prevGame.matchDetails ?? {}),
          preservedFromPrevious: true,
        },
      };
    }

    if (!knownTitleMatched && (hudCuesPresent || reelStructurePresent)) {
      const { rois, applied } = mergeRois(DEFAULT_FALLBACK_ROIS, roiOverrides);
      const universal = {
        recognized: true,
        autoDiscovered: true,
        universalMode: true,
        gameId: 'universal-slot',
        gameName: 'Nổ Hũ (Tự động)',
        provider: 'universal',
        layout: { cols: 5, rows: 3 },
        reelLayout: '5x3',
        hasBuyFeature: null,
        isCascadingGame: false,
        theoreticalRtp: null,
        rois,
        roiOverridesApplied: applied,
        confidence: hudCuesPresent && reelStructurePresent ? 0.82 : 0.74,
        matchDetails: {
          autoDiscovered: true,
          universalMode: true,
          source: hudCuesPresent ? 'slot-hud-cues' : 'reel-grid-structure',
        },
      };
      this.activeGamesBySession.set(sessionKey, universal);
      return universal;
    }

    return this.#unknownResult(
      best ? Math.min(best.score, 0.49) : 0,
      'No game profile met minimum detection confidence',
      candidates
    );
  }

  #autoDiscoverSpecificTitle(frame, windowTitle, ocrLines, roiOverrides, cues = {}) {
    const imgH = frame?.height > 0 ? frame.height : 720;
    const headerThresholdY = imgH * 0.28;

    const headerLines = ocrLines
      .filter((l) => {
        const hasY = typeof l?.y === 'number' && Number.isFinite(l.y);
        return !hasY || l.y <= headerThresholdY;
      })
      .map((l) => String(l?.text ?? '').trim())
      .filter((text) => !isGenericOrNoiseLine(text));

    let rawCandidate = headerLines[0] ?? '';
    let source = 'header-ocr';

    if (!rawCandidate && windowTitle) {
      const cleanedWin = cleanWindowTitleCandidate(windowTitle);
      if (cleanedWin && !isGenericOrNoiseLine(cleanedWin)) {
        rawCandidate = cleanedWin;
        source = 'window-title';
      }
    }

    if (!rawCandidate) return null;
    const slug = slugifyTitle(rawCandidate);
    if (!slug || slug.length < 3) return null;

    const { rois, applied } = mergeRois(DEFAULT_FALLBACK_ROIS, roiOverrides);
    return {
      recognized: true,
      autoDiscovered: true,
      universalMode: true,
      gameId: `auto-${slug}`,
      gameName: rawCandidate,
      provider: 'auto-discovered',
      layout: { cols: 5, rows: 3 },
      reelLayout: '5x3',
      hasBuyFeature: null,
      isCascadingGame: false,
      theoreticalRtp: null,
      rois,
      roiOverridesApplied: applied,
      confidence: cues.hudCuesPresent || cues.reelStructurePresent ? 0.76 : 0.70,
      matchDetails: {
        autoDiscovered: true,
        source,
        rawCandidate,
        hudCuesPresent: Boolean(cues.hudCuesPresent),
        reelStructurePresent: Boolean(cues.reelStructurePresent),
      },
    };
  }

  #unknownResult(confidence, reason, candidates) {
    return {
      recognized: false,
      autoDiscovered: false,
      gameId: 'unknown',
      gameName: 'Unknown Game',
      provider: 'unknown',
      layout: null,
      reelLayout: null,
      hasBuyFeature: false,
      isCascadingGame: false,
      theoreticalRtp: null,
      rois: null,
      roiOverridesApplied: false,
      confidence: Number(confidence.toFixed(4)),
      reason,
      candidates: candidates.slice(0, 3).map((c) => ({
        gameId: c.profile.gameId,
        score: c.score,
        titleScore: c.titleScore,
        visualScore: c.visualScore,
      })),
    };
  }

  #scoreTitle(profile, windowTitle) {
    if (!windowTitle) return 0;
    const patterns = profile.windowTitlePatterns ?? [];
    for (const pat of patterns) {
      if (pat instanceof RegExp && pat.test(windowTitle)) {
        return 1.0;
      }
      if (typeof pat === 'string' && windowTitle.toLowerCase().includes(pat.toLowerCase())) {
        return 0.95;
      }
    }
    if (windowTitle.toLowerCase().includes(profile.gameId.toLowerCase())) return 0.95;
    if (windowTitle.toLowerCase().includes(profile.gameName.toLowerCase())) return 0.95;
    return 0;
  }

  #scoreVisual(profile, frame, aspect) {
    if (!frame?.data || frame.format === 'ocr') {
      return { score: 0, anchorCount: 0, aspectOk: true };
    }
    const sig = profile.visualSignature;
    if (!sig) return { score: 0, anchorCount: 0, aspectOk: true };

    const minAspect = sig.minAspect ?? 0.3;
    const maxAspect = sig.maxAspect ?? 4.0;
    const aspectOk = aspect >= minAspect && aspect <= maxAspect;
    if (!aspectOk) {
      return { score: 0, anchorCount: sig.colorAnchors?.length ?? 0, aspectOk: false };
    }

    const anchors = sig.colorAnchors ?? [];
    if (anchors.length === 0) {
      return { score: 0.5, anchorCount: 0, aspectOk: true };
    }

    let total = 0;
    for (const anchor of anchors) {
      const meanRgb = computeMeanRgb(frame, anchor.roi);
      total += colorSimilarity(meanRgb, anchor.rgb, anchor.tolerance ?? 60);
    }

    return {
      score: total / anchors.length,
      anchorCount: anchors.length,
      aspectOk: true,
    };
  }
}
