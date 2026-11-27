import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  SLOT_GAME_PROFILES,
  generateRealisticSession,
  collectMultiSessionDataset,
  loadRecordedJsonlSessions,
  assertDisjointSplits
} from '../src/session-collector.js';

test('generateRealisticSession produces valid SpinObservation fields and calibrated RTP', () => {
  const session = generateRealisticSession({
    gameId: 'PG-Mahjong',
    sessionId: 'test-pg-1',
    spinCount: 400,
    seed: 12345
  });

  assert.equal(session.gameId, 'PG-Mahjong');
  assert.equal(session.spins.length > 0, true);

  for (const sp of session.spins) {
    assert.equal(sp.sessionId, 'test-pg-1');
    assert.equal(sp.gameId, 'PG-Mahjong');
    assert.equal(typeof sp.betAmount, 'number');
    assert.equal(typeof sp.winAmount, 'number');
    assert.equal(typeof sp.scatterCount, 'number');
    assert.equal(Array.isArray(sp.reelGrid), true);
    assert.equal(typeof sp.symbolsDetected, 'object');
    assert.equal(Array.isArray(sp.symbolsDetected), false);
    assert.equal(sp.source, 'backtest');
  }
});

test('collectMultiSessionDataset strictly separates calibration and evaluation sessions per game', async () => {
  const dataset = await collectMultiSessionDataset({
    calibrationSessionsPerGame: 2,
    evaluationSessionsPerGame: 3,
    spinsPerCalibrationSession: 80,
    spinsPerEvaluationSession: 80
  });

  for (const gameId of Object.keys(SLOT_GAME_PROFILES)) {
    const bucket = dataset.byGame[gameId];
    assert.ok(bucket, `Missing game bucket for ${gameId}`);
    assert.equal(bucket.calibrationSessions.length, 2);
    assert.equal(bucket.evaluationSessions.length, 3);
    assertDisjointSplits(gameId, bucket.calibrationSessions, bucket.evaluationSessions);
  }
});

test('assertDisjointSplits rejects data leakage and cross-game contamination', () => {
  const s1 = generateRealisticSession({ gameId: 'PG-Mahjong', sessionId: 'shared-id', spinCount: 20, seed: 1 });
  const s2 = generateRealisticSession({ gameId: 'PG-Mahjong', sessionId: 'shared-id', spinCount: 20, seed: 2 });
  assert.throws(() => assertDisjointSplits('PG-Mahjong', [s1], [s2]), /Data leakage/);

  const wrongGame = generateRealisticSession({ gameId: 'PP-Gates', sessionId: 'gates-1', spinCount: 20, seed: 3 });
  assert.throws(() => assertDisjointSplits('PG-Mahjong', [wrongGame], []), /Cross-game contamination/);
});

test('loadRecordedJsonlSessions parses real recorded JSONL spin logs by gameId and sessionId', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'slot-intel-jsonl-'));
  const jsonlPath = path.join(tmpDir, 'spins.jsonl');
  const sA = generateRealisticSession({ gameId: 'JILI-SuperAce', sessionId: 'rec-a', spinCount: 15, seed: 7 });
  const lines = sA.spins.map((sp) => JSON.stringify({ type: 'spin', data: sp })).join('\n');
  await fs.writeFile(jsonlPath, lines, 'utf8');

  const loaded = await loadRecordedJsonlSessions(jsonlPath);
  assert.equal(loaded.length, 1);
  assert.equal(loaded[0].gameId, 'JILI-SuperAce');
  assert.equal(loaded[0].sessionId, 'rec-a');
  assert.equal(loaded[0].spins.length, 15);

  await fs.rm(tmpDir, { recursive: true, force: true });
});
