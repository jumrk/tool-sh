import test from 'node:test';
import assert from 'node:assert/strict';
import { generate8DeckShoeSession } from '../src/shoe-simulator.js';
import {
  runFollowStreakStrategy,
  runFadeStreakStrategy,
  runAlternating11Strategy,
  runNaiveMartingaleStrategy,
  runTieChaserStrategy,
  runRandomBaccaratStrategy
} from '../src/strategies.js';

test('all Baccarat baseline strategies run deterministically on an 8-deck shoe', () => {
  const shoe = generate8DeckShoeSession({
    tableId: 'Baccarat-C07',
    shoeId: 'strat-shoe-1',
    seed: 2026
  });

  const follow = runFollowStreakStrategy({ hands: shoe.hands, initialBankroll: 5000, baseBet: 100 });
  const fade = runFadeStreakStrategy({ hands: shoe.hands, initialBankroll: 5000, baseBet: 100 });
  const alt = runAlternating11Strategy({ hands: shoe.hands, initialBankroll: 5000, baseBet: 100 });
  const mart = runNaiveMartingaleStrategy({ hands: shoe.hands, initialBankroll: 5000, baseBet: 100 });
  const tie = runTieChaserStrategy({ hands: shoe.hands, initialBankroll: 5000, baseBet: 100 });
  const rand1 = runRandomBaccaratStrategy({ hands: shoe.hands, initialBankroll: 5000, baseBet: 100, seed: 42 });
  const rand2 = runRandomBaccaratStrategy({ hands: shoe.hands, initialBankroll: 5000, baseBet: 100, seed: 42 });

  assert.ok(follow.handsPlayed > 40);
  assert.ok(fade.accuracyExclTie >= 0 && fade.accuracyExclTie <= 1);
  assert.ok(alt.maxDrawdownPct >= 0 && alt.maxDrawdownPct <= 100);
  assert.ok(mart.totalWagered >= follow.totalWagered);
  assert.ok(tie.totalWagered > 0);
  assert.equal(rand1.finalBankroll, rand2.finalBankroll);
});
