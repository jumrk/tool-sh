/**
 * @fileoverview 8-Deck Baccarat Shoe Probability & Effect-of-Removal (EOR) Engine.
 * Provides exact 8-deck theoretical probabilities & House Edges,
 * card-removal shoe composition tracking when `cardsObserved` are visible,
 * and transparent empirical tracking per tableId / shoeId.
 */

import { wilsonInterval } from './statistical.js';

export const TOTAL_SHOE_CARDS_8_DECK = 416;
export const THEORETICAL_P_BANKER = 0.458597;
export const THEORETICAL_P_PLAYER = 0.446247;
export const THEORETICAL_P_TIE = 0.095156;

// Standard 8-deck Baccarat House Edge percentages (positive = house edge, negative = player EV)
export const HOUSE_EDGE_BANKER_COMMISSION_PCT = 1.06;
export const HOUSE_EDGE_BANKER_SUPERSIX_PCT = 1.46;
export const HOUSE_EDGE_PLAYER_PCT = 1.24;
export const HOUSE_EDGE_TIE_PCT = 14.36;

// Effect of removing 1 card of point value v (0..9) from a fresh 416-card 8-deck shoe.
// Positive delta increases that side's win probability.
const EOR_BANKER_PER_CARD = Object.freeze({
  0: -0.000040,
  1: -0.000118,
  2: -0.000128,
  3: -0.000150,
  4: -0.000253,
  5: 0.000240,
  6: 0.000338,
  7: 0.000180,
  8: 0.000130,
  9: 0.000045
});

const EOR_PLAYER_PER_CARD = Object.freeze({
  0: 0.000035,
  1: 0.000125,
  2: 0.000135,
  3: 0.000160,
  4: 0.000277,
  5: -0.000220,
  6: -0.000315,
  7: -0.000175,
  8: -0.000125,
  9: -0.000045
});

/**
 * Normalizes card rank (1..13 or 0..9) to Baccarat point value (0..9).
 * @param {number} rankOrValue
 * @returns {number}
 */
export function toBaccaratPointValue(rankOrValue) {
  const n = Math.trunc(Number(rankOrValue));
  if (!Number.isFinite(n) || n <= 0 || n >= 10) return 0;
  return n;
}

/**
 * Analyzes 8-deck shoe probabilities, EOR adjustments (when `cardsObserved` exist),
 * House Edge / EV comparison, and observed frequencies in the current shoe/session.
 *
 * @param {Array<import('../types.js').BaccaratHandObservation>} hands
 * @param {Object} [options]
 * @param {string} [options.tableId]
 * @param {string} [options.shoeId]
 * @param {boolean} [options.isCommissionFree=false]
 * @param {Object|null} [options.historicalTableProfile] - Must belong to same tableId
 */
export function analyzeShoeProbability(hands, options = {}) {
  const tableId = options.tableId ?? (hands[0]?.tableId ?? null);
  const shoeId = options.shoeId ?? (hands[0]?.shoeId ?? null);
  const isCommissionFree = Boolean(
    options.isCommissionFree ?? (hands.length > 0 ? hands[hands.length - 1].isCommissionFree : false)
  );

  const historicalProfile =
    options.historicalTableProfile && (!tableId || options.historicalTableProfile.tableId === tableId)
      ? options.historicalTableProfile
      : null;

  // Track observed B / P / T counts in current session/shoe
  let bankerCount = 0;
  let playerCount = 0;
  let tieCount = 0;
  let superSixCount = 0;

  // Shoe composition tracking (only for hands belonging to current shoeId)
  /** @type {Record<number, number>} */
  const cardsRemainingByValue = {
    0: 128,
    1: 32,
    2: 32,
    3: 32,
    4: 32,
    5: 32,
    6: 32,
    7: 32,
    8: 32,
    9: 32
  };
  /** @type {Record<number, number>} */
  const cardsRemovedByValue = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0 };
  let cardsSeenCount = 0;

  for (const h of hands) {
    if (h.outcome === 'B') bankerCount += 1;
    else if (h.outcome === 'P') playerCount += 1;
    else if (h.outcome === 'T') tieCount += 1;

    if (h.sideEvents?.superSix) superSixCount += 1;

    const sameShoe = !shoeId || h.shoeId === shoeId;
    if (sameShoe && Array.isArray(h.cardsObserved) && h.cardsObserved.length > 0) {
      for (const rawCard of h.cardsObserved) {
        const pt = toBaccaratPointValue(rawCard);
        if (cardsRemainingByValue[pt] > 0) {
          cardsRemainingByValue[pt] -= 1;
          cardsRemovedByValue[pt] += 1;
          cardsSeenCount += 1;
        }
      }
    }
  }

  const n = hands.length;
  const nonTieHands = bankerCount + playerCount;
  const cardCountingActive = cardsSeenCount > 0;
  const remainingCards = Math.max(1, TOTAL_SHOE_CARDS_8_DECK - cardsSeenCount);
  const penetrationPct = Number(((cardsSeenCount / TOTAL_SHOE_CARDS_8_DECK) * 100).toFixed(2));

  // Apply EOR adjustment when cardsObserved are available
  let adjustedBankerProb = THEORETICAL_P_BANKER;
  let adjustedPlayerProb = THEORETICAL_P_PLAYER;
  let adjustedTieProb = THEORETICAL_P_TIE;
  let eorBankerShift = 0;
  let eorPlayerShift = 0;

  if (cardCountingActive) {
    const scale = TOTAL_SHOE_CARDS_8_DECK / remainingCards;
    for (let pt = 0; pt <= 9; pt += 1) {
      const removed = cardsRemovedByValue[pt];
      if (removed > 0) {
        eorBankerShift += removed * EOR_BANKER_PER_CARD[pt] * scale;
        eorPlayerShift += removed * EOR_PLAYER_PER_CARD[pt] * scale;
      }
    }
    const rawB = Math.max(0.05, THEORETICAL_P_BANKER + eorBankerShift);
    const rawP = Math.max(0.05, THEORETICAL_P_PLAYER + eorPlayerShift);
    const rawT = Math.max(0.02, 1 - rawB - rawP);
    const sum = rawB + rawP + rawT;
    adjustedBankerProb = rawB / sum;
    adjustedPlayerProb = rawP / sum;
    adjustedTieProb = rawT / sum;
  }

  // Compute Expected Value (%) for Banker, Player, Tie
  // Standard 5% commission Banker: +0.95*P(B) - P(P)
  // Commission-free Super-6: +P(B) - P(P) - 0.5*P(Banker wins with 6 ~= 0.0539 of hands -> ~0.0040 extra edge)
  const bankerEv = cardCountingActive
    ? (isCommissionFree
        ? adjustedBankerProb - adjustedPlayerProb - 0.0040
        : 0.95 * adjustedBankerProb - adjustedPlayerProb)
    : (isCommissionFree
        ? -HOUSE_EDGE_BANKER_SUPERSIX_PCT / 100
        : -HOUSE_EDGE_BANKER_COMMISSION_PCT / 100);

  const playerEv = cardCountingActive
    ? adjustedPlayerProb - adjustedBankerProb
    : -HOUSE_EDGE_PLAYER_PCT / 100;

  const tieEv = cardCountingActive
    ? 8 * adjustedTieProb - (adjustedBankerProb + adjustedPlayerProb)
    : -HOUSE_EDGE_TIE_PCT / 100;

  const bankerEvPct = Number((bankerEv * 100).toFixed(2));
  const playerEvPct = Number((playerEv * 100).toFixed(2));
  const tieEvPct = Number((tieEv * 100).toFixed(2));

  const bestEvSide = bankerEv >= playerEv ? 'B' : 'P';

  const bankerCI = wilsonInterval(bankerCount, n);
  const playerCI = wilsonInterval(playerCount, n);
  const tieCI = wilsonInterval(tieCount, n);

  const histHands = historicalProfile?.totalHands ?? 0;

  return {
    tableId,
    shoeId,
    isCommissionFree,
    totalHands: n,
    nonTieHands,
    theoretical: {
      bankerProb: THEORETICAL_P_BANKER,
      playerProb: THEORETICAL_P_PLAYER,
      tieProb: THEORETICAL_P_TIE,
      bankerHouseEdgePct: isCommissionFree ? HOUSE_EDGE_BANKER_SUPERSIX_PCT : HOUSE_EDGE_BANKER_COMMISSION_PCT,
      playerHouseEdgePct: HOUSE_EDGE_PLAYER_PCT,
      tieHouseEdgePct: HOUSE_EDGE_TIE_PCT
    },
    observed: {
      bankerCount,
      playerCount,
      tieCount,
      superSixCount,
      bankerRate: n > 0 ? bankerCount / n : 0,
      playerRate: n > 0 ? playerCount / n : 0,
      tieRate: n > 0 ? tieCount / n : 0,
      bankerNonTieRate: nonTieHands > 0 ? bankerCount / nonTieHands : 0,
      playerNonTieRate: nonTieHands > 0 ? playerCount / nonTieHands : 0,
      bankerCI95: { lower: bankerCI.lower, upper: bankerCI.upper },
      playerCI95: { lower: playerCI.lower, upper: playerCI.upper },
      tieCI95: { lower: tieCI.lower, upper: tieCI.upper }
    },
    empiricalTableHistory: {
      tableId,
      historicalHands: histHands,
      bankerRate: histHands > 0 ? historicalProfile.totalBanker / histHands : null,
      playerRate: histHands > 0 ? historicalProfile.totalPlayer / histHands : null,
      tieRate: histHands > 0 ? historicalProfile.totalTie / histHands : null
    },
    shoeComposition: {
      cardCountingActive,
      cardsSeenCount,
      remainingCards,
      penetrationPct,
      cardsRemainingByValue,
      eorBankerShift: Number(eorBankerShift.toFixed(6)),
      eorPlayerShift: Number(eorPlayerShift.toFixed(6)),
      note: cardCountingActive
        ? `Đang áp dụng Effect-of-Removal (EOR) từ ${cardsSeenCount} lá bài đã quan sát trong hộp.`
        : 'Chỉ quan sát lịch sử B/P/T (chưa đọc được từng lá bài), cardCountingActive = false; giữ xác suất chuẩn 8 bộ bài.'
    },
    adjustedProbabilities: {
      bankerProb: Number(adjustedBankerProb.toFixed(6)),
      playerProb: Number(adjustedPlayerProb.toFixed(6)),
      tieProb: Number(adjustedTieProb.toFixed(6))
    },
    evComparison: {
      bankerEvPct,
      playerEvPct,
      tieEvPct,
      bestEvSide,
      commissionFreeMode: isCommissionFree,
      tieWarning: 'Cửa Hòa (Tie) có lợi thế nhà cái -14.36%, tuyệt đối không khuyến nghị đặt cược.'
    }
  };
}
