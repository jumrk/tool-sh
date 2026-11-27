import { createSeededRng } from './session-collector.js';

/**
 * Simulates a bankroll trajectory over a sequence of spin outcome multipliers
 * using a given bet-sizing policy. Strictly replays identical spin outcomes
 * (fair paired comparison across AI Risk-Managed, Flat Bet, Naive Martingale, Random).
 *
 * Each spin in `spins` has an observed win multiplier relative to its nominal bet:
 * - For normal spins: `winMultiplier = spin.betAmount > 0 ? spin.winAmount / spin.betAmount : 0`
 * - For free spins (triggered by an earlier spin): free-spin winnings scale proportionally
 *   to the triggering base bet (`triggerBet`), keeping payout ratios exact.
 *
 * @param {object} params
 * @param {Array<object>} params.spins
 * @param {number} params.initialBankroll
 * @param {number} params.baseBet
 * @param {(ctx: object) => { bet: number, stop?: boolean }} params.chooseBet
 * @returns {object}
 */
export function simulateBankrollPolicy({ spins, initialBankroll, baseBet, chooseBet }) {
  let bankroll = initialBankroll;
  let peakBankroll = initialBankroll;
  let maxDrawdownAbs = 0;
  let maxDrawdownPct = 0;
  let totalWagered = 0;
  let totalReturned = 0;
  let spinsPlayed = 0;
  let ruined = false;
  let stoppedEarly = false;
  let lastTriggerBet = baseBet;
  let lastOutcomeNet = 0;
  let consecutiveLosses = 0;
  const equityCurve = [roundMoney(initialBankroll)];

  for (let i = 0; i < spins.length; i++) {
    const spin = spins[i];

    if (bankroll < baseBet * 0.25) {
      ruined = true;
      break;
    }

    if (spin.isFreeSpin) {
      const scaledWin = spin.nominalBet > 0
        ? (spin.winAmount / spin.nominalBet) * lastTriggerBet
        : spin.winAmount;
      bankroll = roundMoney(bankroll + scaledWin);
      totalReturned += scaledWin;
      spinsPlayed += 1;
      if (bankroll > peakBankroll) peakBankroll = bankroll;
      const ddAbs = peakBankroll - bankroll;
      if (ddAbs > maxDrawdownAbs) maxDrawdownAbs = ddAbs;
      const ddPct = peakBankroll > 0 ? ddAbs / peakBankroll : 0;
      if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
      equityCurve.push(bankroll);
      continue;
    }

    const decision = chooseBet({
      spinIndex: i,
      spin,
      bankroll,
      initialBankroll,
      baseBet,
      lastOutcomeNet,
      consecutiveLosses
    });

    if (decision.stop) {
      stoppedEarly = true;
      break;
    }

    const desiredBet = Math.max(0, Math.min(bankroll, decision.bet));
    if (desiredBet <= 0) {
      stoppedEarly = true;
      break;
    }

    // Scale buy feature cost or base bet proportionally against the observed spin multiplier
    const spinBase = spin.betAmount > 0 ? spin.betAmount : baseBet;
    const winRatio = spinBase > 0 ? spin.winAmount / spinBase : 0;
    const scaledBet = spin.isBuyFeature
      ? Math.min(bankroll, desiredBet * (spin.buyFeatureCost / Math.max(1, spin.nominalBet || baseBet)))
      : desiredBet;

    const scaledWin = roundMoney(scaledBet * winRatio);
    bankroll = roundMoney(bankroll - scaledBet + scaledWin);
    totalWagered += scaledBet;
    totalReturned += scaledWin;
    spinsPlayed += 1;

    if (!spin.isBuyFeature) {
      lastTriggerBet = scaledBet;
    }

    lastOutcomeNet = scaledWin - scaledBet;
    if (lastOutcomeNet < 0) {
      consecutiveLosses += 1;
    } else {
      consecutiveLosses = 0;
    }

    if (bankroll > peakBankroll) peakBankroll = bankroll;
    const ddAbs = peakBankroll - bankroll;
    if (ddAbs > maxDrawdownAbs) maxDrawdownAbs = ddAbs;
    const ddPct = peakBankroll > 0 ? ddAbs / peakBankroll : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
    equityCurve.push(bankroll);

    if (bankroll < baseBet * 0.25) {
      ruined = true;
      break;
    }
  }

  return {
    initialBankroll: roundMoney(initialBankroll),
    finalBankroll: roundMoney(bankroll),
    netProfit: roundMoney(bankroll - initialBankroll),
    returnPct: initialBankroll > 0 ? roundNumber(((bankroll - initialBankroll) / initialBankroll) * 100, 3) : 0,
    maxDrawdownAbs: roundMoney(maxDrawdownAbs),
    maxDrawdownPct: roundNumber(maxDrawdownPct * 100, 3),
    ruined,
    stoppedEarly,
    spinsPlayed,
    totalWagered: roundMoney(totalWagered),
    totalReturned: roundMoney(totalReturned),
    observedRtp: totalWagered > 0 ? roundNumber(totalReturned / totalWagered, 4) : 0,
    equityCurve
  };
}

/**
 * Flat Bet baseline: constant baseBet on every non-free spin until session end or ruin.
 */
export function runFlatBetBaseline({ spins, initialBankroll, baseBet }) {
  return simulateBankrollPolicy({
    spins,
    initialBankroll,
    baseBet,
    chooseBet: ({ bankroll }) => ({ bet: Math.min(bankroll, baseBet) })
  });
}

/**
 * Naive Martingale baseline: doubles bet after every losing spin (capped only by bankroll),
 * demonstrating high variance / tail ruin risk on RNG slots.
 */
export function runNaiveMartingaleBaseline({ spins, initialBankroll, baseBet, maxMultiplier = 64 }) {
  let currentBet = baseBet;
  return simulateBankrollPolicy({
    spins,
    initialBankroll,
    baseBet,
    chooseBet: ({ bankroll, consecutiveLosses }) => {
      if (consecutiveLosses === 0) {
        currentBet = baseBet;
      } else {
        const nextBet = Math.min(baseBet * maxMultiplier, currentBet * 2);
        currentBet = nextBet;
      }
      return { bet: Math.min(bankroll, currentBet) };
    }
  });
}

/**
 * Random bet-sizing baseline: picks random multipliers [0.5x, 1x, 2x, 3x, 5x] of baseBet
 * and randomly decides whether to continue, serving as an unguided control baseline.
 */
export function runRandomStrategyBaseline({ spins, initialBankroll, baseBet, seed = 999 }) {
  const rng = createSeededRng(seed);
  const multipliers = [0.5, 1, 1.5, 2, 3, 5];
  return simulateBankrollPolicy({
    spins,
    initialBankroll,
    baseBet,
    chooseBet: ({ bankroll }) => {
      const m = multipliers[Math.floor(rng() * multipliers.length)];
      return { bet: Math.min(bankroll, roundMoney(baseBet * m)) };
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
