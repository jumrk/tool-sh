import { createSeededRng, settleBaccaratWager } from './shoe-simulator.js';

/**
 * Simulates a Baccarat bankroll & accuracy trajectory over a sequence of hands
 * from an 8-deck shoe. Paired across all strategies on identical unseen shoes.
 *
 * @param {object} params
 * @param {Array<object>} params.hands
 * @param {number} params.initialBankroll
 * @param {number} params.baseBet
 * @param {boolean} [params.isCommissionFree=false]
 * @param {(ctx: object) => { side: 'B'|'P'|'T'|null, bet: number, stop?: boolean }} params.chooseDecision
 * @returns {object}
 */
export function simulateBaccaratPolicy({
  hands,
  initialBankroll,
  baseBet,
  isCommissionFree = false,
  chooseDecision
}) {
  let bankroll = initialBankroll;
  let peakBankroll = initialBankroll;
  let maxDrawdownAbs = 0;
  let maxDrawdownPct = 0;
  let totalWagered = 0;
  let totalReturned = 0;
  let handsPlayed = 0;
  let nonTieBets = 0;
  let nonTieWins = 0;
  let tieBets = 0;
  let tieWins = 0;
  let consecutiveLosses = 0;
  let ruined = false;
  let stoppedEarly = false;
  const nonTieHistory = [];
  const equityCurve = [roundMoney(initialBankroll)];

  for (let i = 0; i < hands.length; i++) {
    const hand = hands[i];
    if (bankroll < Math.max(1, baseBet * 0.25)) {
      ruined = true;
      break;
    }

    const decision = chooseDecision({
      handIndex: i,
      hand,
      bankroll,
      initialBankroll,
      baseBet,
      consecutiveLosses,
      nonTieHistory
    });

    if (decision.stop) {
      stoppedEarly = true;
      break;
    }

    const side = decision.side;
    const bet = side ? Math.max(0, Math.min(bankroll, roundMoney(decision.bet))) : 0;

    if (!side || bet <= 0) {
      // Observing / sitting out this hand
      if (hand.outcome !== 'T') nonTieHistory.push(hand.outcome);
      continue;
    }

    const returned = settleBaccaratWager({
      betSide: side,
      betAmount: bet,
      outcome: hand.outcome,
      isCommissionFree,
      superSix: Boolean(hand.sideEvents?.superSix)
    });

    bankroll = roundMoney(bankroll - bet + returned);
    totalWagered += bet;
    totalReturned += returned;
    handsPlayed += 1;

    if (side === 'T') {
      tieBets += 1;
      if (hand.outcome === 'T') {
        tieWins += 1;
        consecutiveLosses = 0;
      } else {
        consecutiveLosses += 1;
      }
    } else if (hand.outcome !== 'T') {
      nonTieBets += 1;
      if (side === hand.outcome) {
        nonTieWins += 1;
        consecutiveLosses = 0;
      } else {
        consecutiveLosses += 1;
      }
    }

    if (hand.outcome !== 'T') {
      nonTieHistory.push(hand.outcome);
    }

    if (bankroll > peakBankroll) peakBankroll = bankroll;
    const ddAbs = peakBankroll - bankroll;
    if (ddAbs > maxDrawdownAbs) maxDrawdownAbs = ddAbs;
    const ddPct = peakBankroll > 0 ? ddAbs / peakBankroll : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    equityCurve.push(bankroll);

    if (bankroll < Math.max(1, baseBet * 0.25)) {
      ruined = true;
      break;
    }
  }

  const accuracyExclTie = nonTieBets > 0
    ? nonTieWins / nonTieBets
    : tieBets > 0
      ? tieWins / tieBets
      : 0;

  return {
    initialBankroll: roundMoney(initialBankroll),
    finalBankroll: roundMoney(bankroll),
    netProfit: roundMoney(bankroll - initialBankroll),
    returnPct: initialBankroll > 0 ? roundNumber(((bankroll - initialBankroll) / initialBankroll) * 100, 3) : 0,
    maxDrawdownAbs: roundMoney(maxDrawdownAbs),
    maxDrawdownPct: roundNumber(maxDrawdownPct * 100, 3),
    ruined,
    stoppedEarly,
    handsPlayed,
    nonTieBets,
    nonTieWins,
    accuracyExclTie: roundNumber(accuracyExclTie, 4),
    totalWagered: roundMoney(totalWagered),
    totalReturned: roundMoney(totalReturned),
    observedEvPct: totalWagered > 0 ? roundNumber(((totalReturned - totalWagered) / totalWagered) * 100, 3) : 0,
    equityCurve
  };
}

/**
 * Follow Big Road Streak ("Theo bệt"): bets on the last observed non-Tie side (B or P).
 */
export function runFollowStreakStrategy({ hands, initialBankroll, baseBet, isCommissionFree = false }) {
  return simulateBaccaratPolicy({
    hands,
    initialBankroll,
    baseBet,
    isCommissionFree,
    chooseDecision: ({ bankroll, nonTieHistory }) => {
      const side = nonTieHistory.length > 0 ? nonTieHistory[nonTieHistory.length - 1] : 'B';
      return { side, bet: Math.min(bankroll, baseBet) };
    }
  });
}

/**
 * Fade Streak ("Bẻ cầu"): bets opposite to a streak of >= 2 identical non-Tie hands; otherwise Banker.
 */
export function runFadeStreakStrategy({ hands, initialBankroll, baseBet, isCommissionFree = false }) {
  return simulateBaccaratPolicy({
    hands,
    initialBankroll,
    baseBet,
    isCommissionFree,
    chooseDecision: ({ bankroll, nonTieHistory }) => {
      if (nonTieHistory.length < 2) {
        return { side: 'B', bet: Math.min(bankroll, baseBet) };
      }
      const last = nonTieHistory[nonTieHistory.length - 1];
      const prev = nonTieHistory[nonTieHistory.length - 2];
      const side = last === prev ? (last === 'B' ? 'P' : 'B') : 'B';
      return { side, bet: Math.min(bankroll, baseBet) };
    }
  });
}

/**
 * Alternating 1-1 ("Nhảy 1-1"): always bets opposite to the immediately previous non-Tie hand.
 */
export function runAlternating11Strategy({ hands, initialBankroll, baseBet, isCommissionFree = false }) {
  return simulateBaccaratPolicy({
    hands,
    initialBankroll,
    baseBet,
    isCommissionFree,
    chooseDecision: ({ bankroll, nonTieHistory }) => {
      if (nonTieHistory.length === 0) return { side: 'B', bet: Math.min(bankroll, baseBet) };
      const last = nonTieHistory[nonTieHistory.length - 1];
      return { side: last === 'B' ? 'P' : 'B', bet: Math.min(bankroll, baseBet) };
    }
  });
}

/**
 * Naive Martingale: bets Banker and doubles bet after every loss (capped at 64x baseBet).
 */
export function runNaiveMartingaleStrategy({
  hands,
  initialBankroll,
  baseBet,
  isCommissionFree = false,
  maxMultiplier = 64
}) {
  let currentBet = baseBet;
  return simulateBaccaratPolicy({
    hands,
    initialBankroll,
    baseBet,
    isCommissionFree,
    chooseDecision: ({ bankroll, consecutiveLosses }) => {
      if (consecutiveLosses === 0) {
        currentBet = baseBet;
      } else {
        currentBet = Math.min(baseBet * maxMultiplier, currentBet * 2);
      }
      return { side: 'B', bet: Math.min(bankroll, currentBet) };
    }
  });
}

/**
 * Tie / Side-Bet Chaser: consistently chases Tie (8:1 payout, ~-14.36% house edge).
 */
export function runTieChaserStrategy({ hands, initialBankroll, baseBet, isCommissionFree = false }) {
  return simulateBaccaratPolicy({
    hands,
    initialBankroll,
    baseBet,
    isCommissionFree,
    chooseDecision: ({ bankroll }) => ({ side: 'T', bet: Math.min(bankroll, baseBet) })
  });
}

/**
 * Random Strategy: picks B/P randomly with random bet multipliers [0.5x, 1x, 2x, 3x, 5x].
 */
export function runRandomBaccaratStrategy({
  hands,
  initialBankroll,
  baseBet,
  isCommissionFree = false,
  seed = 999
}) {
  const rng = createSeededRng(seed);
  const mults = [0.5, 1, 2, 3, 5];
  return simulateBaccaratPolicy({
    hands,
    initialBankroll,
    baseBet,
    isCommissionFree,
    chooseDecision: ({ bankroll }) => {
      const side = rng() < 0.5 ? 'B' : 'P';
      const bet = roundMoney(baseBet * mults[Math.floor(rng() * mults.length)]);
      return { side, bet: Math.min(bankroll, bet) };
    }
  });
}

function roundMoney(v) {
  return Math.round(v * 100) / 100;
}

function roundNumber(v, digits = 4) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
