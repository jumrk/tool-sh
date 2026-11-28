import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RECOMMENDATION_STATUSES,
  SIMPLE_BET_ACTIONS,
  THEORETICAL_P_BANKER,
  THEORETICAL_P_PLAYER,
  THEORETICAL_P_TIE,
  ValidationError,
  normalizeBaccaratOutcome,
  validateHandObservation,
  analyzeShoeProbability,
  analyzeRoadmap,
  evaluateRiskManagement,
  evaluateConfidence,
  buildNextHandForecast,
  buildHandHistory,
  buildRecommendation,
  roundToPracticalChip,
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_FALLBACKS,
  VERIFIED_GEMINI_MODELS,
  GeminiAdvisor,
  applyGeminiAdvice,
  parseGeminiJson,
  normalizeGeminiAdvice,
  buildGeminiPrompt,
  buildGeminiSnapshot
} from '../src/index.js';

function makeHands(outcomes, overridesFn = () => ({})) {
  let balance = 10000;
  return outcomes.map((outcome, i) => {
    const base = {
      sessionId: 'bac-sess-1',
      tableId: 'Baccarat-C07',
      tableName: 'Baccarat C07',
      shoeId: 'shoe-1',
      handIndex: i,
      timestamp: 1700000000000 + i * 15000,
      outcome,
      betSide: null,
      betAmount: 0,
      winAmount: 0,
      isCommissionFree: false,
      recognitionConfidence: 0.98,
      source: 'roadmap-cv'
    };
    const merged = { ...base, ...overridesFn(i, outcome, balance) };
    const before = merged.balanceBefore ?? balance;
    const after = merged.balanceAfter ?? Math.max(0, before - merged.betAmount + merged.winAmount);
    balance = after;
    return validateHandObservation({
      ...merged,
      balanceBefore: before,
      balanceAfter: after
    });
  });
}

describe('Baccarat Types & Validators', () => {
  it('normalizes B/P/T outcomes and rejects invalid inputs', () => {
    assert.equal(normalizeBaccaratOutcome('b'), 'B');
    assert.equal(normalizeBaccaratOutcome('Player'), 'P');
    assert.equal(normalizeBaccaratOutcome('Hòa'), 'T');
    assert.throws(() => normalizeBaccaratOutcome('X'), ValidationError);

    const h = validateHandObservation({
      sessionId: 's1',
      tableId: 'C07',
      handIndex: 0,
      outcome: 'B',
      betSide: 'B',
      betAmount: 100,
      winAmount: 195,
      balanceBefore: 1000,
      balanceAfter: 1095
    });
    assert.equal(h.handId, 's1#0');
    assert.equal(h.outcome, 'B');
    assert.throws(
      () => validateHandObservation({ sessionId: 's1', handIndex: -1, outcome: 'B' }),
      ValidationError
    );
  });
});

describe('8-Deck Shoe Probability & Effect-of-Removal (EOR)', () => {
  it('returns exact 8-deck theoretical probabilities & House Edges with cardCountingActive=false when only B/P/T observed', () => {
    const hands = makeHands(['B', 'P', 'B', 'T', 'P', 'B', 'B', 'P']);
    const sp = analyzeShoeProbability(hands, { tableId: 'Baccarat-C07', shoeId: 'shoe-1' });

    assert.equal(sp.shoeComposition.cardCountingActive, false);
    assert.equal(sp.adjustedProbabilities.bankerProb, THEORETICAL_P_BANKER);
    assert.equal(sp.adjustedProbabilities.playerProb, THEORETICAL_P_PLAYER);
    assert.equal(sp.adjustedProbabilities.tieProb, THEORETICAL_P_TIE);
    assert.equal(sp.evComparison.bankerEvPct, -1.06);
    assert.equal(sp.evComparison.playerEvPct, -1.24);
    assert.equal(sp.evComparison.tieEvPct, -14.36);
    assert.equal(sp.evComparison.bestEvSide, 'B');
  });

  it('switches bestEvSide to Player in Super-6 commission-free mode', () => {
    const hands = makeHands(['B', 'P', 'B']);
    const sp = analyzeShoeProbability(hands, { isCommissionFree: true });
    assert.equal(sp.evComparison.bankerEvPct, -1.46);
    assert.equal(sp.evComparison.playerEvPct, -1.24);
    assert.equal(sp.evComparison.bestEvSide, 'P');
  });

  it('activates EOR card counting when cardsObserved are supplied and detects Player-favorable 4-depleted shoe', () => {
    // Remove thirty-two 4s + twenty 3s + twenty 2s from shoe (strongly shifts EV toward Player!)
    const hands = makeHands(['B', 'P', 'B', 'P', 'B', 'P', 'B', 'P'], (i) => ({
      cardsObserved: i < 4 ? [4, 4, 4, 4, 4, 4, 4, 4, 3, 3, 3, 3, 2, 2, 2, 2] : [3, 2, 1, 1, 13, 12]
    }));
    const sp = analyzeShoeProbability(hands, { tableId: 'Baccarat-C07', shoeId: 'shoe-1' });
    assert.equal(sp.shoeComposition.cardCountingActive, true);
    assert.ok(sp.shoeComposition.cardsSeenCount > 0);
    assert.ok(sp.shoeComposition.remainingCards < 416);
    assert.ok(sp.evComparison.playerEvPct > sp.evComparison.bankerEvPct);
    assert.equal(sp.evComparison.bestEvSide, 'P');
  });
});

describe('Roadmap Engine (Bead Plate, Big Road, Derived Roads & Independence)', () => {
  it('builds Bead Plate, Big Road with Tie slashes & Dragon Tail, and 3 Derived Roads', () => {
    // Sequence: B B B T B B B B B (8 B total with 1 Tie -> Dragon Tail on Big Road!) then P P B P B P
    const seq = ['B', 'B', 'B', 'T', 'B', 'B', 'B', 'B', 'B', 'P', 'P', 'B', 'P', 'B', 'P'];
    const hands = makeHands(seq);
    const rm = analyzeRoadmap(hands);

    assert.equal(rm.totalHands, 15);
    assert.equal(rm.counts.banker, 10);
    assert.equal(rm.counts.player, 4);
    assert.equal(rm.counts.tie, 1);

    // Bead Plate: 6 rows, 15 cells -> 3 columns
    assert.equal(rm.beadPlate.rows, 6);
    assert.equal(rm.beadPlate.cols, 3);
    assert.equal(rm.beadPlate.cells[6].row, 0);
    assert.equal(rm.beadPlate.cells[6].col, 1);

    // Big Road: Tie did NOT start a new column; first col has length 8 Bankers with 1 Tie attached
    assert.equal(rm.bigRoad.logicalColumns[0].side, 'B');
    assert.equal(rm.bigRoad.logicalColumns[0].length, 8);
    assert.equal(rm.bigRoad.logicalColumns[0].entries[2].tieCount, 1);
    assert.ok(rm.bigRoad.dragonTailCount >= 2);

    // Derived roads populated & deterministic
    assert.ok(rm.derivedRoads.bigEyeBoy.totalMarks > 0);
    assert.ok(rm.derivedRoads.smallRoad.totalMarks > 0);
    assert.ok(rm.derivedRoads.cockroachPig.totalMarks > 0);
    assert.equal(rm.independenceTests.predictivePatternClaim, false);
    assert.match(rm.independenceTests.patternConclusion, /không đảm bảo trúng/i);
  });
});

describe('Risk Management & Anti-Martingale Enforcement', () => {
  it('strictly blocks Martingale doubling after losing streaks and reduces bet or stops session', () => {
    // 5 consecutive losing bets of 200 on 10,000 bankroll (balance drops to 9,000, loss streak = 5)
    const hands = makeHands(['P', 'P', 'P', 'P', 'P'], (i) => ({
      betSide: 'B',
      betAmount: 200,
      winAmount: 0,
      balanceBefore: 10000 - i * 200,
      balanceAfter: 10000 - (i + 1) * 200
    }));
    const sp = analyzeShoeProbability(hands);
    const risk = evaluateRiskManagement({
      hands,
      initialBankroll: 10000,
      currentBankroll: 9000,
      currentBet: 200,
      baseBet: 200,
      stopLossPct: 0.3,
      maxBetFraction: 0.02,
      shoeProbability: sp
    });

    assert.equal(risk.martingaleBlocked, true);
    assert.equal(risk.increaseAfterLossAllowed, false);
    assert.equal(risk.currentLossStreak, 5);
    assert.equal(risk.shouldReduceBet, true);
    assert.ok(risk.recommendedBetAmount < 200);
    assert.ok(risk.recommendedBetAmount <= risk.maxSafeBet);
  });

  it('triggers DỪNG PHIÊN on stop-loss and take-profit limits', () => {
    const hands = makeHands(['P', 'P'], (i) => ({
      betSide: 'B',
      betAmount: 1500,
      winAmount: 0,
      balanceBefore: 10000 - i * 1500,
      balanceAfter: 10000 - (i + 1) * 1500
    }));
    const sp = analyzeShoeProbability(hands);
    const risk = evaluateRiskManagement({
      hands,
      initialBankroll: 10000,
      currentBankroll: 7000, // 30% loss
      currentBet: 100,
      baseBet: 100,
      stopLossPct: 0.3,
      shoeProbability: sp
    });
    assert.equal(risk.stopLossReached, true);
    assert.equal(risk.shouldStopSession, true);
    assert.equal(risk.recommendedBetAmount, 0);
  });
});

describe('Forecast, Hand History & Honest Recommendation Engine', () => {
  it('outputs Banker in standard 5% mode, Player in Super-6, Standing Out on 5-loss streak, and never recommends Tie', () => {
    assert.equal(roundToPracticalChip(4800, 10000), 5000);

    const hands = makeHands(['B', 'P', 'B', 'B', 'P', 'T', 'B', 'P', 'B', 'P'], () => ({
      betSide: 'B',
      betAmount: 100,
      winAmount: 195
    }));
    const spStd = analyzeShoeProbability(hands, { isCommissionFree: false });
    const rm = analyzeRoadmap(hands);
    const rkStd = evaluateRiskManagement({
      hands,
      initialBankroll: 10000,
      currentBankroll: 10500,
      currentBet: 100,
      baseBet: 100,
      shoeProbability: spStd
    });
    const cf = evaluateConfidence(hands, { shoeProbability: spStd });
    const recStd = buildRecommendation({
      hands,
      sessionConfig: { tableId: 'C07', shoeId: 'shoe-1', baseBet: 100 },
      shoeProbability: spStd,
      roadmap: rm,
      riskManagement: rkStd,
      confidenceResult: cf
    });

    assert.ok(RECOMMENDATION_STATUSES.includes(recStd.status));
    assert.equal(recStd.status, 'ĐẶT NHÀ CÁI (BANKER)');
    assert.ok(SIMPLE_BET_ACTIONS.includes(recStd.simpleDecision.betAction));
    assert.equal(recStd.simpleDecision.betSide, 'B');
    assert.notEqual(recStd.simpleDecision.betSide, 'T');
    assert.equal(recStd.statisticalBasis.sourceHandIds.length, 10);

    // Super-6 mode recommends Player
    const spSuper6 = analyzeShoeProbability(hands, { isCommissionFree: true });
    const recSuper6 = buildRecommendation({
      hands,
      sessionConfig: { tableId: 'C07', shoeId: 'shoe-1', baseBet: 100, isCommissionFree: true },
      shoeProbability: spSuper6,
      roadmap: rm,
      riskManagement: rkStd,
      confidenceResult: cf
    });
    assert.equal(recSuper6.status, 'ĐẶT NHÀ CON (PLAYER)');
    assert.equal(recSuper6.simpleDecision.betSide, 'P');

    // 5-loss cool-down -> TẠM DỪNG / QUAN SÁT
    const lossHands = makeHands(['P', 'P', 'P', 'P', 'P'], (i) => ({
      betSide: 'B',
      betAmount: 100,
      winAmount: 0,
      balanceBefore: 10000 - i * 100,
      balanceAfter: 10000 - (i + 1) * 100
    }));
    const rkLoss = evaluateRiskManagement({
      hands: lossHands,
      initialBankroll: 10000,
      currentBankroll: 9500,
      currentBet: 100,
      baseBet: 100,
      shoeProbability: spStd
    });
    const recCool = buildRecommendation({
      hands: lossHands,
      sessionConfig: { tableId: 'C07', shoeId: 'shoe-1', baseBet: 100 },
      shoeProbability: spStd,
      roadmap: analyzeRoadmap(lossHands),
      riskManagement: rkLoss,
      confidenceResult: evaluateConfidence(lossHands, { shoeProbability: spStd })
    });
    assert.equal(recCool.status, 'TẠM DỪNG / QUAN SÁT');
    assert.equal(recCool.simpleDecision.betAction, 'ĐỨNG NGOÀI');
    assert.equal(recCool.simpleDecision.betSide, null);
    assert.equal(recCool.simpleDecision.recommendedBetAmount, 0);

    // Forecast & Hand history
    const forecast = buildNextHandForecast({ hands, shoeProbability: spStd });
    assert.ok(Math.abs(forecast.bankerProbPct + forecast.playerProbPct + forecast.tieProbPct - 100) < 0.05);
    assert.equal(forecast.mostLikelySide, 'B');
    const history = buildHandHistory(hands, { limit: 5 });
    assert.equal(history.length, 5);
    assert.equal(history[0].handIndex, 9);
  });
});

describe('Gemini advisor merge & parsing', () => {
  it('parses fenced JSON and never lets Gemini recommend Tie or override stop-loss', () => {
    const parsed = parseGeminiJson('```json\n{"suggestedSide":"P","confidence":0.7,"vietnameseReason":"Cầu nhảy 1-1"}\n```');
    const advice = normalizeGeminiAdvice({ ...parsed, suggestedSide: 'T' });
    assert.equal(advice.suggestedSide, 'B');

    const prompt = buildGeminiPrompt(
      buildGeminiSnapshot({
        session: { tableId: 'C07', shoeId: 's1', isCommissionFree: false },
        handHistory: [{ outcome: 'B' }, { outcome: 'B' }, { outcome: 'P' }],
        roadmap: { totalHands: 3, counts: { banker: 2, player: 1, tie: 0 }, patterns: { currentStreak: { side: 'P', length: 1 } } },
        nextHandForecast: { bankerProbPct: 45.9, playerProbPct: 44.6, tieProbPct: 9.5 },
        evComparison: { bankerEvPct: -1.06, playerEvPct: -1.24 },
        recommendation: { status: 'ĐẶT NHÀ CÁI (BANKER)', simpleDecision: { betSide: 'B' } }
      })
    );
    assert.match(prompt, /KHÔNG bao giờ đề xuất cửa Hòa/);
    assert.match(prompt, /BBP|B.*P/);

    const stopped = applyGeminiAdvice(
      {
        evComparison: { bankerEvPct: -1.06, playerEvPct: -1.24 },
        recommendation: {
          status: 'DỪNG PHIÊN',
          simpleDecision: { betSide: null, betAction: 'DỪNG PHIÊN', plainReason: 'Cắt lỗ' }
        },
        simpleDecision: { betSide: null, betAction: 'DỪNG PHIÊN', plainReason: 'Cắt lỗ' }
      },
      { suggestedSide: 'P', confidence: 0.9, vietnameseReason: 'Theo bệt', patternRead: 'bệt', followStreak: true }
    );
    assert.equal(stopped.simpleDecision.betAction, 'DỪNG PHIÊN');
    assert.equal(stopped.simpleDecision.betSide, null);
    assert.equal(stopped.geminiAdvisor.guarantee, false);
  });

  it('uses mocked Gemini JSON and agrees with Banker EV', async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    suggestedSide: 'B',
                    confidence: 0.61,
                    patternRead: 'Bệt Nhà Cái 3 tay',
                    vietnameseReason: 'Cầu đang bệt Nhà Cái, ưu tiên B nhưng không chắc chắn.',
                    followStreak: true,
                    caution: 'Không đảm bảo trúng'
                  })
                }
              ]
            }
          }
        ]
      })
    });

    const advisor = new GeminiAdvisor({ apiKey: 'test-key-123456', model: DEFAULT_GEMINI_MODEL, fetchImpl });
    const enhanced = await advisor.enhance(
      {
        session: { tableId: 'C07', shoeId: 'shoe-1' },
        handHistory: [{ outcome: 'B', handIndex: 0 }, { outcome: 'B', handIndex: 1 }],
        roadmap: {
          totalHands: 2,
          counts: { banker: 2, player: 0, tie: 0 },
          patterns: { currentStreak: { side: 'B', length: 2 }, chopRate: 0, twoByTwoRate: 0, patternLabel: 'bệt' }
        },
        nextHandForecast: { bankerProbPct: 45.9, playerProbPct: 44.6, tieProbPct: 9.5 },
        evComparison: { bankerEvPct: -1.06, playerEvPct: -1.24 },
        recommendation: {
          status: 'ĐẶT NHÀ CÁI (BANKER)',
          simpleDecision: { betSide: 'B', betAction: 'ĐẶT NHÀ CÁI (B)', plainReason: 'EV Banker tốt hơn' }
        },
        simpleDecision: { betSide: 'B', betAction: 'ĐẶT NHÀ CÁI (B)', plainReason: 'EV Banker tốt hơn' }
      },
      { waitMs: 2000 }
    );

    assert.equal(enhanced.geminiAdvisor.status, 'ready');
    assert.equal(enhanced.geminiAdvisor.model, 'gemini-3.5-flash-lite');
    assert.equal(enhanced.geminiAdvisor.suggestedSide, 'B');
    assert.equal(enhanced.geminiAdvisor.applied, 'gemini-agrees');
    assert.equal(enhanced.simpleDecision.betSide, 'B');
    assert.match(enhanced.simpleDecision.plainReason, /Gemini/);
  });

  it('unwraps 1-element array JSON, masks API key in describe(), handles setConfig, fallback & testConnection', async () => {
    assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
    assert.ok(GEMINI_MODEL_FALLBACKS.includes('gemini-flash-lite-latest'));
    assert.ok(VERIFIED_GEMINI_MODELS.some((m) => m.id === 'gemini-3.5-flash-lite' && m.recommended));

    // Array-wrapped JSON parsing (e.g. gemini-3-flash-preview style)
    const arrParsed = parseGeminiJson('```json\n[{"suggestedSide":"P","confidence":0.62,"vietnameseReason":"Cầu 1-1"}]\n```');
    assert.equal(arrParsed.suggestedSide, 'P');
    const proseArrParsed = parseGeminiJson('Result: [{"suggestedSide":"B","confidence":0.55}]');
    assert.equal(proseArrParsed.suggestedSide, 'B');

    const rawSecret = 'AQ.SecretKeyValue987654321XYZ';
    const calledUrls = [];
    const fetchImpl = async (url) => {
      calledUrls.push(url);
      if (url.includes('gemini-4-hydrogen')) {
        return { ok: false, status: 404, json: async () => ({ error: { message: 'Model retired' } }) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify([{
                      suggestedSide: 'P',
                      confidence: 0.64,
                      patternRead: 'Nhảy 1-1',
                      vietnameseReason: 'Fallback thành công sang gemini-3.5-flash-lite.',
                      followStreak: false,
                      caution: 'Không đảm bảo trúng'
                    }])
                  }
                ]
              }
            }
          ]
        })
      };
    };

    const advisor = new GeminiAdvisor({ apiKey: rawSecret, model: 'gemini-4-hydrogen', fetchImpl });
    const descBefore = advisor.describe();
    assert.equal(descBefore.hasApiKey, true);
    assert.equal(descBefore.keyPreview, 'AQ.Se...XYZ');
    assert.equal(JSON.stringify(descBefore).includes(rawSecret), false);

    // Fallback from 404 gemini-4-hydrogen -> gemini-3.5-flash-lite
    const sampleAnalysis = {
      session: { tableId: 'C07', shoeId: 'shoe-fallback' },
      handHistory: [{ outcome: 'B', handIndex: 0 }],
      roadmap: { totalHands: 1, counts: { banker: 1, player: 0, tie: 0 }, patterns: { currentStreak: { side: 'B', length: 1 } } },
      nextHandForecast: { bankerProbPct: 45.9, playerProbPct: 44.6, tieProbPct: 9.5 },
      evComparison: { bankerEvPct: -1.06, playerEvPct: -1.24 },
      recommendation: {
        status: 'ĐẶT NHÀ CÁI (BANKER)',
        simpleDecision: { betSide: 'B', betAction: 'ĐẶT NHÀ CÁI (B)', plainReason: 'EV Banker' }
      },
      simpleDecision: { betSide: 'B', betAction: 'ĐẶT NHÀ CÁI (B)', plainReason: 'EV Banker' }
    };

    const enhanced = await advisor.enhance(sampleAnalysis, { waitMs: 2000 });
    assert.equal(enhanced.geminiAdvisor.model, 'gemini-3.5-flash-lite');
    assert.equal(advisor.describe().model, 'gemini-3.5-flash-lite');
    assert.ok(calledUrls.some((u) => u.includes('gemini-4-hydrogen')));
    assert.ok(calledUrls.some((u) => u.includes('gemini-3.5-flash-lite')));
    assert.ok(advisor.cache.size === 1);

    // setConfig switches model & clears cache
    const updatedDesc = advisor.setConfig({ model: 'gemini-3.6-flash' });
    assert.equal(updatedDesc.preferredModel, 'gemini-3.6-flash');
    assert.equal(updatedDesc.model, 'gemini-3.6-flash');
    assert.equal(advisor.cache.size, 0);

    // testConnection mocked
    const pingOk = await advisor.testConnection();
    assert.equal(pingOk.ok, true);
    assert.equal(pingOk.model, 'gemini-3.6-flash');
    assert.equal(pingOk.error, null);
    assert.ok(pingOk.latencyMs >= 0);

    // testConnection with missing key fails cleanly
    const pingNoKey = await advisor.testConnection({ apiKey: '' });
    assert.equal(pingNoKey.ok, false);
    assert.match(pingNoKey.error, /GEMINI_API_KEY/);
  });
});
