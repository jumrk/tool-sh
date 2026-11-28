import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  BACCARAT_8DECK_THEORY,
  BACCARAT_TABLE_PROFILES,
  createShuffledShoe,
  dealPuntoBancoHand,
  settleBaccaratWager,
  generate8DeckShoeSession,
  collectMultiShoeDataset,
  loadRecordedBaccaratJsonl,
  assertDisjointShoeSplits
} from '../src/shoe-simulator.js';

test('dealPuntoBancoHand implements exact Punto Banco 3rd-card drawing rules', () => {
  // Case 1: Natural 8/9 -> stops at 4 cards
  const naturalShoe = [4, 2, 4, 3, 9, 9]; // P: 4+4=8, B: 2+3=5
  const nat = dealPuntoBancoHand(naturalShoe, 0);
  assert.equal(nat.natural, true);
  assert.equal(nat.nextCursor, 4);
  assert.equal(nat.outcome, 'P');

  // Case 2: Player draws 3rd card = 8 when Banker has 3 -> Banker must STAND (Punto Banco rule)
  const standOn8Shoe = [2, 1, 3, 2, 8, 5]; // P: 2+3=5 draws 8 -> 3; B: 1+2=3 vs p3=8 stands at 3 -> Tie
  const resStand = dealPuntoBancoHand(standOn8Shoe, 0);
  assert.equal(resStand.natural, false);
  assert.equal(resStand.nextCursor, 5);
  assert.equal(resStand.playerScore, 3);
  assert.equal(resStand.bankerScore, 3);
  assert.equal(resStand.outcome, 'T');

  // Case 3: Banker has 6, Player draws 6 -> Banker MUST draw 3rd card
  const b6DrawsOnP6 = [1, 3, 2, 3, 6, 3]; // P: 3 draws 6 -> 9; B: 6 draws 3 -> 9 -> Tie
  const resDraw = dealPuntoBancoHand(b6DrawsOnP6, 0);
  assert.equal(resDraw.nextCursor, 6);
  assert.equal(resDraw.playerScore, 9);
  assert.equal(resDraw.bankerScore, 9);
  assert.equal(resDraw.outcome, 'T');
});

test('8-deck Punto Banco shoe distribution converges to textbook probabilities', () => {
  let bCount = 0;
  let pCount = 0;
  let tCount = 0;
  let total = 0;

  for (let s = 1; s <= 400; s++) {
    const shoe = createShuffledShoe(1000 + s, 8);
    assert.equal(shoe.length, 416);
    let cursor = 0;
    while (shoe.length - cursor > 16) {
      const h = dealPuntoBancoHand(shoe, cursor);
      cursor = h.nextCursor;
      if (h.outcome === 'B') bCount++;
      else if (h.outcome === 'P') pCount++;
      else tCount++;
      total++;
    }
  }

  const pB = bCount / total;
  const pP = pCount / total;
  const pT = tCount / total;

  assert.ok(Math.abs(pB - BACCARAT_8DECK_THEORY.bankerProb) < 0.015, `pB=${pB}`);
  assert.ok(Math.abs(pP - BACCARAT_8DECK_THEORY.playerProb) < 0.015, `pP=${pP}`);
  assert.ok(Math.abs(pT - BACCARAT_8DECK_THEORY.tieProb) < 0.01, `pT=${pT}`);
});

test('settleBaccaratWager handles 5% commission, Super-6, Tie push, and Tie 8:1 payout', () => {
  assert.equal(settleBaccaratWager({ betSide: 'B', betAmount: 100, outcome: 'B', isCommissionFree: false }), 195);
  assert.equal(settleBaccaratWager({ betSide: 'B', betAmount: 100, outcome: 'B', isCommissionFree: true, superSix: false }), 200);
  assert.equal(settleBaccaratWager({ betSide: 'B', betAmount: 100, outcome: 'B', isCommissionFree: true, superSix: true }), 150);
  assert.equal(settleBaccaratWager({ betSide: 'P', betAmount: 100, outcome: 'T' }), 100);
  assert.equal(settleBaccaratWager({ betSide: 'T', betAmount: 100, outcome: 'T' }), 900);
});

test('collectMultiShoeDataset enforces disjoint splits and table isolation', async () => {
  const dataset = await collectMultiShoeDataset({
    calibrationShoesPerTable: 2,
    evaluationShoesPerTable: 3
  });

  for (const tableId of Object.keys(BACCARAT_TABLE_PROFILES)) {
    const bucket = dataset.byTable[tableId];
    assert.ok(bucket);
    assert.equal(bucket.calibrationShoes.length, 2);
    assert.equal(bucket.evaluationShoes.length, 3);
    assertDisjointShoeSplits(tableId, bucket.calibrationShoes, bucket.evaluationShoes);
  }

  const s1 = generate8DeckShoeSession({ tableId: 'Baccarat-C07', shoeId: 'dup', sessionId: 'dup-id', seed: 1 });
  const s2 = generate8DeckShoeSession({ tableId: 'Baccarat-C07', shoeId: 'dup', sessionId: 'dup-id', seed: 2 });
  assert.throws(() => assertDisjointShoeSplits('Baccarat-C07', [s1], [s2]), /Data leakage/);

  const wrongTable = generate8DeckShoeSession({ tableId: 'Speed-Baccarat-A', shoeId: 'sp1', seed: 3 });
  assert.throws(() => assertDisjointShoeSplits('Baccarat-C07', [wrongTable], []), /Cross-table contamination/);
});

test('loadRecordedBaccaratJsonl loads valid recorded Baccarat JSONL hand logs', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baccarat-jsonl-'));
  const jsonlPath = path.join(tmpDir, 'hands.jsonl');
  const shoe = generate8DeckShoeSession({ tableId: 'Baccarat-C07', shoeId: 'rec-1', seed: 77 });
  const lines = shoe.hands.slice(0, 20).map((h) => JSON.stringify({ type: 'hand', data: h })).join('\n');
  await fs.writeFile(jsonlPath, lines, 'utf8');

  const loaded = await loadRecordedBaccaratJsonl(jsonlPath);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].tableId, 'Baccarat-C07');
  assert.equal(loaded[0].hands.length, 20);

  await fs.rm(tmpDir, { recursive: true, force: true });
});
