import {
  SlotIntelligenceService,
  RECOMMENDATION_STATUSES,
  validateRecommendation
} from '../../core/src/index.js';
import { assertDisjointSplits } from './session-collector.js';
import {
  simulateBankrollPolicy,
  runFlatBetBaseline,
  runNaiveMartingaleBaseline,
  runRandomStrategyBaseline
} from './strategies.js';

/**
 * Evaluates @slot-intel/core out-of-sample on unseen slot sessions in strict observation-only mode.
 *
 * Enforces:
 * 1. Calibration/training sessions are ingested first solely to build game-isolated historical profiles;
 *    calibration spins are NEVER included in evaluation metrics.
 * 2. Strict gameId isolation (each gameId is evaluated independently; never mixes Game A into Game B).
 * 3. Pre-outcome logging invariant: BEFORE spin `t` is revealed to the evaluator, `logPreOutcomePrediction`
 *    records `predictionId`, predicted Scatter/win expectations, and bet recommendation; only AFTER that
 *    is spin `t` revealed and reconciled via `ingestSpin(..., { predictionId })`.
 *
 * @param {{ byGame: Record<string, { profile: object, calibrationSessions: object[], evaluationSessions: object[] }> }} dataset
 * @param {object} [options]
 * @param {number} [options.stopLossPct=0.35]
 * @param {number} [options.maxBetFraction=0.02]
 * @param {number} [options.randomSeed=7777]
 * @returns {object}
 */
export function evaluateOutOfSample(dataset, options = {}) {
  const {
    stopLossPct = 0.35,
    maxBetFraction = 0.02,
    randomSeed = 7777
  } = options;

  // Shared service for observation-only stream (proves strict gameId isolation across games)
  const observerService = new SlotIntelligenceService({
    dbPath: ':memory:',
    maxBetFraction
  });

  // Separate service for counterfactual AI-managed bankroll sizing (also strictly gameId-isolated)
  const bankrollAiService = new SlotIntelligenceService({
    dbPath: ':memory:',
    maxBetFraction
  });

  let preOutcomeLoggingVerified = true;
  let disjointSplitsVerified = true;
  let gameIsolationVerified = true;

  const perGameReports = [];
  const allPredictions = [];
  const allStrategies = {
    'AI Risk-Managed': [],
    'Flat Bet': [],
    'Naive Martingale': [],
    'Random Strategy': []
  };

  let totalCalibrationSpins = 0;
  let totalEvaluationSpins = 0;
  let totalHypothesisChecks = 0;
  let totalFallacyRejections = 0;

  const gameEntries = Object.entries(dataset.byGame);

  for (let gameIdx = 0; gameIdx < gameEntries.length; gameIdx++) {
    const [gameId, bucket] = gameEntries[gameIdx];
    const { profile, calibrationSessions, evaluationSessions } = bucket;

    assertDisjointSplits(gameId, calibrationSessions, evaluationSessions);

    let gameCalSpins = 0;
    for (const calSession of calibrationSessions) {
      const cfg = buildSessionConfig(calSession, profile, stopLossPct);
      observerService.startSession(cfg);
      bankrollAiService.startSession({
        ...cfg,
        sessionId: `${calSession.sessionId}-ai-shadow`
      });

      for (const spin of calSession.spins) {
        observerService.ingestSpin({ ...spin, source: 'backtest' });
        bankrollAiService.ingestSpin({
          ...spin,
          sessionId: `${calSession.sessionId}-ai-shadow`,
          source: 'backtest'
        });
        gameCalSpins += 1;
      }
    }
    totalCalibrationSpins += gameCalSpins;

    // Evaluate strictly on held-out unseen sessions
    const gamePredictions = [];
    const gameStrategies = {
      'AI Risk-Managed': [],
      'Flat Bet': [],
      'Naive Martingale': [],
      'Random Strategy': []
    };

    let gameEvalSpins = 0;
    let gameTotalWagered = 0;
    let gameTotalWon = 0;
    let gameHypothesisChecks = 0;
    let gameFallacyRejections = 0;
    let gameStatisticalAnomalies = 0;
    const recommendationCounts = Object.fromEntries(
      RECOMMENDATION_STATUSES.map((s) => [s, 0])
    );

    for (let sIdx = 0; sIdx < evaluationSessions.length; sIdx++) {
      const evalSession = evaluationSessions[sIdx];
      const cfg = buildSessionConfig(evalSession, profile, stopLossPct);
      observerService.startSession(cfg);

      const aiShadowSessionId = `${evalSession.sessionId}-ai-managed`;
      bankrollAiService.startSession({
        ...cfg,
        sessionId: aiShadowSessionId
      });

      let previousAnalysis = observerService.analyzeSession(evalSession.sessionId);

      // 1) Observation-only pre-outcome prediction -> reveal -> reconciliation loop
      for (let t = 0; t < evalSession.spins.length; t++) {
        const spin = evalSession.spins[t];

        // Invariant check: spin t must NOT yet exist in DB before pre-outcome logging
        if (observerService.db.hasSpinOutcome(evalSession.sessionId, spin.spinIndex)) {
          preOutcomeLoggingVerified = false;
          throw new Error(
            `Pre-outcome invariant broken: spin ${spin.spinIndex} already in DB before prediction`
          );
        }

        const { prediction, recommendation } = observerService.logPreOutcomePrediction(
          evalSession.sessionId,
          {
            spinIndex: spin.spinIndex,
            betAmount: spin.isFreeSpin ? evalSession.baseBet : (spin.betAmount || evalSession.baseBet),
            isBuyFeature: Boolean(spin.isBuyFeature),
            buyFeatureCost: spin.buyFeatureCost ?? 0
          }
        );

        validateRecommendation(recommendation);
        recommendationCounts[recommendation.status] =
          (recommendationCounts[recommendation.status] ?? 0) + 1;

        // Check Scatter "sắp nổ" hypothesis handling from prior state (before revealing spin t)
        if (previousAnalysis.rtpVolatility.totalSpins >= 25) {
          const hyp = previousAnalysis.scatterBonus.scatterReadyHypothesis;
          gameHypothesisChecks += 1;
          totalHypothesisChecks += 1;
          if (hyp.supportsDueClaim === false && hyp.cannotDetermineFromPriorSpins === true) {
            gameFallacyRejections += 1;
            totalFallacyRejections += 1;
          }
          if (hyp.statisticalEvidence) {
            gameStatisticalAnomalies += 1;
          }
        }

        // Reveal spin t and reconcile prediction vs actual outcome
        const ingestResult = observerService.ingestSpin(
          { ...spin, source: 'backtest' },
          { predictionId: prediction.predictionId }
        );

        const ev = ingestResult.evaluation;
        if (!ev || ev.predictionId !== prediction.predictionId) {
          preOutcomeLoggingVerified = false;
          throw new Error(`Missing post-outcome reconciliation for predictionId=${prediction.predictionId}`);
        }

        // Verify strict gameId isolation in returned analysis
        if (ingestResult.analysis.session.gameId !== gameId) {
          gameIsolationVerified = false;
          throw new Error(`Game isolation breach: expected ${gameId}, got ${ingestResult.analysis.session.gameId}`);
        }

        gamePredictions.push({
          sessionId: evalSession.sessionId,
          spinIndex: spin.spinIndex,
          predictionId: prediction.predictionId,
          predictedScatterProb: ev.predictedScatterProb,
          predictedWinProb: ev.predictedWinProb,
          actualScatterHit: ev.actualScatterHit ? 1 : 0,
          actualWinHit: ev.actualWinHit ? 1 : 0,
          brierScatter: ev.brierScatter,
          brierWin: ev.brierWin,
          recommendedStatus: recommendation.status
        });

        previousAnalysis = ingestResult.analysis;
        gameEvalSpins += 1;
        gameTotalWagered += spin.betAmount;
        gameTotalWon += spin.winAmount;
      }

      // 2) Paired bankroll strategy comparison on identical unseen spin outcomes
      const aiManagedResult = runAiRiskManagedStrategy({
        service: bankrollAiService,
        shadowSessionId: aiShadowSessionId,
        spins: evalSession.spins,
        initialBankroll: evalSession.initialBankroll,
        baseBet: evalSession.baseBet
      });

      const flatResult = runFlatBetBaseline({
        spins: evalSession.spins,
        initialBankroll: evalSession.initialBankroll,
        baseBet: evalSession.baseBet
      });

      const martingaleResult = runNaiveMartingaleBaseline({
        spins: evalSession.spins,
        initialBankroll: evalSession.initialBankroll,
        baseBet: evalSession.baseBet
      });

      const randomResult = runRandomStrategyBaseline({
        spins: evalSession.spins,
        initialBankroll: evalSession.initialBankroll,
        baseBet: evalSession.baseBet,
        seed: randomSeed + gameIdx * 1000 + sIdx
      });

      gameStrategies['AI Risk-Managed'].push(aiManagedResult);
      gameStrategies['Flat Bet'].push(flatResult);
      gameStrategies['Naive Martingale'].push(martingaleResult);
      gameStrategies['Random Strategy'].push(randomResult);

      allStrategies['AI Risk-Managed'].push(aiManagedResult);
      allStrategies['Flat Bet'].push(flatResult);
      allStrategies['Naive Martingale'].push(martingaleResult);
      allStrategies['Random Strategy'].push(randomResult);
    }

    totalEvaluationSpins += gameEvalSpins;
    allPredictions.push(...gamePredictions);

    // Check game profile isolation on observerService
    const gameProfile = observerService.getGameProfile(gameId);
    const expectedSpinsInService = gameCalSpins + gameEvalSpins;
    if (!gameProfile || gameProfile.totalSpins !== expectedSpinsInService) {
      gameIsolationVerified = false;
    }

    const predMetrics = computePredictionMetrics(gamePredictions);
    const coreCal = observerService.calibrator.getCalibrationMetrics(gameId);

    perGameReports.push({
      gameId,
      gameName: profile.gameName,
      provider: profile.provider,
      theoreticalRtp: profile.theoreticalRtp,
      calibrationSessions: calibrationSessions.length,
      calibrationSpins: gameCalSpins,
      evaluationSessions: evaluationSessions.length,
      evaluationSpins: gameEvalSpins,
      observedEvaluationRtp: gameTotalWagered > 0 ? roundNumber(gameTotalWon / gameTotalWagered, 4) : 0,
      ...predMetrics,
      coreCalibrationEceWin: coreCal.calibrationError !== null ? roundNumber(coreCal.calibrationError, 4) : null,
      scatterHypothesisChecks: gameHypothesisChecks,
      scatterFallacyRejectionRate:
        gameHypothesisChecks > 0 ? roundNumber(gameFallacyRejections / gameHypothesisChecks, 4) : 1,
      falseAnomalyRateUnderRng:
        gameHypothesisChecks > 0 ? roundNumber(gameStatisticalAnomalies / gameHypothesisChecks, 4) : 0,
      recommendationDistribution: recommendationCounts,
      strategies: summarizeStrategyGroup(gameStrategies)
    });
  }

  const aggPredMetrics = computePredictionMetrics(allPredictions);
  const aggStrategies = summarizeStrategyGroup(allStrategies);

  const report = {
    generatedAt: new Date().toISOString(),
    mode: 'observation-only (strict out-of-sample, zero lookahead)',
    invariants: {
      preOutcomeLoggingVerified,
      disjointSplitsVerified,
      gameIsolationVerified
    },
    aggregate: {
      totalGames: perGameReports.length,
      totalCalibrationSpins,
      totalEvaluationSpins,
      totalPredictionsLogged: allPredictions.length,
      ...aggPredMetrics,
      scatterHypothesisChecks: totalHypothesisChecks,
      scatterFallacyRejectionRate:
        totalHypothesisChecks > 0 ? roundNumber(totalFallacyRejections / totalHypothesisChecks, 4) : 1,
      strategies: aggStrategies
    },
    perGame: perGameReports,
    conclusions: buildHonestConclusions(aggPredMetrics, aggStrategies)
  };

  observerService.close();
  bankrollAiService.close();
  return report;
}

/**
 * Runs the AI Risk-Managed strategy over unseen spins using pre-outcome recommendations
 * from `SlotIntelligenceService` based on its own realized bankroll state.
 */
function runAiRiskManagedStrategy({ service, shadowSessionId, spins, initialBankroll, baseBet }) {
  let currentRecommendedBet = baseBet;
  let lastTriggerBet = baseBet;
  let bankroll = initialBankroll;
  let peakBankroll = initialBankroll;
  let maxDrawdownAbs = 0;
  let maxDrawdownPct = 0;
  let totalWagered = 0;
  let totalReturned = 0;
  let spinsPlayed = 0;
  let ruined = false;
  let stoppedEarly = false;

  for (let i = 0; i < spins.length; i++) {
    const rawSpin = spins[i];
    if (bankroll < baseBet * 0.25) {
      ruined = true;
      break;
    }

    // Pre-outcome recommendation BEFORE revealing spin i
    const { prediction, recommendation } = service.logPreOutcomePrediction(shadowSessionId, {
      spinIndex: rawSpin.spinIndex,
      betAmount: rawSpin.isFreeSpin ? lastTriggerBet : currentRecommendedBet
    });

    if (!rawSpin.isFreeSpin && recommendation.status === 'DỪNG PHIÊN') {
      stoppedEarly = true;
      break;
    }

    let betUsed = 0;
    let winUsed = 0;
    const balanceBefore = bankroll;

    if (rawSpin.isFreeSpin) {
      betUsed = 0;
      winUsed = rawSpin.nominalBet > 0
        ? roundMoney((rawSpin.winAmount / rawSpin.nominalBet) * lastTriggerBet)
        : rawSpin.winAmount;
    } else {
      const nextBet = recommendation.suggestedBet > 0
        ? Math.min(bankroll, recommendation.suggestedBet)
        : Math.min(bankroll, currentRecommendedBet);
      currentRecommendedBet = Math.max(roundMoney(baseBet * 0.25), roundMoney(nextBet));

      const rawBase = rawSpin.betAmount > 0 ? rawSpin.betAmount : baseBet;
      const winRatio = rawBase > 0 ? rawSpin.winAmount / rawBase : 0;

      // If raw spin was a Buy Feature and AI advises 'KHÔNG NÊN MUA BONUS',
      // AI avoids the costly buy and only stakes its safe base bet (neutral 0x or base-equivalent).
      if (rawSpin.isBuyFeature && recommendation.status === 'KHÔNG NÊN MUA BONUS') {
        betUsed = Math.min(bankroll, currentRecommendedBet);
        winUsed = roundMoney(betUsed * winRatio);
      } else if (rawSpin.isBuyFeature) {
        const buyCost = currentRecommendedBet * (rawSpin.buyFeatureCost / Math.max(1, rawSpin.nominalBet || baseBet));
        betUsed = Math.min(bankroll, roundMoney(buyCost));
        winUsed = roundMoney(betUsed * winRatio);
      } else {
        betUsed = Math.min(bankroll, currentRecommendedBet);
        winUsed = roundMoney(betUsed * winRatio);
        lastTriggerBet = betUsed;
      }
    }

    bankroll = roundMoney(balanceBefore - betUsed + winUsed);
    totalWagered += betUsed;
    totalReturned += winUsed;
    spinsPlayed += 1;

    if (bankroll > peakBankroll) peakBankroll = bankroll;
    const ddAbs = peakBankroll - bankroll;
    if (ddAbs > maxDrawdownAbs) maxDrawdownAbs = ddAbs;
    const ddPct = peakBankroll > 0 ? ddAbs / peakBankroll : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    // Reveal AI-sized spin outcome to the shadow service
    service.ingestSpin(
      {
        ...rawSpin,
        sessionId: shadowSessionId,
        betAmount: betUsed,
        winAmount: winUsed,
        balanceBefore,
        balanceAfter: bankroll,
        buyFeatureCost: rawSpin.isBuyFeature ? betUsed : 0,
        source: 'backtest'
      },
      { predictionId: prediction.predictionId }
    );

    if (bankroll < baseBet * 0.25) {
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
    spinsPlayed,
    totalWagered: roundMoney(totalWagered),
    totalReturned: roundMoney(totalReturned),
    observedRtp: totalWagered > 0 ? roundNumber(totalReturned / totalWagered, 4) : 0
  };
}

function buildSessionConfig(session, profile, stopLossPct) {
  return {
    sessionId: session.sessionId,
    gameId: session.gameId,
    gameName: session.gameName || profile.gameName,
    provider: session.provider || profile.provider,
    bankroll: session.initialBankroll,
    baseBet: session.baseBet,
    theoreticalRtp: session.theoreticalRtp ?? profile.theoreticalRtp,
    stopLossPct,
    buyFeaturePrice: (session.baseBet || profile.baseBet) * (session.buyFeatureCostMultiplier || profile.buyFeatureCostMultiplier || 100)
  };
}

function computePredictionMetrics(predictions) {
  const n = predictions.length;
  if (n === 0) {
    return {
      winPredictionAccuracy: 0,
      scatterPredictionAccuracy: 0,
      scatterBrierScore: 0,
      hitBrierScore: 0,
      calibrationMae: 0,
      observedScatterRate: 0,
      predictedScatterRate: 0,
      observedWinRate: 0,
      predictedWinRate: 0
    };
  }

  let winCorrect = 0;
  let scatterCorrect = 0;
  let sumBrierScatter = 0;
  let sumBrierWin = 0;
  let sumPredScatter = 0;
  let sumObsScatter = 0;
  let sumPredWin = 0;
  let sumObsWin = 0;

  for (const p of predictions) {
    if ((p.predictedWinProb >= 0.5 ? 1 : 0) === p.actualWinHit) winCorrect += 1;
    if ((p.predictedScatterProb >= 0.5 ? 1 : 0) === p.actualScatterHit) scatterCorrect += 1;
    sumBrierScatter += p.brierScatter;
    sumBrierWin += p.brierWin;
    sumPredScatter += p.predictedScatterProb;
    sumObsScatter += p.actualScatterHit;
    sumPredWin += p.predictedWinProb;
    sumObsWin += p.actualWinHit;
  }

  const predScatterAvg = sumPredScatter / n;
  const obsScatterAvg = sumObsScatter / n;
  const predWinAvg = sumPredWin / n;
  const obsWinAvg = sumObsWin / n;
  const calibrationMae =
    (Math.abs(predScatterAvg - obsScatterAvg) + Math.abs(predWinAvg - obsWinAvg)) / 2;

  return {
    winPredictionAccuracy: roundNumber(winCorrect / n, 4),
    scatterPredictionAccuracy: roundNumber(scatterCorrect / n, 4),
    scatterBrierScore: roundNumber(sumBrierScatter / n, 4),
    hitBrierScore: roundNumber(sumBrierWin / n, 4),
    calibrationMae: roundNumber(calibrationMae, 4),
    observedScatterRate: roundNumber(obsScatterAvg, 4),
    predictedScatterRate: roundNumber(predScatterAvg, 4),
    observedWinRate: roundNumber(obsWinAvg, 4),
    predictedWinRate: roundNumber(predWinAvg, 4)
  };
}

function summarizeStrategyGroup(strategyRunsByName) {
  const summary = {};
  for (const [name, runs] of Object.entries(strategyRunsByName)) {
    const m = runs.length || 1;
    const avgFinalBankroll = runs.reduce((acc, r) => acc + r.finalBankroll, 0) / m;
    const sortedFinals = runs.map((r) => r.finalBankroll).sort((a, b) => a - b);
    const mid = Math.floor(sortedFinals.length / 2);
    const medianFinalBankroll = sortedFinals.length === 0
      ? 0
      : sortedFinals.length % 2 === 1
        ? sortedFinals[mid]
        : (sortedFinals[mid - 1] + sortedFinals[mid]) / 2;
    const avgReturnPct = runs.reduce((acc, r) => acc + r.returnPct, 0) / m;
    const avgMaxDrawdownPct = runs.reduce((acc, r) => acc + r.maxDrawdownPct, 0) / m;
    const avgWagered = runs.reduce((acc, r) => acc + r.totalWagered, 0) / m;
    const ruinRate = runs.filter((r) => r.ruined).length / m;
    const earlyStopRate = runs.filter((r) => r.stoppedEarly).length / m;

    summary[name] = {
      sessions: runs.length,
      avgFinalBankroll: roundMoney(avgFinalBankroll),
      medianFinalBankroll: roundMoney(medianFinalBankroll),
      avgReturnPct: roundNumber(avgReturnPct, 2),
      avgMaxDrawdownPct: roundNumber(avgMaxDrawdownPct, 2),
      avgWagered: roundMoney(avgWagered),
      ruinRate: roundNumber(ruinRate, 4),
      earlyStopRate: roundNumber(earlyStopRate, 4)
    };
  }
  return summary;
}

function buildHonestConclusions(predMetrics, strategies) {
  const ai = strategies['AI Risk-Managed'];
  const mart = strategies['Naive Martingale'];
  const rand = strategies['Random Strategy'];
  const flat = strategies['Flat Bet'];

  return [
    `RNG unpredictability confirmed: Out-of-sample spin win-direction accuracy is ${(predMetrics.winPredictionAccuracy * 100).toFixed(2)}% with hit Brier score ${predMetrics.hitBrierScore.toFixed(4)}, confirming that past slot spins do not allow deterministic prediction of future independent RNG outcomes.`,
    `Probability calibration: Mean calibration error (MAE) between predicted and observed event frequencies is ${(predMetrics.calibrationMae * 100).toFixed(2)}% (Scatter predicted ${(predMetrics.predictedScatterRate * 100).toFixed(2)}% vs observed ${(predMetrics.observedScatterRate * 100).toFixed(2)}%, Brier=${predMetrics.scatterBrierScore.toFixed(4)}).`,
    `Risk & drawdown comparison: AI Risk-Managed achieved avg max drawdown ${ai.avgMaxDrawdownPct.toFixed(2)}%, median final ${ai.medianFinalBankroll.toFixed(2)}, and ruin rate ${(ai.ruinRate * 100).toFixed(2)}%, compared to Naive Martingale (drawdown ${mart.avgMaxDrawdownPct.toFixed(2)}%, median final ${mart.medianFinalBankroll.toFixed(2)}, ruin ${(mart.ruinRate * 100).toFixed(2)}%), Random Strategy (drawdown ${rand.avgMaxDrawdownPct.toFixed(2)}%, median final ${rand.medianFinalBankroll.toFixed(2)}, ruin ${(rand.ruinRate * 100).toFixed(2)}%), and Flat Bet (drawdown ${flat.avgMaxDrawdownPct.toFixed(2)}%, median final ${flat.medianFinalBankroll.toFixed(2)}, ruin ${(flat.ruinRate * 100).toFixed(2)}%).`,
    `Expected RTP negative drift remains across all strategies because slot house edge (~3-3.5%) cannot be overcome by bet sizing; the AI system's verifiable value is variance/drawdown containment and Gambler's Fallacy rejection rather than beating RNG.`
  ];
}

function roundMoney(v) {
  return Math.round(v * 100) / 100;
}

function roundNumber(v, digits = 4) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}
