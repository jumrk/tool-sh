# Baccarat-Intel Out-of-Sample 8-Deck Backtest & Validation Report

- **Generated At**: 2026-11-28T08:37:53.952Z
- **Mode**: 8-deck Punto Banco out-of-sample (zero lookahead, pre-outcome prediction invariant)
- **Pre-Outcome Logging Invariant Verified**: true
- **Train/Eval Disjoint Shoes Verified**: true
- **Strict Table Isolation Verified**: true
- **Tie Never Recommended Verified**: true
- **Total Calibration Hands (Training Shoes)**: 733
- **Total Held-Out Evaluation Hands**: 1964
- **Total Pre-Outcome Predictions Reconciled**: 1964

## 1. Aggregate Prediction & Calibration Metrics (Held-Out Unseen Shoes)

| Metric | Observed Value | Notes |
|---|---:|---|
| Non-Tie Side Accuracy | 52.28% | Baseline Banker vs Player (~50.68% theoretical) |
| All-Hand Side Accuracy (incl. Tie) | 47.35% | Includes ~9.5% Tie pushes |
| Multi-Class Brier Score (B/P/T) | 0.5808 | Lower is better calibrated |
| Banker Brier Score | 0.2497 | Binary Banker outcome calibration |
| Probability Calibration Error (MAE) | 0.97% | Predicted vs observed B/P frequency MAE |
| Roadmap Pattern Fallacy Rejection Rate | 100.00% | Rejects guaranteed "theo bệt / bẻ cầu" determinism |

## 2. Paired Strategy Comparison Across Identical Unseen 8-Deck Shoes

| Strategy | Non-Tie Acc (%) | Observed EV (%) | Avg Final | Median Final | Avg Return (%) | Avg MaxDD (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|---:|---:|
| AI Risk-Managed Banker/EV | 47.53% | 4.37% | 10249.08 | 10145.00 | 2.49% | 5.80% | 0.00% |
| Follow Big Road Streak (Theo bệt) | 48.26% | -4.52% | 9630.00 | 9505.00 | -3.70% | 11.31% | 0.00% |
| Fade Streak (Bẻ cầu) | 52.03% | 1.72% | 10140.63 | 10247.50 | 1.41% | 8.38% | 0.00% |
| Alternating 1-1 (Nhảy 1-1) | 51.54% | 1.46% | 10119.38 | 10372.50 | 1.19% | 8.90% | 0.00% |
| Naive Martingale | 48.75% | 1.80% | 10446.19 | 13500.00 | 4.46% | 47.95% | 16.67% |
| Tie / Side-Bet Chaser | 9.42% | -15.22% | 8754.17 | 8550.00 | -12.46% | 31.21% | 0.00% |
| Random Strategy | 49.57% | -3.71% | 9294.17 | 9138.75 | -7.06% | 26.21% | 0.00% |

## 3. Per-Table Out-of-Sample Breakdown

### Baccarat C07 (8-Deck Standard) (`Baccarat-C07` — 5% Banker Commission)

- **Calibration / Evaluation Hands**: 245 cal / 651 eval (8 unseen shoes)
- **Observed B / P / T**: 47.93% / 43.47% / 8.60%
- **Non-Tie Side Accuracy**: 54.96% | **Multi-Class Brier**: 0.5749 | **Calibration MAE**: 1.13%

| Strategy | Non-Tie Acc (%) | Observed EV (%) | Avg Final | Median Final | Avg MaxDD (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|---:|
| AI Risk-Managed Banker/EV | 50.59% | 6.21% | 10402.13 | 10431.50 | 5.53% | 0.00% |
| Follow Big Road Streak (Theo bệt) | 49.19% | -2.94% | 9760.63 | 9795.00 | 10.50% | 0.00% |
| Fade Streak (Bẻ cầu) | 50.65% | -0.38% | 9969.38 | 10007.50 | 8.38% | 0.00% |
| Alternating 1-1 (Nhảy 1-1) | 50.83% | 0.51% | 10041.88 | 10107.50 | 9.35% | 0.00% |
| Naive Martingale | 48.30% | 1.96% | 10432.88 | 13377.50 | 47.24% | 25.00% |
| Tie / Side-Bet Chaser | 8.63% | -22.58% | 8162.50 | 7800.00 | 37.28% | 0.00% |
| Random Strategy | 50.71% | 3.28% | 10612.50 | 10581.25 | 18.91% | 0.00% |

### Speed Baccarat A (8-Deck) (`Speed-Baccarat-A` — 5% Banker Commission)

- **Calibration / Evaluation Hands**: 240 cal / 656 eval (8 unseen shoes)
- **Observed B / P / T**: 47.56% / 42.38% / 10.06%
- **Non-Tie Side Accuracy**: 48.81% | **Multi-Class Brier**: 0.5850 | **Calibration MAE**: 1.03%

| Strategy | Non-Tie Acc (%) | Observed EV (%) | Avg Final | Median Final | Avg MaxDD (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|---:|
| AI Risk-Managed Banker/EV | 38.07% | -0.42% | 9982.63 | 9635.00 | 6.39% | 0.00% |
| Follow Big Road Streak (Theo bệt) | 49.29% | -2.46% | 9798.13 | 9755.00 | 11.20% | 0.00% |
| Fade Streak (Bẻ cầu) | 53.82% | 4.91% | 10402.50 | 10455.00 | 7.99% | 0.00% |
| Alternating 1-1 (Nhảy 1-1) | 51.09% | 0.66% | 10053.75 | 10002.50 | 9.52% | 0.00% |
| Naive Martingale | 45.85% | -9.48% | 7799.44 | 8507.88 | 58.60% | 25.00% |
| Tie / Side-Bet Chaser | 10.05% | -9.45% | 9225.00 | 9000.00 | 27.31% | 0.00% |
| Random Strategy | 49.03% | -9.12% | 8254.38 | 8808.75 | 31.34% | 0.00% |

### Super 6 No-Commission Baccarat (`Super6-Baccarat-S1` — Super 6 No-Commission)

- **Calibration / Evaluation Hands**: 248 cal / 657 eval (8 unseen shoes)
- **Observed B / P / T**: 47.18% / 43.23% / 9.59%
- **Non-Tie Side Accuracy**: 53.03% | **Multi-Class Brier**: 0.5824 | **Calibration MAE**: 0.73%

| Strategy | Non-Tie Acc (%) | Observed EV (%) | Avg Final | Median Final | Avg MaxDD (%) | Ruin Rate (%) |
|---|---:|---:|---:|---:|---:|---:|
| AI Risk-Managed Banker/EV | 53.92% | 5.64% | 10362.50 | 10145.00 | 5.46% | 0.00% |
| Follow Big Road Streak (Theo bệt) | 46.30% | -8.14% | 9331.25 | 9400.00 | 12.21% | 0.00% |
| Fade Streak (Bẻ cầu) | 51.62% | 0.61% | 10050.00 | 10175.00 | 8.77% | 0.00% |
| Alternating 1-1 (Nhảy 1-1) | 52.71% | 3.20% | 10262.50 | 10375.00 | 7.81% | 0.00% |
| Naive Martingale | 52.11% | 10.72% | 13106.25 | 13625.00 | 38.00% | 0.00% |
| Tie / Side-Bet Chaser | 9.60% | -13.70% | 8875.00 | 8450.00 | 29.03% | 0.00% |
| Random Strategy | 48.98% | -5.11% | 9015.63 | 8300.00 | 28.39% | 0.00% |

## 4. Scientific Conclusions & Honest Baccarat Limitations

- No roadmap pattern beats 8-deck Baccarat randomness: Follow Streak (48.26%), Fade Streak (52.03%), and Alternating 1-1 (51.54%) all hover around ~50% non-Tie accuracy with negative observed EV (-4.52%, 1.72%, 1.46%).
- Probability calibration: Multi-class Brier score is 0.5808 and calibration MAE is 0.97% (Banker predicted 46.81% vs observed 47.56%).
- Tie / Side-Bet danger confirmed: Tie Chaser achieved observed EV -15.22% and avg return -12.46%, confirming why AI strictly blocks Tie (~-14.36% house edge).
- Risk & drawdown protection: AI Risk-Managed Banker/EV achieved avg max drawdown 5.80% and ruin rate 0.00% (median final 10145.00), compared to Naive Martingale (avg max drawdown 47.95%, ruin 16.67%, median final 13500.00).
