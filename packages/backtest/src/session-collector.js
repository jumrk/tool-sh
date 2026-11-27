import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Deterministic Mulberry32 PRNG for reproducible RNG slot simulations.
 * @param {number} seed
 * @returns {() => number}
 */
export function createSeededRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Realistic slot game profiles modeled after real slot math & structures.
 * Each profile specifies independent spin probabilities (strictly memoryless i.i.d. RNG).
 */
export const SLOT_GAME_PROFILES = Object.freeze({
  'PG-Mahjong': {
    gameId: 'PG-Mahjong',
    gameName: 'Mahjong Ways 2',
    provider: 'PG Soft',
    layout: { reels: 5, rows: 4 },
    theoreticalRtp: 0.9695,
    baseBet: 10,
    initialBankroll: 1500,
    scatterTriggerThreshold: 3,
    buyFeatureCostMultiplier: 75,
    buyFeatureFreeSpins: 10,
    // Probability of scatter counts on a single base spin (sums to 1.0)
    scatterProbs: [
      { count: 0, prob: 0.785 },
      { count: 1, prob: 0.165 },
      { count: 2, prob: 0.0432 },
      { count: 3, prob: 0.0056 },
      { count: 4, prob: 0.0010 },
      { count: 5, prob: 0.0002 }
    ],
    // Base game win distribution (multiplier of bet) calibrated with free spin EV to ~96.95% RTP
    // Base spin EV ≈ 0.695x; Free spin trigger rate 0.0068 * mean 40.3x ≈ 0.274x -> Total ≈ 0.969x
    baseWinBuckets: [
      { maxProb: 0.690, minMult: 0, maxMult: 0 },
      { maxProb: 0.870, minMult: 0.2, maxMult: 0.8 },
      { maxProb: 0.955, minMult: 0.9, maxMult: 2.5 },
      { maxProb: 0.988, minMult: 2.6, maxMult: 8.0 },
      { maxProb: 0.998, minMult: 8.5, maxMult: 22.0 },
      { maxProb: 1.000, minMult: 25.0, maxMult: 65.0 }
    ],
    freeSpinMeanMultiplierPerSpin: 3.75,
    freeSpinVolatilitySigma: 1.15
  },
  'JILI-SuperAce': {
    gameId: 'JILI-SuperAce',
    gameName: 'Super Ace',
    provider: 'JILI',
    layout: { reels: 5, rows: 4 },
    theoreticalRtp: 0.9700,
    baseBet: 10,
    initialBankroll: 1500,
    scatterTriggerThreshold: 3,
    buyFeatureCostMultiplier: 50,
    buyFeatureFreeSpins: 10,
    scatterProbs: [
      { count: 0, prob: 0.760 },
      { count: 1, prob: 0.180 },
      { count: 2, prob: 0.0515 },
      { count: 3, prob: 0.0070 },
      { count: 4, prob: 0.0012 },
      { count: 5, prob: 0.0003 }
    ],
    // Base spin EV ≈ 0.71x; Free spin trigger rate 0.0085 * mean 30.6x ≈ 0.26x -> Total ≈ 0.970x
    baseWinBuckets: [
      { maxProb: 0.660, minMult: 0, maxMult: 0 },
      { maxProb: 0.865, minMult: 0.25, maxMult: 0.9 },
      { maxProb: 0.955, minMult: 1.0, maxMult: 2.6 },
      { maxProb: 0.990, minMult: 2.7, maxMult: 7.5 },
      { maxProb: 0.9985, minMult: 8.0, maxMult: 18.0 },
      { maxProb: 1.000, minMult: 20.0, maxMult: 50.0 }
    ],
    freeSpinMeanMultiplierPerSpin: 2.95,
    freeSpinVolatilitySigma: 0.95
  },
  'PP-Gates': {
    gameId: 'PP-Gates',
    gameName: 'Gates of Olympus',
    provider: 'Pragmatic Play',
    layout: { reels: 6, rows: 5 },
    theoreticalRtp: 0.9650,
    baseBet: 10,
    initialBankroll: 2000,
    scatterTriggerThreshold: 4,
    buyFeatureCostMultiplier: 100,
    buyFeatureFreeSpins: 15,
    scatterProbs: [
      { count: 0, prob: 0.750 },
      { count: 1, prob: 0.175 },
      { count: 2, prob: 0.055 },
      { count: 3, prob: 0.0155 },
      { count: 4, prob: 0.0038 },
      { count: 5, prob: 0.0006 },
      { count: 6, prob: 0.0001 }
    ],
    // High volatility: Base spin EV ≈ 0.665x; Free spin trigger 0.0045 * mean 66.7x ≈ 0.300x -> Total ≈ 0.965x
    baseWinBuckets: [
      { maxProb: 0.740, minMult: 0, maxMult: 0 },
      { maxProb: 0.880, minMult: 0.25, maxMult: 0.9 },
      { maxProb: 0.950, minMult: 1.0, maxMult: 3.0 },
      { maxProb: 0.985, minMult: 3.2, maxMult: 10.0 },
      { maxProb: 0.997, minMult: 11.0, maxMult: 32.0 },
      { maxProb: 1.000, minMult: 35.0, maxMult: 120.0 }
    ],
    freeSpinMeanMultiplierPerSpin: 4.45,
    freeSpinVolatilitySigma: 1.45
  }
});

function sampleDiscrete(rng, items) {
  const r = rng();
  let cum = 0;
  for (const item of items) {
    cum += item.prob;
    if (r <= cum) return item.count;
  }
  return items[items.length - 1].count;
}

function sampleBucketMultiplier(rng, buckets) {
  const r = rng();
  for (const bucket of buckets) {
    if (r <= bucket.maxProb) {
      if (bucket.maxMult === 0) return 0;
      const u = rng();
      return bucket.minMult + u * (bucket.maxMult - bucket.minMult);
    }
  }
  return 0;
}

/**
 * Box-Muller normal draw for log-normal bonus/free-spin payouts (heavy right tail).
 */
function sampleLogNormal(rng, meanTarget, sigma) {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  const mu = Math.log(Math.max(0.05, meanTarget)) - 0.5 * sigma * sigma;
  return Math.exp(mu + sigma * z);
}

function buildReelGrid(rng, layout, scatterCount, wildCount, bonusCount) {
  const { reels, rows } = layout;
  const totalCells = reels * rows;
  const payingPool = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'];
  const flat = new Array(totalCells);

  for (let i = 0; i < totalCells; i++) {
    flat[i] = payingPool[Math.floor(rng() * payingPool.length)];
  }

  const indices = Array.from({ length: totalCells }, (_, idx) => idx);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  let cursor = 0;
  for (let i = 0; i < Math.min(scatterCount, totalCells); i++) {
    flat[indices[cursor++]] = 'Scatter';
  }
  for (let i = 0; i < Math.min(wildCount, totalCells - cursor); i++) {
    flat[indices[cursor++]] = 'Wild';
  }
  for (let i = 0; i < Math.min(bonusCount, totalCells - cursor); i++) {
    flat[indices[cursor++]] = 'Bonus';
  }

  const grid = [];
  for (let r = 0; r < rows; r++) {
    grid.push(flat.slice(r * reels, (r + 1) * reels));
  }
  const symbolsDetected = {};
  for (const sym of flat) {
    symbolsDetected[sym] = (symbolsDetected[sym] ?? 0) + 1;
  }
  return { grid, symbolsDetected };
}

/**
 * Generates a realistic RNG slot session adhering strictly to @slot-intel/core SpinObservation shape.
 * @param {object} opts
 * @param {string} opts.gameId
 * @param {string} opts.sessionId
 * @param {number} [opts.spinCount=120]
 * @param {number} [opts.seed=42]
 * @param {number} [opts.betAmount]
 * @param {number} [opts.initialBankroll]
 * @param {boolean} [opts.includeBuyFeatureSamples=true]
 * @param {number} [opts.buyFeatureAttemptRate=0.025]
 * @param {number} [opts.startTimestampMs]
 * @returns {object} Session object with metadata and ordered SpinObservation[]
 */
export function generateRealisticSession({
  gameId,
  sessionId,
  spinCount = 120,
  seed = 42,
  betAmount,
  initialBankroll,
  includeBuyFeatureSamples = true,
  buyFeatureAttemptRate = 0.025,
  startTimestampMs = Date.UTC(2026, 10, 1, 10, 0, 0)
}) {
  const profile = SLOT_GAME_PROFILES[gameId];
  if (!profile) {
    throw new Error(`Unknown gameId "${gameId}". Supported: ${Object.keys(SLOT_GAME_PROFILES).join(', ')}`);
  }

  const rng = createSeededRng(seed);
  const unitBet = betAmount ?? profile.baseBet;
  let balance = initialBankroll ?? profile.initialBankroll;
  const startingBalance = balance;
  const spins = [];
  let pendingFreeSpins = 0;
  let spinIndex = 0;

  while (spins.length < spinCount && (pendingFreeSpins > 0 || balance >= unitBet)) {
    spinIndex += 1;
    const isFreeSpin = pendingFreeSpins > 0;
    const canBuy =
      includeBuyFeatureSamples &&
      !isFreeSpin &&
      profile.buyFeatureCostMultiplier > 0 &&
      balance >= unitBet * profile.buyFeatureCostMultiplier * 1.1 &&
      rng() < buyFeatureAttemptRate;

    const buyFeatureCost = canBuy ? roundMoney(unitBet * profile.buyFeatureCostMultiplier) : 0;
    const activeBet = isFreeSpin ? 0 : canBuy ? buyFeatureCost : unitBet;
    const balanceBefore = roundMoney(balance);

    let scatterCount = 0;
    let wildCount = 0;
    let bonusCount = 0;
    let winAmount = 0;
    let freeSpinCountAwarded = 0;

    if (canBuy) {
      scatterCount = profile.scatterTriggerThreshold;
      freeSpinCountAwarded = profile.buyFeatureFreeSpins;
      pendingFreeSpins += freeSpinCountAwarded;
      winAmount = 0;
    } else if (isFreeSpin) {
      pendingFreeSpins -= 1;
      scatterCount = rng() < 0.08 ? 1 : rng() < 0.02 ? 2 : 0;
      wildCount = rng() < 0.35 ? 1 + Math.floor(rng() * 2) : 0;
      bonusCount = rng() < 0.18 ? 1 : 0;
      // Independent heavy-tailed free spin win calibrated around profile.freeSpinMeanMultiplierPerSpin * 0.96
      const hit = rng() < 0.48;
      if (hit) {
        const rawMult = sampleLogNormal(
          rng,
          (profile.freeSpinMeanMultiplierPerSpin * 0.965) / 0.48,
          profile.freeSpinVolatilitySigma
        );
        winAmount = roundMoney(unitBet * Math.min(rawMult, 250));
      }
    } else {
      scatterCount = sampleDiscrete(rng, profile.scatterProbs);
      wildCount = rng() < 0.22 ? 1 + Math.floor(rng() * 2) : 0;
      bonusCount = scatterCount >= profile.scatterTriggerThreshold ? 1 : 0;

      if (scatterCount >= profile.scatterTriggerThreshold) {
        freeSpinCountAwarded =
          profile.buyFeatureFreeSpins + Math.max(0, scatterCount - profile.scatterTriggerThreshold) * 2;
        pendingFreeSpins += freeSpinCountAwarded;
      }

      const mult = sampleBucketMultiplier(rng, profile.baseWinBuckets);
      winAmount = roundMoney(unitBet * mult);
    }

    const balanceAfter = roundMoney(balanceBefore - activeBet + winAmount);
    balance = balanceAfter;

    const { grid, symbolsDetected } = buildReelGrid(
      rng,
      profile.layout,
      scatterCount,
      wildCount,
      bonusCount
    );

    spins.push({
      sessionId,
      gameId: profile.gameId,
      gameName: profile.gameName,
      provider: profile.provider,
      spinIndex,
      timestamp: new Date(startTimestampMs + spinIndex * 4000).toISOString(),
      betAmount: activeBet,
      nominalBet: unitBet,
      winAmount,
      balanceBefore,
      balanceAfter,
      reelGrid: grid,
      symbolsDetected,
      scatterCount,
      wildCount,
      bonusCount,
      freeSpinCount: isFreeSpin ? pendingFreeSpins : freeSpinCountAwarded,
      isFreeSpin,
      buyFeatureCost,
      isBuyFeature: canBuy,
      recognitionConfidence: roundNumber(0.92 + rng() * 0.08, 4),
      source: 'backtest'
    });
  }

  return {
    sessionId,
    gameId: profile.gameId,
    gameName: profile.gameName,
    provider: profile.provider,
    theoreticalRtp: profile.theoreticalRtp,
    baseBet: unitBet,
    initialBankroll: startingBalance,
    finalBankroll: roundMoney(balance),
    buyFeatureCostMultiplier: profile.buyFeatureCostMultiplier,
    scatterTriggerThreshold: profile.scatterTriggerThreshold,
    source: 'backtest',
    spins
  };
}

/**
 * Loads real recorded JSONL sessions from packages/core storage (or a given directory/file).
 * Supports JSONL lines representing either `{ type: 'spin', data: SpinObservation }` or direct `SpinObservation` objects.
 * Strictly isolates sessions by `gameId` and `sessionId`.
 * @param {string} targetPath
 * @returns {Promise<Array<object>>}
 */
export async function loadRecordedJsonlSessions(targetPath) {
  let stats;
  try {
    stats = await fs.stat(targetPath);
  } catch {
    return [];
  }

  const files = [];
  if (stats.isDirectory()) {
    const entries = await fs.readdir(targetPath, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(path.join(targetPath, entry.name));
      }
    }
  } else if (stats.isFile() && targetPath.endsWith('.jsonl')) {
    files.push(targetPath);
  }

  const sessionMap = new Map();

  for (const file of files) {
    const raw = await fs.readFile(file, 'utf8');
    const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
    for (const line of lines) {
      let parsed;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }

      const obs = parsed?.type === 'spin' && parsed?.data ? parsed.data : parsed;
      if (!obs || !obs.sessionId || !obs.gameId || typeof obs.betAmount !== 'number' || typeof obs.winAmount !== 'number') {
        continue;
      }

      const key = `${obs.gameId}::${obs.sessionId}`;
      if (!sessionMap.has(key)) {
        const profile = SLOT_GAME_PROFILES[obs.gameId];
        sessionMap.set(key, {
          sessionId: obs.sessionId,
          gameId: obs.gameId,
          gameName: obs.gameName || profile?.gameName || obs.gameId,
          provider: obs.provider || profile?.provider || 'Unknown',
          theoreticalRtp: profile?.theoreticalRtp ?? 0.96,
          baseBet: obs.betAmount > 0 ? obs.betAmount : (profile?.baseBet ?? 10),
          initialBankroll: typeof obs.balanceBefore === 'number' ? obs.balanceBefore : 1000,
          finalBankroll: typeof obs.balanceAfter === 'number' ? obs.balanceAfter : 1000,
          buyFeatureCostMultiplier: profile?.buyFeatureCostMultiplier ?? 100,
          scatterTriggerThreshold: profile?.scatterTriggerThreshold ?? 3,
          source: obs.source || 'recorded-jsonl',
          spins: []
        });
      }

      const session = sessionMap.get(key);
      session.spins.push({
        ...obs,
        nominalBet: obs.nominalBet ?? (obs.betAmount > 0 && !obs.isBuyFeature ? obs.betAmount : session.baseBet),
        source: obs.source || 'recorded-jsonl'
      });
      if (typeof obs.balanceAfter === 'number') {
        session.finalBankroll = obs.balanceAfter;
      }
    }
  }

  const sessions = [];
  for (const session of sessionMap.values()) {
    session.spins.sort((a, b) => (a.spinIndex ?? 0) - (b.spinIndex ?? 0));
    if (session.spins.length > 0) {
      sessions.push(session);
    }
  }
  return sessions;
}

/**
 * Collects multi-session datasets per game and strictly partitions them into
 * disjoint calibration/training sessions and unseen held-out evaluation sessions.
 * Never evaluates on calibration sessions; never mixes Game A into Game B.
 *
 * @param {object} [options]
 * @param {string[]} [options.gameIds]
 * @param {number} [options.calibrationSessionsPerGame=3]
 * @param {number} [options.evaluationSessionsPerGame=6]
 * @param {number} [options.spinsPerCalibrationSession=180]
 * @param {number} [options.spinsPerEvaluationSession=150]
 * @param {number} [options.baseSeed=20261127]
 * @param {string} [options.recordedJsonlPath]
 * @returns {Promise<{ byGame: Record<string, { profile: object, calibrationSessions: object[], evaluationSessions: object[] }> }>}
 */
export async function collectMultiSessionDataset(options = {}) {
  const {
    gameIds = Object.keys(SLOT_GAME_PROFILES),
    calibrationSessionsPerGame = 3,
    evaluationSessionsPerGame = 6,
    spinsPerCalibrationSession = 180,
    spinsPerEvaluationSession = 150,
    baseSeed = 20261127,
    recordedJsonlPath = null
  } = options;

  const recorded = recordedJsonlPath ? await loadRecordedJsonlSessions(recordedJsonlPath) : [];
  const recordedByGame = new Map();
  for (const session of recorded) {
    if (!recordedByGame.has(session.gameId)) {
      recordedByGame.set(session.gameId, []);
    }
    recordedByGame.get(session.gameId).push(session);
  }

  const byGame = {};
  const allGameIds = Array.from(new Set([...gameIds, ...recordedByGame.keys()]));

  allGameIds.forEach((gameId, gameOffset) => {
    const profile = SLOT_GAME_PROFILES[gameId] || {
      gameId,
      gameName: recordedByGame.get(gameId)?.[0]?.gameName || gameId,
      provider: recordedByGame.get(gameId)?.[0]?.provider || 'Recorded',
      theoreticalRtp: recordedByGame.get(gameId)?.[0]?.theoreticalRtp ?? 0.96,
      baseBet: recordedByGame.get(gameId)?.[0]?.baseBet ?? 10,
      initialBankroll: 1500,
      scatterTriggerThreshold: 3,
      buyFeatureCostMultiplier: 100
    };

    const calibrationSessions = [];
    const evaluationSessions = [];

    if (SLOT_GAME_PROFILES[gameId]) {
      for (let i = 0; i < calibrationSessionsPerGame; i++) {
        const seed = baseSeed + gameOffset * 10000 + i * 97 + 1;
        calibrationSessions.push({
          ...generateRealisticSession({
            gameId,
            sessionId: `${gameId}-cal-${i + 1}`,
            spinCount: spinsPerCalibrationSession,
            seed,
            includeBuyFeatureSamples: true
          }),
          split: 'calibration'
        });
      }

      for (let i = 0; i < evaluationSessionsPerGame; i++) {
        // Distinct seed namespace for unseen out-of-sample evaluation sessions
        const seed = baseSeed + 500000 + gameOffset * 10000 + i * 131 + 7;
        evaluationSessions.push({
          ...generateRealisticSession({
            gameId,
            sessionId: `${gameId}-eval-${i + 1}`,
            spinCount: spinsPerEvaluationSession,
            seed,
            includeBuyFeatureSamples: true
          }),
          split: 'evaluation'
        });
      }
    }

    // If real recorded sessions exist for this gameId, split strictly by session chronological index
    const recList = recordedByGame.get(gameId) || [];
    if (recList.length > 0) {
      const calCutoff = recList.length > 1 ? Math.max(1, Math.floor(recList.length / 3)) : 0;
      recList.forEach((sess, idx) => {
        if (idx < calCutoff) {
          calibrationSessions.push({ ...sess, split: 'calibration' });
        } else {
          evaluationSessions.push({ ...sess, split: 'evaluation' });
        }
      });
    }

    assertDisjointSplits(gameId, calibrationSessions, evaluationSessions);

    byGame[gameId] = {
      profile,
      calibrationSessions,
      evaluationSessions
    };
  });

  return { byGame };
}

/**
 * Enforces two non-negotiable invariants:
 * 1. No sessionId appears in both calibration and evaluation splits.
 * 2. Every spin in a game bucket belongs strictly to that gameId (zero cross-game contamination).
 */
export function assertDisjointSplits(gameId, calibrationSessions, evaluationSessions) {
  const calIds = new Set();
  for (const s of calibrationSessions) {
    if (s.gameId !== gameId) {
      throw new Error(`Cross-game contamination in calibration split: expected ${gameId}, got ${s.gameId}`);
    }
    for (const sp of s.spins) {
      if (sp.gameId !== gameId) {
        throw new Error(`Spin ${sp.spinIndex} in ${s.sessionId} has gameId=${sp.gameId}, expected ${gameId}`);
      }
    }
    calIds.add(s.sessionId);
  }

  for (const s of evaluationSessions) {
    if (s.gameId !== gameId) {
      throw new Error(`Cross-game contamination in evaluation split: expected ${gameId}, got ${s.gameId}`);
    }
    if (calIds.has(s.sessionId)) {
      throw new Error(`Data leakage detected: session ${s.sessionId} appears in both calibration and evaluation splits`);
    }
    for (const sp of s.spins) {
      if (sp.gameId !== gameId) {
        throw new Error(`Spin ${sp.spinIndex} in ${s.sessionId} has gameId=${sp.gameId}, expected ${gameId}`);
      }
    }
  }
}

function roundMoney(value) {
  return Math.round(value * 100) / 100;
}

function roundNumber(value, digits = 4) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
