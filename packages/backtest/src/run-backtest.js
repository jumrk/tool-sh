import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectMultiShoeDataset } from './shoe-simulator.js';
import { evaluateBaccaratOutOfSample } from './evaluator.js';
import { writeValidationReports } from './reporter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(__dirname, '..');
const DEFAULT_REPORTS_DIR = path.join(PACKAGE_ROOT, 'reports');
const DEFAULT_RECORDED_DIR = path.resolve(PACKAGE_ROOT, '..', 'core', 'data');

/**
 * Runs the full multi-shoe 8-deck Baccarat out-of-sample evaluation and writes verifiable reports.
 * @param {object} [options]
 * @returns {Promise<{ report: object, jsonPath: string, mdPath: string }>}
 */
export async function runBacktest(options = {}) {
  const {
    calibrationShoesPerTable = 3,
    evaluationShoesPerTable = 8,
    recordedJsonlPath = process.env.BACCARAT_RECORDED_JSONL || DEFAULT_RECORDED_DIR,
    reportsDir = DEFAULT_REPORTS_DIR
  } = options;

  const dataset = await collectMultiShoeDataset({
    calibrationShoesPerTable,
    evaluationShoesPerTable,
    recordedJsonlPath
  });

  const report = evaluateBaccaratOutOfSample(dataset);
  const { jsonPath, mdPath } = await writeValidationReports(report, reportsDir);

  return { report, jsonPath, mdPath };
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const { report, jsonPath, mdPath } = await runBacktest();
  const agg = report.aggregate;
  console.log('=== Baccarat-Intel Out-of-Sample 8-Deck Backtest Complete ===');
  console.log(`Tables: ${agg.totalTables} (${agg.totalCalibrationHands} cal hands / ${agg.totalEvaluationHands} eval hands)`);
  console.log(`Pre-outcome predictions logged & reconciled: ${agg.totalPredictionsLogged}`);
  console.log(
    `Non-Tie accuracy: ${(agg.nonTieSideAccuracy * 100).toFixed(2)}% | Multi-Class Brier: ${agg.brierMultiClass.toFixed(4)} | Calibration MAE: ${(agg.calibrationMae * 100).toFixed(2)}% | Tie-never-recommended: ${report.invariants.tieNeverRecommended}`
  );
  for (const [name, s] of Object.entries(agg.strategies)) {
    console.log(
      `  [${name}] Acc=${s.avgAccuracyExclTiePct.toFixed(2)}% | EV=${s.observedEvPct.toFixed(2)}% | AvgFinal=${s.avgFinalBankroll.toFixed(2)} | MedFinal=${s.medianFinalBankroll.toFixed(2)} | MaxDD=${s.avgMaxDrawdownPct.toFixed(2)}% | Ruin=${(s.ruinRate * 100).toFixed(2)}%`
    );
  }
  console.log(`Reports written to:\n  - ${jsonPath}\n  - ${mdPath}`);
}
