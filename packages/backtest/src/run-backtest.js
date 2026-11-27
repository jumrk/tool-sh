import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectMultiSessionDataset } from './session-collector.js';
import { evaluateOutOfSample } from './evaluator.js';
import { writeValidationReports } from './reporter.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(__dirname, '..');
const DEFAULT_REPORTS_DIR = path.join(PACKAGE_ROOT, 'reports');
const DEFAULT_RECORDED_DIR = path.resolve(PACKAGE_ROOT, '..', 'core', 'data');

/**
 * Runs the full multi-session out-of-sample evaluation and writes verifiable reports.
 * @param {object} [options]
 * @returns {Promise<{ report: object, jsonPath: string, mdPath: string }>}
 */
export async function runBacktest(options = {}) {
  const {
    calibrationSessionsPerGame = 3,
    evaluationSessionsPerGame = 5,
    spinsPerCalibrationSession = 120,
    spinsPerEvaluationSession = 150,
    recordedJsonlPath = process.env.SLOT_RECORDED_JSONL || DEFAULT_RECORDED_DIR,
    reportsDir = DEFAULT_REPORTS_DIR
  } = options;

  const dataset = await collectMultiSessionDataset({
    calibrationSessionsPerGame,
    evaluationSessionsPerGame,
    spinsPerCalibrationSession,
    spinsPerEvaluationSession,
    recordedJsonlPath
  });

  const report = evaluateOutOfSample(dataset);
  const { jsonPath, mdPath } = await writeValidationReports(report, reportsDir);

  return { report, jsonPath, mdPath };
}

const isDirectExecution =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  const { report, jsonPath, mdPath } = await runBacktest();
  const agg = report.aggregate;
  console.log('=== Slot-Intel Out-of-Sample Backtest Complete ===');
  console.log(`Games evaluated: ${agg.totalGames} (${agg.totalCalibrationSpins} cal spins / ${agg.totalEvaluationSpins} eval spins)`);
  console.log(`Pre-outcome predictions logged & reconciled: ${agg.totalPredictionsLogged}`);
  console.log(`Win prediction accuracy: ${(agg.winPredictionAccuracy * 100).toFixed(2)}% | Hit Brier: ${agg.hitBrierScore.toFixed(4)} | Scatter Brier: ${agg.scatterBrierScore.toFixed(4)}`);
  console.log(`Calibration MAE: ${(agg.calibrationMae * 100).toFixed(2)}% | Scatter "sap no" rejection rate: ${(agg.scatterFallacyRejectionRate * 100).toFixed(2)}%`);
  for (const [name, s] of Object.entries(agg.strategies)) {
    console.log(
      `  [${name}] Avg Final=${s.avgFinalBankroll.toFixed(2)} | Median=${s.medianFinalBankroll.toFixed(2)} | Return=${s.avgReturnPct.toFixed(2)}% | Avg MaxDD=${s.avgMaxDrawdownPct.toFixed(2)}% | Ruin=${(s.ruinRate * 100).toFixed(2)}%`
    );
  }
  console.log(`Reports written to:\n  - ${jsonPath}\n  - ${mdPath}`);
}
