import { cropFrame } from '../codec/image-codec.js';

/**
 * Default slot game profiles with window title patterns, visual color-layout
 * fingerprints, reel grid dimensions, mechanics metadata, and normalized UI ROIs.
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
        // Top header banner (deep royal indigo/navy)
        { roi: { x: 0.05, y: 0.02, width: 0.9, height: 0.08 }, rgb: [22, 28, 64], tolerance: 55 },
        // Bottom HUD control bar (charcoal slate)
        { roi: { x: 0.05, y: 0.86, width: 0.9, height: 0.12 }, rgb: [18, 22, 34], tolerance: 55 },
        // Reel frame background (dark mahogany/obsidian)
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
        // Olympus purple-gold sky header
        { roi: { x: 0.1, y: 0.02, width: 0.8, height: 0.08 }, rgb: [74, 38, 112], tolerance: 60 },
        // Dark marble HUD footer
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
      /mahjong\s*ways/i,
      /đường\s*mạt\s*chược/i,
      /duong\s*mat\s*chuoc/i,
      /pg\s*soft.*mahjong/i,
      /pg-mahjong/i,
    ],
    visualSignature: {
      minAspect: 0.45,
      maxAspect: 2.1,
      colorAnchors: [
        // Emerald jade header
        { roi: { x: 0.1, y: 0.02, width: 0.8, height: 0.08 }, rgb: [16, 78, 56], tolerance: 60 },
        // Deep jade/black footer
        { roi: { x: 0.05, y: 0.86, width: 0.9, height: 0.12 }, rgb: [14, 34, 28], tolerance: 60 },
      ],
    },
    rois: {
      reelGrid: { x: 0.14, y: 0.18, width: 0.72, height: 0.62 },
      betAmount: { x: 0.12, y: 0.87, width: 0.18, height: 0.09 },
      winAmount: { x: 0.41, y: 0.87, width: 0.18, height: 0.09 },
      balance: { x: 0.70, y: 0.87, width: 0.20, height: 0.09 },
      freeSpinCounter: { x: 0.78, y: 0.03, width: 0.16, height: 0.07 },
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
        // Crimson-gold casino header
        { roi: { x: 0.1, y: 0.02, width: 0.8, height: 0.08 }, rgb: [96, 18, 28], tolerance: 60 },
        // Dark velvet footer
        { roi: { x: 0.05, y: 0.86, width: 0.9, height: 0.12 }, rgb: [30, 14, 20], tolerance: 60 },
      ],
    },
    rois: {
      reelGrid: { x: 0.15, y: 0.18, width: 0.70, height: 0.62 },
      betAmount: { x: 0.12, y: 0.87, width: 0.18, height: 0.09 },
      winAmount: { x: 0.41, y: 0.87, width: 0.18, height: 0.09 },
      balance: { x: 0.70, y: 0.87, width: 0.20, height: 0.09 },
      freeSpinCounter: { x: 0.78, y: 0.03, width: 0.16, height: 0.07 },
    },
  },
];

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
 * Identifies active slot games from window title patterns + visual color-layout fingerprints,
 * and supports explicit `gameHint` + per-frame `roiOverrides` for live browser/desktop capture.
 * Never guesses across games when confidence is low or signals conflict.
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
   * Detect the active slot game for a decoded RGBA frame + optional window title, gameHint, and roiOverrides.
   * @param {{ width: number, height: number, data: Uint8Array }} frame
   * @param {{ windowTitle?: string, gameHint?: string, hintedGameId?: string, roiOverrides?: Record<string, object> }} [context]
   */
  detect(frame, context = {}) {
    const windowTitle = String(context.windowTitle ?? '').trim();
    const ocrText = Array.isArray(context.ocrLines)
      ? context.ocrLines.map((l) => String(l?.text ?? '')).join(' ')
      : '';
    const titleAndPageText = [windowTitle, ocrText].filter(Boolean).join(' ');
    const rawHint = String(context.gameHint ?? context.hintedGameId ?? '').trim();
    const roiOverrides = context.roiOverrides ?? null;
    const aspect = frame.height > 0 ? frame.width / frame.height : 0;

    // Explicit user game selection (e.g. from browser getDisplayMedia UI selector)
    if (rawHint && rawHint.toLowerCase() !== 'auto' && rawHint.toLowerCase() !== 'unknown') {
      const hintedProfile = this.getProfile(rawHint);
      if (hintedProfile) {
        const visualResult = this.#scoreVisual(hintedProfile, frame, aspect);
        const { rois, applied } = mergeRois(hintedProfile.rois, roiOverrides);
        const conf = Number((0.72 + 0.28 * visualResult.score).toFixed(4));
        return {
          recognized: true,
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
      }
    }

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

    if (!best || best.conflict || !best.aspectOk || best.score < this.minConfidence) {
      return {
        recognized: false,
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
        confidence: best ? Number(Math.min(best.score, 0.49).toFixed(4)) : 0,
        reason: best?.conflict
          ? 'Window title and visual layout fingerprint conflict'
          : 'No game profile met minimum detection confidence',
        candidates: candidates.slice(0, 3).map((c) => ({
          gameId: c.profile.gameId,
          score: c.score,
          titleScore: c.titleScore,
          visualScore: c.visualScore,
        })),
      };
    }

    const margin = second ? best.score - second.score : 1;
    if (margin < this.minMargin) {
      return {
        recognized: false,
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
        confidence: Number((best.score * 0.5).toFixed(4)),
        reason: `Ambiguous game match between ${best.profile.gameId} and ${second.profile.gameId}`,
        candidates: candidates.slice(0, 3).map((c) => ({
          gameId: c.profile.gameId,
          score: c.score,
        })),
      };
    }

    const { rois, applied } = mergeRois(best.profile.rois, roiOverrides);

    return {
      recognized: true,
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
