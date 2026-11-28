/**
 * @fileoverview Gemini advisor for Baccarat next-hand commentary.
 * Combines roadmap context with verified fast Gemini models. Never recommends Tie,
 * never overrides stop-loss / stand-aside, and never claims a guaranteed win.
 */

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_MODEL_FALLBACKS = Object.freeze([
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.6-flash',
  'gemini-3-flash-preview'
]);

export const VERIFIED_GEMINI_MODELS = Object.freeze([
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite (Nhanh, mặc định)',
    latencyMs: 900,
    recommended: true
  },
  {
    id: 'gemini-flash-lite-latest',
    label: 'Gemini Flash-Lite Latest (Dự phòng nhanh)',
    latencyMs: 1100,
    recommended: false
  },
  {
    id: 'gemini-3.6-flash',
    label: 'Gemini 3.6 Flash (Cân bằng)',
    latencyMs: 2600,
    recommended: false
  },
  {
    id: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash Preview',
    latencyMs: 2700,
    recommended: false
  }
]);

const GEMINI_ENDPOINT_PREFIX = 'https://generativelanguage.googleapis.com/v1beta/models/';

/**
 * Masks an API key for safe status display (never exposes raw key).
 * @param {string|null|undefined} apiKey
 * @returns {string|null}
 */
export function maskApiKey(apiKey) {
  const key = String(apiKey ?? '').trim();
  if (!key) return null;
  if (key.length >= 10) {
    return `${key.slice(0, 5)}...${key.slice(-3)}`;
  }
  return '***';
}

/**
 * Parses Gemini JSON text, handling markdown fences and 1-element wrapper arrays.
 * @param {string} raw
 */
export function parseGeminiJson(raw) {
  if (!raw || typeof raw !== 'string') {
    throw new Error('Empty Gemini response');
  }
  let text = raw.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    const arrStart = text.indexOf('[');
    const arrEnd = text.lastIndexOf(']');
    const objStart = text.indexOf('{');
    const objEnd = text.lastIndexOf('}');

    if (arrStart >= 0 && arrEnd > arrStart && (objStart < 0 || arrStart < objStart)) {
      parsed = JSON.parse(text.slice(arrStart, arrEnd + 1));
    } else if (objStart >= 0 && objEnd > objStart) {
      parsed = JSON.parse(text.slice(objStart, objEnd + 1));
    } else {
      throw new Error('Could not locate JSON object in Gemini response');
    }
  }

  if (Array.isArray(parsed)) {
    parsed = parsed[0];
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Gemini JSON was not an object');
  }
  return parsed;
}

/**
 * @param {any} parsed
 */
export function normalizeGeminiAdvice(parsed) {
  const sideRaw = String(parsed.suggestedSide ?? parsed.side ?? parsed.betSide ?? 'B').trim().toUpperCase();
  const suggestedSide = sideRaw === 'P' || sideRaw === 'PLAYER' || sideRaw === 'CON' ? 'P' : 'B';
  let confidence = Number(parsed.confidence);
  if (!Number.isFinite(confidence)) confidence = 0.45;
  confidence = Math.max(0.05, Math.min(0.85, confidence));

  return {
    suggestedSide,
    confidence: Number(confidence.toFixed(3)),
    patternRead: String(parsed.patternRead ?? parsed.pattern ?? '').slice(0, 280),
    vietnameseReason: String(parsed.vietnameseReason ?? parsed.reason ?? '').slice(0, 420),
    followStreak: Boolean(parsed.followStreak),
    caution: String(parsed.caution ?? '').slice(0, 280)
  };
}

/**
 * Compact snapshot so Gemini sees the table without overflowing tokens.
 * @param {any} analysis
 */
export function buildGeminiSnapshot(analysis) {
  const hands = Array.isArray(analysis?.handHistory)
    ? [...analysis.handHistory].reverse()
    : [];
  const outcomes = hands.map((h) => h.outcome).filter(Boolean);
  const roadmap = analysis?.roadmap || {};
  const forecast = analysis?.nextHandForecast || {};
  const ev = analysis?.evComparison || {};
  const shoe = analysis?.shoeProbability || {};
  const rec = analysis?.recommendation || {};
  const derived = roadmap.derivedRoads || {};

  return {
    tableId: analysis?.session?.tableId ?? null,
    shoeId: analysis?.session?.shoeId ?? null,
    isCommissionFree: Boolean(analysis?.session?.isCommissionFree),
    totalHands: roadmap.totalHands ?? outcomes.length,
    outcomes: outcomes.slice(-48).join(''),
    counts: roadmap.counts ?? {},
    currentStreak: roadmap.patterns?.currentStreak ?? { side: null, length: 0 },
    patternLabel: roadmap.patterns?.patternLabel ?? '',
    chopRate: roadmap.patterns?.chopRate ?? 0,
    twoByTwoRate: roadmap.patterns?.twoByTwoRate ?? 0,
    bigEyeLatest: derived.bigEyeBoy?.latestColor ?? null,
    smallRoadLatest: derived.smallRoad?.latestColor ?? null,
    cockroachLatest: derived.cockroachPig?.latestColor ?? null,
    bankerProbPct: forecast.bankerProbPct,
    playerProbPct: forecast.playerProbPct,
    tieProbPct: forecast.tieProbPct,
    ev,
    cardCountingActive: Boolean(shoe.shoeComposition?.cardCountingActive),
    eorBankerShift: shoe.shoeComposition?.eorBankerShift ?? 0,
    evEngineStatus: rec.status ?? null,
    evEngineSide: rec.simpleDecision?.betSide ?? null
  };
}

/**
 * @param {ReturnType<typeof buildGeminiSnapshot>} snapshot
 */
export function buildGeminiPrompt(snapshot) {
  return [
    'Bạn là cố vấn Baccarat Punto Banco 8 bộ bài. Nhiệm vụ: đọc Bảng cầu (Bead Plate / Big Road / 3 đường phụ) và nêu cửa B hoặc P cho ván kế tiếp.',
    'Ràng buộc bắt buộc:',
    '- KHÔNG được khẳng định đảm bảo trúng. Baccarat có house edge; cầu chỉ mô tả quá khứ.',
    '- KHÔNG bao giờ đề xuất cửa Hòa (Tie). Tie EV khoảng -14.36%.',
    '- KHÔNG đề xuất Martingale / gấp thếp.',
    '- Ưu tiên Nhà Cái (B) trên bàn hoa hồng 5% trừ khi Super-6/không hoa hồng hoặc EOR nghiêng Player.',
    '- Nếu EV engine đã chọn B hoặc P, chỉ nghiêng ngược lại khi cầu rất rõ (bệt >= 4 hoặc chop 1-1 rõ) và bạn nêu lý do khiêm tốn.',
    'Trả JSON đúng schema: suggestedSide (B|P), confidence (0-1), patternRead, vietnameseReason (1-2 câu tiếng Việt), followStreak (boolean), caution.',
    `Dữ liệu bàn: ${JSON.stringify(snapshot)}`
  ].join('\n');
}

function evGapAbs(ev) {
  const b = Number(ev?.bankerEvPct);
  const p = Number(ev?.playerEvPct);
  if (!Number.isFinite(b) || !Number.isFinite(p)) return 99;
  return Math.abs(b - p);
}

/**
 * Merges Gemini commentary onto an analysis payload without violating risk/EV rules.
 * @param {any} analysis
 * @param {any} gemini
 */
export function applyGeminiAdvice(analysis, gemini) {
  const rec = analysis?.recommendation || {};
  const sd = rec.simpleDecision || analysis?.simpleDecision || {};
  const status = rec.status || '';
  const blocked =
    status.includes('DỪNG PHIÊN') ||
    status.includes('TẠM DỪNG') ||
    sd.betAction === 'DỪNG PHIÊN' ||
    sd.betAction === 'ĐỨNG NGOÀI';

  let applied = 'commentary-only';
  let nextSide = sd.betSide ?? null;
  let nextStatus = rec.status;
  let nextAction = sd.betAction;
  let nextReason = sd.plainReason || rec.reason || '';

  if (!blocked && (gemini.suggestedSide === 'B' || gemini.suggestedSide === 'P')) {
    if (gemini.suggestedSide === nextSide) {
      applied = 'gemini-agrees';
      if (gemini.vietnameseReason) {
        nextReason = `${nextReason} Gemini: ${gemini.vietnameseReason}`.trim();
      }
    } else if (evGapAbs(analysis.evComparison) <= 0.25 && gemini.confidence >= 0.58) {
      applied = 'gemini-tilt';
      nextSide = gemini.suggestedSide;
      if (nextSide === 'P') {
        nextStatus = 'ĐẶT NHÀ CON (PLAYER)';
        nextAction = 'ĐẶT NHÀ CON (P)';
      } else {
        nextStatus = 'ĐẶT NHÀ CÁI (BANKER)';
        nextAction = 'ĐẶT NHÀ CÁI (B)';
      }
      nextReason = gemini.vietnameseReason
        ? `${gemini.vietnameseReason} (EV B/P gần nhau, Gemini nghiêng ${nextSide}.)`
        : nextReason;
    } else {
      applied = 'ev-keeps-primary';
      if (gemini.vietnameseReason) {
        nextReason = `${nextReason} Gemini nghiêng ${gemini.suggestedSide} nhưng EV vẫn giữ ${nextSide || 'cửa toán học'}.`.trim();
      }
    }
  } else if (gemini.vietnameseReason && !blocked) {
    nextReason = `${nextReason} Gemini: ${gemini.vietnameseReason}`.trim();
  }

  const geminiAdvisor = {
    enabled: true,
    status: 'ready',
    model: gemini.model ?? DEFAULT_GEMINI_MODEL,
    suggestedSide: gemini.suggestedSide,
    confidence: gemini.confidence,
    patternRead: gemini.patternRead,
    vietnameseReason: gemini.vietnameseReason,
    followStreak: gemini.followStreak,
    caution: gemini.caution || 'Không đảm bảo trúng; chỉ hỗ trợ đọc cầu và EV.',
    applied,
    guarantee: false
  };

  const simpleDecision = {
    ...sd,
    betSide: nextSide,
    betAction: nextAction,
    plainReason: nextReason
  };

  return {
    ...analysis,
    geminiAdvisor,
    simpleDecision,
    recommendation: {
      ...rec,
      status: nextStatus,
      reason: nextReason,
      simpleDecision
    }
  };
}

function disabledAdvisor(reason) {
  return {
    enabled: false,
    status: 'disabled',
    model: null,
    suggestedSide: null,
    confidence: 0,
    vietnameseReason: reason,
    guarantee: false
  };
}

function cacheKey(analysis) {
  const snap = buildGeminiSnapshot(analysis);
  return `${snap.shoeId || 'shoe'}|${snap.totalHands}|${snap.outcomes}|${snap.evEngineSide || ''}`;
}

export class GeminiAdvisor {
  /**
   * @param {Object} [options]
   * @param {string} [options.apiKey]
   * @param {string} [options.model]
   * @param {typeof fetch} [options.fetchImpl]
   * @param {number} [options.timeoutMs]
   */
  constructor(options = {}) {
    this.apiKey = String(options.apiKey ?? process.env.GEMINI_API_KEY ?? '').trim();
    this.preferredModel = String(options.model ?? process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
    this.resolvedModel = this.preferredModel;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = options.timeoutMs ?? 8000;
    this.lastError = null;
    this.lastLatencyMs = null;
    this.cache = new Map();
    this.inFlight = new Map();
  }

  get enabled() {
    return this.apiKey.length > 8;
  }

  /**
   * Updates runtime API key / model without persisting secrets to tracked files.
   * Clears cached responses and resets resolvedModel.
   * @param {Object} [config]
   * @param {string|null} [config.apiKey]
   * @param {string|null} [config.model]
   */
  setConfig(config = {}) {
    if (config.apiKey !== undefined) {
      this.apiKey = String(config.apiKey ?? '').trim();
    }
    if (config.model !== undefined && config.model !== null) {
      const nextModel = String(config.model).trim();
      if (nextModel) {
        this.preferredModel = nextModel;
        this.resolvedModel = nextModel;
      }
    }
    this.cache.clear();
    this.inFlight.clear();
    this.lastError = null;
    return this.describe();
  }

  /**
   * Safe public description — NEVER returns the raw API key.
   */
  describe() {
    return {
      enabled: this.enabled,
      model: this.resolvedModel,
      preferredModel: this.preferredModel,
      hasApiKey: this.enabled,
      keyPreview: maskApiKey(this.apiKey),
      lastError: this.lastError,
      lastLatencyMs: this.lastLatencyMs,
      supportedModels: VERIFIED_GEMINI_MODELS
    };
  }

  modelCandidates(preferredOverride = null) {
    const list = [preferredOverride ?? this.preferredModel, ...GEMINI_MODEL_FALLBACKS];
    return [...new Set(list.filter(Boolean))];
  }

  /**
   * Sends a minimal JSON ping to verify API key + model connectivity.
   * @param {Object} [override]
   * @param {string} [override.apiKey]
   * @param {string} [override.model]
   */
  async testConnection(override = {}) {
    const apiKey = String(override.apiKey ?? this.apiKey ?? '').trim();
    const preferred = String(override.model ?? this.preferredModel ?? DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
    const usingActiveKey = override.apiKey === undefined;

    if (apiKey.length <= 8) {
      const err = 'Chưa cấu hình GEMINI_API_KEY';
      if (usingActiveKey) this.lastError = err;
      return { ok: false, model: preferred, latencyMs: 0, rawText: '', error: err };
    }

    const candidates = this.modelCandidates(preferred);
    const body = {
      contents: [{ role: 'user', parts: [{ text: 'Trả đúng JSON {"ok":true}' }] }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: 128,
        responseMimeType: 'application/json'
      }
    };

    let lastError = 'Gemini connection test failed';
    let lastLatencyMs = 0;

    for (let i = 0; i < candidates.length; i += 1) {
      const model = candidates[i];
      const perModelTimeout = i < candidates.length - 1 ? Math.min(this.timeoutMs, 3800) : this.timeoutMs;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), perModelTimeout);
      const t0 = Date.now();
      try {
        const url = `${GEMINI_ENDPOINT_PREFIX}${encodeURIComponent(model)}:generateContent`;
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey
          },
          body: JSON.stringify(body),
          signal: controller.signal
        });
        lastLatencyMs = Date.now() - t0;
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          lastError = json?.error?.message || `HTTP ${res.status} for ${model}`;
          continue;
        }
        const rawText = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        const parsed = parseGeminiJson(rawText);
        if (usingActiveKey) {
          this.resolvedModel = model;
          this.lastError = null;
          this.lastLatencyMs = lastLatencyMs;
        }
        return {
          ok: Boolean(parsed),
          model,
          latencyMs: lastLatencyMs,
          rawText: rawText.slice(0, 200),
          error: null
        };
      } catch (err) {
        lastLatencyMs = Date.now() - t0;
        lastError = err?.name === 'AbortError' ? `Gemini timeout (${model})` : err?.message || String(err);
      } finally {
        clearTimeout(timer);
      }
    }

    if (usingActiveKey) {
      this.lastError = lastError;
      this.lastLatencyMs = lastLatencyMs;
    }
    return {
      ok: false,
      model: preferred,
      latencyMs: lastLatencyMs,
      rawText: '',
      error: lastError
    };
  }

  /**
   * @param {any} analysis
   * @param {Object} [options]
   * @param {number} [options.waitMs]
   * @param {(analysis: any) => void} [options.onResolved]
   */
  async enhance(analysis, options = {}) {
    if (!analysis) return analysis;
    if (!this.enabled) {
      return { ...analysis, geminiAdvisor: disabledAdvisor('Chưa cấu hình GEMINI_API_KEY') };
    }

    const key = cacheKey(analysis);
    const cached = this.cache.get(key);
    if (cached) {
      return applyGeminiAdvice(analysis, cached);
    }

    let promise = this.inFlight.get(key);
    if (!promise) {
      promise = this.callGemini(analysis)
        .then((advice) => {
          this.cache.set(key, advice);
          if (this.cache.size > 80) {
            const first = this.cache.keys().next().value;
            this.cache.delete(first);
          }
          return advice;
        })
        .finally(() => {
          this.inFlight.delete(key);
        });
      this.inFlight.set(key, promise);
    }

    const waitMs = Number(options.waitMs ?? 0);
    if (waitMs <= 0) {
      promise
        .then((advice) => {
          if (typeof options.onResolved === 'function') {
            options.onResolved(applyGeminiAdvice(analysis, advice));
          }
        })
        .catch(() => {});
      return {
        ...analysis,
        geminiAdvisor: {
          enabled: true,
          status: 'pending',
          model: this.resolvedModel,
          suggestedSide: null,
          confidence: 0,
          vietnameseReason: 'Đang hỏi Gemini để đọc bảng cầu...',
          guarantee: false
        }
      };
    }

    const advice = await Promise.race([
      promise,
      new Promise((resolve) => {
        setTimeout(() => resolve(null), waitMs);
      })
    ]);

    if (!advice) {
      promise
        .then((late) => {
          if (typeof options.onResolved === 'function') {
            options.onResolved(applyGeminiAdvice(analysis, late));
          }
        })
        .catch(() => {});
      return {
        ...analysis,
        geminiAdvisor: {
          enabled: true,
          status: 'pending',
          model: this.resolvedModel,
          suggestedSide: null,
          confidence: 0,
          vietnameseReason: 'Gemini đang xử lý, giữ quyết định EV tạm thời.',
          guarantee: false
        }
      };
    }

    return applyGeminiAdvice(analysis, advice);
  }

  async callGemini(analysis) {
    const snapshot = buildGeminiSnapshot(analysis);
    const prompt = buildGeminiPrompt(snapshot);
    const body = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.15,
        maxOutputTokens: 768,
        responseMimeType: 'application/json'
      }
    };

    const candidates = this.modelCandidates();
    let lastError = 'Gemini request failed';

    for (let i = 0; i < candidates.length; i += 1) {
      const model = candidates[i];
      const perModelTimeout = i < candidates.length - 1 ? Math.min(this.timeoutMs, 3800) : this.timeoutMs;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), perModelTimeout);
      const t0 = Date.now();
      try {
        const url = `${GEMINI_ENDPOINT_PREFIX}${encodeURIComponent(model)}:generateContent`;
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': this.apiKey
          },
          body: JSON.stringify(body),
          signal: controller.signal
        });
        const latencyMs = Date.now() - t0;
        const json = await res.json().catch(() => ({}));
        if (res.status === 404 || res.status === 400) {
          lastError = json?.error?.message || `HTTP ${res.status} for ${model}`;
          this.lastError = lastError;
          continue;
        }
        if (!res.ok) {
          lastError = json?.error?.message || `HTTP ${res.status}`;
          this.lastError = lastError;
          continue;
        }
        const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
        const advice = normalizeGeminiAdvice(parseGeminiJson(text));
        this.resolvedModel = model;
        this.lastError = null;
        this.lastLatencyMs = latencyMs;
        return { ...advice, model, latencyMs };
      } catch (err) {
        this.lastLatencyMs = Date.now() - t0;
        lastError = err?.name === 'AbortError' ? `Gemini timeout (${model})` : err?.message || String(err);
        this.lastError = lastError;
      } finally {
        clearTimeout(timer);
      }
    }

    return {
      suggestedSide: analysis?.recommendation?.simpleDecision?.betSide === 'P' ? 'P' : 'B',
      confidence: 0.2,
      patternRead: '',
      vietnameseReason: `Không gọi được Gemini (${lastError}). Giữ cửa theo EV 8 bộ bài.`,
      followStreak: false,
      caution: 'Fallback EV — không đảm bảo trúng.',
      model: this.resolvedModel,
      error: lastError
    };
  }
}
