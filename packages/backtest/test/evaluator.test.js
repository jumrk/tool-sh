import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  collectMultiSessionDataset,
  evaluateOutOfSample,
  writeValidationReports
} from '../src/index.js';

test('evaluateOutOfSample enforces pre-outcome logging, game isolation, and produces verifiable metrics', async () => {
  const dataset = await collectMultiSessionDataset({
    calibrationSessionsPerGame: 2,
    evaluationSessionsPerGame: 3,
    spinsPerCalibrationSession: 60,
    spinsPerEvaluationSession: 80
  });

  const report = evaluateOutOfSample(dataset);

  assert.equal(report.invariants.preOutcomeLoggingVerified, true);
  assert.equal(report.invariants.disjointSplitsVerified, true);
  assert.equal(report.invariants.gameIsolationVerified, true);

  assert.equal(report.perGame.length, 3);
  assert.ok(report.aggregate.totalEvaluationSpins > 0);
  assert.equal(report.aggregate.totalPredictionsLogged, report.aggregate.totalEvaluationSpins);

  assert.ok(report.aggregate.scatterBrierScore >= 0 && report.aggregate.scatterBrierScore <= 1);
  assert.ok(report.aggregate.hitBrierScore >= 0 && report.aggregate.hitBrierScore <= 1);
  assert.ok(report.aggregate.calibrationMae >= 0 && report.aggregate.calibrationMae <= 1);
  assert.equal(report.aggregate.scatterFallacyRejectionRate, 1);

  assert.ok(report.aggregate.strategies['AI Risk-Managed']);
  assert.ok(report.aggregate.strategies['Flat Bet']);
  assert.ok(report.aggregate.strategies['Naive Martingale']);
  assert.ok(report.aggregate.strategies['Random Strategy']);

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'slot-backtest-rep-'));
  const { jsonPath, mdPath } = await writeValidationReports(report, tmpDir);
  const parsed = JSON.parse(await fs.readFile(jsonPath, 'utf8'));
  const md = await fs.readFile(mdPath, 'utf8');

  assert.equal(parsed.aggregate.totalPredictionsLogged, report.aggregate.totalPredictionsLogged);
  assert.match(md, /Slot-Intel Out-of-Sample Backtest & Validation Report/);
  assert.match(md, /Naive Martingale/);

  await fs.rm(tmpDir, { recursive: true, force: true });
});
