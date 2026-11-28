import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Deterministic Mulberry32 PRNG for reproducible 8-deck Baccarat shoe shuffles.
 * @param {number} seed
 * @returns {() => number}
 */
export function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Exact theoretical 8-deck Baccarat constants (Punto Banco).
 */
export const BACCARAT_8DECK_THEORY = Object.freeze({
  decks: 8,
  totalCards: 416,
  bankerProb: 0.458597,
  playerProb: 0.446247,
  tieProb: 0.095156,
  bankerHouseEdge5Pct: 0.010579,
  bankerHouseEdgeSuper6: 0.01458,
  playerHouseEdge: 0.012351,
  tieHouseEdge: 0.143596
});

export const BACCARAT_TABLE_PROFILES = Object.freeze({
  'Baccarat-C07': {
    tableId: 'Baccarat-C07',
    tableName: 'Baccarat C07 (8-Deck Standard)',
    provider: 'Live Casino',
    isCommissionFree: false,
    baseBet: 100,
    initialBankroll: 10000,
    cutCardRemaining: 16
  },
  'Speed-Baccarat-A': {
    tableId: 'Speed-Baccarat-A',
    tableName: 'Speed Baccarat A (8-Deck)',
    provider: 'Evolution',
    isCommissionFree: false,
    baseBet: 100,
    initialBankroll: 10000,
    cutCardRemaining: 18
  },
  'Super6-Baccarat-S1': {
    tableId: 'Super6-Baccarat-S1',
    tableName: 'Super 6 No-Commission Baccarat',
    provider: 'Sexy / SA',
    isCommissionFree: true,
    baseBet: 100,
    initialBankroll: 10000,
    cutCardRemaining: 16
  }
});

/**
 * Creates and shuffles a full 8-deck shoe (416 cards, ranks 1..13).
 * Ranks: 1 = Ace (1 pt), 2..9 = face value, 10..13 = 10/J/Q/K (0 pts).
 * @param {number} seed
 * @param {number} [decks=8]
 * @returns {number[]}
 */
export function createShuffledShoe(seed, decks = 8) {
  const shoe = [];
  for (let d = 0; d < decks; d++) {
    for (let suit = 0; suit < 4; suit++) {
      for (let rank = 1; rank <= 13; rank++) {
        shoe.push(rank);
      }
    }
  }
  const rng = createSeededRng(seed);
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

/**
 * Baccarat card point value (Ace=1, 2..9=2..9, 10/J/Q/K=0).
 * @param {number} rank
 * @returns {number}
 */
export function cardPointValue(rank) {
  return rank >= 10 ? 0 : rank;
}

/**
 * Deals a single hand from `shoe` at `cursor` following official Punto Banco 3rd-card rules.
 * @param {number[]} shoe
 * @param {number} cursor
 * @returns {{ nextCursor: number, outcome: 'B'|'P'|'T', playerScore: number, bankerScore: number, natural: boolean, superSix: boolean, playerPair: boolean, bankerPair: boolean, cardsObserved: number[] }}
 */
export function dealPuntoBancoHand(shoe, cursor) {
  const p1 = shoe[cursor];
  const b1 = shoe[cursor + 1];
  const p2 = shoe[cursor + 2];
  const b2 = shoe[cursor + 3];
  let idx = cursor + 4;

  const cardsObserved = [p1, b1, p2, b2];
  const playerPair = p1 === p2;
  const bankerPair = b1 === b2;

  let pScore = (cardPointValue(p1) + cardPointValue(p2)) % 10;
  let bScore = (cardPointValue(b1) + cardPointValue(b2)) % 10;
  const natural = pScore >= 8 || bScore >= 8;

  if (!natural) {
    let p3Val = null;
    if (pScore <= 5) {
      const p3 = shoe[idx++];
      cardsObserved.push(p3);
      p3Val = cardPointValue(p3);
      pScore = (pScore + p3Val) % 10;
    }

    let bankerDraws = false;
    if (p3Val === null) {
      bankerDraws = bScore <= 5;
    } else if (bScore <= 2) {
      bankerDraws = true;
    } else if (bScore === 3) {
      bankerDraws = p3Val !== 8;
    } else if (bScore === 4) {
      bankerDraws = p3Val >= 2 && p3Val <= 7;
    } else if (bScore === 5) {
      bankerDraws = p3Val >= 4 && p3Val <= 7;
    } else if (bScore === 6) {
      bankerDraws = p3Val === 6 || p3Val === 7;
    }

    if (bankerDraws) {
      const b3 = shoe[idx++];
      cardsObserved.push(b3);
      bScore = (bScore + cardPointValue(b3)) % 10;
    }
  }

  const outcome = bScore > pScore ? 'B' : pScore > bScore ? 'P' : 'T';
  const superSix = outcome === 'B' && bScore === 6;

  return {
    nextCursor: idx,
    outcome,
    playerScore: pScore,
    bankerScore: bScore,
    natural,
    superSix,
    playerPair,
    bankerPair,
    cardsObserved
  };
}

/**
 * Settles a wager on outcome ('B'|'P'|'T') returning total returned amount (stake + profit, or stake on Tie push).
 * @param {{ betSide: 'B'|'P'|'T'|null, betAmount: number, outcome: 'B'|'P'|'T', isCommissionFree?: boolean, superSix?: boolean }} params
 * @returns {number}
 */
export function settleBaccaratWager({
  betSide,
  betAmount,
  outcome,
  isCommissionFree = false,
  superSix = false
}) {
  if (!betSide || betAmount <= 0) return 0;

  if (betSide === 'T') {
    return outcome === 'T' ? roundMoney(betAmount * 9) : 0;
  }

  if (outcome === 'T') {
    // Push: stake returned
    return roundMoney(betAmount);
  }

  if (betSide === outcome) {
    if (betSide === 'B') {
      if (isCommissionFree) {
        return superSix ? roundMoney(betAmount * 1.5) : roundMoney(betAmount * 2);
      }
      return roundMoney(betAmount * 1.95);
    }
    return roundMoney(betAmount * 2);
  }

  return 0;
}

/**
 * Generates an entire authentic 8-deck Baccarat shoe session up to the cut card.
 * @param {object} opts
 * @param {string} opts.tableId
 * @param {string} opts.shoeId
 * @param {string} [opts.sessionId]
 * @param {number} [opts.seed=42]
 * @param {number} [opts.cutCardRemaining=16]
 * @param {number} [opts.baseBet]
 * @param {number} [opts.initialBankroll]
 * @param {boolean} [opts.isCommissionFree]
 * @param {number} [opts.startTimestampMs]
 * @returns {object}
 */
export function generate8DeckShoeSession({
  tableId,
  shoeId,
  sessionId,
  seed = 42,
  cutCardRemaining,
  baseBet,
  initialBankroll,
  isCommissionFree,
  startTimestampMs = Date.UTC(2026, 10, 28, 10, 0, 0)
}) {
  const profile = BACCARAT_TABLE_PROFILES[tableId] || {
    tableId,
    tableName: tableId,
    provider: 'Live Casino',
    isCommissionFree: false,
    baseBet: 100,
    initialBankroll: 10000,
    cutCardRemaining: 16
  };

  const resolvedCutCard = cutCardRemaining ?? profile.cutCardRemaining ?? 16;
  const resolvedBaseBet = baseBet ?? profile.baseBet;
  const resolvedBankroll = initialBankroll ?? profile.initialBankroll;
  const resolvedCommissionFree = isCommissionFree ?? profile.isCommissionFree;
  const resolvedSessionId = sessionId ?? `${tableId}-${shoeId}`;

  const shoe = createShuffledShoe(seed, 8);
  let cursor = 0;
  let handIndex = 0;
  const hands = [];

  // Need at least 6 cards to guarantee a full Punto Banco hand before cut card
  while (shoe.length - cursor > Math.max(6, resolvedCutCard)) {
    handIndex += 1;
    const dealt = dealPuntoBancoHand(shoe, cursor);
    cursor = dealt.nextCursor;

    hands.push({
      sessionId: resolvedSessionId,
      tableId: profile.tableId,
      tableName: profile.tableName,
      shoeId,
      handIndex,
      timestamp: startTimestampMs + handIndex * 18000,
      outcome: dealt.outcome,
      betSide: null,
      betAmount: 0,
      winAmount: 0,
      balanceBefore: resolvedBankroll,
      balanceAfter: resolvedBankroll,
      isCommissionFree: resolvedCommissionFree,
      sideEvents: {
        playerPair: dealt.playerPair,
        bankerPair: dealt.bankerPair,
        natural: dealt.natural,
        superSix: dealt.superSix,
        playerScore: dealt.playerScore,
        bankerScore: dealt.bankerScore
      },
      cardsObserved: dealt.cardsObserved,
      recognitionConfidence: 0.99,
      source: 'backtest'
    });
  }

  return {
    sessionId: resolvedSessionId,
    tableId: profile.tableId,
    tableName: profile.tableName,
    provider: profile.provider,
    shoeId,
    isCommissionFree: resolvedCommissionFree,
    baseBet: resolvedBaseBet,
    initialBankroll: resolvedBankroll,
    cardsDealt: cursor,
    cardsRemainingAtCut: shoe.length - cursor,
    source: 'backtest',
    hands
  };
}

/**
 * Loads real recorded Baccarat JSONL hands if available.
 * @param {string} targetPath
 * @returns {Promise<Array<object>>}
 */
export async function loadRecordedBaccaratJsonl(targetPath) {
  let stats;
  try {
    stats = await fs.stat(targetPath);
  } catch {
    return [];
  }

  const files = [];
  if (stats.isDirectory()) {
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(path.join(targetPath, entry.name));
      }
    }
  } else if (stats.isFile() && targetPath.endsWith('.jsonl')) {
    files.push(targetPath);
  }

  const sessionMap = new Map();
  for (const file of files) {
    const raw = await fs.readFile(file, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const obs = parsed?.type === 'hand' && parsed?.data ? parsed.data : parsed;
      if (!obs || !obs.sessionId || !obs.tableId || !['B', 'P', 'T'].includes(obs.outcome)) {
        continue;
      }
      const key = `${obs.tableId}::${obs.sessionId}`;
      if (!sessionMap.has(key)) {
        sessionMap.set(key, {
          sessionId: obs.sessionId,
          tableId: obs.tableId,
          tableName: obs.tableName || obs.tableId,
          shoeId: obs.shoeId || obs.sessionId,
          isCommissionFree: Boolean(obs.isCommissionFree),
          baseBet: obs.betAmount > 0 ? obs.betAmount : 100,
          initialBankroll: typeof obs.balanceBefore === 'number' ? obs.balanceBefore : 10000,
          source: obs.source || 'recorded-jsonl',
          hands: []
        });
      }
      sessionMap.get(key).hands.push(obs);
    }
  }

  const out = [];
  for (const s of sessionMap.values()) {
    s.hands.sort((a, b) => (a.handIndex ?? 0) - (b.handIndex ?? 0));
    if (s.hands.length > 0) out.push(s);
  }
  return out;
}

/**
 * Collects multi-shoe datasets per Baccarat table and strictly partitions them into
 * disjoint calibration/training shoes vs unseen held-out evaluation shoes.
 * @param {object} [options]
 */
export async function collectMultiShoeDataset(options = {}) {
  const {
    tableIds = Object.keys(BACCARAT_TABLE_PROFILES),
    calibrationShoesPerTable = 4,
    evaluationShoesPerTable = 12,
    baseSeed = 20261128,
    recordedJsonlPath = null
  } = options;

  const recorded = recordedJsonlPath ? await loadRecordedBaccaratJsonl(recordedJsonlPath) : [];
  const recordedByTable = new Map();
  for (const s of recorded) {
    if (!recordedByTable.has(s.tableId)) recordedByTable.set(s.tableId, []);
    recordedByTable.get(s.tableId).push(s);
  }

  const byTable = {};
  const allTableIds = Array.from(new Set([...tableIds, ...recordedByTable.keys()]));

  allTableIds.forEach((tableId, tableOffset) => {
    const profile = BACCARAT_TABLE_PROFILES[tableId] || {
      tableId,
      tableName: tableId,
      provider: 'Recorded',
      isCommissionFree: false,
      baseBet: 100,
      initialBankroll: 10000,
      cutCardRemaining: 16
    };

    const calibrationShoes = [];
    const evaluationShoes = [];

    if (BACCARAT_TABLE_PROFILES[tableId]) {
      for (let i = 0; i < calibrationShoesPerTable; i++) {
        const seed = baseSeed + tableOffset * 10000 + i * 97 + 1;
        const cutRem = 14 + ((seed + i) % 7); // 14..20 cards remaining
        calibrationShoes.push({
          ...generate8DeckShoeSession({
            tableId,
            shoeId: `${tableId}-cal-shoe-${i + 1}`,
            seed,
            cutCardRemaining: cutRem
          }),
          split: 'calibration'
        });
      }

      for (let i = 0; i < evaluationShoesPerTable; i++) {
        const seed = baseSeed + 500000 + tableOffset * 10000 + i * 131 + 7;
        const cutRem = 14 + ((seed + i) % 7); // 14..20 cards remaining
        evaluationShoes.push({
          ...generate8DeckShoeSession({
            tableId,
            shoeId: `${tableId}-eval-shoe-${i + 1}`,
            seed,
            cutCardRemaining: cutRem
          }),
          split: 'evaluation'
        });
      }
    }

    const recList = recordedByTable.get(tableId) || [];
    if (recList.length > 0) {
      const calCutoff = recList.length > 1 ? Math.max(1, Math.floor(recList.length / 3)) : 0;
      recList.forEach((sess, idx) => {
        if (idx < calCutoff) calibrationShoes.push({ ...sess, split: 'calibration' });
        else evaluationShoes.push({ ...sess, split: 'evaluation' });
      });
    }

    assertDisjointShoeSplits(tableId, calibrationShoes, evaluationShoes);

    byTable[tableId] = {
      profile,
      calibrationShoes,
      evaluationShoes
    };
  });

  return { byTable };
}

/**
 * Verifies strict train/eval disjointness and zero cross-table contamination.
 */
export function assertDisjointShoeSplits(tableId, calibrationShoes, evaluationShoes) {
  const calIds = new Set();
  for (const s of calibrationShoes) {
    if (s.tableId !== tableId) {
      throw new Error(`Cross-table contamination in calibration split: expected ${tableId}, got ${s.tableId}`);
    }
    for (const h of s.hands) {
      if (h.tableId !== tableId) {
        throw new Error(`Hand ${h.handIndex} in ${s.sessionId} has tableId=${h.tableId}, expected ${tableId}`);
      }
    }
    calIds.add(s.sessionId);
  }

  for (const s of evaluationShoes) {
    if (s.tableId !== tableId) {
      throw new Error(`Cross-table contamination in evaluation split: expected ${tableId}, got ${s.tableId}`);
    }
    if (calIds.has(s.sessionId)) {
      throw new Error(`Data leakage detected: session ${s.sessionId} appears in both calibration and evaluation splits`);
    }
    for (const h of s.hands) {
      if (h.tableId !== tableId) {
        throw new Error(`Hand ${h.handIndex} in ${s.sessionId} has tableId=${h.tableId}, expected ${tableId}`);
      }
    }
  }
}

function roundMoney(v) {
  return Math.round(v * 100) / 100;
}
