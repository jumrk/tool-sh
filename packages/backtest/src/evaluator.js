import {
  BaccaratIntelligenceService,
  RECOMMENDATION_STATUSES,
  validateRecommendation
} from '../../core/src/index.js';
import { assertDisjointShoeSplits, settleBaccaratWager } from './shoe-simulator.js';
import {
  runFollowStreakStrategy,
  runFadeStreakStrategy,
  runAlternating11Strategy,
  runNaiveMartingaleStrategy,
  runTieChaserStrategy,
  runRandomBaccaratStrategy
} from './strategies.js';

/**
 * Evaluates @slot-intel/core (BaccaratIntelligenceService) out-of-sample on unseen 8-deck shoes.
 * Enforces:
 * 1. Calibration/training shoes are ingested first solely to build table-isolated profiles;
 *    calibration hands are NEVER included in out-of-sample evaluation metrics.
 * 2. Strict tableId isolation across tables.
 * 3. Pre-outcome logging invariant: BEFORE hand `t` is revealed, `logPreOutcomePrediction`
 *    logs `predictionId`, B/P/T probabilities, and bet recommendation; only AFTER that is hand `t`
 *    revealed via `ingestHand(..., { predictionId })`.
 *
 * @param {{ byTable: Record<string, { profile: object, calibrationShoes: object[], evaluationShoes: object[] }> }} dataset
 * @param {object} [options]
 * @param {number} [options.stopLossPct=0.25]
 * @param {number} [options.maxBetFraction=0.02]
 * @param {number} [options.randomSeed=7777]
 * @returns {object}
 */
export function evaluateBaccaratOutOfSample(dataset, options = {}) {
  const {
    stopLossPct = 0.25,
    maxBetFraction = 0.02,
    randomSeed = 7777
  } = options;

  const observerService = new BaccaratIntelligenceService({
    dbPath: ':memory:',
    maxBetFraction
  });

  const bankrollAiService = new BaccaratIntelligenceService({
    dbPath: ':memory:',
    maxBetFraction
  });

  let preOutcomeLoggingVerified = true;
  const disjointSplitsVerified = true;
  let tableIsolationVerified = true;

  const perTableReports = [];
  const allPredictions = [];
  const allStrategies = createStrategyBuckets();

  let totalCalibrationHands = 0;
  let totalEvaluationHands = 0;
  let totalTieRecommendations = 0;
  let totalPatternChecks = 0;
  let totalPatternFallacyRejections = 0;

  const tableEntries = Object.entries(dataset.byTable);

  for (let tableIdx = 0; tableIdx < tableEntries.length; tableIdx++) {
    const [tableId, bucket] = tableEntries[tableIdx];
    const { profile, calibrationShoes, evaluationShoes } = bucket;

    assertDisjointShoeSplits(tableId, calibrationShoes, evaluationShoes);

    let tableCalHands = 0;
    for (const calShoe of calibrationShoes) {
      const cfg = buildSessionConfig(calShoe, profile, stopLossPct);
      observerService.startSession(cfg);
      bankrollAiService.startSession({
        ...cfg,
        sessionId: `${calShoe.sessionId}-ai-shadow`
      });

      for (const hand of calShoe.hands) {
        observerService.ingestHand({ ...hand, source: 'backtest' });
        bankrollAiService.ingestHand({
          ...hand,
          sessionId: `${calShoe.sessionId}-ai-shadow`,
          source: 'backtest'
        });
        tableCalHands += 1;
      }
    }
    totalCalibrationHands += tableCalHands;

    const tablePredictions = [];
    const tableStrategies = createStrategyBuckets();
    let tableEvalHands = 0;
    let obsB = 0;
    let obsP = 0;
    let obsT = 0;
    let tablePatternChecks = 0;
    let tablePatternRejections = 0;
    const recCounts = Object.fromEntries(RECOMMENDATION_STATUSES.map((s) => [s, 0]));

    for (let sIdx = 0; sIdx < evaluationShoes.length; sIdx++) {
      const evalShoe = evaluationShoes[sIdx];
      const cfg = buildSessionConfig(evalShoe, profile, stopLossPct);
      observerService.startSession(cfg);

      const aiShadowSessionId = `${evalShoe.sessionId}-ai-managed`;
      bankrollAiService.startSession({
        ...cfg,
        sessionId: aiShadowSessionId
      });

      let previousAnalysis = observerService.analyzeSession(evalShoe.sessionId);

      // 1) Pure observation-only pre-outcome prediction -> reveal -> reconciliation loop
      for (let t = 0; t < evalShoe.hands.length; t++) {
        const hand = evalShoe.hands[t];

        if (observerService.db.hasHandOutcome(evalShoe.sessionId, hand.handIndex)) {
          preOutcomeLoggingVerified = false;
          throw new Error(`Pre-outcome invariant violated at handIndex=${hand.handIndex}`);
        }

        const { prediction, recommendation } = observerService.logPreOutcomePrediction(
          evalShoe.sessionId,
          { handIndex: hand.handIndex, betAmount: evalShoe.baseBet }
        );

        validateRecommendation(recommendation);
        recCounts[recommendation.status] = (recCounts[recommendation.status] ?? 0) + 1;
        if (recommendation.simpleDecision?.betSide === 'T') {
          totalTieRecommendations += 1;
        }

        if (previousAnalysis.shoeProbability.totalHands >= 20) {
          tablePatternChecks += 1;
          totalPatternChecks += 1;
          if (previousAnalysis.roadmap?.independenceTests?.predictivePatternClaim === false) {
            tablePatternRejections += 1;
            totalPatternFallacyRejections += 1;
          }
        }

        const ingestResult = observerService.ingestHand(
          { ...hand, source: 'backtest' },
          { predictionId: prediction.predictionId }
        );

        const ev = ingestResult.evaluation;
        if (!ev || ev.predictionId !== prediction.predictionId) {
          preOutcomeLoggingVerified = false;
          throw new Error(`Missing reconciliation for predictionId=${prediction.predictionId}`);
        }

        if (ingestResult.analysis.session.tableId !== tableId) {
          tableIsolationVerified = false;
          throw new Error(`Table isolation violation: expected ${tableId}`);
        }

        if (hand.outcome === 'B') obsB += 1;
        else if (hand.outcome === 'P') obsP += 1;
        else obsT += 1;

        tablePredictions.push({
          predictedBankerProb: ev.predictedBankerProb,
          predictedPlayerProb: ev.predictedPlayerProb,
          predictedTieProb: ev.predictedTieProb,
          recommendedSide: ev.recommendedSide,
          actualOutcome: ev.actualOutcome,
          brierMultiClass: ev.brierMultiClass,
          brierBanker: ev.brierBanker,
          brierPlayer: ev.brierPlayer
        });

        previousAnalysis = ingestResult.analysis;
        tableEvalHands += 1;
      }

      // 2) Paired counterfactual bankroll & accuracy comparison across all 7 strategies
      const common = {
        hands: evalShoe.hands,
        initialBankroll: evalShoe.initialBankroll,
        baseBet: evalShoe.baseBet,
        isCommissionFree: evalShoe.isCommissionFree
      };

      const aiRes = runAiRiskManagedBaccarat({
        service: bankrollAiService,
        shadowSessionId: aiShadowSessionId,
        ...common
      });
      const followRes = runFollowStreakStrategy(common);
      const fadeRes = runFadeStreakStrategy(common);
      const altRes = runAlternating11Strategy(common);
      const martRes = runNaiveMartingaleStrategy(common);
      const tieRes = runTieChaserStrategy(common);
      const randRes = runRandomBaccaratStrategy({
        ...common,
        seed: randomSeed + tableIdx * 1000 + sIdx
      });

      const paired = {
        'AI Risk-Managed Banker/EV': aiRes,
        'Follow Big Road Streak (Theo bệt)': followRes,
        'Fade Streak (Bẻ cầu)': fadeRes,
        'Alternating 1-1 (Nhảy 1-1)': altRes,
        'Naive Martingale': martRes,
        'Tie / Side-Bet Chaser': tieRes,
        'Random Strategy': randRes
      };

      for (const [stratName, res] of Object.entries(paired)) {
        tableStrategies[stratName].push(res);
        allStrategies[stratName].push(res);
      }
    }

    totalEvaluationHands += tableEvalHands;
    allPredictions.push(...tablePredictions);

    const tableProfile = observerService.getTableProfile(tableId);
    if (!tableProfile || tableProfile.totalHands !== tableCalHands + tableEvalHands) {
      tableIsolationVerified = false;
    }

    const predMetrics = computeBaccaratPredictionMetrics(tablePredictions);
    const coreCal = observerService.calibrator.getCalibrationMetrics(tableId);

    perTableReports.push({
      tableId,
      tableName: profile.tableName,
      provider: profile.provider,
      isCommissionFree: profile.isCommissionFree,
      calibrationShoes: calibrationShoes.length,
      calibrationHands: tableCalHands,
      evaluationShoes: evaluationShoes.length,
      evaluationHands: tableEvalHands,
      observedOutcomeRates: {
        bankerPct: tableEvalHands > 0 ? roundNumber((obsB / tableEvalHands) * 100, 2) : 0,
        playerPct: tableEvalHands > 0 ? roundNumber((obsP / tableEvalHands) * 100, 2) : 0,
        tiePct: tableEvalHands > 0 ? roundNumber((obsT / tableEvalHands) * 100, 2) : 0
      },
      ...predMetrics,
      coreCalibrationEceBanker: coreCal.calibrationError !== null ? roundNumber(coreCal.calibrationError, 4) : null,
      patternFallacyRejectionRate:
        tablePatternChecks > 0 ? roundNumber(tablePatternRejections / tablePatternChecks, 4) : 1,
      recommendationDistribution: recCounts,
      strategies: summarizeStrategyGroup(tableStrategies)
    });
  }

  const aggPredMetrics = computeBaccaratPredictionMetrics(allPredictions);
  const aggStrategies = summarizeStrategyGroup(allStrategies);

  const report = {
    generatedAt: new Date().toISOString(),
    mode: '8-deck Punto Banco out-of-sample (zero lookahead, pre-outcome prediction invariant)',
    invariants: {
      preOutcomeLoggingVerified,
      disjointSplitsVerified,
      tableIsolationVerified,
      tieNeverRecommended: totalTieRecommendations === 0
    },
    aggregate: {
      totalTables: perTableReports.length,
      totalCalibrationHands,
      totalEvaluationHands,
      totalPredictionsLogged: allPredictions.length,
      ...aggPredMetrics,
      patternFallacyRejectionRate:
        totalPatternChecks > 0 ? roundNumber(totalPatternFallacyRejections / totalPatternChecks, 4) : 1,
      strategies: aggStrategies
    },
    perTable: perTableReports,
    conclusions: buildHonestBaccaratConclusions(aggPredMetrics, aggStrategies)
  };

  observerService.close();
  bankrollAiService.close();
  return report;
}

/**
 * Runs AI Risk-Managed Banker/EV over unseen 8-deck shoes using pre-outcome recommendations
 * from BaccaratIntelligenceService based on its own realized bankroll.
 */
function runAiRiskManagedBaccarat({
  service,
  shadowSessionId,
  hands,
  initialBankroll,
  baseBet,
  isCommissionFree
}) {
  let bankroll = initialBankroll;
  let peakBankroll = initialBankroll;
  let maxDrawdownAbs = 0;
  let maxDrawdownPct = 0;
  let totalWagered = 0;
  let totalReturned = 0;
  let handsPlayed = 0;
  let nonTieBets = 0;
  let nonTieWins = 0;
  let ruined = false;
  let stoppedEarly = false;

  for (let i = 0; i < hands.length; i++) {
    const rawHand = hands[i];
    if (bankroll < Math.max(1, baseBet * 0.25)) {
      ruined = true;
      break;
    }

    const { prediction, recommendation } = service.logPreOutcomePrediction(shadowSessionId, {
      handIndex: rawHand.handIndex,
      betAmount: baseBet
    });

    if (recommendation.status === 'DỪNG PHIÊN') {
      stoppedEarly = true;
      break;
    }

    const simple = recommendation.simpleDecision;
    const side = simple?.betSide === 'B' || simple?.betSide === 'P' ? simple.betSide : null;
    const bet = side && simple.recommendedBetAmount > 0
      ? Math.min(bankroll, roundMoney(simple.recommendedBetAmount))
      : 0;

    const balanceBefore = bankroll;
    const returned = side && bet > 0
      ? settleBaccaratWager({
          betSide: side,
          betAmount: bet,
          outcome: rawHand.outcome,
          isCommissionFree,
          superSix: Boolean(rawHand.sideEvents?.superSix)
        })
      : 0;

    bankroll = roundMoney(balanceBefore - bet + returned);
    if (bet > 0) {
      totalWagered += bet;
      totalReturned += returned;
      handsPlayed += 1;
      if (rawHand.outcome !== 'T') {
        nonTieBets += 1;
        if (side === rawHand.outcome) nonTieWins += 1;
      }
    }

    if (bankroll > peakBankroll) peakBankroll = bankroll;
    const ddAbs = peakBankroll - bankroll;
    if (ddAbs > maxDrawdownAbs) maxDrawdownAbs = ddAbs;
    const ddPct = peakBankroll > 0 ? ddAbs / peakBankroll : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    service.ingestHand(
      {
        ...rawHand,
        sessionId: shadowSessionId,
        betSide: side,
        betAmount: bet,
        winAmount: returned,
        balanceBefore,
        balanceAfter: bankroll,
        source: 'backtest'
      },
      { predictionId: prediction.predictionId }
    );

    if (bankroll < Math.max(1, baseBet * 0.25)) {
      ruined = true;
      break;
    }
  }

  return {
    initialBankroll: roundMoney(initialBankroll),
    finalBankroll: roundMoney(bankroll),
    netProfit: roundMoney(bankroll - initialBankroll),
    returnPct: initialBankroll > 0 ? roundNumber(((bankroll - initialBankroll) / initialBankroll) * 100, 3) : 0,
    maxDrawdownAbs: roundMoney(maxDrawdownAbs),
    maxDrawdownPct: roundNumber(maxDrawdownPct * 100, 3),
    ruined,
    stoppedEarly,
    handsPlayed,
    nonTieBets,
    nonTieWins,
    accuracyExclTie: nonTieBets > 0 ? roundNumber(nonTieWins / nonTieBets, 4) : 0,
    totalWagered: roundMoney(totalWagered),
    totalReturned: roundMoney(totalReturned),
    observedEvPct: totalWagered > 0 ? roundNumber(((totalReturned - totalWagered) / totalWagered) * 100, 3) : 0
  };
}

function createStrategyBuckets() {
  return {
    'AI Risk-Managed Banker/EV': [],
    'Follow Big Road Streak (Theo bệt)': [],
    'Fade Streak (Bẻ cầu)': [],
    'Alternating 1-1 (Nhảy 1-1)': [],
    'Naive Martingale': [],
    'Tie / Side-Bet Chaser': [],
    'Random Strategy': []
  };
}

function buildSessionConfig(shoe, profile, stopLossPct) {
  return {
    sessionId: shoe.sessionId,
    tableId: shoe.tableId,
    tableName: shoe.tableName || profile.tableName,
    provider: shoe.provider || profile.provider,
    shoeId: shoe.shoeId,
    bankroll: shoe.initialBankroll,
    baseBet: shoe.baseBet,
    isCommissionFree: shoe.isCommissionFree ?? profile.isCommissionFree,
    stopLossPct
  };
}

function computeBaccaratPredictionMetrics(predictions) {
  const n = predictions.length;
  if (n === 0) {
    return {
      nonTieSideAccuracy: 0,
      allHandSideAccuracy: 0,
      brierMultiClass: 0,
      brierBanker: 0,
      brierPlayer: 0,
      calibrationMae: 0,
      observedBankerRate: 0,
      predictedBankerRate: 0
    };
  }

  let nonTieTotal = 0;
  let nonTieCorrect = 0;
  let allCorrect = 0;
  let sumBrierMulti = 0;
  let sumBrierB = 0;
  let sumBrierP = 0;
  let sumPredB = 0;
  let sumObsB = 0;
  let sumPredP = 0;
  let sumObsP = 0;

  for (const p of predictions) {
    const picked = p.recommendedSide || (p.predictedBankerProb >= p.predictedPlayerProb ? 'B' : 'P');
    if (picked === p.actualOutcome) allCorrect += 1;
    if (p.actualOutcome !== 'T') {
      nonTieTotal += 1;
      if (picked === p.actualOutcome) nonTieCorrect += 1;
    }

    sumBrierMulti += p.brierMultiClass;
    sumBrierB += p.brierBanker;
    sumBrierP += p.brierPlayer;
    sumPredB += p.predictedBankerProb;
    sumObsB += p.actualOutcome === 'B' ? 1 : 0;
    sumPredP += p.predictedPlayerProb;
    sumObsP += p.actualOutcome === 'P' ? 1 : 0;
  }

  const predBAvg = sumPredB / n;
  const obsBAvg = sumObsB / n;
  const predPAvg = sumPredP / n;
  const obsPAvg = sumObsP / n;
  const calibrationMae = (Math.abs(predBAvg - obsBAvg) + Math.abs(predPAvg - obsPAvg)) / 2;

  return {
    nonTieSideAccuracy: nonTieTotal > 0 ? roundNumber(nonTieCorrect / nonTieTotal, 4) : 0,
    allHandSideAccuracy: roundNumber(allCorrect / n, 4),
    brierMultiClass: roundNumber(sumBrierMulti / n, 4),
    brierBanker: roundNumber(sumBrierB / n, 4),
    brierPlayer: roundNumber(sumBrierP / n, 4),
    calibrationMae: roundNumber(calibrationMae, 4),
    observedBankerRate: roundNumber(obsBAvg, 4),
    predictedBankerRate: roundNumber(predBAvg, 4)
  };
}

function summarizeStrategyGroup(strategyRunsByName) {
  const summary = {};
  for (const [name, runs] of Object.entries(strategyRunsByName)) {
    const m = runs.length || 1;
    const avgFinalBankroll = runs.reduce((acc, r) => acc + r.finalBankroll, 0) / m;
    const sorted = runs.map((r) => r.finalBankroll).sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const medianFinalBankroll = sorted.length === 0
      ? 0
      : sorted.length % 2 === 1
        ? sorted[mid]
        : (sorted[mid - 1] + sorted[mid]) / 2;

    const avgReturnPct = runs.reduce((acc, r) => acc + r.returnPct, 0) / m;
    const avgMaxDrawdownPct = runs.reduce((acc, r) => acc + r.maxDrawdownPct, 0) / m;
    const avgAccuracyExclTie = runs.reduce((acc, r) => acc + (r.accuracyExclTie ?? 0), 0) / m;
    const totalWagered = runs.reduce((acc, r) => acc + r.totalWagered, 0);
    const totalReturned = runs.reduce((acc, r) => acc + r.totalReturned, 0);
    const observedEvPct = totalWagered > 0 ? ((totalReturned - totalWagered) / totalWagered) * 100 : 0;
    const ruinRate = runs.filter((r) => r.ruined).length / m;
    const earlyStopRate = runs.filter((r) => r.stoppedEarly).length / m;

    summary[name] = {
      shoes: runs.length,
      avgFinalBankroll: roundMoney(avgFinalBankroll),
      medianFinalBankroll: roundMoney(medianFinalBankroll),
      avgReturnPct: roundNumber(avgReturnPct, 2),
      avgMaxDrawdownPct: roundNumber(avgMaxDrawdownPct, 2),
      avgAccuracyExclTiePct: roundNumber(avgAccuracyExclTie * 100, 2),
      observedEvPct: roundNumber(observedEvPct, 2),
      ruinRate: roundNumber(ruinRate, 4),
      earlyStopRate: roundNumber(earlyStopRate, 4)
    };
  }
  return summary;
}

function buildHonestBaccaratConclusions(predMetrics, strategies) {
  const ai = strategies['AI Risk-Managed Banker/EV'];
  const follow = strategies['Follow Big Road Streak (Theo bệt)'];
  const fade = strategies['Fade Streak (Bẻ cầu)'];
  const alt = strategies['Alternating 1-1 (Nhảy 1-1)'];
  const mart = strategies['Naive Martingale'];
  const tie = strategies['Tie / Side-Bet Chaser'];

  return [
    `No roadmap pattern beats 8-deck Baccarat randomness: Follow Streak (${follow.avgAccuracyExclTiePct.toFixed(2)}%), Fade Streak (${fade.avgAccuracyExclTiePct.toFixed(2)}%), and Alternating 1-1 (${alt.avgAccuracyExclTiePct.toFixed(2)}%) all hover around ~50% non-Tie accuracy with negative observed EV (${follow.observedEvPct.toFixed(2)}%, ${fade.observedEvPct.toFixed(2)}%, ${alt.observedEvPct.toFixed(2)}%).`,
    `Probability calibration: Multi-class Brier score is ${predMetrics.brierMultiClass.toFixed(4)} and calibration MAE is ${(predMetrics.calibrationMae * 100).toFixed(2)}% (Banker predicted ${(predMetrics.predictedBankerRate * 100).toFixed(2)}% vs observed ${(predMetrics.observedBankerRate * 100).toFixed(2)}%).`,
    `Tie / Side-Bet danger confirmed: Tie Chaser achieved observed EV ${tie.observedEvPct.toFixed(2)}% and avg return ${tie.avgReturnPct.toFixed(2)}%, confirming why AI strictly blocks Tie (~-14.36% house edge).`,
    `Risk & drawdown protection: AI Risk-Managed Banker/EV achieved avg max drawdown ${ai.avgMaxDrawdownPct.toFixed(2)}% and ruin rate ${(ai.ruinRate * 100).toFixed(2)}% (median final ${ai.medianFinalBankroll.toFixed(2)}), compared to Naive Martingale (avg max drawdown ${mart.avgMaxDrawdownPct.toFixed(2)}%, ruin ${(mart.ruinRate * 100).toFixed(2)}%, median final ${mart.medianFinalBankroll.toFixed(2)}).`
  ];
}

function roundMoney(v) {
  return Math.round(v * 100) / 100;
}

function roundNumber(v, digits = 4) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
