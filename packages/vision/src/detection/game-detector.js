import { cropFrame } from '../codec/image-codec.js';
import { rgbToHsv } from '../cv/roadmap-recognizer.js';

export const DEFAULT_BACCARAT_ROIS = {
  beadPlate: { x: 0.02, y: 0.72, width: 0.34, height: 0.20 },
  bigRoad: { x: 0.37, y: 0.72, width: 0.61, height: 0.20 },
  bankerCount: { x: 0.02, y: 0.93, width: 0.10, height: 0.06 },
  playerCount: { x: 0.13, y: 0.93, width: 0.10, height: 0.06 },
  tieCount: { x: 0.24, y: 0.93, width: 0.10, height: 0.06 },
  totalHands: { x: 0.35, y: 0.93, width: 0.12, height: 0.06 },
  betAmount: { x: 0.50, y: 0.93, width: 0.14, height: 0.06 },
  winAmount: { x: 0.66, y: 0.93, width: 0.14, height: 0.06 },
  balance: { x: 0.82, y: 0.93, width: 0.16, height: 0.06 },
};

export const DEFAULT_BACCARAT_LAYOUT = {
  beadPlate: { rows: 6, cols: 8 },
  bigRoad: { rows: 6, cols: 28 },
};

/**
 * Default Baccarat table profiles (live casino providers & standard roadmaps).
 * Any unlisted Baccarat table is automatically detected via `baccarat-<slug>` or `universal-baccarat`.
 */
export const DEFAULT_GAME_PROFILES = [
  {
    tableId: 'baccarat-c07',
    tableName: 'Baccarat C07',
    provider: 'Live Casino',
    isCommissionFree: false,
    layout: { ...DEFAULT_BACCARAT_LAYOUT },
    aliases: ['C07', 'Baccarat C07', 'baccarat_c07'],
    windowTitlePatterns: [/\bbaccarat\s*c0?7\b/i],
    rois: { ...DEFAULT_BACCARAT_ROIS },
  },
  {
    tableId: 'evolution-baccarat',
    tableName: 'Evolution Speed Baccarat',
    provider: 'Evolution',
    isCommissionFree: false,
    layout: { ...DEFAULT_BACCARAT_LAYOUT },
    aliases: ['Evolution Baccarat', 'Speed Baccarat', 'Lightning Baccarat'],
    windowTitlePatterns: [/\bevolution\b.*\bbaccarat\b/i, /\bspeed\s*baccarat\b/i, /\blightning\s*baccarat\b/i],
    rois: { ...DEFAULT_BACCARAT_ROIS },
  },
  {
    tableId: 'sexy-baccarat',
    tableName: 'AE Sexy Baccarat',
    provider: 'AE Sexy',
    isCommissionFree: false,
    layout: { ...DEFAULT_BACCARAT_LAYOUT },
    aliases: ['Sexy Baccarat', 'AE Sexy'],
    windowTitlePatterns: [/\b(ae\s*)?sexy\s*baccarat\b/i],
    rois: { ...DEFAULT_BACCARAT_ROIS },
  },
  {
    tableId: 'wm-baccarat',
    tableName: 'WM Casino Baccarat',
    provider: 'WM Casino',
    isCommissionFree: false,
    layout: { ...DEFAULT_BACCARAT_LAYOUT },
    aliases: ['WM Baccarat'],
    windowTitlePatterns: [/\bwm\b.*\bbaccarat\b/i],
    rois: { ...DEFAULT_BACCARAT_ROIS },
  },
  {
    tableId: 'dg-baccarat',
    tableName: 'Dream Gaming Baccarat',
    provider: 'Dream Gaming',
    isCommissionFree: false,
    layout: { ...DEFAULT_BACCARAT_LAYOUT },
    aliases: ['DG Baccarat'],
    windowTitlePatterns: [/\bdg\b.*\bbaccarat\b/i, /\bdream\s*gaming\b.*\bbaccarat\b/i],
    rois: { ...DEFAULT_BACCARAT_ROIS },
  },
  {
    tableId: 'sa-baccarat',
    tableName: 'SA Gaming Baccarat',
    provider: 'SA Gaming',
    isCommissionFree: false,
    layout: { ...DEFAULT_BACCARAT_LAYOUT },
    aliases: ['SA Baccarat'],
    windowTitlePatterns: [/\bsa\b.*\bbaccarat\b/i],
    rois: { ...DEFAULT_BACCARAT_ROIS },
  },
  {
    tableId: 'super6-baccarat',
    tableName: 'No Commission Baccarat (Super 6)',
    provider: 'Live Casino',
    isCommissionFree: true,
    layout: { ...DEFAULT_BACCARAT_LAYOUT },
    aliases: ['Super 6', 'No Commission Baccarat', 'Baccarat Super 6'],
    windowTitlePatterns: [/\b(no\s*commission|super\s*6|mien\s*hoa\s*hong)\b/i],
    rois: { ...DEFAULT_BACCARAT_ROIS },
  },
];

const PROMO_OR_GENERIC_IGNORE = [
  /^(google\s*chrome|chrome|microsoft\s*edge|edge|safari|mozilla\s*firefox|firefox|brave|opera|cốc\s*cốc|coccoc)$/i,
  /^(navigation|new\s*tab|tab\s*mới|untitled|about:blank|loading|home|menu|settings?|slot\s*intel)$/i,
  /^(shbet|hi88|jun88|789bet|kubet|go88|sunwin|casino|live\s*casino)$/i,
  /\b(tan\s*thu|khoi\s*dong|khui\s*dong|khuyen\s*mai|khuyen\s*ma|li\s*xi|tri\s*an|hoi\s*vien|hoan\s*tra|hong\s*bao|may\s*man|merry\s*christmas|trang\s*chu|cskh|tai\s*khoan|dang\s*nhap|dang\s*ky|nap\s*tien|rut\s*tien|diem\s*danh|gio\s*vang|su\s*kien|ho\s*tro|1000\s*ty)\b/i,
];

function normalizeFold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .trim();
}

function slugify(text) {
  return normalizeFold(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function isIgnoredLine(raw) {
  const clean = String(raw ?? '').trim();
  if (!clean || clean.length < 3) return true;
  if (/^[\d.,:$€£₫đkKmM/\s%+-]+$/.test(clean)) return true;
  const fold = normalizeFold(clean);
  for (const pat of PROMO_OR_GENERIC_IGNORE) {
    if (pat.test(clean) || pat.test(fold)) return true;
  }
  return false;
}

function isUniformFrame(frame) {
  if (!frame?.data || frame.format === 'ocr') return false;
  const pixels = Math.floor(frame.data.length / 4);
  if (pixels < 4) return true;
  const r0 = frame.data[0];
  const g0 = frame.data[1];
  const b0 = frame.data[2];
  let step = Math.max(1, Math.floor(pixels / 251));
  if (step % 2 === 0) step += 1;
  for (let p = 0; p < pixels; p += step) {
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

function hasBaccaratOcrCues(ocrLines) {
  if (!Array.isArray(ocrLines) || ocrLines.length === 0) return false;
  let score = 0;
  for (const line of ocrLines) {
    const norm = normalizeFold(line?.text ?? '');
    if (!norm) continue;
    if (/\bbaccarat\b|\bpunto\s*banco\b|\bsuper\s*6\b/i.test(norm)) score += 3;
    if (/\b(b|banker|nha\s*cai)\b\s*[:#-]?\s*\d{1,3}\b/i.test(norm)) score += 2;
    if (/\b(p|player|nha\s*con)\b\s*[:#-]?\s*\d{1,3}\b/i.test(norm)) score += 2;
    if (/\b(t|tie|hoa)\b\s*[:#-]?\s*\d{1,3}\b/i.test(norm)) score += 1;
    if (/\b(total|tong)\b\s*[:#-]?\s*\d{1,3}\b/i.test(norm)) score += 2;
    if (/\b(so\s*du|du|von|balance|cuoc|bet|thang|win)\b/i.test(norm) && /\d/.test(norm)) score += 1;
  }
  return score >= 2;
}

function hasBaccaratRoadmapPixels(frame, rois) {
  if (!frame?.data || frame.format === 'ocr' || isUniformFrame(frame)) return false;
  const checkRoi = rois?.beadPlate ?? DEFAULT_BACCARAT_ROIS.beadPlate;
  const crop = cropFrame(frame, checkRoi);
  const total = crop.width * crop.height;
  if (total < 100) return false;

  let redOrBlue = 0;
  let green = 0;
  let samples = 0;
  const step = Math.max(1, Math.floor(total / 400));
  for (let p = 0; p < total; p += step) {
    const i = p * 4;
    const { h, s, v } = rgbToHsv(crop.data[i], crop.data[i + 1], crop.data[i + 2]);
    samples++;
    if (s >= 0.32 && v >= 0.22) {
      if (h >= 325 || h <= 24 || (h >= 190 && h <= 262)) redOrBlue++;
      else if (h >= 82 && h <= 168) green++;
    }
  }
  const frac = (redOrBlue + green) / Math.max(1, samples);
  return frac >= 0.08;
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
  const merged = { ...(baseRois ?? DEFAULT_BACCARAT_ROIS) };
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
 * Universal Baccarat Table & Roadmap Detector.
 * Recognizes specific tables (`Baccarat C07`, `Speed Baccarat`, etc.) and automatically
 * enables `universal-baccarat` / `baccarat-<slug>` on any Baccarat roadmap or B/P/T HUD.
 */
export class GameDetector {
  /**
   * @param {{ profiles?: Array<object>, minConfidence?: number, useDefaultProfiles?: boolean }} [options]
   */
  constructor(options = {}) {
    this.minConfidence = options.minConfidence ?? 0.60;
    this.profiles = new Map();
    this.aliasMap = new Map();
    this.activeTablesBySession = new Map();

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

  registerProfile(profile) {
    const id = profile?.tableId ?? profile?.gameId;
    if (!id) {
      throw new Error('Baccarat table profile requires tableId');
    }
    const normalized = {
      tableId: id,
      tableName: profile.tableName ?? profile.gameName ?? id,
      provider: profile.provider ?? 'Live Casino',
      isCommissionFree: Boolean(profile.isCommissionFree ?? false),
      layout: profile.layout ?? { ...DEFAULT_BACCARAT_LAYOUT },
      rois: profile.rois ?? { ...DEFAULT_BACCARAT_ROIS },
      windowTitlePatterns: profile.windowTitlePatterns ?? [],
      aliases: profile.aliases ?? [],
    };
    this.profiles.set(normalized.tableId, normalized);
    this.aliasMap.set(normalized.tableId.toLowerCase(), normalized.tableId);
    this.aliasMap.set(normalized.tableName.toLowerCase(), normalized.tableId);
    for (const a of normalized.aliases) {
      this.aliasMap.set(String(a).toLowerCase(), normalized.tableId);
    }
  }

  getProfile(idOrAlias) {
    if (!idOrAlias) return null;
    if (this.profiles.has(idOrAlias)) return this.profiles.get(idOrAlias);
    const canonical = this.aliasMap.get(String(idOrAlias).trim().toLowerCase());
    return canonical ? (this.profiles.get(canonical) ?? null) : null;
  }

  resetActiveGame(sessionId = null) {
    if (sessionId) this.activeTablesBySession.delete(sessionId);
    else this.activeTablesBySession.clear();
  }

  /**
   * Detect active Baccarat table from window title, OCR lines, tableHint/gameHint, and visual roadmap cues.
   * @param {{ width: number, height: number, data: Uint8Array|null, format?: string }} frame
   * @param {{
   *   windowTitle?: string,
   *   tableHint?: string,
   *   gameHint?: string,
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
    const combinedText = [windowTitle, ocrText].filter(Boolean).join(' ');
    const rawHint = String(context.tableHint ?? context.gameHint ?? '').trim();
    const roiOverrides = context.roiOverrides ?? null;
    const sessionKey = context.sessionId ?? '__default__';

    // 1. Explicit hint ('universal-baccarat' or known table profile)
    if (rawHint && rawHint.toLowerCase() !== 'auto' && rawHint.toLowerCase() !== 'unknown') {
      if (rawHint.toLowerCase() === 'universal-baccarat') {
        const { rois, applied } = mergeRois(DEFAULT_BACCARAT_ROIS, roiOverrides);
        const res = this.#buildResult({
          tableId: 'universal-baccarat',
          tableName: 'Bàn Baccarat (Tự động)',
          provider: 'universal',
          isCommissionFree: false,
          layout: { ...DEFAULT_BACCARAT_LAYOUT },
          rois,
          roiOverridesApplied: applied,
          confidence: 0.84,
          universalMode: true,
          autoDiscovered: true,
          matchDetails: { hinted: true, tableHint: rawHint },
        });
        this.activeTablesBySession.set(sessionKey, res);
        return res;
      }

      const hinted = this.getProfile(rawHint);
      if (hinted) {
        const { rois, applied } = mergeRois(hinted.rois, roiOverrides);
        const res = this.#buildResult({
          ...hinted,
          rois,
          roiOverridesApplied: applied,
          confidence: 0.94,
          universalMode: false,
          autoDiscovered: false,
          matchDetails: { hinted: true, tableHint: rawHint },
        });
        this.activeTablesBySession.set(sessionKey, res);
        return res;
      }
    }

    // 2. Match known Baccarat table profiles via title / OCR
    let bestProfile = null;
    let bestScore = 0;
    for (const profile of this.profiles.values()) {
      const score = this.#scoreTitle(profile, combinedText);
      if (score > bestScore) {
        bestScore = score;
        bestProfile = profile;
      }
    }

    if (bestProfile && bestScore >= 0.85) {
      const { rois, applied } = mergeRois(bestProfile.rois, roiOverrides);
      const res = this.#buildResult({
        ...bestProfile,
        rois,
        roiOverridesApplied: applied,
        confidence: Number(Math.min(0.98, bestScore).toFixed(4)),
        universalMode: false,
        autoDiscovered: false,
        matchDetails: { titleMatched: true, score: bestScore },
      });
      this.activeTablesBySession.set(sessionKey, res);
      return res;
    }

    // 3. Auto-discover any Baccarat table name (e.g., "Baccarat A02", "Baccarat VIP 3")
    const baccTitle = this.#extractBaccaratTitle(combinedText);
    if (baccTitle && !isIgnoredLine(baccTitle)) {
      const slug = slugify(baccTitle);
      const { rois, applied } = mergeRois(DEFAULT_BACCARAT_ROIS, roiOverrides);
      const isNoComm = /\b(no\s*commission|super\s*6|mien\s*hoa\s*hong)\b/i.test(normalizeFold(combinedText));
      const res = this.#buildResult({
        tableId: slug.startsWith('baccarat') ? slug : `baccarat-${slug}`,
        tableName: baccTitle,
        provider: 'auto-discovered',
        isCommissionFree: isNoComm,
        layout: { ...DEFAULT_BACCARAT_LAYOUT },
        rois,
        roiOverridesApplied: applied,
        confidence: 0.82,
        universalMode: true,
        autoDiscovered: true,
        matchDetails: { autoDiscovered: true, extractedTitle: baccTitle },
      });
      this.activeTablesBySession.set(sessionKey, res);
      return res;
    }

    // 4. Preserve active recognized table across frames omitting title banner
    const prev = context.previousGame ?? this.activeTablesBySession.get(sessionKey) ?? null;
    const hasSessionOrHud = Boolean(context.previousGame || context.sessionId || ocrLines.length > 0);
    if (context.preservePrevious !== false && prev?.recognized && hasSessionOrHud && !isUniformFrame(frame)) {
      const { rois, applied } = mergeRois(prev.rois, roiOverrides);
      return {
        ...prev,
        rois,
        roiOverridesApplied: applied || prev.roiOverridesApplied,
        preservedFromPrevious: true,
        confidence: Number(Math.max(0.70, prev.confidence * 0.95).toFixed(4)),
      };
    }

    // 5. Universal Baccarat fallback if B/P/T OCR cues OR Bead Plate/Big Road pixels are present
    const ocrCues = hasBaccaratOcrCues(ocrLines);
    const mergedProbeRois = mergeRois(DEFAULT_BACCARAT_ROIS, roiOverrides).rois;
    const roadmapPixels = hasBaccaratRoadmapPixels(frame, mergedProbeRois);

    if (ocrCues || roadmapPixels) {
      const { rois, applied } = mergeRois(DEFAULT_BACCARAT_ROIS, roiOverrides);
      const res = this.#buildResult({
        tableId: 'universal-baccarat',
        tableName: 'Bàn Baccarat (Tự động)',
        provider: 'universal',
        isCommissionFree: false,
        layout: { ...DEFAULT_BACCARAT_LAYOUT },
        rois,
        roiOverridesApplied: applied,
        confidence: ocrCues && roadmapPixels ? 0.85 : 0.75,
        universalMode: true,
        autoDiscovered: true,
        matchDetails: { universalMode: true, ocrCues, roadmapPixels },
      });
      this.activeTablesBySession.set(sessionKey, res);
      return res;
    }

    return {
      recognized: false,
      autoDiscovered: false,
      universalMode: false,
      tableId: 'unknown',
      tableName: 'Unknown Table',
      gameId: 'unknown',
      gameName: 'Unknown Table',
      provider: 'unknown',
      isCommissionFree: false,
      layout: null,
      rois: null,
      roiOverridesApplied: false,
      confidence: 0,
      reason: 'No Baccarat table, roadmap, or B/P/T scoreboard detected',
    };
  }

  #buildResult(fields) {
    return {
      recognized: true,
      autoDiscovered: Boolean(fields.autoDiscovered),
      universalMode: Boolean(fields.universalMode),
      tableId: fields.tableId,
      tableName: fields.tableName,
      gameId: fields.tableId,
      gameName: fields.tableName,
      provider: fields.provider,
      isCommissionFree: Boolean(fields.isCommissionFree),
      layout: fields.layout,
      rois: fields.rois,
      roiOverridesApplied: Boolean(fields.roiOverridesApplied),
      confidence: fields.confidence,
      matchDetails: fields.matchDetails ?? {},
    };
  }

  #scoreTitle(profile, text) {
    if (!text) return 0;
    for (const pat of profile.windowTitlePatterns ?? []) {
      if (pat instanceof RegExp && pat.test(text)) return 0.96;
    }
    const lower = text.toLowerCase();
    if (lower.includes(profile.tableId.toLowerCase())) return 0.95;
    if (lower.includes(profile.tableName.toLowerCase())) return 0.95;
    return 0;
  }

  #extractBaccaratTitle(text) {
    if (!text) return '';
    const m = text.match(/\b((?:speed\s+|sexy\s+|lightning\s+|no\s+commission\s+|vip\s+)?baccarat(?:\s+(?!-|google|chrome|edge|safari|firefox)[a-z0-9]{1,12}){0,2})\b/i);
    return m ? m[1].trim() : '';
  }
}
