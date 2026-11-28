import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RECOMMENDATION_STATUSES,
  SIMPLE_BET_ACTIONS,
  BUY_BONUS_DECISIONS,
  ValidationError,
  validateSpinObservation,
  statisticalEngine,
  analyzeProbabilities,
  analyzeScatterBonus,
  analyzeBuyFeature,
  analyzePatternTrend,
  analyzeRtpVolatility,
  evaluateRiskManagement,
  summarizeSession,
  comparePhases,
  compareSessionsByGame,
  evaluateConfidence,
  buildRecommendation,
  roundToPracticalDenomination,
  buildSpinHistory,
  buildNextSpinForecast
} from '../src/index.js';

function makeSpins(count, overridesFn = () => ({})) {
  let balance = 1000;
  const spins = [];
  for (let i = 0; i < count; i += 1) {
    const base = {
      sessionId: 'sess-1',
      gameId: 'game-a',
      gameName: 'Mahjong Test',
      provider: 'PG',
      spinIndex: i,
      timestamp: 1700000000000 + i * 2000,
      betAmount: 10,
      winAmount: i % 4 === 0 ? 15 : 0,
      scatterCount: i % 15 === 0 ? 2 : 0,
      wildCount: i % 5 === 0 ? 1 : 0,
      bonusCount: 0,
      freeSpinCount: 0,
      isFreeSpin: false,
      buyFeatureCost: 0,
      isBuyFeature: false,
      recognitionConfidence: 0.98,
      source: 'test'
    };
    const merged = { ...base, ...overridesFn(i, balance) };
    const balanceBefore = merged.balanceBefore ?? balance;
    const cost = merged.isBuyFeature && merged.buyFeatureCost > 0 ? merged.buyFeatureCost : merged.betAmount;
    const balanceAfter = merged.balanceAfter ?? Math.max(0, balanceBefore - cost + merged.winAmount);
    balance = balanceAfter;
    spins.push(
      validateSpinObservation({
        ...merged,
        balanceBefore,
        balanceAfter
      })
    );
  }
  return spins;
}

describe('Types & Validators', () => {
  it('validates SpinObservation and rejects invalid inputs', () => {
    const valid = validateSpinObservation({
      sessionId: 's1',
      gameId: 'g1',
      spinIndex: 0,
      betAmount: 10,
      winAmount: 25,
      balanceBefore: 100,
      balanceAfter: 115
    });
    assert.equal(valid.spinId, 's1#0');
    assert.equal(valid.recognitionConfidence, 1);

    assert.throws(
      () => validateSpinObservation({ sessionId: '', gameId: 'g1', spinIndex: 0, betAmount: 10, winAmount: 0 }),
      ValidationError
    );
    assert.throws(
      () => validateSpinObservation({ sessionId: 's1', gameId: 'g1', spinIndex: -1, betAmount: 10, winAmount: 0 }),
      ValidationError
    );
    assert.throws(
      () =>
        validateSpinObservation({
          sessionId: 's1',
          gameId: 'g1',
          spinIndex: 0,
          betAmount: 10,
          winAmount: 0,
          recognitionConfidence: 1.5
        }),
      ValidationError
    );
  });
});

describe('Statistical Engine', () => {
  it('computes accurate descriptive stats and Wilson/Normal intervals', () => {
    const desc = statisticalEngine.describeSeries([2, 4, 4, 4, 5, 5, 7, 9]);
    assert.equal(desc.count, 8);
    assert.equal(desc.mean, 5);
    assert.equal(desc.median, 4.5);
    assert.ok(Math.abs(desc.stdDev - Math.sqrt(32 / 7)) < 1e-9);

    const wZero = statisticalEngine.wilsonInterval(0, 20);
    assert.equal(wZero.lower, 0);
    assert.ok(wZero.upper > 0.1 && wZero.upper < 0.25);

    const wHalf = statisticalEngine.wilsonInterval(50, 100);
    assert.ok(Math.abs(wHalf.point - 0.5) < 1e-9);
    assert.ok(wHalf.lower > 0.39 && wHalf.upper < 0.61);

    const norm = statisticalEngine.normalInterval(0.96, 2.0, 100);
    assert.ok(Math.abs(norm.standardError - 0.2) < 1e-9);
  });

  it('computes binomial test, chi-square goodness of fit, and runs test', () => {
    const binFair = statisticalEngine.binomialTest(50, 100, 0.5);
    assert.equal(binFair.significantAt05, false);
    assert.ok(binFair.pValue > 0.9);

    const binSkewed = statisticalEngine.binomialTest(85, 100, 0.5);
    assert.equal(binSkewed.significantAt05, true);
    assert.ok(binSkewed.pValue < 1e-6);

    const chiFair = statisticalEngine.chiSquareGoodnessOfFit([24, 26, 25, 25], [25, 25, 25, 25]);
    assert.equal(chiFair.significantAt05, false);
    assert.ok(chiFair.pValue > 0.9);

    const chiSkew = statisticalEngine.chiSquareGoodnessOfFit([70, 10, 10, 10], [25, 25, 25, 25]);
    assert.equal(chiSkew.significantAt05, true);
    assert.ok(chiSkew.pValue < 1e-6);

    // Alternating sequence has too many runs -> non-random
    const altSeq = Array.from({ length: 40 }, (_, i) => i % 2);
    const runsAlt = statisticalEngine.runsTest(altSeq);
    assert.equal(runsAlt.adequateSample, true);
    assert.equal(runsAlt.independentAt05, false);
  });
});

describe('Probability Engine', () => {
  it('separates theoretical, empirical, observed, AI prediction, and indeterminable factors', () => {
    const spins = makeSpins(40, (i) => ({
      symbolsDetected: { GoldIngot: i % 2 === 0 ? 2 : 0 },
      scatterCount: i % 10 === 0 ? 1 : 0
    }));

    const result = analyzeProbabilities(spins, {
      gameId: 'game-a',
      theoreticalScatterProb: 0.08,
      historicalProfile: { gameId: 'game-a', totalSpins: 200, totalScatterHits: 18 }
    });

    assert.equal(result.gameId, 'game-a');
    assert.ok(result.indeterminableFactors.length >= 3);
    const scatter = result.bySymbol.Scatter;
    assert.equal(scatter.theoretical.probability, 0.08);
    assert.equal(scatter.empirical.probability, 18 / 200);
    assert.equal(scatter.observed.spinHits, 4);
    assert.ok(scatter.aiPrediction.estimatedNextSpinHitProb > 0);
    assert.ok(result.bySymbol.GoldIngot);
  });

  it('ignores foreign gameId historical profile to preserve isolation', () => {
    const spins = makeSpins(20);
    const result = analyzeProbabilities(spins, {
      gameId: 'game-a',
      historicalProfile: { gameId: 'game-b', totalSpins: 500, totalScatterHits: 400 }
    });
    assert.equal(result.bySymbol.Scatter.empirical.probability, null);
    assert.equal(result.bySymbol.Scatter.empirical.historicalSpins, 0);
  });

  it('computes perSymbolStats win-when-present, spinHistory labels, and Beta-smoothed nextSpinForecast', () => {
    const spins = makeSpins(10, (i) => ({
      betAmount: 10,
      winAmount: i === 0 ? 30 : i === 1 ? 10 : i === 2 ? 0 : i === 3 ? 20 : 0,
      scatterCount: i === 0 ? 2 : 0,
      symbolsDetected: {
        S1: i < 4 ? 2 : 0, // 4 appearances: wins on i=0 (30), i=1 (10), i=3 (20), loses on i=2 (0) => 75% win rate, avgWin=15, avgNet=5
        'IMG-Vàng': i === 0 || i === 4 ? 1 : 0 // 2 appearances: i=0 (win 30), i=4 (win 0) => 50% win rate, avgWin=15, avgNet=5
      }
    }));

    const prob = analyzeProbabilities(spins, { gameId: 'game-a', theoreticalScatterProb: 0.08 });
    assert.ok(Array.isArray(prob.perSymbolStats));
    const s1 = prob.perSymbolStatsMap.S1;
    assert.equal(s1.appearances, 4);
    assert.equal(s1.appearanceRatePct, 40);
    assert.equal(s1.winningSpinsWithSymbol, 3);
    assert.equal(s1.winRateWhenPresentPct, 75);
    assert.equal(s1.avgWinWhenPresent, 15);
    assert.equal(s1.avgNetWhenPresent, 5);

    const imgGold = prob.perSymbolStatsMap['IMG-Vàng'];
    assert.equal(imgGold.appearances, 2);
    assert.equal(imgGold.winRateWhenPresentPct, 50);

    const history = buildSpinHistory(spins, { limit: 5 });
    assert.equal(history.length, 5);
    // Most recent first (spinIndex 9 down to 5)
    assert.equal(history[0].spinIndex, 9);
    const fullHistory = buildSpinHistory(spins, { limit: 20 });
    const byIdx = Object.fromEntries(fullHistory.map((h) => [h.spinIndex, h]));
    assert.equal(byIdx[0].outcomeLabel, 'ĂN');
    assert.equal(byIdx[0].netAmount, 20);
    assert.ok(byIdx[0].symbolsPresent.includes('Scatter'));
    assert.ok(byIdx[0].symbolsPresent.includes('S1'));
    assert.equal(byIdx[1].outcomeLabel, 'HÒA');
    assert.equal(byIdx[1].netAmount, 0);
    assert.equal(byIdx[2].outcomeLabel, 'KHÔNG ĂN');
    assert.equal(byIdx[2].netAmount, -10);

    const rtpVol = analyzeRtpVolatility(spins, { initialBankroll: 1000, theoreticalRtp: 0.96 });
    const forecast = buildNextSpinForecast({
      spins,
      probability: prob,
      rtpVolatility: rtpVol,
      calibration: { brierWin: 0.21, brierScatter: 0.07, calibrationError: 0.05 }
    });
    assert.ok(forecast.estimatedWinProbPct > 0 && forecast.estimatedWinProbPct < 100);
    assert.ok(forecast.estimatedScatterProbPct > 0 && forecast.estimatedScatterProbPct < 100);
    assert.ok(forecast.expectedPayoutMultiplier > 0);
    assert.equal(forecast.calibrationBrierScore, 0.21);
    assert.match(forecast.uncertaintyNote, /RNG|độc lập|không mang tính dự đoán chắc chắn/i);
  });
});

describe('Scatter & Bonus Engine (Anti-Gambler-Fallacy)', () => {
  it('rejects "sắp nổ Scatter" claim even after a long Scatter drought', () => {
    // 60 spins: scatter only at index 0, then 59 consecutive spins with 0 scatters
    const spins = makeSpins(60, (i) => ({
      scatterCount: i === 0 ? 2 : 0,
      winAmount: i % 5 === 0 ? 10 : 0
    }));

    const res = analyzeScatterBonus(spins, { theoreticalScatterProb: 0.06 });
    assert.equal(res.spinsSinceLastScatter, 59);
    assert.equal(res.scatterReadyHypothesis.supportsDueClaim, false);
    assert.equal(res.scatterReadyHypothesis.cannotDetermineFromPriorSpins, true);
    assert.match(res.scatterReadyHypothesis.conclusion, /phi trí nhớ|không thể|độc lập/i);
  });

  it('tracks bonus triggers and payout stats accurately', () => {
    const spins = makeSpins(30, (i) => ({
      scatterCount: i === 5 || i === 20 ? 3 : 0,
      freeSpinCount: i === 5 ? 10 : 0,
      isFreeSpin: i >= 6 && i <= 10,
      winAmount: i >= 6 && i <= 10 ? 50 : 0
    }));
    const res = analyzeScatterBonus(spins);
    assert.equal(res.freeSpinTriggers, 1);
    assert.equal(res.bonusPayoutStats.count, 6);
    assert.equal(res.bonusPayoutStats.mean, 250 / 6);
  });
});

describe('Buy Feature Engine', () => {
  it('never recommends Buy Bonus when sample size is below threshold', () => {
    // Even if 3 buys all profited massively, sample size 3 < 15 -> must block!
    const spins = makeSpins(3, () => ({
      isBuyFeature: true,
      buyFeatureCost: 100,
      betAmount: 100,
      winAmount: 500
    }));
    const res = analyzeBuyFeature(spins, { remainingBankroll: 5000, minSamples: 15 });
    assert.equal(res.sufficientSample, false);
    assert.equal(res.shouldAvoidBuy, true);
    assert.equal(res.recommendation, 'KHÔNG NÊN MUA BONUS');
  });

  it('blocks Buy Bonus when ROI is negative or cost exceeds bankroll safety threshold', () => {
    const spins = makeSpins(20, () => ({
      isBuyFeature: true,
      buyFeatureCost: 200,
      betAmount: 200,
      winAmount: 100 // -50% ROI
    }));
    const res = analyzeBuyFeature(spins, { remainingBankroll: 600, minSamples: 15 });
    assert.equal(res.sufficientSample, true);
    assert.equal(res.shouldAvoidBuy, true);
    assert.ok(Math.abs(res.observedRoi - -0.5) < 1e-9);
    assert.equal(res.exceedsBankrollLimit, true);
  });
});

describe('Pattern & Trend Engine', () => {
  it('tracks streaks, moving windows, and forbids predictive determinism', () => {
    const spins = makeSpins(40, (i) => ({
      winAmount: i >= 30 ? 0 : (i % 2 === 0 ? 20 : 0)
    }));
    const res = analyzePatternTrend(spins);
    assert.equal(res.predictiveDeterminism, false);
    // index 29 is odd -> 0 win, plus indices 30..39 -> 11 consecutive losses
    assert.equal(res.streaks.currentLossStreak, 11);
    assert.ok(res.streaks.maxLossStreak >= 11);
    assert.equal(res.movingWindows.w10.hitRate, 0);
  });
});

describe('RTP, Volatility, Risk Management & Gambler Fallacy Blocking', () => {
  it('never increases bet after a losing streak and triggers GIẢM CƯỢC or DỪNG PHIÊN on drawdown', () => {
    // 30 losing spins causing drawdown
    const losingSpins = makeSpins(30, (i) => ({
      betAmount: 20,
      winAmount: 0,
      balanceBefore: 1000 - i * 20,
      balanceAfter: 1000 - (i + 1) * 20
    }));

    const rtpVol = analyzeRtpVolatility(losingSpins, {
      initialBankroll: 1000,
      theoreticalRtp: 0.96,
      baseBet: 20
    });
    const pattern = analyzePatternTrend(losingSpins);
    const risk = evaluateRiskManagement({
      initialBankroll: 1000,
      currentBankroll: rtpVol.currentBankroll, // 400 -> 60% loss!
      currentBet: 20,
      baseBet: 20,
      stopLossPct: 0.35,
      rtpVolatility: rtpVol,
      patternTrend: pattern,
      dataAdequacy: 'LOW'
    });

    assert.equal(risk.gamblersFallacyBlocked, true);
    assert.equal(risk.increaseAfterLossAllowed, false);
    assert.equal(risk.canConsiderIncrease, false);
    assert.equal(risk.stopLossReached, true);
    assert.equal(risk.shouldStopSession, true);
    assert.equal(risk.recommendedBet, 0);
  });

  it('suggests GIẢM CƯỢC when bet exceeds safe fraction of bankroll without hitting stop-loss', () => {
    const spins = makeSpins(25, (i) => ({
      betAmount: 30, // 3% of 1000 bankroll > 2% safe limit
      winAmount: i % 2 === 0 ? 55 : 0
    }));
    const rtpVol = analyzeRtpVolatility(spins, { initialBankroll: 1000, baseBet: 30 });
    const pattern = analyzePatternTrend(spins);
    const risk = evaluateRiskManagement({
      initialBankroll: 1000,
      currentBankroll: rtpVol.currentBankroll,
      currentBet: 30,
      baseBet: 30,
      stopLossPct: 0.5,
      rtpVolatility: rtpVol,
      patternTrend: pattern,
      dataAdequacy: 'LOW'
    });

    assert.equal(risk.shouldStopSession, false);
    assert.equal(risk.shouldReduceBet, true);
    assert.ok(risk.recommendedBet < 30);
  });
});

describe('Session History, Confidence & Recommendation Synthesis', () => {
  it('enforces gameId isolation in cross-session comparisons', () => {
    const spins = makeSpins(12);
    const current = summarizeSession(spins, { sessionId: 'curr', gameId: 'game-a', bankroll: 1000 });
    const hist = [
      { sessionId: 'h1', gameId: 'game-a', totalSpins: 50, totalBet: 500, totalWin: 480, totalScatterHits: 4 },
      { sessionId: 'h2', gameId: 'game-b', totalSpins: 100, totalBet: 1000, totalWin: 5000, totalScatterHits: 90 }
    ];
    const cmp = compareSessionsByGame('game-a', hist, current);
    assert.equal(cmp.crossGameIsolationVerified, true);
    assert.equal(cmp.excludedForeignGameCount, 1);
    assert.equal(cmp.priorSessionsCount, 1);
    assert.equal(cmp.historicalTotals.spins, 50);

    const phases = comparePhases(spins);
    assert.equal(phases.sufficientForPhaseComparison, true);
    assert.equal(phases.phases.length, 3);
  });

  it('gates insufficient samples and weights recognitionConfidence & calibration', () => {
    const smallSpins = makeSpins(8, () => ({ recognitionConfidence: 0.6 }));
    const conf = evaluateConfidence(smallSpins, {
      calibrationMetrics: { evaluatedCount: 20, calibrationError: 0.2, brierWin: 0.25 }
    });
    assert.equal(conf.dataAdequacy, 'INSUFFICIENT');
    assert.equal(conf.sampleGatePassed, false);
    assert.ok(conf.confidence < 0.25);
  });

  it('produces valid Recommendations across statuses with sourceSpinIds traceability', () => {
    // 1. Insufficient data -> GIỮ NGUYÊN
    const fewSpins = makeSpins(5, () => ({ betAmount: 5, winAmount: 5 }));
    const prob1 = analyzeProbabilities(fewSpins);
    const sc1 = analyzeScatterBonus(fewSpins);
    const bf1 = analyzeBuyFeature(fewSpins, { remainingBankroll: 1000 });
    const pt1 = analyzePatternTrend(fewSpins);
    const rv1 = analyzeRtpVolatility(fewSpins, { initialBankroll: 1000, baseBet: 5 });
    const cf1 = evaluateConfidence(fewSpins);
    const rk1 = evaluateRiskManagement({
      initialBankroll: 1000,
      currentBankroll: 1000,
      currentBet: 5,
      baseBet: 5,
      rtpVolatility: rv1,
      patternTrend: pt1,
      dataAdequacy: cf1.dataAdequacy
    });
    const rec1 = buildRecommendation({
      spins: fewSpins,
      sessionConfig: { gameId: 'game-a', sessionId: 'sess-1', baseBet: 5 },
      probability: prob1,
      scatterBonus: sc1,
      buyFeature: bf1,
      patternTrend: pt1,
      rtpVolatility: rv1,
      riskManagement: rk1,
      confidenceResult: cf1
    });

    assert.ok(RECOMMENDATION_STATUSES.includes(rec1.status));
    assert.equal(rec1.status, 'GIỮ NGUYÊN');
    assert.equal(rec1.statisticalBasis.sourceSpinIds.length, 5);
    assert.ok(rec1.indeterminableFactors.length > 0);

    // 2. CÂN NHẮC TĂNG when bankroll grew comfortably, sample adequate, bet conservative
    const winningSpins = makeSpins(50, (i) => ({
      betAmount: 5,
      winAmount: i % 2 === 0 ? 20 : 5, // steady growth
      balanceBefore: 1000 + i * 7.5,
      balanceAfter: 1000 + (i + 1) * 7.5
    }));
    const prob2 = analyzeProbabilities(winningSpins);
    const sc2 = analyzeScatterBonus(winningSpins);
    const bf2 = analyzeBuyFeature(winningSpins, { remainingBankroll: 1375 });
    const pt2 = analyzePatternTrend(winningSpins);
    const rv2 = analyzeRtpVolatility(winningSpins, { initialBankroll: 1000, baseBet: 5 });
    const cf2 = evaluateConfidence(winningSpins);
    const rk2 = evaluateRiskManagement({
      initialBankroll: 1000,
      currentBankroll: 1375,
      currentBet: 5,
      baseBet: 5,
      rtpVolatility: rv2,
      patternTrend: pt2,
      dataAdequacy: cf2.dataAdequacy
    });
    const rec2 = buildRecommendation({
      spins: winningSpins,
      sessionConfig: { gameId: 'game-a', sessionId: 'sess-1', baseBet: 5 },
      probability: prob2,
      scatterBonus: sc2,
      buyFeature: bf2,
      patternTrend: pt2,
      rtpVolatility: rv2,
      riskManagement: rk2,
      confidenceResult: cf2
    });

    assert.equal(rec2.status, 'CÂN NHẮC TĂNG');
    assert.ok(rec2.suggestedBet > rec2.currentBet);

    // 3. KHÔNG NÊN MUA BONUS when evaluating Buy Feature with insufficient samples
    const rec3 = buildRecommendation({
      spins: fewSpins,
      sessionConfig: { gameId: 'game-a', sessionId: 'sess-1', baseBet: 5, buyFeaturePrice: 500 },
      probability: prob1,
      scatterBonus: sc1,
      buyFeature: analyzeBuyFeature(fewSpins, { configuredBuyPrice: 500, remainingBankroll: 1000 }),
      patternTrend: pt1,
      rtpVolatility: rv1,
      riskManagement: rk1,
      confidenceResult: cf1,
      options: { evaluatingBuyFeature: true }
    });
    assert.equal(rec3.status, 'KHÔNG NÊN MUA BONUS');
    assert.ok(rec3.simpleDecision);
    assert.equal(rec3.simpleDecision.betAction, 'GIỮ NGUYÊN');
    assert.equal(rec3.simpleDecision.buyBonusDecision, 'KHÔNG NÊN MUA HŨ');
  });

  it('surfaces simpleDecision with practical denominations, safeBetRange, and hasBuyFeature=false support', () => {
    // Practical VND-scale rounding
    assert.equal(roundToPracticalDenomination(0), 0);
    assert.equal(roundToPracticalDenomination(4900, 10000), 5000);
    assert.equal(roundToPracticalDenomination(4900, 4500), 4000);
    assert.equal(roundToPracticalDenomination(1000, 2000), 1000);

    // Game without Buy Feature (e.g. PG Mahjong Ways 2) with 1,000,000đ bankroll
    const spins = makeSpins(25, (i) => ({
      gameId: 'PG-MahjongWays2',
      betAmount: 5000,
      winAmount: i % 3 === 0 ? 12000 : 0,
      balanceBefore: 1000000,
      balanceAfter: 1000000
    }));
    const prob = analyzeProbabilities(spins);
    const sc = analyzeScatterBonus(spins);
    const bf = analyzeBuyFeature(spins, { hasBuyFeature: false, remainingBankroll: 1000000 });
    assert.equal(bf.hasBuyFeature, false);
    assert.equal(bf.buyBonusDecision, 'GAME KHÔNG CÓ MUA HŨ');
    assert.equal(bf.maxSafeBuyPrice, 0);

    const pt = analyzePatternTrend(spins);
    const rv = analyzeRtpVolatility(spins, { initialBankroll: 1000000, baseBet: 5000 });
    const cf = evaluateConfidence(spins);
    const rk = evaluateRiskManagement({
      initialBankroll: 1000000,
      currentBankroll: 1000000,
      currentBet: 5000,
      baseBet: 5000,
      rtpVolatility: rv,
      patternTrend: pt,
      dataAdequacy: cf.dataAdequacy
    });

    const rec = buildRecommendation({
      spins,
      sessionConfig: { gameId: 'PG-MahjongWays2', sessionId: 'mw2-1', baseBet: 5000, hasBuyFeature: false },
      probability: prob,
      scatterBonus: sc,
      buyFeature: bf,
      patternTrend: pt,
      rtpVolatility: rv,
      riskManagement: rk,
      confidenceResult: cf
    });

    assert.ok(SIMPLE_BET_ACTIONS.includes(rec.simpleDecision.betAction));
    assert.ok(BUY_BONUS_DECISIONS.includes(rec.simpleDecision.buyBonusDecision));
    assert.equal(rec.simpleDecision.buyBonusDecision, 'GAME KHÔNG CÓ MUA HŨ');
    assert.equal(rec.simpleDecision.maxSafeBuyPrice, 0);
    assert.ok(rec.simpleDecision.safeBetRange.min > 0);
    assert.ok(rec.simpleDecision.safeBetRange.max >= rec.simpleDecision.safeBetRange.min);
    assert.ok(rec.simpleDecision.safeBetRange.max <= 20000);
    assert.equal(typeof rec.simpleDecision.plainReason, 'string');
    assert.ok(rec.simpleDecision.plainReason.length > 10);
  });
});
