/**
 * @fileoverview Core typedefs, enums, and runtime schema validators for @slot-intel/core.
 */

export const RECOMMENDATION_STATUSES = Object.freeze([
  'GIỮ NGUYÊN',
  'GIẢM CƯỢC',
  'CÂN NHẮC TĂNG',
  'KHÔNG NÊN MUA BONUS',
  'DỪNG PHIÊN'
]);

export const SIMPLE_BET_ACTIONS = Object.freeze([
  'NÂNG TIỀN',
  'GIẢM TIỀN',
  'GIỮ NGUYÊN',
  'DỪNG CHƠI'
]);

export const BUY_BONUS_DECISIONS = Object.freeze([
  'KHÔNG NÊN MUA HŨ',
  'CHƯA ĐỦ DỮ LIỆU MUA HŨ',
  'CÓ THỂ CÂN NHẮC MUA HŨ',
  'GAME KHÔNG CÓ MUA HŨ'
]);

export const DATA_ADEQUACY_LEVELS = Object.freeze([
  'INSUFFICIENT',
  'LOW',
  'MODERATE',
  'ADEQUATE'
]);

export const OBSERVATION_SOURCES = Object.freeze([
  'vision',
  'manual',
  'replay',
  'backtest',
  'api'
]);

export const INDETERMINABLE_FACTORS_DEFAULT = Object.freeze([
  'Trạng thái bộ sinh số ngẫu nhiên (RNG seed / PRNG state) nội bộ của máy chủ trò chơi',
  'Bảng trọng số dải cuộn ảo (virtual reel strip weights) chưa công bố',
  'Biến động độc lập của từng vòng quay tương lai (mỗi vòng quay RNG là độc lập)',
  'Thay đổi cấu hình phía máy chủ hoặc xác suất kích hoạt ngẫu nhiên ẩn'
]);

/**
 * Custom error for schema and invariant validation failures.
 */
export class ValidationError extends Error {
  /**
   * @param {string} message
   * @param {string} [field]
   */
  constructor(message, field) {
    super(message);
    this.name = 'ValidationError';
    this.field = field ?? null;
  }
}

/**
 * @typedef {'GIỮ NGUYÊN' | 'GIẢM CƯỢC' | 'CÂN NHẮC TĂNG' | 'KHÔNG NÊN MUA BONUS' | 'DỪNG PHIÊN'} RecommendationStatus
 */

/**
 * @typedef {'INSUFFICIENT' | 'LOW' | 'MODERATE' | 'ADEQUATE'} DataAdequacyLevel
 */

/**
 * @typedef {Object} SpinObservation
 * @property {string} sessionId
 * @property {string} gameId
 * @property {string} gameName
 * @property {string} provider
 * @property {number} spinIndex
 * @property {number} timestamp
 * @property {number} betAmount
 * @property {number} winAmount
 * @property {number} balanceBefore
 * @property {number} balanceAfter
 * @property {Array<Array<string>>} [reelGrid]
 * @property {Record<string, number>} [symbolsDetected]
 * @property {number} scatterCount
 * @property {number} wildCount
 * @property {number} bonusCount
 * @property {number} freeSpinCount
 * @property {boolean} isFreeSpin
 * @property {number} buyFeatureCost
 * @property {boolean} isBuyFeature
 * @property {number} recognitionConfidence
 * @property {string} source
 * @property {string} [spinId]
 */

/**
 * @typedef {Object} SimpleDecision
 * @property {'NÂNG TIỀN'|'GIẢM TIỀN'|'GIỮ NGUYÊN'|'DỪNG CHƠI'} betAction
 * @property {number} recommendedBetAmount
 * @property {{ min: number, max: number }} safeBetRange
 * @property {'KHÔNG NÊN MUA HŨ'|'CHƯA ĐỦ DỮ LIỆU MUA HŨ'|'CÓ THỂ CÂN NHẮC MUA HŨ'|'GAME KHÔNG CÓ MUA HŨ'} buyBonusDecision
 * @property {number} maxSafeBuyPrice
 * @property {string} plainReason
 */

/**
 * @typedef {Object} Recommendation
 * @property {string} predictionId
 * @property {RecommendationStatus} status
 * @property {number} currentBet
 * @property {number} suggestedBet
 * @property {string} reason
 * @property {Object} statisticalBasis
 * @property {number} confidence
 * @property {Object} expectedRisk
 * @property {Array<string>} indeterminableFactors
 * @property {DataAdequacyLevel} dataAdequacy
 * @property {number} timestamp
 * @property {SimpleDecision} [simpleDecision]
 */

/**
 * @typedef {Object} SessionConfig
 * @property {string} [sessionId]
 * @property {string} gameId
 * @property {string} [gameName]
 * @property {string} [provider]
 * @property {number} bankroll
 * @property {number} baseBet
 * @property {number} [theoreticalRtp]
 * @property {number} [theoreticalScatterProb]
 * @property {number} [stopLossPct]
 * @property {number} [stopWinPct]
 * @property {number} [buyFeaturePrice]
 * @property {boolean|null} [hasBuyFeature]
 * @property {number} [createdAt]
 */

function assertNonEmptyString(val, field) {
  if (typeof val !== 'string' || val.trim().length === 0) {
    throw new ValidationError(`Field "${field}" must be a non-empty string`, field);
  }
  return val.trim();
}

function assertFiniteNumber(val, field, { min = -Infinity, max = Infinity, integer = false } = {}) {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new ValidationError(`Field "${field}" must be a finite number`, field);
  }
  if (integer && !Number.isInteger(val)) {
    throw new ValidationError(`Field "${field}" must be an integer`, field);
  }
  if (val < min || val > max) {
    throw new ValidationError(`Field "${field}" must be between ${min} and ${max}`, field);
  }
  return val;
}

function toTimestampMs(val, field) {
  if (val === undefined || val === null) {
    return Date.now();
  }
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return val;
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  throw new ValidationError(`Field "${field}" must be a valid timestamp (ms or ISO string)`, field);
}

/**
 * Validates and normalizes a SpinObservation object.
 * @param {any} input
 * @returns {SpinObservation}
 */
export function validateSpinObservation(input) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError('SpinObservation must be an object');
  }

  const sessionId = assertNonEmptyString(input.sessionId, 'sessionId');
  const gameId = assertNonEmptyString(input.gameId, 'gameId');
  const gameName = typeof input.gameName === 'string' && input.gameName.trim()
    ? input.gameName.trim()
    : gameId;
  const provider = typeof input.provider === 'string' && input.provider.trim()
    ? input.provider.trim()
    : 'unknown';

  const spinIndex = assertFiniteNumber(input.spinIndex, 'spinIndex', { min: 0, integer: true });
  const timestamp = toTimestampMs(input.timestamp, 'timestamp');

  const betAmount = assertFiniteNumber(input.betAmount, 'betAmount', { min: 0 });
  const winAmount = assertFiniteNumber(input.winAmount, 'winAmount', { min: 0 });

  const balanceBefore = input.balanceBefore !== undefined && input.balanceBefore !== null
    ? assertFiniteNumber(input.balanceBefore, 'balanceBefore', { min: 0 })
    : 0;
  const balanceAfter = input.balanceAfter !== undefined && input.balanceAfter !== null
    ? assertFiniteNumber(input.balanceAfter, 'balanceAfter', { min: 0 })
    : Math.max(0, balanceBefore - betAmount + winAmount);

  let reelGrid = [];
  if (input.reelGrid !== undefined && input.reelGrid !== null) {
    if (!Array.isArray(input.reelGrid)) {
      throw new ValidationError('Field "reelGrid" must be a 2D array of symbol strings', 'reelGrid');
    }
    reelGrid = input.reelGrid.map((row, rowIdx) => {
      if (!Array.isArray(row)) {
        throw new ValidationError(`Field "reelGrid[${rowIdx}]" must be an array`, 'reelGrid');
      }
      return row.map((sym) => String(sym));
    });
  }

  /** @type {Record<string, number>} */
  const symbolsDetected = {};
  if (input.symbolsDetected !== undefined && input.symbolsDetected !== null) {
    if (typeof input.symbolsDetected !== 'object' || Array.isArray(input.symbolsDetected)) {
      throw new ValidationError('Field "symbolsDetected" must be an object map', 'symbolsDetected');
    }
    for (const [sym, cnt] of Object.entries(input.symbolsDetected)) {
      symbolsDetected[sym] = assertFiniteNumber(Number(cnt), `symbolsDetected.${sym}`, { min: 0, integer: true });
    }
  } else if (reelGrid.length > 0) {
    for (const row of reelGrid) {
      for (const sym of row) {
        if (sym) {
          symbolsDetected[sym] = (symbolsDetected[sym] ?? 0) + 1;
        }
      }
    }
  }

  const scatterCount = assertFiniteNumber(input.scatterCount ?? 0, 'scatterCount', { min: 0, integer: true });
  const wildCount = assertFiniteNumber(input.wildCount ?? 0, 'wildCount', { min: 0, integer: true });
  const bonusCount = assertFiniteNumber(input.bonusCount ?? 0, 'bonusCount', { min: 0, integer: true });
  const freeSpinCount = assertFiniteNumber(input.freeSpinCount ?? 0, 'freeSpinCount', { min: 0, integer: true });

  const isFreeSpin = Boolean(input.isFreeSpin ?? false);
  const isBuyFeature = Boolean(input.isBuyFeature ?? false);
  const buyFeatureCost = assertFiniteNumber(
    input.buyFeatureCost ?? (isBuyFeature ? betAmount : 0),
    'buyFeatureCost',
    { min: 0 }
  );

  const recognitionConfidence = assertFiniteNumber(
    input.recognitionConfidence ?? 1,
    'recognitionConfidence',
    { min: 0, max: 1 }
  );

  const source = typeof input.source === 'string' && input.source.trim()
    ? input.source.trim()
    : 'api';

  const spinId = typeof input.spinId === 'string' && input.spinId.trim()
    ? input.spinId.trim()
    : `${sessionId}#${spinIndex}`;

  return {
    spinId,
    sessionId,
    gameId,
    gameName,
    provider,
    spinIndex,
    timestamp,
    betAmount,
    winAmount,
    balanceBefore,
    balanceAfter,
    reelGrid,
    symbolsDetected,
    scatterCount,
    wildCount,
    bonusCount,
    freeSpinCount,
    isFreeSpin,
    buyFeatureCost,
    isBuyFeature,
    recognitionConfidence,
    source
  };
}

/**
 * Validates and normalizes a SessionConfig object.
 * @param {any} input
 * @returns {SessionConfig}
 */
export function validateSessionConfig(input) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError('SessionConfig must be an object');
  }

  const gameId = assertNonEmptyString(input.gameId, 'gameId');
  const gameName = typeof input.gameName === 'string' && input.gameName.trim()
    ? input.gameName.trim()
    : gameId;
  const provider = typeof input.provider === 'string' && input.provider.trim()
    ? input.provider.trim()
    : 'unknown';

  const bankroll = assertFiniteNumber(input.bankroll, 'bankroll', { min: 0 });
  const baseBet = assertFiniteNumber(input.baseBet, 'baseBet', { min: 0.0001 });

  let theoreticalRtp = null;
  if (input.theoreticalRtp !== undefined && input.theoreticalRtp !== null) {
    theoreticalRtp = assertFiniteNumber(input.theoreticalRtp, 'theoreticalRtp', { min: 0, max: 2 });
    // Normalize percentage inputs like 96.5 -> 0.965
    if (theoreticalRtp > 1.5) {
      theoreticalRtp = theoreticalRtp / 100;
    }
  }

  let theoreticalScatterProb = null;
  if (input.theoreticalScatterProb !== undefined && input.theoreticalScatterProb !== null) {
    theoreticalScatterProb = assertFiniteNumber(input.theoreticalScatterProb, 'theoreticalScatterProb', { min: 0, max: 1 });
  }

  const stopLossPct = input.stopLossPct !== undefined && input.stopLossPct !== null
    ? assertFiniteNumber(input.stopLossPct, 'stopLossPct', { min: 0.01, max: 1 })
    : 0.35;

  const stopWinPct = input.stopWinPct !== undefined && input.stopWinPct !== null
    ? assertFiniteNumber(input.stopWinPct, 'stopWinPct', { min: 0.05, max: 100 })
    : null;

  const buyFeaturePrice = input.buyFeaturePrice !== undefined && input.buyFeaturePrice !== null
    ? assertFiniteNumber(input.buyFeaturePrice, 'buyFeaturePrice', { min: 0 })
    : null;

  const hasBuyFeature = input.hasBuyFeature !== undefined && input.hasBuyFeature !== null
    ? Boolean(input.hasBuyFeature)
    : null;

  const createdAt = toTimestampMs(input.createdAt, 'createdAt');

  return {
    sessionId: typeof input.sessionId === 'string' && input.sessionId.trim() ? input.sessionId.trim() : undefined,
    gameId,
    gameName,
    provider,
    bankroll,
    baseBet,
    theoreticalRtp,
    theoreticalScatterProb,
    stopLossPct,
    stopWinPct,
    buyFeaturePrice,
    hasBuyFeature,
    createdAt
  };
}

/**
 * Validates a Recommendation object.
 * @param {any} rec
 * @returns {Recommendation}
 */
export function validateRecommendation(rec) {
  if (!rec || typeof rec !== 'object') {
    throw new ValidationError('Recommendation must be an object');
  }

  const predictionId = assertNonEmptyString(rec.predictionId, 'predictionId');
  if (!RECOMMENDATION_STATUSES.includes(rec.status)) {
    throw new ValidationError(
      `Field "status" must be one of: ${RECOMMENDATION_STATUSES.join(', ')}`,
      'status'
    );
  }
  const currentBet = assertFiniteNumber(rec.currentBet, 'currentBet', { min: 0 });
  const suggestedBet = assertFiniteNumber(rec.suggestedBet, 'suggestedBet', { min: 0 });
  const reason = assertNonEmptyString(rec.reason, 'reason');
  const confidence = assertFiniteNumber(rec.confidence, 'confidence', { min: 0, max: 1 });

  if (!DATA_ADEQUACY_LEVELS.includes(rec.dataAdequacy)) {
    throw new ValidationError(
      `Field "dataAdequacy" must be one of: ${DATA_ADEQUACY_LEVELS.join(', ')}`,
      'dataAdequacy'
    );
  }
  if (!Array.isArray(rec.indeterminableFactors) || rec.indeterminableFactors.length === 0) {
    throw new ValidationError('Field "indeterminableFactors" must be a non-empty array', 'indeterminableFactors');
  }
  if (!rec.statisticalBasis || typeof rec.statisticalBasis !== 'object') {
    throw new ValidationError('Field "statisticalBasis" must be an object', 'statisticalBasis');
  }
  if (!rec.expectedRisk || typeof rec.expectedRisk !== 'object') {
    throw new ValidationError('Field "expectedRisk" must be an object', 'expectedRisk');
  }

  const timestamp = toTimestampMs(rec.timestamp, 'timestamp');

  return {
    predictionId,
    status: rec.status,
    currentBet,
    suggestedBet,
    reason,
    statisticalBasis: rec.statisticalBasis,
    confidence,
    expectedRisk: rec.expectedRisk,
    indeterminableFactors: rec.indeterminableFactors.map(String),
    dataAdequacy: rec.dataAdequacy,
    timestamp,
    ...(rec.simpleDecision ? { simpleDecision: rec.simpleDecision } : {})
  };
}
