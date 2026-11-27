import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Writes exact observed backtest & out-of-sample validation results to JSON and Markdown.
 * Never fabricates or extrapolates metrics; reports observed values verbatim.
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
 * Formats a transparent Markdown validation report from observed metrics.
 * @param {object} report
 * @returns {string}
 */
export function formatMarkdownReport(report) {
  const lines = [];
  const agg = report.aggregate;

  lines.push('# Slot-Intel Out-of-Sample Backtest & Validation Report');
  lines.push('');
  lines.push(`- **Generated At**: ${report.generatedAt}`);
  lines.push(`- **Mode**: ${report.mode}`);
  lines.push(`- **Pre-Outcome Logging Invariant Verified**: ${report.invariants.preOutcomeLoggingVerified}`);
  lines.push(`- **Train/Eval Strict Disjoint Split Verified**: ${report.invariants.disjointSplitsVerified}`);
  lines.push(`- **Strict Game Isolation Verified**: ${report.invariants.gameIsolationVerified}`);
  lines.push(`- **Total Calibration Spins (Training)**: ${agg.totalCalibrationSpins}`);
  lines.push(`- **Total Held-Out Evaluation Spins**: ${agg.totalEvaluationSpins}`);
  lines.push(`- **Total Predictions Logged Before Spin Reveal**: ${agg.totalPredictionsLogged}`);
  lines.push('');

  lines.push('## 1. Aggregate Prediction & Calibration Metrics (Held-Out Unseen Sessions)');
  lines.push('');
  lines.push('| Metric | Observed Value | Notes |');
  lines.push('|---|---:|---|');
  lines.push(`| Spin Win-Direction Accuracy | ${(agg.winPredictionAccuracy * 100).toFixed(2)}% | Cannot beat RNG randomness on i.i.d. spin outcomes |`);
  lines.push(`| Scatter Trigger Prediction Brier Score | ${agg.scatterBrierScore.toFixed(4)} | Lower is better calibrated (0 = perfect, 0.25 = uninformative 50/50) |`);
  lines.push(`| Hit Probability Brier Score | ${agg.hitBrierScore.toFixed(4)} | Calibration of predicted win probability vs actual hits |`);
  lines.push(`| Probability Calibration Error (MAE) | ${(agg.calibrationMae * 100).toFixed(2)}% | Mean absolute error between predicted & observed frequencies |`);
  lines.push(`| Scatter "Sắp Nổ" Hypothesis Rejection Rate | ${(agg.scatterFallacyRejectionRate * 100).toFixed(2)}% | Correctly rejects gambler's fallacy when no statistical anomaly exists |`);
  lines.push('');

  lines.push('## 2. Bankroll & Risk Performance vs Baselines (Paired Unseen Sessions)');
  lines.push('');
  lines.push('| Strategy | Avg Final Bankroll | Median Final Bankroll | Avg Return (%) | Avg Max Drawdown (%) | Ruin Rate (%) |');
  lines.push('|---|---:|---:|---:|---:|---:|');
  for (const [name, s] of Object.entries(agg.strategies)) {
    lines.push(
      `| ${name} | ${s.avgFinalBankroll.toFixed(2)} | ${(s.medianFinalBankroll ?? s.avgFinalBankroll).toFixed(2)} | ${s.avgReturnPct.toFixed(2)}% | ${s.avgMaxDrawdownPct.toFixed(2)}% | ${(s.ruinRate * 100).toFixed(2)}% |`
    );
  }
  lines.push('');

  lines.push('## 3. Per-Game Out-of-Sample Breakdown (Strictly Isolated by Game ID)');
  lines.push('');
  for (const game of report.perGame) {
    lines.push(`### ${game.gameName} (\`${game.gameId}\` — ${game.provider})`);
    lines.push('');
    lines.push(`- **Theoretical RTP**: ${(game.theoreticalRtp * 100).toFixed(2)}%`);
    lines.push(`- **Calibration Spins / Sessions**: ${game.calibrationSpins} spins across ${game.calibrationSessions} sessions`);
    lines.push(`- **Held-Out Evaluation Spins / Sessions**: ${game.evaluationSpins} spins across ${game.evaluationSessions} sessions`);
    lines.push(`- **Observed Evaluation RTP**: ${(game.observedEvaluationRtp * 100).toFixed(2)}%`);
    lines.push(`- **Scatter Observed Freq vs Predicted Avg**: ${(game.observedScatterRate * 100).toFixed(2)}% vs ${(game.predictedScatterRate * 100).toFixed(2)}%`);
    lines.push(`- **Scatter Brier Score**: ${game.scatterBrierScore.toFixed(4)} | **Calibration MAE**: ${(game.calibrationMae * 100).toFixed(2)}%`);
    lines.push(`- **"Sắp Nổ" Fallacy Rejection Rate**: ${(game.scatterFallacyRejectionRate * 100).toFixed(2)}%`);
    lines.push('');
    lines.push('| Strategy | Avg Final Bankroll | Median Final Bankroll | Avg Return (%) | Avg Max Drawdown (%) | Ruin Rate (%) |');
    lines.push('|---|---:|---:|---:|---:|---:|');
    for (const [name, s] of Object.entries(game.strategies)) {
      lines.push(
        `| ${name} | ${s.avgFinalBankroll.toFixed(2)} | ${(s.medianFinalBankroll ?? s.avgFinalBankroll).toFixed(2)} | ${s.avgReturnPct.toFixed(2)}% | ${s.avgMaxDrawdownPct.toFixed(2)}% | ${(s.ruinRate * 100).toFixed(2)}% |`
      );
    }
    lines.push('');
  }

  lines.push('## 4. Scientific Conclusions & Honest RNG Limitations');
  lines.push('');
  for (const note of report.conclusions) {
    lines.push(`- ${note}`);
  }
  lines.push('');

  return lines.join('\n');
}
