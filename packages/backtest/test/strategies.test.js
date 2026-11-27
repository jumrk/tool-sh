import test from 'node:test';
import assert from 'node:assert/strict';
import { generateRealisticSession } from '../src/session-collector.js';
import {
  simulateBankrollPolicy,
  runFlatBetBaseline,
  runNaiveMartingaleBaseline,
  runRandomStrategyBaseline
} from '../src/strategies.js';

test('baseline strategies execute deterministically and track drawdown & ruin', () => {
  const session = generateRealisticSession({
    gameId: 'PP-Gates',
    sessionId: 'strat-test-1',
    spinCount: 150,
    seed: 555
  });

  const flat = runFlatBetBaseline({
    spins: session.spins,
    initialBankroll: session.initialBankroll,
    baseBet: session.baseBet
  });

  const martingale = runNaiveMartingaleBaseline({
    spins: session.spins,
    initialBankroll: session.initialBankroll,
    baseBet: session.baseBet
  });

  const random1 = runRandomStrategyBaseline({
    spins: session.spins,
    initialBankroll: session.initialBankroll,
    baseBet: session.baseBet,
    seed: 101
  });
  const random2 = runRandomStrategyBaseline({
    spins: session.spins,
    initialBankroll: session.initialBankroll,
    baseBet: session.baseBet,
    seed: 101
  });

  assert.equal(flat.initialBankroll, session.initialBankroll);
  assert.ok(flat.maxDrawdownPct >= 0 && flat.maxDrawdownPct <= 100);
  assert.ok(martingale.totalWagered >= 0);
  assert.equal(random1.finalBankroll, random2.finalBankroll);
});

test('simulateBankrollPolicy respects early stop and ruin boundaries', () => {
  const lossSpins = Array.from({ length: 20 }, (_, i) => ({
    spinIndex: i + 1,
    betAmount: 100,
    nominalBet: 100,
    winAmount: 0,
    isFreeSpin: false,
    isBuyFeature: false,
    buyFeatureCost: 0
  }));

  const ruinedRun = simulateBankrollPolicy({
    spins: lossSpins,
    initialBankroll: 500,
    baseBet: 100,
    chooseBet: () => ({ bet: 100 })
  });
  assert.equal(ruinedRun.ruined, true);
  assert.equal(ruinedRun.finalBankroll, 0);
  assert.equal(ruinedRun.spinsPlayed, 5);

  const stoppedRun = simulateBankrollPolicy({
    spins: lossSpins,
    initialBankroll: 500,
    baseBet: 100,
    chooseBet: ({ spinIndex }) => (spinIndex >= 2 ? { bet: 0, stop: true } : { bet: 100 })
  });
  assert.equal(stoppedRun.stoppedEarly, true);
  assert.equal(stoppedRun.ruined, false);
  assert.equal(stoppedRun.finalBankroll, 300);
  assert.equal(stoppedRun.spinsPlayed, 2);
});
