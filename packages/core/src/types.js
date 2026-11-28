/**
 * @fileoverview Core typedefs, enums, and runtime schema validators for Baccarat AI Intelligence.
 */

export const BACCARAT_OUTCOMES = Object.freeze(['B', 'P', 'T']);

export const RECOMMENDATION_STATUSES = Object.freeze([
  'ĐẶT NHÀ CÁI (BANKER)',
  'ĐẶT NHÀ CON (PLAYER)',
  'TẠM DỪNG / QUAN SÁT',
  'DỪNG PHIÊN'
]);

export const SIMPLE_BET_ACTIONS = Object.freeze([
  'ĐẶT NHÀ CÁI (B)',
  'ĐẶT NHÀ CON (P)',
  'ĐỨNG NGOÀI',
  'DỪNG PHIÊN'
]);

export const DATA_ADEQUACY_LEVELS = Object.freeze([
  'INSUFFICIENT',
  'LOW',
  'MODERATE',
  'ADEQUATE'
]);

export const OBSERVATION_SOURCES = Object.freeze([
  'roadmap-cv',
  'auto-ocr',
  'ios-ocr',
  'manual',
  'replay',
  'backtest',
  'api'
]);

export const INDETERMINABLE_FACTORS_DEFAULT = Object.freeze([
  'Thứ tự các lá bài chưa chia trong hộp bài (shoe) và vị trí thẻ cắt (cut card)',
  'Trạng thái xào bài vật lý hoặc RNG phía nhà cung cấp bàn chơi',
  'Khi chỉ quan sát bảng cầu B/P/T (không thấy từng lá bài), không thể tính hiệu ứng rút bài (EOR)',
  'Đường cầu (Big Road / Big Eye Boy / Small Road / Cockroach Pig) chỉ mô tả quá khứ, không tạo lợi thế chắc chắn cho ván kế tiếp'
]);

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
 * @typedef {'B'|'P'|'T'} BaccaratOutcome
 * @typedef {'ĐẶT NHÀ CÁI (BANKER)'|'ĐẶT NHÀ CON (PLAYER)'|'TẠM DỪNG / QUAN SÁT'|'DỪNG PHIÊN'} RecommendationStatus
 * @typedef {'INSUFFICIENT'|'LOW'|'MODERATE'|'ADEQUATE'} DataAdequacyLevel
 */

/**
 * @typedef {Object} SideEvents
 * @property {boolean} [playerPair]
 * @property {boolean} [bankerPair]
 * @property {boolean} [natural]
 * @property {boolean} [superSix]
 * @property {boolean} [tiger]
 * @property {boolean} [dragon]
 * @property {number|null} [bankerScore]
 * @property {number|null} [playerScore]
 */

/**
 * @typedef {Object} BaccaratHandObservation
 * @property {string} handId
 * @property {string} sessionId
 * @property {string} tableId
 * @property {string} tableName
 * @property {string} shoeId
 * @property {number} handIndex
 * @property {number} timestamp
 * @property {BaccaratOutcome} outcome
 * @property {'B'|'P'|'T'|null} betSide
 * @property {number} betAmount
 * @property {number} winAmount
 * @property {number} balanceBefore
 * @property {number} balanceAfter
 * @property {boolean} isCommissionFree
 * @property {SideEvents} sideEvents
 * @property {Array<number>} cardsObserved
 * @property {number} recognitionConfidence
 * @property {string} source
 */

/**
 * @typedef {Object} SimpleDecision
 * @property {'B'|'P'|null} betSide
 * @property {'ĐẶT NHÀ CÁI (B)'|'ĐẶT NHÀ CON (P)'|'ĐỨNG NGOÀI'|'DỪNG PHIÊN'} betAction
 * @property {number} recommendedBetAmount
 * @property {{ min: number, max: number }} safeBetRange
 * @property {string} evSummary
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
 * @property {string} tableId
 * @property {string} [tableName]
 * @property {string} [provider]
 * @property {string} [shoeId]
 * @property {number} bankroll
 * @property {number} baseBet
 * @property {boolean} [isCommissionFree]
 * @property {number} [stopLossPct]
 * @property {number} [takeProfitPct]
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
  if (val === undefined || val === null) return Date.now();
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) return val;
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  throw new ValidationError(`Field "${field}" must be a valid timestamp (ms or ISO string)`, field);
}

/**
 * Normalizes a Baccarat outcome token ('B'|'P'|'T', 'BANKER'|'PLAYER'|'TIE', etc.).
 * @param {any} val
 * @param {string} field
 * @returns {BaccaratOutcome}
 */
export function normalizeBaccaratOutcome(val, field = 'outcome') {
  if (typeof val !== 'string') {
    throw new ValidationError(`Field "${field}" must be 'B', 'P', or 'T'`, field);
  }
  const upper = val.trim().toUpperCase();
  if (upper === 'B' || upper === 'BANKER' || upper === 'NHÀ CÁI' || upper === 'NHA CAI') return 'B';
  if (upper === 'P' || upper === 'PLAYER' || upper === 'NHÀ CON' || upper === 'NHA CON') return 'P';
  if (upper === 'T' || upper === 'TIE' || upper === 'HÒA' || upper === 'HOA') return 'T';
  throw new ValidationError(`Field "${field}" must be 'B', 'P', or 'T' (got "${val}")`, field);
}

/**
 * Validates and normalizes a BaccaratHandObservation object.
 * @param {any} input
 * @returns {BaccaratHandObservation}
 */
export function validateHandObservation(input) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError('BaccaratHandObservation must be an object');
  }

  const sessionId = assertNonEmptyString(input.sessionId, 'sessionId');
  const tableId = assertNonEmptyString(input.tableId ?? input.gameId ?? 'universal-baccarat', 'tableId');
  const tableName = typeof input.tableName === 'string' && input.tableName.trim()
    ? input.tableName.trim()
    : (typeof input.gameName === 'string' && input.gameName.trim() ? input.gameName.trim() : tableId);
  const shoeId = typeof input.shoeId === 'string' && input.shoeId.trim()
    ? input.shoeId.trim()
    : `${tableId}-shoe-1`;

  const handIndex = assertFiniteNumber(input.handIndex, 'handIndex', { min: 0, integer: true });
  const timestamp = toTimestampMs(input.timestamp, 'timestamp');
  const outcome = normalizeBaccaratOutcome(input.outcome, 'outcome');

  let betSide = null;
  if (input.betSide !== undefined && input.betSide !== null && input.betSide !== '') {
    betSide = normalizeBaccaratOutcome(input.betSide, 'betSide');
  }

  const betAmount = assertFiniteNumber(input.betAmount ?? 0, 'betAmount', { min: 0 });
  const winAmount = assertFiniteNumber(input.winAmount ?? 0, 'winAmount', { min: 0 });

  const balanceBefore = input.balanceBefore !== undefined && input.balanceBefore !== null
    ? assertFiniteNumber(input.balanceBefore, 'balanceBefore', { min: 0 })
    : 0;
  const balanceAfter = input.balanceAfter !== undefined && input.balanceAfter !== null
    ? assertFiniteNumber(input.balanceAfter, 'balanceAfter', { min: 0 })
    : Math.max(0, balanceBefore - betAmount + winAmount);

  const isCommissionFree = Boolean(input.isCommissionFree ?? false);

  const rawSide = input.sideEvents && typeof input.sideEvents === 'object' ? input.sideEvents : {};
  const sideEvents = {
    playerPair: Boolean(rawSide.playerPair ?? false),
    bankerPair: Boolean(rawSide.bankerPair ?? false),
    natural: Boolean(rawSide.natural ?? false),
    superSix: Boolean(rawSide.superSix ?? false),
    tiger: Boolean(rawSide.tiger ?? false),
    dragon: Boolean(rawSide.dragon ?? false),
    bankerScore:
      rawSide.bankerScore !== undefined && rawSide.bankerScore !== null
        ? assertFiniteNumber(rawSide.bankerScore, 'sideEvents.bankerScore', { min: 0, max: 9, integer: true })
        : null,
    playerScore:
      rawSide.playerScore !== undefined && rawSide.playerScore !== null
        ? assertFiniteNumber(rawSide.playerScore, 'sideEvents.playerScore', { min: 0, max: 9, integer: true })
        : null
  };

  let cardsObserved = [];
  if (input.cardsObserved !== undefined && input.cardsObserved !== null) {
    if (!Array.isArray(input.cardsObserved)) {
      throw new ValidationError('Field "cardsObserved" must be an array of card ranks/values', 'cardsObserved');
    }
    cardsObserved = input.cardsObserved.map((c, idx) =>
      assertFiniteNumber(Number(c), `cardsObserved[${idx}]`, { min: 0, max: 13, integer: true })
    );
  }

  const recognitionConfidence = assertFiniteNumber(
    input.recognitionConfidence ?? 1,
    'recognitionConfidence',
    { min: 0, max: 1 }
  );

  const source = typeof input.source === 'string' && input.source.trim()
    ? input.source.trim()
    : 'api';

  const handId = typeof input.handId === 'string' && input.handId.trim()
    ? input.handId.trim()
    : `${sessionId}#${handIndex}`;

  return {
    handId,
    sessionId,
    tableId,
    tableName,
    shoeId,
    handIndex,
    timestamp,
    outcome,
    betSide,
    betAmount,
    winAmount,
    balanceBefore,
    balanceAfter,
    isCommissionFree,
    sideEvents,
    cardsObserved,
    recognitionConfidence,
    source
  };
}

/**
 * Validates and normalizes a Baccarat SessionConfig object.
 * @param {any} input
 * @returns {SessionConfig}
 */
export function validateSessionConfig(input) {
  if (!input || typeof input !== 'object') {
    throw new ValidationError('SessionConfig must be an object');
  }

  const tableId = assertNonEmptyString(input.tableId ?? input.gameId ?? 'universal-baccarat', 'tableId');
  const tableName = typeof input.tableName === 'string' && input.tableName.trim()
    ? input.tableName.trim()
    : (typeof input.gameName === 'string' && input.gameName.trim() ? input.gameName.trim() : tableId);
  const provider = typeof input.provider === 'string' && input.provider.trim()
    ? input.provider.trim()
    : 'unknown';
  const shoeId = typeof input.shoeId === 'string' && input.shoeId.trim()
    ? input.shoeId.trim()
    : `${tableId}-shoe-1`;

  const bankroll = assertFiniteNumber(input.bankroll, 'bankroll', { min: 0 });
  const baseBet = assertFiniteNumber(input.baseBet, 'baseBet', { min: 0.0001 });
  const isCommissionFree = Boolean(input.isCommissionFree ?? false);

  const stopLossPct = input.stopLossPct !== undefined && input.stopLossPct !== null
    ? assertFiniteNumber(input.stopLossPct, 'stopLossPct', { min: 0.01, max: 1 })
    : 0.3;

  const rawTakeProfit = input.takeProfitPct ?? input.stopWinPct;
  const takeProfitPct = rawTakeProfit !== undefined && rawTakeProfit !== null
    ? assertFiniteNumber(rawTakeProfit, 'takeProfitPct', { min: 0.05, max: 100 })
    : null;

  const createdAt = toTimestampMs(input.createdAt, 'createdAt');

  return {
    sessionId: typeof input.sessionId === 'string' && input.sessionId.trim() ? input.sessionId.trim() : undefined,
    tableId,
    tableName,
    provider,
    shoeId,
    bankroll,
    baseBet,
    isCommissionFree,
    stopLossPct,
    takeProfitPct,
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
