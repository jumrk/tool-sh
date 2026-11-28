import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Writes exact observed 8-deck Baccarat out-of-sample validation results to JSON and Markdown.
 * Never fabricates numbers; reports exact observed accuracy, EV, drawdown, and ruin rates.
 *
 * @param {object} report
 * @param {string} reportsDir
 * @returns {Promise<{ jsonPath: string, mdPath: string }>}
 */
export async function writeValidationReports(report, reportsDir) {
  await fs.mkdir(reportsDir, { recursive: true });
  const jsonPath = path.join(reportsDir, 'validation-report.json');
  const mdPath = path.join(reportsDir, 'validation-report.md');

  await fs.writeFile(jsonPath, JSON.stringify(report, null, 2), 'utf8');
  await fs.writeFile(mdPath, formatMarkdownReport(report), 'utf8');

  return { jsonPath, mdPath };
}

/**
 * Formats a transparent Markdown validation report for 8-deck Baccarat evaluation.
 * @param {object} report
 * @returns {string}
 */
export function formatMarkdownReport(report) {
  const lines = [];
  const agg = report.aggregate;

  lines.push('# Baccarat-Intel Out-of-Sample 8-Deck Backtest & Validation Report');
  lines.push('');
  lines.push(`- **Generated At**: ${report.generatedAt}`);
  lines.push(`- **Mode**: ${report.mode}`);
  lines.push(`- **Pre-Outcome Logging Invariant Verified**: ${report.invariants.preOutcomeLoggingVerified}`);
  lines.push(`- **Train/Eval Disjoint Shoes Verified**: ${report.invariants.disjointSplitsVerified}`);
  lines.push(`- **Strict Table Isolation Verified**: ${report.invariants.tableIsolationVerified}`);
  lines.push(`- **Tie Never Recommended Verified**: ${report.invariants.tieNeverRecommended}`);
  lines.push(`- **Total Calibration Hands (Training Shoes)**: ${agg.totalCalibrationHands}`);
  lines.push(`- **Total Held-Out Evaluation Hands**: ${agg.totalEvaluationHands}`);
  lines.push(`- **Total Pre-Outcome Predictions Reconciled**: ${agg.totalPredictionsLogged}`);
  lines.push('');

  lines.push('## 1. Aggregate Prediction & Calibration Metrics (Held-Out Unseen Shoes)');
  lines.push('');
  lines.push('| Metric | Observed Value | Notes |');
  lines.push('|---|---:|---|');
  lines.push(`| Non-Tie Side Accuracy | ${(agg.nonTieSideAccuracy * 100).toFixed(2)}% | Baseline Banker vs Player (~50.68% theoretical) |`);
  lines.push(`| All-Hand Side Accuracy (incl. Tie) | ${(agg.allHandSideAccuracy * 100).toFixed(2)}% | Includes ~9.5% Tie pushes |`);
  lines.push(`| Multi-Class Brier Score (B/P/T) | ${agg.brierMultiClass.toFixed(4)} | Lower is better calibrated |`);
  lines.push(`| Banker Brier Score | ${agg.brierBanker.toFixed(4)} | Binary Banker outcome calibration |`);
  lines.push(`| Probability Calibration Error (MAE) | ${(agg.calibrationMae * 100).toFixed(2)}% | Predicted vs observed B/P frequency MAE |`);
  lines.push(`| Roadmap Pattern Fallacy Rejection Rate | ${(agg.patternFallacyRejectionRate * 100).toFixed(2)}% | Rejects guaranteed "theo bệt / bẻ cầu" determinism |`);
  lines.push('');

  lines.push('## 2. Paired Strategy Comparison Across Identical Unseen 8-Deck Shoes');
  lines.push('');
  lines.push('| Strategy | Non-Tie Acc (%) | Observed EV (%) | Avg Final | Median Final | Avg Return (%) | Avg MaxDD (%) | Ruin Rate (%) |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  for (const [name, s] of Object.entries(agg.strategies)) {
    lines.push(
      `| ${name} | ${s.avgAccuracyExclTiePct.toFixed(2)}% | ${s.observedEvPct.toFixed(2)}% | ${s.avgFinalBankroll.toFixed(2)} | ${s.medianFinalBankroll.toFixed(2)} | ${s.avgReturnPct.toFixed(2)}% | ${s.avgMaxDrawdownPct.toFixed(2)}% | ${(s.ruinRate * 100).toFixed(2)}% |`
    );
  }
  lines.push('');

  lines.push('## 3. Per-Table Out-of-Sample Breakdown');
  lines.push('');
  for (const table of report.perTable) {
    lines.push(`### ${table.tableName} (\`${table.tableId}\` — ${table.isCommissionFree ? 'Super 6 No-Commission' : '5% Banker Commission'})`);
    lines.push('');
    lines.push(`- **Calibration / Evaluation Hands**: ${table.calibrationHands} cal / ${table.evaluationHands} eval (${table.evaluationShoes} unseen shoes)`);
    lines.push(`- **Observed B / P / T**: ${table.observedOutcomeRates.bankerPct.toFixed(2)}% / ${table.observedOutcomeRates.playerPct.toFixed(2)}% / ${table.observedOutcomeRates.tiePct.toFixed(2)}%`);
    lines.push(`- **Non-Tie Side Accuracy**: ${(table.nonTieSideAccuracy * 100).toFixed(2)}% | **Multi-Class Brier**: ${table.brierMultiClass.toFixed(4)} | **Calibration MAE**: ${(table.calibrationMae * 100).toFixed(2)}%`);
    lines.push('');
    lines.push('| Strategy | Non-Tie Acc (%) | Observed EV (%) | Avg Final | Median Final | Avg MaxDD (%) | Ruin Rate (%) |');
    lines.push('|---|---:|---:|---:|---:|---:|---:|');
    for (const [name, s] of Object.entries(table.strategies)) {
      lines.push(
        `| ${name} | ${s.avgAccuracyExclTiePct.toFixed(2)}% | ${s.observedEvPct.toFixed(2)}% | ${s.avgFinalBankroll.toFixed(2)} | ${s.medianFinalBankroll.toFixed(2)} | ${s.avgMaxDrawdownPct.toFixed(2)}% | ${(s.ruinRate * 100).toFixed(2)}% |`
      );
    }
    lines.push('');
  }

  lines.push('## 4. Scientific Conclusions & Honest Baccarat Limitations');
  lines.push('');
  for (const note of report.conclusions) {
    lines.push(`- ${note}`);
  }
  lines.push('');

  return lines.join('\n');
}
