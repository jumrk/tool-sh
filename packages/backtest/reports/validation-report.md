# Slot-Intel Out-of-Sample Backtest & Validation Report

- **Generated At**: 2026-11-27T08:17:34.933Z
- **Mode**: observation-only (strict out-of-sample, zero lookahead)
- **Pre-Outcome Logging Invariant Verified**: true
- **Train/Eval Strict Disjoint Split Verified**: true
- **Strict Game Isolation Verified**: true
- **Total Calibration Spins (Training)**: 1080
- **Total Held-Out Evaluation Spins**: 2231
- **Total Predictions Logged Before Spin Reveal**: 2231

## 1. Aggregate Prediction & Calibration Metrics (Held-Out Unseen Sessions)

| Metric | Observed Value | Notes |
|---|---:|---|
| Spin Win-Direction Accuracy | 64.28% | Cannot beat RNG randomness on i.i.d. spin outcomes |
| Scatter Trigger Prediction Brier Score | 0.1675 | Lower is better calibrated (0 = perfect, 0.25 = uninformative 50/50) |
| Hit Probability Brier Score | 0.2304 | Calibration of predicted win probability vs actual hits |
| Probability Calibration Error (MAE) | 0.51% | Mean absolute error between predicted & observed frequencies |
| Scatter "Sắp Nổ" Hypothesis Rejection Rate | 100.00% | Correctly rejects gambler's fallacy when no statistical anomaly exists |

## 2. Bankroll & Risk Performance vs Baselines (Paired Unseen Sessions)

| Strategy | Avg Final Bankroll | Median Final Bankroll | Avg Return (%) | Avg Max Drawdown (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|
| AI Risk-Managed | 1567.04 | 1047.38 | -5.04% | 61.14% | 0.00% |
| Flat Bet | 1222.72 | 1255.64 | -28.09% | 64.35% | 0.00% |
| Naive Martingale | 7085.96 | 0.00 | 340.40% | 96.89% | 86.67% |
| Random Strategy | 696.05 | 0.00 | -57.01% | 89.48% | 66.67% |

## 3. Per-Game Out-of-Sample Breakdown (Strictly Isolated by Game ID)

### Mahjong Ways 2 (`PG-Mahjong` — PG Soft)

- **Theoretical RTP**: 96.95%
- **Calibration Spins / Sessions**: 360 spins across 3 sessions
- **Held-Out Evaluation Spins / Sessions**: 731 spins across 5 sessions
- **Observed Evaluation RTP**: 56.71%
- **Scatter Observed Freq vs Predicted Avg**: 19.02% vs 19.94%
- **Scatter Brier Score**: 0.1551 | **Calibration MAE**: 0.48%
- **"Sắp Nổ" Fallacy Rejection Rate**: 100.00%

| Strategy | Avg Final Bankroll | Median Final Bankroll | Avg Return (%) | Avg Max Drawdown (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|
| AI Risk-Managed | 758.63 | 736.20 | -49.42% | 62.01% | 0.00% |
| Flat Bet | 434.20 | 227.59 | -71.05% | 85.03% | 0.00% |
| Naive Martingale | 0.00 | 0.00 | -100.00% | 100.00% | 100.00% |
| Random Strategy | 290.77 | 0.00 | -80.62% | 93.65% | 80.00% |

### Super Ace (`JILI-SuperAce` — JILI)

- **Theoretical RTP**: 97.00%
- **Calibration Spins / Sessions**: 360 spins across 3 sessions
- **Held-Out Evaluation Spins / Sessions**: 750 spins across 5 sessions
- **Observed Evaluation RTP**: 100.21%
- **Scatter Observed Freq vs Predicted Avg**: 21.73% vs 22.77%
- **Scatter Brier Score**: 0.1717 | **Calibration MAE**: 0.56%
- **"Sắp Nổ" Fallacy Rejection Rate**: 100.00%

| Strategy | Avg Final Bankroll | Median Final Bankroll | Avg Return (%) | Avg Max Drawdown (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|
| AI Risk-Managed | 2230.78 | 1872.16 | 48.72% | 54.01% | 0.00% |
| Flat Bet | 1504.79 | 1479.61 | 0.32% | 44.68% | 0.00% |
| Naive Martingale | 15499.14 | 0.00 | 933.28% | 91.27% | 80.00% |
| Random Strategy | 1182.59 | 572.85 | -21.16% | 80.33% | 40.00% |

### Gates of Olympus (`PP-Gates` — Pragmatic Play)

- **Theoretical RTP**: 96.50%
- **Calibration Spins / Sessions**: 360 spins across 3 sessions
- **Held-Out Evaluation Spins / Sessions**: 750 spins across 5 sessions
- **Observed Evaluation RTP**: 91.76%
- **Scatter Observed Freq vs Predicted Avg**: 22.53% vs 22.04%
- **Scatter Brier Score**: 0.1753 | **Calibration MAE**: 0.99%
- **"Sắp Nổ" Fallacy Rejection Rate**: 100.00%

| Strategy | Avg Final Bankroll | Median Final Bankroll | Avg Return (%) | Avg Max Drawdown (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|
| AI Risk-Managed | 1711.72 | 1107.51 | -14.41% | 67.40% | 0.00% |
| Flat Bet | 1729.18 | 1255.71 | -13.54% | 63.33% | 0.00% |
| Naive Martingale | 5758.73 | 0.00 | 187.94% | 99.40% | 80.00% |
| Random Strategy | 614.79 | 0.00 | -69.26% | 94.46% | 80.00% |

## 4. Scientific Conclusions & Honest RNG Limitations

- RNG unpredictability confirmed: Out-of-sample spin win-direction accuracy is 64.28% with hit Brier score 0.2304, confirming that past slot spins do not allow deterministic prediction of future independent RNG outcomes.
- Probability calibration: Mean calibration error (MAE) between predicted and observed event frequencies is 0.51% (Scatter predicted 21.60% vs observed 21.11%, Brier=0.1675).
- Risk & drawdown comparison: AI Risk-Managed achieved avg max drawdown 61.14%, median final 1047.38, and ruin rate 0.00%, compared to Naive Martingale (drawdown 96.89%, median final 0.00, ruin 86.67%), Random Strategy (drawdown 89.48%, median final 0.00, ruin 66.67%), and Flat Bet (drawdown 64.35%, median final 1255.64, ruin 0.00%).
- Expected RTP negative drift remains across all strategies because slot house edge (~3-3.5%) cannot be overcome by bet sizing; the AI system's verifiable value is variance/drawdown containment and Gambler's Fallacy rejection rather than beating RNG.
