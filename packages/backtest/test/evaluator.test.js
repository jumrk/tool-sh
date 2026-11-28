import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  collectMultiShoeDataset,
  evaluateBaccaratOutOfSample,
  writeValidationReports
} from '../src/index.js';

test('evaluateBaccaratOutOfSample enforces pre-outcome logging, table isolation, and compares all 7 strategies', async () => {
  const dataset = await collectMultiShoeDataset({
    calibrationShoesPerTable: 1,
    evaluationShoesPerTable: 2
  });

  const report = evaluateBaccaratOutOfSample(dataset);

  assert.equal(report.invariants.preOutcomeLoggingVerified, true);
  assert.equal(report.invariants.disjointSplitsVerified, true);
  assert.equal(report.invariants.tableIsolationVerified, true);
  assert.equal(report.invariants.tieNeverRecommended, true);

  assert.equal(report.perTable.length, 3);
  assert.ok(report.aggregate.totalEvaluationHands > 300);
  assert.equal(report.aggregate.totalPredictionsLogged, report.aggregate.totalEvaluationHands);
  assert.equal(report.aggregate.patternFallacyRejectionRate, 1);

  const requiredStrategies = [
    'AI Risk-Managed Banker/EV',
    'Follow Big Road Streak (Theo bệt)',
    'Fade Streak (Bẻ cầu)',
    'Alternating 1-1 (Nhảy 1-1)',
    'Naive Martingale',
    'Tie / Side-Bet Chaser',
    'Random Strategy'
  ];
  for (const name of requiredStrategies) {
    assert.ok(report.aggregate.strategies[name], `Missing strategy ${name}`);
  }

  // Tie chaser must demonstrate worse observed EV than Banker/EV
  assert.ok(
    report.aggregate.strategies['Tie / Side-Bet Chaser'].observedEvPct <
      report.aggregate.strategies['AI Risk-Managed Banker/EV'].observedEvPct
  );

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'baccarat-backtest-rep-'));
  const { jsonPath, mdPath } = await writeValidationReports(report, tmpDir);
  const parsed = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
  const md = await fs.readFile(mdPath, 'utf8');

  assert.equal(parsed.aggregate.totalPredictionsLogged, report.aggregate.totalPredictionsLogged);
  assert.match(md, /Baccarat-Intel Out-of-Sample 8-Deck Backtest & Validation Report/);
  assert.match(md, /Follow Big Road Streak/);
  assert.match(md, /Naive Martingale/);

  await fs.rm(tmpDir, { recursive: true, force: true });
});
