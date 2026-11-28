import { computeMotionDelta, cropFrame, toGrayscale } from '../codec/image-codec.js';

export const SPIN_STATES = Object.freeze({
  IDLE: 'IDLE',
  SPINNING: 'SPINNING',
  SETTLING: 'SETTLING',
  CASCADING: 'CASCADING',
  RESULT_READY: 'RESULT_READY',
  BONUS_POPUP: 'BONUS_POPUP',
});

function computeReelSharpness(reelCrop) {
  const gray = toGrayscale(reelCrop);
  const w = reelCrop.width;
  const h = reelCrop.height;
  let sum = 0;
  let count = 0;
  const stepX = Math.max(1, Math.floor(w / 64));
  const stepY = Math.max(1, Math.floor(h / 48));
  for (let y = 1; y < h - 1; y += stepY) {
    for (let x = 1; x < w - 1; x += stepX) {
      const idx = y * w + x;
      const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
      const gy = Math.abs(gray[idx + w] - gray[idx - w]);
      sum += (gx + gy) * 0.5;
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

/**
 * Spin Lifecycle State Machine (`IDLE -> SPINNING -> SETTLING / CASCADING -> RESULT_READY -> BONUS_POPUP`),
 * performing motion-delta tracking, tumble/cascade spin aggregation, quality verification,
 * and standardized SpinObservation emission.
 */
export class SpinDataExtractor {
  /**
   * @param {{
   *   symbolRecognizer: import('../cv/symbol-recognizer.js').SymbolRecognizer,
   *   ocrEngine: import('../ocr/ocr-engine.js').OcrEngine,
   *   sessionId?: string,
   *   spinMotionThreshold?: number,
   *   spinChangedRatio?: number,
   *   settlingMotionThreshold?: number,
   *   settleFramesRequired?: number,
   *   cascadeSettleFrames?: number,
   *   minSymbolConfidence?: number,
   *   minOcrConfidence?: number,
   *   minOverallConfidence?: number,
   *   maxUnknownCells?: number,
   *   maxSettleRetries?: number,
   *   minSettleSharpness?: number
   * }} options
   */
  constructor(options) {
    if (!options?.symbolRecognizer || !options?.ocrEngine) {
      throw new Error('SpinDataExtractor requires symbolRecognizer and ocrEngine');
    }
    this.symbolRecognizer = options.symbolRecognizer;
    this.ocrEngine = options.ocrEngine;
    this.sessionId = options.sessionId ?? `session-${Date.now()}`;

    this.spinMotionThreshold = options.spinMotionThreshold ?? 0.045;
    this.spinChangedRatio = options.spinChangedRatio ?? 0.14;
    this.settlingMotionThreshold = options.settlingMotionThreshold ?? 0.025;
    this.explicitSettleFrames = options.settleFramesRequired !== undefined;
    this.settleFramesRequired = options.settleFramesRequired ?? 1;
    this.cascadeSettleFrames = options.cascadeSettleFrames ?? 2;

    this.minSymbolConfidence = options.minSymbolConfidence ?? 0.62;
    this.minOcrConfidence = options.minOcrConfidence ?? 0.60;
    this.minOverallConfidence = options.minOverallConfidence ?? 0.62;
    this.maxUnknownCells = options.maxUnknownCells ?? 0;
    this.maxSettleRetries = options.maxSettleRetries ?? 2;
    this.minSettleSharpness = options.minSettleSharpness ?? 10;

    this.state = SPIN_STATES.IDLE;
    this.spinIndex = 0;
    this.prevReelCrop = null;
    this.prevWasBlurred = false;
    this.settleCount = 0;
    this.settleRetries = 0;
    this.lastStableBalance = null;
    this.lastValidBetAmount = null;
    this.lastWinAmount = 0;
    this.pendingBalanceBefore = null;
    this.sawVisualSpinMotion = false;
    this.lastGameId = null;
    this.activeCascade = null;
  }

  /**
   * Merge pixel-level OCR results with external Windows.Media.Ocr `ocrLines`.
   */
  async #extractMergedOcr(frame, rois, ocrLines) {
    const lineRes = Array.isArray(ocrLines) && ocrLines.length > 0
      ? this.ocrEngine.extractFieldsFromOcrLines(ocrLines, frame.width, frame.height)
      : null;
    if (!frame?.data || frame.format === 'ocr') {
      if (!lineRes) {
        return {
          fields: {},
          values: {
            betAmount: null,
            winAmount: 0,
            balance: null,
            freeSpinCounter: 0,
            buyFeatureCost: 0,
            scatterCount: null,
          },
          meanOcrConfidence: 0,
          usedOcrLines: false,
        };
      }
      return { ...lineRes, usedOcrLines: Object.keys(lineRes.fields ?? {}).length > 0 };
    }
    const pixelRes = await this.ocrEngine.extractAllFields(frame, rois);

    if (!lineRes) {
      return { ...pixelRes, usedOcrLines: false };
    }

    const fieldNames = ['betAmount', 'winAmount', 'balance', 'freeSpinCounter', 'buyFeatureCost', 'scatterCount'];
    const mergedFields = {};
    for (const name of fieldNames) {
      const lField = lineRes.fields?.[name];
      const pField = pixelRes.fields?.[name];
      if (lField && lField.value !== null) {
        if (!pField || pField.value === null || lField.confidence >= pField.confidence) {
          mergedFields[name] = lField;
        } else {
          mergedFields[name] = pField;
        }
      } else if (pField) {
        mergedFields[name] = pField;
      }
    }

    const coreConfs = ['betAmount', 'winAmount', 'balance']
      .map((k) => mergedFields[k]?.confidence)
      .filter((c) => typeof c === 'number');
    const meanOcrConfidence = coreConfs.length > 0
      ? Number((coreConfs.reduce((a, b) => a + b, 0) / coreConfs.length).toFixed(4))
      : 0;

    return {
      fields: mergedFields,
      values: {
        betAmount: mergedFields.betAmount?.value ?? null,
        winAmount: mergedFields.winAmount?.value ?? 0,
        balance: mergedFields.balance?.value ?? null,
        freeSpinCounter: mergedFields.freeSpinCounter?.value ?? 0,
        buyFeatureCost: mergedFields.buyFeatureCost?.value ?? 0,
        scatterCount: mergedFields.scatterCount?.value ?? null,
      },
      meanOcrConfidence,
      usedOcrLines: Object.keys(lineRes.fields ?? {}).length > 0,
    };
  }

  /**
   * Process one sequential frame through the spin lifecycle state machine.
   * @param {{ frame: object, timestamp: string, platform?: string, sessionId?: string, duplicate?: boolean }} captured
   * @param {object} gameResult Output from GameDetector.detect()
   * @param {{
   *   forceEvaluate?: boolean,
   *   isBuyFeature?: boolean,
   *   isCascading?: boolean,
   *   settleFramesRequired?: number,
   *   ocrLines?: Array<{ text: string, x?: number, y?: number, width?: number, height?: number }>,
   *   sessionId?: string
   * }} [options]
   */
  async process(captured, gameResult, options = {}) {
    const activeSessionId = options.sessionId ?? captured.sessionId ?? this.sessionId;
    const ocrLines = options.ocrLines ?? null;
    const hasOcrLines = Array.isArray(ocrLines) && ocrLines.length > 0;
    const isOcrOnlyFrame = Boolean(!captured.frame?.data || captured.frame?.format === 'ocr');

    if (!gameResult?.recognized || gameResult.gameId === 'unknown') {
      return {
        state: this.state,
        accepted: false,
        rejected: true,
        rejectedReason: gameResult?.reason ?? 'Game not recognized',
        qualityFlags: ['unrecognized_game'],
        isCascading: this.state === SPIN_STATES.CASCADING,
        cascadeCount: this.activeCascade?.waves ?? 0,
        motionDelta: null,
        symbols: null,
        ocr: null,
        observation: null,
      };
    }

    if (this.lastGameId && this.lastGameId !== gameResult.gameId) {
      this.reset(gameResult.gameId);
    }
    this.lastGameId = gameResult.gameId;

    let reelCrop = null;
    let motionDelta = { mad: 0, changedRatio: 0 };
    let currentlyBlurred = false;
    let wasBlurred = false;

    if (!isOcrOnlyFrame) {
      reelCrop = cropFrame(captured.frame, gameResult.rois.reelGrid);
      motionDelta = this.prevReelCrop
        ? computeMotionDelta(this.prevReelCrop, reelCrop)
        : { mad: 0, changedRatio: 0 };
      const reelSharpness = computeReelSharpness(reelCrop);
      currentlyBlurred = reelSharpness < this.minSettleSharpness;
      wasBlurred = this.prevWasBlurred;
      this.prevReelCrop = reelCrop;
      this.prevWasBlurred = currentlyBlurred;
    }

    const ocrSpinCue = Boolean(
      options.isSpinning ||
      options.stateHint === SPIN_STATES.SPINNING ||
      (hasOcrLines && ocrLines.some((l) => /\b(spinning|rolling)\b|đang\s*quay|dang\s*quay/i.test(String(l?.text ?? ''))))
    );

    const isHighMotion = !isOcrOnlyFrame && (
      motionDelta.mad >= this.spinMotionThreshold ||
      motionDelta.changedRatio >= this.spinChangedRatio
    );
    const isLowMotion = isOcrOnlyFrame ? !ocrSpinCue : (motionDelta.mad < this.settlingMotionThreshold);
    const requiredSettleFrames = isOcrOnlyFrame
      ? (options.settleFramesRequired ?? 1)
      : (options.settleFramesRequired
        ?? (gameResult.isCascadingGame && !this.explicitSettleFrames
          ? this.cascadeSettleFrames
          : this.settleFramesRequired));

    // Transition from RESULT_READY / BONUS_POPUP on next frame
    if (this.state === SPIN_STATES.RESULT_READY || this.state === SPIN_STATES.BONUS_POPUP) {
      if (isHighMotion || ocrSpinCue) {
        this.#beginNewSpin(isHighMotion);
      } else {
        this.state = SPIN_STATES.IDLE;
        this.activeCascade = null;
        this.sawVisualSpinMotion = false;
      }
    }

    // Handle IDLE state
    if (this.state === SPIN_STATES.IDLE && !options.forceEvaluate) {
      if (ocrSpinCue || (isHighMotion && (!hasOcrLines || currentlyBlurred))) {
        this.#beginNewSpin(isHighMotion);
        return {
          state: this.state,
          accepted: true,
          rejected: false,
          qualityFlags: ['spin_started'],
          isCascading: false,
          cascadeCount: 0,
          motionDelta,
          symbols: null,
          ocr: null,
          observation: null,
        };
      }

      // First static baseline frame OR real balance/win delta check when ocrLines are supplied
      if (this.lastStableBalance === null || hasOcrLines) {
        const idleOcr = await this.#extractMergedOcr(captured.frame, gameResult.rois, ocrLines);
        if (idleOcr.values.betAmount !== null && idleOcr.values.betAmount > 0) {
          this.lastValidBetAmount = idleOcr.values.betAmount;
        }
        if (this.lastStableBalance === null) {
          if (idleOcr.values.balance !== null && idleOcr.meanOcrConfidence >= this.minOcrConfidence) {
            this.lastStableBalance = idleOcr.values.balance;
            this.lastWinAmount = idleOcr.values.winAmount ?? 0;
          }
          return {
            state: this.state,
            accepted: true,
            rejected: false,
            qualityFlags: ['baseline_captured'],
            isCascading: false,
            cascadeCount: 0,
            motionDelta,
            symbols: null,
            ocr: idleOcr,
            observation: null,
          };
        }

        // Balance or win delta detected directly from crisp auto-OCR frame (fast spin or low-FPS capture)
        const bal = idleOcr.values.balance;
        const win = idleOcr.values.winAmount ?? 0;
        const bet = idleOcr.values.betAmount;
        const balanceChanged = bal !== null && Math.abs(bal - this.lastStableBalance) >= 0.005;
        const winAppeared = win > 0 && this.lastWinAmount === 0;
        const isBetDeductionStart =
          isOcrOnlyFrame &&
          bal !== null &&
          bet !== null &&
          bet > 0 &&
          win === 0 &&
          Math.abs((this.lastStableBalance - bal) - bet) <= Math.max(0.05, bet * 0.05);

        if (isBetDeductionStart && !options.forceEvaluate) {
          // Bet was just deducted (reels spinning); wait for payout or next confirmation frame before emitting
          this.#beginNewSpin();
          return {
            state: this.state,
            accepted: true,
            rejected: false,
            qualityFlags: ['spin_started_bet_deducted'],
            isCascading: false,
            cascadeCount: 0,
            motionDelta,
            symbols: null,
            ocr: idleOcr,
            observation: null,
          };
        }

        if (!currentlyBlurred && bet !== null && bet > 0 && (balanceChanged || winAppeared) && idleOcr.meanOcrConfidence >= this.minOcrConfidence) {
          // If cascading game still shows active cascade without balance update, start cascade tracking instead of premature emit
          if (options.isCascading === true) {
            this.#beginNewSpin();
            this.state = SPIN_STATES.CASCADING;
            this.activeCascade.waves = 1;
            this.activeCascade.maxWinAmount = win;
            return {
              state: this.state,
              accepted: true,
              rejected: false,
              qualityFlags: ['cascade_in_progress'],
              isCascading: true,
              cascadeCount: 1,
              motionDelta,
              symbols: null,
              ocr: idleOcr,
              observation: null,
            };
          }
          // Fall through to full CV + OCR evaluation & SpinObservation emission
          this.pendingBalanceBefore = this.lastStableBalance;
        } else {
          if (win === 0) this.lastWinAmount = 0;
          if (isHighMotion) {
            this.#beginNewSpin();
            return {
              state: this.state,
              accepted: true,
              rejected: false,
              qualityFlags: ['spin_started'],
              isCascading: false,
              cascadeCount: 0,
              motionDelta,
              symbols: null,
              ocr: idleOcr,
              observation: null,
            };
          }
          return {
            state: this.state,
            accepted: true,
            rejected: false,
            qualityFlags: ['idle_no_motion'],
            isCascading: false,
            cascadeCount: 0,
            motionDelta,
            symbols: null,
            ocr: idleOcr,
            observation: null,
          };
        }
      } else {
        return {
          state: this.state,
          accepted: true,
          rejected: false,
          qualityFlags: ['idle_no_motion'],
          isCascading: false,
          cascadeCount: 0,
          motionDelta,
          symbols: null,
          ocr: null,
          observation: null,
        };
      }
    }

    // Handle SPINNING and CASCADING states
    if ((this.state === SPIN_STATES.SPINNING || this.state === SPIN_STATES.CASCADING) && !options.forceEvaluate) {
      if (options.isCascading === true) {
        this.state = SPIN_STATES.CASCADING;
        this.settleCount = 0;
        if (!currentlyBlurred) {
          await this.#recordCascadeWave(captured.frame, gameResult, ocrLines);
        }
        return {
          state: this.state,
          accepted: true,
          rejected: false,
          qualityFlags: ['cascade_in_progress'],
          isCascading: true,
          cascadeCount: this.activeCascade?.waves ?? 1,
          motionDelta,
          symbols: null,
          ocr: null,
          observation: null,
        };
      }

      // Check OCR balance/win settlement if ocrLines present and frame is crisp
      let settledByBalanceDelta = false;
      if (hasOcrLines && !currentlyBlurred && !ocrSpinCue && this.pendingBalanceBefore !== null) {
        const probeOcr = await this.#extractMergedOcr(captured.frame, gameResult.rois, ocrLines);
        const bal = probeOcr.values.balance;
        const win = probeOcr.values.winAmount ?? 0;
        if (bal !== null && (Math.abs(bal - this.pendingBalanceBefore) >= 0.005 || win > 0) && probeOcr.meanOcrConfidence >= this.minOcrConfidence) {
          settledByBalanceDelta = true;
        }
      }

      if (!isLowMotion && !(wasBlurred && !currentlyBlurred) && !settledByBalanceDelta) {
        if (isHighMotion) this.sawVisualSpinMotion = true;
        return {
          state: this.state,
          accepted: true,
          rejected: false,
          qualityFlags: [this.state === SPIN_STATES.CASCADING ? 'cascade_tumbling' : 'reels_in_motion'],
          isCascading: this.state === SPIN_STATES.CASCADING,
          cascadeCount: this.activeCascade?.waves ?? 0,
          motionDelta,
          symbols: null,
          ocr: null,
          observation: null,
        };
      }

      this.state = SPIN_STATES.SETTLING;
      this.settleCount = (isLowMotion || settledByBalanceDelta) ? 1 : 0;
      const effectiveReq = settledByBalanceDelta ? 1 : requiredSettleFrames;
      if (this.settleCount < effectiveReq) {
        if (!currentlyBlurred && gameResult.isCascadingGame) {
          await this.#recordCascadeWave(captured.frame, gameResult, ocrLines);
        }
        return {
          state: this.state,
          accepted: true,
          rejected: false,
          qualityFlags: ['awaiting_settle_stability'],
          isCascading: Boolean(gameResult.isCascadingGame && (this.activeCascade?.waves ?? 0) > 0),
          cascadeCount: this.activeCascade?.waves ?? 0,
          motionDelta,
          symbols: null,
          ocr: null,
          observation: null,
        };
      }
    } else if (this.state === SPIN_STATES.SETTLING && !options.forceEvaluate) {
      // If motion resumes or caller signals ongoing cascade during settle debounce, stay in the SAME spin!
      if (options.isCascading === true || isHighMotion) {
        this.state = SPIN_STATES.CASCADING;
        this.settleCount = 0;
        if (!currentlyBlurred) {
          await this.#recordCascadeWave(captured.frame, gameResult, ocrLines);
        } else if (this.activeCascade && this.activeCascade.waves === 0) {
          this.activeCascade.waves = 1;
        }
        return {
          state: this.state,
          accepted: true,
          rejected: false,
          qualityFlags: ['cascade_wave_detected'],
          isCascading: true,
          cascadeCount: this.activeCascade?.waves ?? 1,
          motionDelta,
          symbols: null,
          ocr: null,
          observation: null,
        };
      }

      this.settleCount += 1;
      if (this.settleCount < requiredSettleFrames) {
        if (!currentlyBlurred && gameResult.isCascadingGame) {
          await this.#recordCascadeWave(captured.frame, gameResult, ocrLines);
        }
        return {
          state: this.state,
          accepted: true,
          rejected: false,
          qualityFlags: ['awaiting_settle_stability'],
          isCascading: Boolean(gameResult.isCascadingGame && (this.activeCascade?.waves ?? 0) > 0),
          cascadeCount: this.activeCascade?.waves ?? 0,
          motionDelta,
          symbols: null,
          ocr: null,
          observation: null,
        };
      }
    }

    // Settled (or forceEvaluate): run CV (if pixel frame) + merged OCR and verify quality strictly before emitting
    const ocr = await this.#extractMergedOcr(captured.frame, gameResult.rois, ocrLines);
    const symbols = isOcrOnlyFrame
      ? {
          layout: gameResult.layout,
          reelGrid: [],
          cells: [],
          symbolsDetected: {},
          counts: {
            scatterCount: ocr.values.scatterCount ?? 0,
            wildCount: 0,
            bonusCount: 0,
            freeSpinSymbolCount: 0,
            unknownCount: 0,
          },
          meanConfidence: ocr.meanOcrConfidence,
          minConfidence: ocr.meanOcrConfidence,
          meanSharpness: 0,
          blurScore: 0,
          isBlurred: false,
        }
      : this.symbolRecognizer.recognizeGrid(captured.frame, {
          layout: gameResult.layout,
          reelGridRoi: gameResult.rois.reelGrid,
          gameId: gameResult.gameId,
        });

    const visualFallbackActive = Boolean(
      this.sawVisualSpinMotion &&
      !isOcrOnlyFrame &&
      !symbols.isBlurred &&
      this.lastValidBetAmount !== null &&
      this.lastValidBetAmount > 0 &&
      (ocr.values.betAmount === null || ocr.values.balance === null)
    );

    const verification = this.#verifyExtraction(symbols, ocr, {
      hasOcrLines: ocr.usedOcrLines,
      isOcrOnlyFrame,
      visualFallbackActive,
      universalMode: Boolean(gameResult.universalMode),
    });
    if (!verification.valid) {
      this.settleRetries += 1;
      if (this.settleRetries >= this.maxSettleRetries && !options.forceEvaluate) {
        this.state = SPIN_STATES.IDLE;
        this.settleRetries = 0;
        this.activeCascade = null;
        this.sawVisualSpinMotion = false;
      }
      return {
        state: this.state,
        accepted: false,
        rejected: true,
        rejectedReason: verification.reasons.join('; '),
        qualityFlags: verification.flags,
        isCascading: false,
        cascadeCount: this.activeCascade?.waves ?? 0,
        motionDelta,
        symbols,
        ocr,
        observation: null,
      };
    }

    // Valid settled result: emit ONE aggregated SpinObservation
    this.settleRetries = 0;
    this.spinIndex += 1;

    const cascadeSummary = this.activeCascade ?? {
      waves: 1,
      maxWinAmount: 0,
      peakScatterCount: 0,
    };
    const cascadeCount = Math.max(1, cascadeSummary.waves || 1);

    const betAmount = (ocr.values.betAmount !== null && ocr.values.betAmount > 0)
      ? ocr.values.betAmount
      : this.lastValidBetAmount;
    const winAmount = Math.max(ocr.values.winAmount ?? 0, cascadeSummary.maxWinAmount ?? 0);
    const balanceBefore = this.pendingBalanceBefore ?? this.lastStableBalance ?? (ocr.values.balance ?? 0);
    const balanceAfter = ocr.values.balance !== null
      ? ocr.values.balance
      : Math.max(0, Number((balanceBefore - betAmount + winAmount).toFixed(4)));
    const fsFieldConf = ocr.fields?.freeSpinCounter?.confidence ?? 0;
    const buyFieldConf = ocr.fields?.buyFeatureCost?.confidence ?? 0;
    const freeSpinCount = (visualFallbackActive || fsFieldConf < this.minOcrConfidence)
      ? 0
      : (ocr.values.freeSpinCounter ?? 0);
    const buyFeatureCost = (gameResult.hasBuyFeature === false || visualFallbackActive || buyFieldConf < this.minOcrConfidence)
      ? 0
      : (ocr.values.buyFeatureCost ?? 0);
    const scatterCount = Math.max(
      ocr.values.scatterCount ?? 0,
      symbols.counts.scatterCount,
      cascadeSummary.peakScatterCount ?? 0
    );

    const isFreeSpin = freeSpinCount > 0;
    const balanceDelta = balanceBefore - balanceAfter;
    const expectedBuyDelta = buyFeatureCost - winAmount;
    const isBuyFeature = Boolean(
      gameResult.hasBuyFeature !== false && (
        options.isBuyFeature ||
        (buyFeatureCost > 0 && Math.abs(balanceDelta - expectedBuyDelta) <= Math.max(0.5, betAmount * 0.1))
      )
    );

    const trustedCvTriggers = !gameResult.universalMode || symbols.meanConfidence >= 0.80;
    const hasBonusTrigger =
      (ocr.values.scatterCount ?? 0) >= 3 ||
      (trustedCvTriggers && (scatterCount >= 3 || symbols.counts.bonusCount >= 3)) ||
      isFreeSpin;

    this.state = hasBonusTrigger ? SPIN_STATES.BONUS_POPUP : SPIN_STATES.RESULT_READY;
    this.lastStableBalance = balanceAfter;
    this.lastValidBetAmount = betAmount;
    this.lastWinAmount = winAmount;
    this.pendingBalanceBefore = null;
    this.activeCascade = null;
    const usedVisualFallback = visualFallbackActive;
    this.sawVisualSpinMotion = false;

    const qualityFlags = cascadeCount > 1
      ? ['verified_spin_result', 'cascade_aggregated']
      : ['verified_spin_result'];
    if (ocr.usedOcrLines) {
      qualityFlags.push('auto_ocr_merged');
    }
    if (usedVisualFallback) {
      qualityFlags.push('visual_motion_fallback');
    }

    const observation = {
      sessionId: activeSessionId,
      gameId: gameResult.gameId,
      gameName: gameResult.gameName,
      provider: gameResult.provider,
      spinIndex: this.spinIndex,
      timestamp: captured.timestamp,
      betAmount,
      winAmount,
      balanceBefore,
      balanceAfter,
      reelGrid: symbols.reelGrid,
      symbolsDetected: symbols.symbolsDetected,
      scatterCount,
      wildCount: symbols.counts.wildCount,
      bonusCount: symbols.counts.bonusCount,
      freeSpinCount,
      isFreeSpin,
      buyFeatureCost,
      isBuyFeature,
      cascadeCount,
      recognitionConfidence: verification.overallConfidence,
      source: isOcrOnlyFrame
        ? (captured.platform === 'ios' ? 'ios-ocr' : 'auto-ocr')
        : (ocr.usedOcrLines ? 'auto-ocr' : (usedVisualFallback ? 'vision-motion' : (captured.platform ?? 'vision'))),
    };

    return {
      state: this.state,
      accepted: true,
      rejected: false,
      qualityFlags,
      isCascading: false,
      cascadeCount,
      motionDelta,
      symbols,
      ocr,
      observation,
    };
  }

  #beginNewSpin(isVisualMotion = false) {
    this.state = SPIN_STATES.SPINNING;
    this.pendingBalanceBefore = this.lastStableBalance;
    this.sawVisualSpinMotion = Boolean(isVisualMotion);
    this.settleCount = 0;
    this.settleRetries = 0;
    this.activeCascade = {
      waves: 0,
      maxWinAmount: 0,
      peakScatterCount: 0,
    };
  }

  async #recordCascadeWave(frame, gameResult, ocrLines = null) {
    if (!this.activeCascade) {
      this.activeCascade = { waves: 0, maxWinAmount: 0, peakScatterCount: 0 };
    }
    this.activeCascade.waves += 1;
    const ocr = await this.#extractMergedOcr(frame, gameResult.rois, ocrLines);
    if (frame?.data && frame.format !== 'ocr') {
      const symbols = this.symbolRecognizer.recognizeGrid(frame, {
        layout: gameResult.layout,
        reelGridRoi: gameResult.rois.reelGrid,
        gameId: gameResult.gameId,
      });
      if (!symbols.isBlurred && symbols.meanConfidence >= this.minSymbolConfidence) {
        this.activeCascade.peakScatterCount = Math.max(
          this.activeCascade.peakScatterCount,
          symbols.counts.scatterCount
        );
      }
    }
    if (typeof ocr.values.scatterCount === 'number' && Number.isFinite(ocr.values.scatterCount)) {
      this.activeCascade.peakScatterCount = Math.max(
        this.activeCascade.peakScatterCount,
        ocr.values.scatterCount
      );
    }
    if (ocr.values.winAmount !== null && ocr.meanOcrConfidence >= this.minOcrConfidence) {
      this.activeCascade.maxWinAmount = Math.max(
        this.activeCascade.maxWinAmount,
        ocr.values.winAmount
      );
    }
  }

  #verifyExtraction(symbols, ocr, context = {}) {
    const flags = [];
    const reasons = [];
    const hasOcrLines = Boolean(context.hasOcrLines);
    const isOcrOnlyFrame = Boolean(context.isOcrOnlyFrame);
    const visualFallbackActive = Boolean(context.visualFallbackActive);
    const universalMode = Boolean(context.universalMode);

    if (symbols.isBlurred) {
      flags.push('motion_blur_detected');
      reasons.push(`Reel grid motion blur detected (sharpness=${symbols.meanSharpness})`);
    }
    if (!hasOcrLines && !isOcrOnlyFrame && !universalMode) {
      if (symbols.meanConfidence < this.minSymbolConfidence) {
        flags.push('low_symbol_confidence');
        reasons.push(`Symbol confidence ${symbols.meanConfidence} < ${this.minSymbolConfidence}`);
      }
      if (symbols.counts.unknownCount > this.maxUnknownCells) {
        flags.push('unknown_symbols_present');
        reasons.push(`${symbols.counts.unknownCount} unrecognized reel cells`);
      }
    }

    if (!visualFallbackActive) {
      if (ocr.values.betAmount === null || ocr.values.betAmount <= 0) {
        flags.push('invalid_bet_ocr');
        reasons.push('Bet amount OCR missing or non-positive');
      }
      if (ocr.values.balance === null || ocr.values.balance < 0) {
        flags.push('invalid_balance_ocr');
        reasons.push('Balance OCR missing or negative');
      }
      if (ocr.meanOcrConfidence < this.minOcrConfidence) {
        flags.push('low_ocr_confidence');
        reasons.push(`OCR confidence ${ocr.meanOcrConfidence} < ${this.minOcrConfidence}`);
      }
    }

    const cvWeight = isOcrOnlyFrame
      ? 0
      : (hasOcrLines || universalMode || visualFallbackActive) && symbols.meanConfidence < this.minSymbolConfidence
        ? 0.15
        : 0.58;
    const ocrEffectiveConf = visualFallbackActive
      ? Math.max(0.70, ocr.meanOcrConfidence || 0.70)
      : ocr.meanOcrConfidence;
    const symbolEffectiveConf = (universalMode && !symbols.isBlurred && symbols.meanConfidence < this.minSymbolConfidence)
      ? 0.72
      : symbols.meanConfidence;
    const ocrWeight = 1 - cvWeight;
    const overallConfidence = Number(
      (cvWeight * symbolEffectiveConf + ocrWeight * ocrEffectiveConf).toFixed(4)
    );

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

  reset(nextGameId = null) {
    this.state = SPIN_STATES.IDLE;
    this.prevReelCrop = null;
    this.prevWasBlurred = false;
    this.settleCount = 0;
    this.settleRetries = 0;
    this.lastStableBalance = null;
    this.lastValidBetAmount = null;
    this.lastWinAmount = 0;
    this.pendingBalanceBefore = null;
    this.sawVisualSpinMotion = false;
    this.lastGameId = nextGameId;
    this.activeCascade = null;
  }
}
