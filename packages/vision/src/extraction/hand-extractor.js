import { RoadmapRecognizer } from '../cv/roadmap-recognizer.js';

export const HAND_STATES = Object.freeze({
  IDLE: 'IDLE',
  BETTING: 'BETTING',
  DEALING: 'DEALING',
  SETTLED: 'SETTLED',
});

/**
 * Baccarat Hand Lifecycle State Machine (`IDLE -> BETTING -> DEALING -> SETTLED`),
 * tracking scoreboard `Total` / `B/P/T` increments, Bead Plate & Big Road cell additions,
 * and balance deltas to emit validated `BaccaratHandObservation` objects.
 */
export class HandDataExtractor {
  /**
   * @param {{
   *   roadmapRecognizer: RoadmapRecognizer,
   *   ocrEngine: import('../ocr/ocr-engine.js').OcrEngine,
   *   sessionId?: string,
   *   minOcrConfidence?: number,
   *   minRoadmapConfidence?: number,
   *   minOverallConfidence?: number
   * }} options
   */
  constructor(options) {
    if (!options?.roadmapRecognizer || !options?.ocrEngine) {
      throw new Error('HandDataExtractor requires roadmapRecognizer and ocrEngine');
    }
    this.roadmapRecognizer = options.roadmapRecognizer;
    this.ocrEngine = options.ocrEngine;
    this.sessionId = options.sessionId ?? `bacc-session-${Date.now()}`;

    this.minOcrConfidence = options.minOcrConfidence ?? 0.55;
    this.minRoadmapConfidence = options.minRoadmapConfidence ?? 0.58;
    this.minOverallConfidence = options.minOverallConfidence ?? 0.58;

    this.state = HAND_STATES.IDLE;
    this.handIndex = 0;
    this.lastTableId = null;
    this.lastShoeId = null;
    this.lastRoadmap = null;
    this.lastCounts = null; // { B, P, T, total, handNumber }
    this.lastStableBalance = null;
    this.lastValidBetAmount = 0;
    this.pendingBalanceBefore = null;
  }

  /**
   * Process a sequential frame (PNG/RGBA or pixel-free `format: 'ocr'`) and emit a
   * `BaccaratHandObservation` whenever a new hand settles.
   * @param {{ frame: object, timestamp: string, platform?: string, sessionId?: string }} captured
   * @param {object} tableResult Output from GameDetector.detect()
   * @param {{
   *   ocrLines?: Array<{ text: string, x?: number, y?: number, width?: number, height?: number }>,
   *   stateHint?: string,
   *   betSide?: 'B'|'P'|'T'|null,
   *   sessionId?: string
   * }} [options]
   */
  async process(captured, tableResult, options = {}) {
    const activeSessionId = options.sessionId ?? captured.sessionId ?? this.sessionId;
    const ocrLines = Array.isArray(options.ocrLines) ? options.ocrLines : null;
    const hasOcrLines = Boolean(ocrLines && ocrLines.length > 0);
    const isOcrOnly = Boolean(!captured.frame?.data || captured.frame?.format === 'ocr');

    if (!tableResult?.recognized || tableResult.tableId === 'unknown') {
      return {
        state: this.state,
        accepted: false,
        rejected: true,
        rejectedReason: tableResult?.reason ?? 'Baccarat table not recognized',
        qualityFlags: ['unrecognized_table'],
        roadmap: null,
        ocr: null,
        observation: null,
      };
    }

    if (this.lastTableId && this.lastTableId !== tableResult.tableId) {
      this.reset(tableResult.tableId);
    }
    this.lastTableId = tableResult.tableId;

    // 1. Run Roadmap CV (on pixel frames) & Baccarat OCR (ocrLines merged with pixel ROIs)
    const roadmap = isOcrOnly
      ? null
      : this.roadmapRecognizer.recognize(captured.frame, {
          rois: tableResult.rois,
          layout: tableResult.layout,
        });

    if (roadmap?.isBlurred) {
      return {
        state: this.state,
        accepted: false,
        rejected: true,
        rejectedReason: `Roadmap image blurred (sharpness=${roadmap.meanSharpness})`,
        qualityFlags: ['motion_blur_detected'],
        roadmap,
        ocr: null,
        observation: null,
      };
    }

    const ocr = await this.#extractMergedBaccaratOcr(captured.frame, tableResult.rois, ocrLines, isOcrOnly);

    // Track shoe changes (e.g. shoeId changed or totalHands reset to <= 1 from >= 3)
    const shoeId = ocr.values.shoeId ?? this.lastShoeId ?? `shoe-${tableResult.tableId}`;
    const ocrTotal = ocr.values.totalHands;
    const gridTotal = roadmap?.detectedTotalFromGrid ?? null;
    const effectiveTotal = ocrTotal ?? gridTotal;

    if (
      (this.lastShoeId && ocr.values.shoeId && ocr.values.shoeId !== this.lastShoeId) ||
      (this.lastCounts && effectiveTotal !== null && this.lastCounts.total >= 3 && effectiveTotal <= 1)
    ) {
      this.lastRoadmap = null;
      this.lastCounts = null;
      this.state = HAND_STATES.IDLE;
    }
    this.lastShoeId = shoeId;

    const currentCounts = {
      B: ocr.values.bankerCount ?? roadmap?.counts?.B ?? null,
      P: ocr.values.playerCount ?? roadmap?.counts?.P ?? null,
      T: ocr.values.tieCount ?? roadmap?.counts?.T ?? null,
      total: effectiveTotal,
      handNumber: ocr.values.handNumber ?? null,
    };

    if (ocr.values.betAmount !== null && ocr.values.betAmount > 0) {
      this.lastValidBetAmount = ocr.values.betAmount;
    }

    // 2. Capture initial baseline frame cleanly without emitting a phantom hand
    if (!this.lastCounts && !this.lastRoadmap) {
      this.lastCounts = currentCounts;
      this.lastRoadmap = roadmap;
      if (ocr.values.balance !== null) {
        this.lastStableBalance = ocr.values.balance;
      }
      this.state = HAND_STATES.IDLE;
      return {
        state: this.state,
        accepted: true,
        rejected: false,
        qualityFlags: ['baseline_captured'],
        roadmap,
        ocr,
        observation: null,
      };
    }

    // 3. Check for explicit BETTING / DEALING phase transitions
    const ocrPhaseCue = this.#detectPhaseCue(ocrLines, options.stateHint);
    const roadmapDiff = roadmap ? RoadmapRecognizer.diff(this.lastRoadmap, roadmap) : null;
    const hasNewHand = this.#detectNewHand(currentCounts, roadmapDiff, ocr);

    if (!hasNewHand.settled) {
      if (ocr.values.balance !== null && this.lastStableBalance !== null) {
        const bet = ocr.values.betAmount ?? this.lastValidBetAmount;
        if (bet > 0 && Math.abs((this.lastStableBalance - ocr.values.balance) - bet) <= Math.max(0.5, bet * 0.1)) {
          if (this.pendingBalanceBefore === null) {
            this.pendingBalanceBefore = this.lastStableBalance;
          }
          this.state = HAND_STATES.BETTING;
        }
      }
      if (ocrPhaseCue === HAND_STATES.BETTING || ocrPhaseCue === HAND_STATES.DEALING) {
        this.state = ocrPhaseCue;
        if (this.pendingBalanceBefore === null && this.lastStableBalance !== null) {
          this.pendingBalanceBefore = this.lastStableBalance;
        }
      } else if (this.state === HAND_STATES.SETTLED) {
        this.state = HAND_STATES.IDLE;
      }

      return {
        state: this.state,
        accepted: true,
        rejected: false,
        qualityFlags: [this.state === HAND_STATES.IDLE ? 'awaiting_next_hand' : `phase_${this.state.toLowerCase()}`],
        roadmap,
        ocr,
        observation: null,
      };
    }

    // 4. Verify quality & consistency of settled hand before emitting
    const verification = this.#verifySettledHand(hasNewHand, roadmap, ocr, isOcrOnly, hasOcrLines);
    if (!verification.valid) {
      return {
        state: this.state,
        accepted: false,
        rejected: true,
        rejectedReason: verification.reasons.join('; '),
        qualityFlags: verification.flags,
        roadmap,
        ocr,
        observation: null,
      };
    }

    // 5. Valid new hand settled -> emit standardized BaccaratHandObservation
    this.handIndex += 1;
    this.state = HAND_STATES.SETTLED;

    const betAmount = ocr.values.betAmount ?? this.lastValidBetAmount ?? 0;
    const winAmount = ocr.values.winAmount ?? 0;
    const balanceBefore = this.pendingBalanceBefore ?? this.lastStableBalance ?? ocr.values.balance ?? null;
    const balanceAfter = ocr.values.balance ?? (
      balanceBefore !== null ? Math.max(0, Number((balanceBefore - betAmount + winAmount).toFixed(4))) : null
    );

    const lastBeadCell = roadmap?.beadPlateCells?.filter((c) => c.outcome).slice(-1)[0] ?? null;
    const sideEvents = {
      bankerPair: Boolean(lastBeadCell?.bankerPair),
      playerPair: Boolean(lastBeadCell?.playerPair),
      superSix: Boolean(tableResult.isCommissionFree && hasNewHand.outcome === 'B' && winAmount > 0 && betAmount > 0 && Math.abs(winAmount - betAmount * 1.5) < betAmount * 0.2),
    };

    const source = isOcrOnly
      ? (captured.platform === 'ios' ? 'ios-ocr' : 'auto-ocr')
      : (hasNewHand.via === 'roadmap-cv' && !hasOcrLines ? 'roadmap-cv' : 'auto-ocr');

    const observation = {
      sessionId: activeSessionId,
      tableId: tableResult.tableId,
      tableName: ocr.values.tableName ?? tableResult.tableName,
      shoeId,
      handIndex: ocr.values.handNumber ?? currentCounts.total ?? this.handIndex,
      timestamp: captured.timestamp,
      outcome: hasNewHand.outcome,
      betSide: options.betSide ?? ocr.values.betSide ?? null,
      betAmount,
      winAmount,
      balanceBefore,
      balanceAfter,
      isCommissionFree: Boolean(tableResult.isCommissionFree),
      sideEvents,
      cardsObserved: ocr.values.cardsObserved ?? [],
      recognitionConfidence: verification.overallConfidence,
      source,
    };

    this.lastCounts = currentCounts;
    this.lastRoadmap = roadmap;
    if (balanceAfter !== null) {
      this.lastStableBalance = balanceAfter;
    }
    this.pendingBalanceBefore = null;

    const qualityFlags = ['verified_hand_settled', `detected_via_${hasNewHand.via}`];
    if (ocr.values.tieBetWarning) qualityFlags.push('tie_bet_warning');

    return {
      state: this.state,
      accepted: true,
      rejected: false,
      qualityFlags,
      roadmap,
      ocr,
      observation,
    };
  }

  #detectPhaseCue(ocrLines, stateHint) {
    if (stateHint && HAND_STATES[stateHint]) return HAND_STATES[stateHint];
    if (!Array.isArray(ocrLines)) return null;
    for (const l of ocrLines) {
      const t = String(l?.text ?? '').toLowerCase();
      if (/đang\s*chia|dealing|no\s*more\s*bets|ngừng\s*cược/i.test(t)) return HAND_STATES.DEALING;
      if (/đặt\s*cược|place\s*your\s*bets|betting/i.test(t)) return HAND_STATES.BETTING;
    }
    return null;
  }

  #detectNewHand(curr, roadmapDiff, ocr) {
    const prev = this.lastCounts ?? {};

    // Check scoreboard counter deltas (B/P/T)
    const dB = (curr.B !== null && prev.B !== null) ? curr.B - prev.B : 0;
    const dP = (curr.P !== null && prev.P !== null) ? curr.P - prev.P : 0;
    const dT = (curr.T !== null && prev.T !== null) ? curr.T - prev.T : 0;
    const sumDelta = dB + dP + dT;

    let countOutcome = null;
    if (dB === 1 && dP === 0 && dT === 0) countOutcome = 'B';
    else if (dP === 1 && dB === 0 && dT === 0) countOutcome = 'P';
    else if (dT === 1 && dB === 0 && dP === 0) countOutcome = 'T';

    // Check Bead Plate / Big Road CV deltas
    let cvOutcome = null;
    if (roadmapDiff && roadmapDiff.newOutcomes.length >= 1) {
      cvOutcome = roadmapDiff.newOutcomes[roadmapDiff.newOutcomes.length - 1];
    }

    const totalDelta = (curr.total !== null && prev.total !== null) ? curr.total - prev.total : 0;
    const handNumDelta = (curr.handNumber !== null && prev.handNumber !== null) ? curr.handNumber - prev.handNumber : 0;

    // Cross-check conflict between CV and OCR counts if both detected a change
    if (cvOutcome && countOutcome && cvOutcome !== countOutcome) {
      return {
        settled: true,
        outcome: null,
        conflict: `Roadmap CV outcome (${cvOutcome}) contradicts scoreboard delta (${countOutcome})`,
        via: 'conflict',
      };
    }

    if (cvOutcome && (roadmapDiff.beadDelta >= 1 || roadmapDiff.bigRoadDelta >= 1)) {
      return { settled: true, outcome: cvOutcome, via: 'roadmap-cv' };
    }
    if (countOutcome && (totalDelta >= 1 || sumDelta === 1 || handNumDelta >= 1)) {
      return { settled: true, outcome: countOutcome, via: 'scoreboard-ocr' };
    }
    if (ocr.values.explicitOutcome && (totalDelta >= 1 || handNumDelta >= 1 || (ocr.values.balance !== null && this.lastStableBalance !== null && ocr.values.balance !== this.lastStableBalance))) {
      return { settled: true, outcome: ocr.values.explicitOutcome, via: 'explicit-ocr' };
    }

    return { settled: false, outcome: null, via: null };
  }

  #verifySettledHand(detected, roadmap, ocr, isOcrOnly, hasOcrLines) {
    const flags = [];
    const reasons = [];

    if (detected.conflict) {
      flags.push('cv_ocr_mismatch');
      reasons.push(detected.conflict);
    }
    if (!['B', 'P', 'T'].includes(detected.outcome)) {
      flags.push('missing_outcome');
      reasons.push('Unable to determine unambiguous B/P/T outcome');
    }

    const roadmapConf = roadmap?.confidence ?? 0;
    const ocrConf = ocr?.meanOcrConfidence ?? 0;

    if (!isOcrOnly && detected.via === 'roadmap-cv' && roadmapConf < this.minRoadmapConfidence) {
      flags.push('low_roadmap_confidence');
      reasons.push(`Roadmap CV confidence ${roadmapConf} < ${this.minRoadmapConfidence}`);
    }
    if ((isOcrOnly || hasOcrLines) && ocrConf < this.minOcrConfidence) {
      flags.push('low_ocr_confidence');
      reasons.push(`OCR confidence ${ocrConf} < ${this.minOcrConfidence}`);
    }

    const overallConfidence = isOcrOnly
      ? Number(ocrConf.toFixed(4))
      : Number((hasOcrLines ? 0.55 * roadmapConf + 0.45 * ocrConf : Math.max(roadmapConf, 0.7 * roadmapConf + 0.3 * ocrConf)).toFixed(4));

    if (overallConfidence < this.minOverallConfidence) {
      flags.push('low_overall_confidence');
      reasons.push(`Overall confidence ${overallConfidence} < ${this.minOverallConfidence}`);
    }

    return {
      valid: reasons.length === 0,
      flags,
      reasons,
      overallConfidence,
    };
  }

  async #extractMergedBaccaratOcr(frame, rois, ocrLines, isOcrOnly) {
    const lineRes = Array.isArray(ocrLines) && ocrLines.length > 0
      ? this.ocrEngine.extractBaccaratFieldsFromOcrLines(ocrLines, frame.width, frame.height)
      : null;

    if (isOcrOnly) {
      return lineRes
        ? { ...lineRes, usedOcrLines: true }
        : {
            fields: {},
            values: {
              tableName: null,
              shoeId: null,
              handNumber: null,
              bankerCount: null,
              playerCount: null,
              tieCount: null,
              totalHands: null,
              betAmount: null,
              winAmount: 0,
              balance: null,
              betSide: null,
              tieBetWarning: false,
              explicitOutcome: null,
              cardsObserved: [],
            },
            meanOcrConfidence: 0,
            usedOcrLines: false,
          };
    }

    const pixelRes = await this.ocrEngine.extractBaccaratFields(frame, rois);
    if (!lineRes) {
      return { ...pixelRes, usedOcrLines: false };
    }

    const mergedValues = { ...pixelRes.values };
    for (const [k, v] of Object.entries(lineRes.values)) {
      if (v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0)) {
        mergedValues[k] = v;
      }
    }

    const meanOcrConfidence = Math.max(lineRes.meanOcrConfidence, pixelRes.meanOcrConfidence);
    return {
      fields: { ...pixelRes.fields, ...lineRes.fields },
      values: mergedValues,
      meanOcrConfidence: Number(meanOcrConfidence.toFixed(4)),
      usedOcrLines: true,
    };
  }

  reset(nextTableId = null) {
    this.state = HAND_STATES.IDLE;
    this.lastTableId = nextTableId;
    this.lastShoeId = null;
    this.lastRoadmap = null;
    this.lastCounts = null;
    this.lastStableBalance = null;
    this.lastValidBetAmount = 0;
    this.pendingBalanceBefore = null;
  }
}
