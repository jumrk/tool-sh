// Baccarat Intel Real-Time Telemetry & Quick-Decision Dashboard Client (ESM, zero dependencies)

const state = {
  activeSessionId: null,
  sessions: [],
  analysis: null,
  backtest: null,
  activeChart: 'balance',
  eventSource: null,
  replayRunning: false,
  watcherStatus: null,
  screenStream: null,
  captureTimer: null,
  captureInFlight: false,
  framesSent: 0,
};

const $ = (id) => document.getElementById(id);

const TABLE_CATALOG = {
  'universal-baccarat': {
    tableId: 'universal-baccarat',
    tableName: 'Baccarat (Tự động)',
    provider: 'Live Casino',
    isCommissionFree: false,
    windowTitle: 'Baccarat',
  },
  'baccarat-c07': {
    tableId: 'baccarat-c07',
    tableName: 'Baccarat C07',
    provider: 'Live Casino',
    isCommissionFree: false,
    windowTitle: 'Baccarat C07',
  },
  'baccarat-super6': {
    tableId: 'baccarat-super6',
    tableName: 'Baccarat Super 6 (Không hoa hồng)',
    provider: 'Live Casino',
    isCommissionFree: true,
    windowTitle: 'Super 6 Baccarat',
  },
};

const ROI_PRESETS = {
  default: null,
  desktop16x9: {
    beadPlate: { x: 0.02, y: 0.72, width: 0.34, height: 0.20 },
    bigRoad: { x: 0.37, y: 0.72, width: 0.61, height: 0.20 },
    balance: { x: 0.80, y: 0.92, width: 0.18, height: 0.07 },
  },
  mobilePortrait: {
    beadPlate: { x: 0.02, y: 0.68, width: 0.38, height: 0.20 },
    bigRoad: { x: 0.41, y: 0.68, width: 0.57, height: 0.20 },
    balance: { x: 0.72, y: 0.90, width: 0.26, height: 0.08 },
  },
};

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmtNum(val, decimals = 0) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return Number(val).toLocaleString('vi-VN', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function fmtMoney(val) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `${fmtNum(val, 0)}đ`;
}

function fmtPct(val, decimals = 2) {
  if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
  return `${Number(val).toFixed(decimals)}%`;
}

function fmtTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleTimeString('vi-VN', { hour12: false });
}

function logEvent(message, tone = 'info') {
  const container = $('eventLog');
  if (!container) return;
  const item = document.createElement('div');
  item.className = `log-item ${tone === 'alert' ? 'log-alert' : tone === 'hand' ? 'log-spin' : tone === 'stop' ? 'log-stop' : ''}`;
  item.textContent = `[${new Date().toLocaleTimeString('vi-VN', { hour12: false })}] ${message}`;
  container.prepend(item);
  while (container.children.length > 80) {
    container.removeChild(container.lastChild);
  }
}

async function apiJson(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

// --- 1. Quick 3-Card Decision Hero ---

function mapQuickActionClass(action) {
  if (!action) return 'q-hold';
  if (action.includes('NHÀ CÁI')) return 'q-reduce'; // Red-amber emphasis or Banker accent
  if (action.includes('NHÀ CON')) return 'q-increase';
  if (action.includes('DỪNG PHIÊN')) return 'q-stop';
  return 'q-hold';
}

function renderQuickDecisionHero(session, analysis) {
  const rec = analysis?.recommendation || {};
  const sd = analysis?.simpleDecision || rec.simpleDecision || {};
  const ev = analysis?.evComparison || {};

  const action = sd.betAction || rec.status || 'TẠM DỪNG / QUAN SÁT';
  const actionCard = $('quickActionCard');
  actionCard.className = `quick-card ${mapQuickActionClass(action)}`;
  $('quickBetAction').textContent = action;
  $('quickPlainReason').textContent =
    sd.plainReason || rec.reason || 'Chờ dữ liệu bàn Baccarat để tính EV và mức cược an toàn.';

  const suggested = sd.recommendedBetAmount ?? rec.suggestedBet ?? session?.baseBet;
  $('quickBetAmount').textContent = suggested !== undefined && suggested !== null ? fmtMoney(suggested) : '—';

  const range = sd.safeBetRange;
  $('quickSafeRange').textContent = range
    ? `${fmtMoney(range.min)} – ${fmtMoney(range.max)}`
    : '—';

  const bestSide = ev.bestEvSide === 'P' ? 'PLAYER LỢI THẾ HƠN' : 'BANKER TỐI ƯU • TRÁNH HÒA';
  $('quickEvVerdict').textContent = bestSide;
  $('quickEvVerdict').className = `q-badge ${ev.bestEvSide === 'P' ? 'q-badge-ok' : 'q-badge-warn'}`;
  $('quickEvSummary').textContent =
    sd.evSummary ||
    (ev.bankerEvPct !== undefined
      ? `B ${ev.bankerEvPct}% | P ${ev.playerEvPct}% | T ${ev.tieEvPct}%`
      : 'B -1.06% | P -1.24% | T -14.36%');

  $('heroSessionTag').textContent = session
    ? `${session.tableName || session.tableId} • ${fmtNum(session.totalHands ?? 0)} ván`
    : 'Chưa có bàn';
  $('heroBankrollTag').textContent = session
    ? `Số dư: ${fmtMoney(session.currentBankroll)}`
    : 'Số dư: —';
}

// --- 2. Roadmap Visualization (Bead Plate, Big Road & 3 Derived Roads) ---

function renderRoadmap(analysis) {
  const roadmap = analysis?.roadmap;
  const beadEl = $('dashBeadPlate');
  const bigEl = $('dashBigRoad');
  if (!roadmap) {
    beadEl.innerHTML = '';
    bigEl.innerHTML = '';
    $('derivedBigEye').innerHTML = '';
    $('derivedSmall').innerHTML = '';
    $('derivedCockroach').innerHTML = '';
    return;
  }

  // Bead Plate (6 rows x cols)
  const beadCells = roadmap.beadPlate?.cells || [];
  const beadCols = Math.max(8, roadmap.beadPlate?.cols || 0);
  const beadMap = new Map(beadCells.map((c) => [`${c.col},${c.row}`, c]));
  const beadHtml = [];
  for (let c = 0; c < beadCols; c++) {
    for (let r = 0; r < 6; r++) {
      const cell = beadMap.get(`${c},${r}`);
      if (!cell) {
        beadHtml.push('<div class="r-cell"></div>');
      } else {
        beadHtml.push(`<div class="r-cell"><div class="r-bead r-${escapeHtml(cell.outcome)}">${escapeHtml(cell.outcome)}</div></div>`);
      }
    }
  }
  beadEl.innerHTML = beadHtml.join('');
  $('beadSummaryCount').textContent = `${fmtNum(roadmap.totalHands ?? 0)} ván`;

  // Big Road (6 rows x cols)
  const bigCells = roadmap.bigRoad?.gridCells || [];
  const bigCols = Math.max(14, roadmap.bigRoad?.cols || 0);
  const bigMap = new Map(bigCells.map((c) => [`${c.col},${c.row}`, c]));
  const bigHtml = [];
  for (let c = 0; c < bigCols; c++) {
    for (let r = 0; r < 6; r++) {
      const cell = bigMap.get(`${c},${r}`);
      if (!cell) {
        bigHtml.push('<div class="r-cell"></div>');
      } else {
        bigHtml.push(
          `<div class="r-cell"><div class="r-big-ring r-big-${escapeHtml(cell.side)}"></div>${cell.tieCount > 0 ? '<span class="r-tie-slash"></span>' : ''}</div>`,
        );
      }
    }
  }
  bigEl.innerHTML = bigHtml.join('');

  // Derived Roads
  const renderDots = (elId, seq = []) => {
    const el = $(elId);
    if (!seq.length) {
      el.innerHTML = '<span class="muted-text">—</span>';
      return;
    }
    el.innerHTML = seq
      .slice(-28)
      .map((c) => `<span class="d-dot ${c === 'R' ? 'd-red' : 'd-blue'}" title="${c === 'R' ? 'Đỏ' : 'Xanh'}"></span>`)
      .join('');
  };
  renderDots('derivedBigEye', roadmap.derivedRoads?.bigEyeBoy?.sequence);
  renderDots('derivedSmall', roadmap.derivedRoads?.smallRoad?.sequence);
  renderDots('derivedCockroach', roadmap.derivedRoads?.cockroachPig?.sequence);

  const pat = roadmap.patterns || {};
  $('roadmapPatternBadge').textContent = pat.patternLabel || 'Đang theo dõi cầu';
  const cur = pat.currentStreak;
  $('bigRoadStreakInfo').textContent = cur?.side
    ? `Bệt hiện tại: ${cur.side === 'B' ? 'Nhà Cái' : 'Nhà Con'} x${cur.length}`
    : 'Bệt hiện tại: —';
  $('roadmapMetricsText').textContent =
    `Tỉ lệ nhảy (Chop): ${fmtPct((pat.chopRate ?? 0) * 100, 1)} • Cầu 2-2: ${fmtPct((pat.twoByTwoRate ?? 0) * 100, 1)} • Bệt tối đa B/P: ${pat.maxBankerStreak ?? 0}/${pat.maxPlayerStreak ?? 0}`;
}

// --- 3. Next-Hand Forecast & Hand History ---

function renderNextHandForecast(analysis) {
  const f = analysis?.nextHandForecast;
  const ev = analysis?.evComparison;
  if (!f) return;

  $('forecastBankerProb').textContent = fmtPct(f.bankerProbPct, 2);
  $('forecastPlayerProb').textContent = fmtPct(f.playerProbPct, 2);
  $('forecastTieProb').textContent = fmtPct(f.tieProbPct, 2);

  if (ev) {
    $('forecastBankerEv').textContent = `EV: ${ev.bankerEvPct}%`;
    $('forecastPlayerEv').textContent = `EV: ${ev.playerEvPct}%`;
    $('forecastTieEv').textContent = `EV: ${ev.tieEvPct}%`;
  }

  const brier = f.calibrationBrierScore !== null && f.calibrationBrierScore !== undefined
    ? Number(f.calibrationBrierScore).toFixed(4)
    : '—';
  const mae = f.calibrationError !== null && f.calibrationError !== undefined
    ? `${(Number(f.calibrationError) * 100).toFixed(1)}%`
    : '—';
  $('forecastCalibrationTag').textContent = `Brier: ${brier} • MAE: ${mae}`;

  const eorBadge = $('forecastEorBadge');
  if (f.cardCountingActive) {
    eorBadge.textContent = 'Đếm bài EOR: Đang bật (đã thấy lá bài)';
    eorBadge.className = 'tag tag-ok';
  } else {
    eorBadge.textContent = 'Đếm bài EOR: Chưa thấy lá bài';
    eorBadge.className = 'tag tag-muted';
  }
  $('forecastMostLikely').textContent = `Xu hướng toán học: ${f.mostLikelySide === 'P' ? 'Nhà Con (P)' : 'Nhà Cái (B)'}`;

  if (f.uncertaintyNote) {
    $('forecastUncertaintyNote').textContent = f.uncertaintyNote;
  }

  renderGeminiAdvisor(analysis);
}

function renderGeminiAdvisor(analysis) {
  const g = analysis?.geminiAdvisor;
  const statusTag = $('geminiStatusTag');
  const sideTag = $('geminiSideTag');
  const patternEl = $('geminiPatternRead');
  const reasonEl = $('geminiReasonText');
  if (!statusTag) return;

  if (!g) {
    statusTag.textContent = 'Gemini: chưa có dữ liệu';
    statusTag.className = 'tag tag-muted';
    sideTag.textContent = 'Cửa Gemini: —';
    return;
  }

  if (g.status === 'disabled') {
    statusTag.textContent = 'Gemini: tắt (chưa có API key)';
    statusTag.className = 'tag tag-muted';
  } else if (g.status === 'pending') {
    statusTag.textContent = `Gemini: đang hỏi (${g.model || 'model'})`;
    statusTag.className = 'tag tag-warn';
  } else if (g.status === 'error') {
    statusTag.textContent = 'Gemini: lỗi kết nối';
    statusTag.className = 'tag tag-warn';
  } else {
    statusTag.textContent = `Gemini: ${g.model || 'sẵn sàng'} • ${(Number(g.confidence || 0) * 100).toFixed(0)}%`;
    statusTag.className = 'tag tag-ok';
  }

  const sideLabel = g.suggestedSide === 'P' ? 'Nhà Con (P)' : g.suggestedSide === 'B' ? 'Nhà Cái (B)' : '—';
  sideTag.textContent = `Cửa Gemini: ${sideLabel}`;
  patternEl.textContent = g.patternRead ? `Đọc cầu: ${g.patternRead}` : 'Đọc cầu: chờ thêm ván trên Bead Plate / Big Road.';
  reasonEl.textContent =
    g.vietnameseReason ||
    'Gemini hỗ trợ đọc bảng cầu; quyết định chính vẫn theo EV 8 bộ bài. Không đảm bảo trúng ván tiếp theo.';
}

function syncGeminiConfig(geminiInfo) {
  if (!geminiInfo) return;
  const select = $('geminiModelSelect');
  const keyInput = $('geminiApiKeyInput');
  if (select && geminiInfo.model) {
    const hasOption = Array.from(select.options).some((opt) => opt.value === geminiInfo.model);
    if (!hasOption) {
      const opt = document.createElement('option');
      opt.value = geminiInfo.model;
      opt.textContent = geminiInfo.model;
      select.appendChild(opt);
    }
    select.value = geminiInfo.model;
  }
  if (keyInput) {
    keyInput.placeholder = geminiInfo.keyPreview
      ? `Đã cấu hình (${geminiInfo.keyPreview}) — dán key mới để đổi`
      : geminiInfo.enabled
        ? 'Đã cấu hình — dán key mới để đổi'
        : 'Chưa có key — dán API key runtime...';
  }
}

async function loadGeminiStatus() {
  try {
    const res = await apiJson('/api/gemini/status');
    syncGeminiConfig(res);
  } catch {
    // Fallback to health if needed during partial boot
  }
}

async function saveGeminiSettings() {
  const select = $('geminiModelSelect');
  const keyInput = $('geminiApiKeyInput');
  const resultEl = $('geminiTestResult');
  const btn = $('btnSaveGemini');
  const model = select?.value || undefined;
  const apiKey = keyInput?.value.trim() || undefined;
  if (btn) btn.disabled = true;
  if (resultEl) resultEl.textContent = 'Đang cập nhật cấu hình Gemini...';
  try {
    const payload = {};
    if (model) payload.model = model;
    if (apiKey) payload.apiKey = apiKey;
    const res = await apiJson('/api/settings/gemini', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (keyInput) keyInput.value = '';
    syncGeminiConfig(res.gemini);
    if (resultEl) {
      const keyState = res.gemini?.keyPreview ? `Key ${res.gemini.keyPreview}` : res.gemini?.enabled ? 'Key sẵn sàng' : 'Chưa có key';
      resultEl.textContent = `Đã lưu: model ${res.gemini?.model || model} · ${keyState}`;
    }
    logEvent(`Đã cập nhật Gemini (${res.gemini?.model || model})`, 'info');
  } catch (err) {
    if (resultEl) resultEl.textContent = `Lỗi lưu Gemini: ${err.message}`;
    logEvent(`Lỗi lưu Gemini: ${err.message}`, 'alert');
  } finally {
    if (btn) btn.disabled = false;
  }
}

async function runGeminiTest() {
  const select = $('geminiModelSelect');
  const keyInput = $('geminiApiKeyInput');
  const resultEl = $('geminiTestResult');
  const btn = $('btnTestGemini');
  const model = select?.value || undefined;
  const apiKey = keyInput?.value.trim() || undefined;
  if (btn) btn.disabled = true;
  if (resultEl) resultEl.textContent = `Đang kiểm tra kết nối ${model || 'Gemini'}...`;
  try {
    const payload = {};
    if (model) payload.model = model;
    if (apiKey) payload.apiKey = apiKey;
    const res = await apiJson('/api/gemini/test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.gemini) syncGeminiConfig(res.gemini);
    if (res.ok) {
      const ms = Number.isFinite(res.latencyMs) ? `${Math.round(res.latencyMs)} ms` : 'ok';
      const usedModel = res.model || res.gemini?.model || model || 'gemini';
      const note = res.suggestedSide ? ` · Gợi ý thử: ${res.suggestedSide}` : '';
      if (resultEl) resultEl.textContent = `Kết nối thành công (${usedModel}, ${ms})${note}`;
    } else {
      if (resultEl) resultEl.textContent = `Gemini chưa sẵn sàng: ${res.error || res.status || 'Lỗi kết nối'}`;
    }
  } catch (err) {
    if (resultEl) resultEl.textContent = `Lỗi thử Gemini: ${err.message}`;
  } finally {
    if (btn) btn.disabled = false;
  }
}

function renderHandHistory(analysis) {
  const tbody = $('handHistoryBody');
  const rows = analysis?.handHistory || [];
  $('handHistoryCount').textContent = `${fmtNum(rows.length)} ván gần nhất`;

  if (!Array.isArray(rows) || rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-cell">Chưa có ván Baccarat nào được ghi nhận.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .slice(0, 30)
    .map((h) => {
      const sideLabel = h.outcome === 'B' ? 'Nhà Cái (B)' : h.outcome === 'P' ? 'Nhà Con (P)' : 'Hòa (T)';
      const betLabel = h.betSide ? `${h.betSide}` : 'Quan sát';
      const net = Number(h.netAmount ?? 0);
      const netClass = net > 0 ? 'net-pos' : net < 0 ? 'net-neg' : '';
      const scoreText = h.playerScore !== null && h.playerScore !== undefined && h.bankerScore !== null && h.bankerScore !== undefined
        ? `P ${h.playerScore} - B ${h.bankerScore}`
        : (h.outcomeLabel || '—');
      return `
        <tr>
          <td class="num">#${fmtNum(h.handIndex)}</td>
          <td><span class="bpt-pill bpt-${escapeHtml(h.outcome)}">${escapeHtml(sideLabel)}</span></td>
          <td>${escapeHtml(betLabel)}</td>
          <td class="num">${h.betAmount > 0 ? fmtMoney(h.betAmount) : '—'}</td>
          <td class="num">${h.winAmount > 0 ? fmtMoney(h.winAmount) : '—'}</td>
          <td class="num ${netClass}">${h.betAmount > 0 ? `${net >= 0 ? '+' : ''}${fmtMoney(net)}` : '—'}</td>
          <td>${escapeHtml(scoreText)}</td>
        </tr>
      `;
    })
    .join('');
}

// --- 4. Deep Telemetry ---

function mapStatusClass(status) {
  if (!status) return 'status-hold';
  if (status.includes('DỪNG PHIÊN')) return 'status-stop';
  if (status.includes('NHÀ CON')) return 'status-increase';
  if (status.includes('NHÀ CÁI')) return 'status-reduce';
  return 'status-hold';
}

function renderSessionInfo(session, analysis) {
  const counts = analysis?.roadmap?.counts || {};
  const risk = analysis?.risk || {};
  const totalHands = session?.totalHands ?? analysis?.roadmap?.totalHands ?? 0;
  const totalBet = session?.totalBet ?? 0;
  const totalWin = session?.totalWin ?? 0;
  const initialBal = session?.initialBankroll ?? 0;
  const currentBal = session?.currentBankroll ?? initialBal;
  const netPnl = totalWin - totalBet;

  $('kpiTableName').textContent = session?.tableName || '—';
  $('kpiTableSub').textContent = session ? `ID: ${session.tableId} • ${session.isCommissionFree ? 'Super-6' : '5% Hoa hồng'}` : 'ID: —';
  $('kpiStartedAt').textContent = session?.startedAt ? fmtTime(session.startedAt) : '—';
  $('kpiShoeId').textContent = session ? `Hộp bài: ${session.shoeId}` : 'Hộp bài: —';
  $('kpiTotalHands').textContent = fmtNum(totalHands);
  $('kpiBptSplit').textContent = `B: ${counts.banker ?? 0} • P: ${counts.player ?? 0} • T: ${counts.tie ?? 0}`;
  $('kpiTotalBet').textContent = fmtNum(totalBet);
  $('kpiAvgBet').textContent = `Cược TB: ${totalHands > 0 ? fmtNum(totalBet / totalHands, 1) : 0}`;
  $('kpiTotalWin').textContent = fmtNum(totalWin);
  $('kpiNetPnl').textContent = `Lãi/Lỗ ròng: ${netPnl >= 0 ? '+' : ''}${fmtNum(netPnl)}`;
  $('kpiBalances').textContent = `${fmtNum(initialBal)} / ${fmtNum(currentBal)}`;
  $('kpiDrawdown').textContent = `Sụt giảm tối đa: ${risk.maxDrawdownPct !== undefined ? fmtPct(risk.maxDrawdownPct * 100, 1) : '0.0%'}`;

  if (session?.lastSource) {
    $('metaPlatform').textContent = `Nguồn: ${session.lastSource}`;
  }
}

function renderDecision(analysis) {
  const rec = analysis?.recommendation || {};
  const ind = analysis?.roadmap?.independenceTests || {};
  const hero = $('decisionHero');

  const status = rec.status || 'TẠM DỪNG / QUAN SÁT';
  hero.className = `decision-hero ${mapStatusClass(status)}`;
  $('decisionStatus').textContent = status;
  $('decisionCurrentBet').textContent = fmtNum(rec.currentBet ?? 0);
  $('decisionSuggestedBet').textContent = fmtNum(rec.suggestedBet ?? rec.currentBet ?? 0);
  $('decisionReason').textContent = rec.reason || 'Chưa đủ dữ liệu ván Baccarat.';
  $('decisionBasis').textContent = rec.statisticalBasisSummary || 'Chờ tích lũy dữ liệu.';
  $('decisionTimestamp').textContent = rec.timestamp ? fmtTime(rec.timestamp) : '—';

  const confPct = Math.round((rec.confidence ?? 0) * 100);
  $('decisionConfidence').textContent = `${confPct}%`;
  $('decisionConfidenceBar').style.width = `${Math.max(0, Math.min(100, confPct))}%`;
  $('decisionAdequacy').textContent = rec.dataAdequacy || 'INSUFFICIENT';
  $('decisionExpectedRisk').textContent = rec.expectedRiskSummary || 'Chưa xác định';

  const factors = Array.isArray(rec.indeterminableFactors) && rec.indeterminableFactors.length > 0
    ? rec.indeterminableFactors
    : ['Thứ tự các lá bài chưa lật trong hộp bài 8 bộ là ẩn.'];
  $('indeterminableList').innerHTML = factors.map((f) => `<li>${escapeHtml(f)}</li>`).join('');

  const runs = ind.runsTest;
  const chi = ind.chiSquareGoodnessOfFit;
  const badge = $('patternTestBadge');
  if (runs && runs.adequateSample) {
    const anomaly = runs.pValue < 0.05 || (chi && chi.pValue < 0.05);
    badge.textContent = anomaly ? 'Biến động mẫu ngắn' : 'Phù hợp ngẫu nhiên 8 bộ';
    badge.className = `tag ${anomaly ? 'tag-warn' : 'tag-ok'}`;
    $('patternTestVerdict').textContent = ind.patternConclusion || '';
    $('patternTestStats').textContent = `Runs p=${Number(runs.pValue).toFixed(3)}${chi ? ` | Chi-Square p=${Number(chi.pValue).toFixed(3)}` : ''}`;
  } else {
    badge.textContent = 'Chưa đủ mẫu kiểm định';
    badge.className = 'tag tag-muted';
    $('patternTestVerdict').textContent = ind.patternConclusion || 'Cần tối thiểu 20 ván để kiểm định Runs/Chi-Square.';
    $('patternTestStats').textContent = '';
  }
}

// --- 5. Charts (Pure SVG) ---

function renderBalanceChart(analysis) {
  const svg = $('svgBalance');
  const series = analysis?.charts?.balanceSeries || [];
  if (!series.length) {
    svg.innerHTML = `<text x="360" y="125" text-anchor="middle" fill="#64748b" font-size="13">Chưa có dữ liệu chuỗi ván</text>`;
    return;
  }

  const W = 720;
  const H = 240;
  const pad = { l: 56, r: 24, t: 18, b: 28 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;

  const balances = series.map((p) => p.balance);
  const minBal = Math.min(...balances) * 0.98;
  const maxBal = Math.max(...balances) * 1.02 || 1;
  const xAt = (i) => pad.l + (series.length === 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
  const yBal = (v) => pad.t + innerH - ((v - minBal) / Math.max(1, maxBal - minBal)) * innerH;
  const path = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yBal(p.balance).toFixed(1)}`).join(' ');

  svg.innerHTML = `
    <line x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${H - pad.b}" stroke="#334155" />
    <line x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" stroke="#334155" />
    <text x="6" y="${pad.t + 8}" fill="#22d3ee" font-size="10">${fmtNum(maxBal)}</text>
    <text x="6" y="${H - pad.b}" fill="#22d3ee" font-size="10">${fmtNum(minBal)}</text>
    <path d="${path}" fill="none" stroke="#22d3ee" stroke-width="2.2" />
    <text x="${W / 2}" y="${H - 7}" text-anchor="middle" fill="#64748b" font-size="10">Ván 1 → ${series.length}</text>
  `;
}

function renderBptChart(analysis) {
  const svg = $('svgBptDist');
  const counts = analysis?.roadmap?.counts;
  const total = analysis?.roadmap?.totalHands ?? 0;
  if (!total) {
    svg.innerHTML = `<text x="360" y="125" text-anchor="middle" fill="#64748b" font-size="13">Chưa có ván Baccarat nào</text>`;
    return;
  }

  const bars = [
    { label: 'Banker (B)', obs: ((counts?.banker ?? 0) / total) * 100, theo: 45.86, color: '#ef4444' },
    { label: 'Player (P)', obs: ((counts?.player ?? 0) / total) * 100, theo: 44.62, color: '#3b82f6' },
    { label: 'Tie (T)', obs: ((counts?.tie ?? 0) / total) * 100, theo: 9.52, color: '#22c55e' },
  ];

  const W = 720;
  const H = 240;
  const pad = { l: 44, r: 24, t: 22, b: 34 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;
  const maxPct = 70;
  const groupW = innerW / 3;

  const content = bars
    .map((b, i) => {
      const gx = pad.l + i * groupW + groupW * 0.2;
      const bw = groupW * 0.26;
      const obsH = (Math.min(maxPct, b.obs) / maxPct) * innerH;
      const theoH = (b.theo / maxPct) * innerH;
      return `
        <rect x="${gx.toFixed(1)}" y="${(pad.t + innerH - obsH).toFixed(1)}" width="${bw.toFixed(1)}" height="${obsH.toFixed(1)}" rx="4" fill="${b.color}" fill-opacity="0.85" />
        <rect x="${(gx + bw + 6).toFixed(1)}" y="${(pad.t + innerH - theoH).toFixed(1)}" width="${bw.toFixed(1)}" height="${theoH.toFixed(1)}" rx="4" fill="#94a3b8" fill-opacity="0.45" />
        <text x="${(gx + bw / 2).toFixed(1)}" y="${(pad.t + innerH - obsH - 5).toFixed(1)}" text-anchor="middle" fill="#f1f5f9" font-size="11">${b.obs.toFixed(1)}%</text>
        <text x="${(gx + bw + 3).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#94a3b8" font-size="11">${b.label}</text>
      `;
    })
    .join('');

  svg.innerHTML = `
    <line x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" stroke="#334155" />
    ${content}
  `;
}

function renderCalibrationChart(analysis) {
  const svg = $('svgCalibration');
  const strip = $('backtestSummaryStrip');
  const cal = analysis?.calibration || {};
  const bt = state.backtest?.report || state.backtest;

  const history = Array.isArray(cal.recentEvaluations) ? cal.recentEvaluations : [];
  if (!history.length) {
    svg.innerHTML = `<text x="360" y="125" text-anchor="middle" fill="#64748b" font-size="13">Chưa có lịch sử đối chiếu dự đoán trước ván</text>`;
  } else {
    const W = 720;
    const H = 240;
    const pad = { l: 46, r: 24, t: 20, b: 30 };
    const innerW = W - pad.l - pad.r;
    const innerH = H - pad.t - pad.b;
    const slice = history.slice(-30);
    const barW = innerW / Math.max(1, slice.length);

    const bars = slice
      .map((item, i) => {
        const pred = Math.max(0, Math.min(1, item.predictedBankerProb ?? 0.4586));
        const actualB = item.actualOutcome === 'B' ? 1 : 0;
        const x = pad.l + i * barW;
        const ph = pred * innerH;
        return `
          <rect x="${(x + 2).toFixed(1)}" y="${(pad.t + innerH - ph).toFixed(1)}" width="${Math.max(4, barW - 4).toFixed(1)}" height="${ph.toFixed(1)}" fill="#6366f1" fill-opacity="0.7" />
          <circle cx="${(x + barW / 2).toFixed(1)}" cy="${(pad.t + innerH - actualB * innerH * 0.9).toFixed(1)}" r="3.5" fill="${actualB ? '#ef4444' : '#3b82f6'}" />
        `;
      })
      .join('');

    svg.innerHTML = `
      <line x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" stroke="#334155" />
      <text x="${pad.l}" y="14" fill="#94a3b8" font-size="10.5">Cột tím: P(Banker) dự đoán trước ván • Chấm đỏ=B / xanh=P-T</text>
      ${bars}
    `;
  }

  const brier = cal.brierScore !== null && cal.brierScore !== undefined ? Number(cal.brierScore).toFixed(4) : '—';
  const mae = cal.calibrationError !== null && cal.calibrationError !== undefined ? Number(cal.calibrationError).toFixed(4) : '—';
  const agg = bt?.aggregate;
  const btAvailable = Boolean(bt && (agg || bt.perShoe || bt.strategies));

  strip.innerHTML = `
    <div class="bt-pill"><span>Brier Score (Bàn)</span><strong>${brier}</strong></div>
    <div class="bt-pill"><span>Sai số hiệu chuẩn (MAE)</span><strong>${mae}</strong></div>
    <div class="bt-pill"><span>Số ván đối chiếu</span><strong>${fmtNum(cal.evaluatedCount ?? history.length)}</strong></div>
    <div class="bt-pill"><span>Backtest 8 bộ bài</span><strong>${
      agg?.totalEvaluationHands
        ? `${fmtNum(agg.totalEvaluationHands)} ván • MAE ${(agg.calibrationMae * 100).toFixed(2)}%`
        : btAvailable
          ? 'Đã sẵn sàng'
          : 'Chưa chạy'
    }</strong></div>
    ${
      agg?.brierMultiClass !== undefined
        ? `<div class="bt-pill"><span>Multi-Class Brier (Backtest)</span><strong>${Number(agg.brierMultiClass).toFixed(4)}</strong></div>`
        : ''
    }
  `;
}

function renderActiveChart() {
  if (state.activeChart === 'balance') {
    renderBalanceChart(state.analysis);
  } else if (state.activeChart === 'bpt') {
    renderBptChart(state.analysis);
  } else {
    renderCalibrationChart(state.analysis);
  }
}

function renderAll(payload) {
  if (!payload) return;
  state.analysis = payload;
  const session = payload.session || state.sessions.find((s) => s.sessionId === state.activeSessionId);
  renderQuickDecisionHero(session, payload);
  renderRoadmap(payload);
  renderNextHandForecast(payload);
  renderHandHistory(payload);
  renderSessionInfo(session, payload);
  renderDecision(payload);
  renderActiveChart();
}

function renderTablesFooter(tables) {
  const container = $('tablesCards');
  if (!Array.isArray(tables) || tables.length === 0) {
    container.innerHTML = '<span class="muted-text">Chưa có dữ liệu bàn Baccarat nào được ghi nhận.</span>';
    return;
  }
  container.innerHTML = tables
    .map((t) => `
      <div class="game-card">
        <strong>${escapeHtml(t.tableName || t.tableId)}</strong>
        <span class="muted-text">ID: ${escapeHtml(t.tableId)} • Phiên: ${fmtNum(t.sessionCount ?? 0)}</span>
        <span class="mono">Số ván: ${fmtNum(t.totalHands ?? 0)} | B ${t.bankerPct ?? 0}% • P ${t.playerPct ?? 0}% • T ${t.tiePct ?? 0}%</span>
      </div>
    `)
    .join('');
}

// --- Data Loading & SSE ---

async function refreshSessionsDropdown(selectId = null) {
  const data = await apiJson('/api/sessions');
  state.sessions = data.sessions || [];
  const select = $('sessionSelect');
  if (!state.sessions.length) {
    select.innerHTML = '<option value="">-- Chưa có phiên --</option>';
    return;
  }
  select.innerHTML = state.sessions
    .map((s) => `<option value="${escapeHtml(s.sessionId)}">${escapeHtml(s.tableName || s.tableId)} (${s.totalHands} ván)</option>`)
    .join('');
  if (selectId) {
    state.activeSessionId = selectId;
  } else if (!state.activeSessionId && state.sessions.length > 0) {
    state.activeSessionId = state.sessions[0].sessionId;
  }
  if (state.activeSessionId) {
    select.value = state.activeSessionId;
  }
}

async function loadSessionAnalysis(sessionId) {
  if (!sessionId) return;
  state.activeSessionId = sessionId;
  const data = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/analysis`);
  renderAll(data);
}

async function loadTables() {
  try {
    const data = await apiJson('/api/tables');
    renderTablesFooter(data.tables || []);
  } catch (err) {
    logEvent(`Lỗi tải danh sách bàn: ${err.message}`, 'alert');
  }
}

async function loadBacktest() {
  try {
    const data = await apiJson('/api/backtest/latest');
    state.backtest = data;
    if (state.activeChart === 'calibration') renderActiveChart();
  } catch {
    // Ignore if unavailable
  }
}

async function loadNetworkInfo() {
  try {
    const data = await apiJson('/api/network');
    const el = $('lanUrlText');
    if (!el) return;
    const urls = Array.isArray(data.lanUrls) ? data.lanUrls : [];
    el.textContent = urls.length > 0
      ? urls.join('  •  ')
      : `http://127.0.0.1:${data.port || 3456} (chưa thấy IP Wi-Fi/Hotspot LAN)`;
  } catch {
    // Ignore if unavailable
  }
}

function connectSse() {
  if (state.eventSource) {
    state.eventSource.close();
  }
  const badge = $('sseStatusBadge');
  const text = $('sseStatusText');
  badge.className = 'pill pill-status status-connecting';
  text.textContent = 'Đang kết nối SSE...';

  const es = new EventSource('/api/stream');
  state.eventSource = es;

  es.addEventListener('connected', (ev) => {
    badge.className = 'pill pill-status status-connected';
    text.textContent = 'SSE Trực tuyến';
    const info = JSON.parse(ev.data || '{}');
    $('activeClientsTag').textContent = `SSE Clients: ${info.sseClients ?? 1}`;
  });

  es.addEventListener('session_started', async (ev) => {
    const data = JSON.parse(ev.data || '{}');
    logEvent(`Phiên mới: ${data.session?.tableName || data.sessionId}`, 'info');
    await refreshSessionsDropdown(data.sessionId);
    if (data.analysis) renderAll(data.analysis);
    loadTables();
  });

  es.addEventListener('hand_update', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.sessionId === state.activeSessionId || !state.activeSessionId) {
      state.activeSessionId = data.sessionId;
      if (data.analysis) renderAll(data.analysis);
      const obs = data.observation;
      if (obs) {
        logEvent(
          `Ván #${obs.handIndex} [${obs.source || 'api'}]: Kết quả ${obs.outcome} • Đặt ${obs.betSide || '—'} ${fmtNum(obs.betAmount)} → Thắng ${fmtNum(obs.winAmount)}`,
          'hand',
        );
      }
    }
    refreshSessionsDropdown(state.activeSessionId).catch(() => {});
  });

  es.addEventListener('roadmap_update', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.sessionId === state.activeSessionId && state.analysis) {
      renderRoadmap({ ...state.analysis, roadmap: data.roadmap });
      if (data.nextHandForecast) {
        renderNextHandForecast({ ...state.analysis, nextHandForecast: data.nextHandForecast });
      }
    }
  });

  es.addEventListener('gemini_update', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (!state.analysis || data.sessionId !== state.activeSessionId) return;
    state.analysis = {
      ...state.analysis,
      geminiAdvisor: data.geminiAdvisor,
      simpleDecision: data.simpleDecision || state.analysis.simpleDecision,
      recommendation: data.recommendation || state.analysis.recommendation,
    };
    renderGeminiAdvisor(state.analysis);
    renderQuickDecisionHero(state.analysis.session, state.analysis);
  });

  es.addEventListener('recommendation', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.sessionId === state.activeSessionId && data.simpleDecision && state.analysis) {
      renderQuickDecisionHero(state.analysis.session, {
        ...state.analysis,
        recommendation: data.recommendation || state.analysis.recommendation,
        simpleDecision: data.simpleDecision,
      });
    }
    if (data.recommendation?.status === 'DỪNG PHIÊN') {
      logEvent(`QUYẾT ĐỊNH DỪNG PHIÊN: ${data.recommendation.reason}`, 'stop');
    }
  });

  es.addEventListener('vision_state', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    $('metaVisionState').textContent = `Vision: ${data.state || 'IDLE'}`;
    if (data.platform) {
      $('metaPlatform').textContent = `Nguồn: ${data.platform}`;
    }
    if (data.state) {
      $('ocrReadHandState').textContent = data.state;
    }
  });

  es.addEventListener('watcher_status', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    renderWatcherStatus(data);
    if (data.sessionId && data.sessionId !== state.activeSessionId) {
      state.activeSessionId = data.sessionId;
      refreshSessionsDropdown(data.sessionId).catch(() => {});
      loadSessionAnalysis(data.sessionId).catch(() => {});
    }
  });

  es.onerror = () => {
    badge.className = 'pill pill-status status-disconnected';
    text.textContent = 'Mất kết nối SSE (đang thử lại)';
  };
}

// --- Live Browser Screen Capture (getDisplayMedia) ---

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

async function captureAndSendLiveFrame() {
  if (!state.screenStream || state.captureInFlight) return;
  const video = $('liveScreenVideo');
  if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) return;

  state.captureInFlight = true;
  try {
    const maxW = 960;
    const scale = video.videoWidth > maxW ? maxW / video.videoWidth : 1;
    const width = Math.max(160, Math.round(video.videoWidth * scale));
    const height = Math.max(90, Math.round(video.videoHeight * scale));

    if (!captureAndSendLiveFrame.canvas) {
      captureAndSendLiveFrame.canvas = document.createElement('canvas');
    }
    const canvas = captureAndSendLiveFrame.canvas;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, width, height);

    const pngBlob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!pngBlob) return;
    const frameBase64 = await blobToBase64(pngBlob);

    const tableHint = $('liveGameHint').value;
    const roiPresetKey = $('liveRoiPreset').value;
    const catalog = TABLE_CATALOG[tableHint];
    const roiOverrides = ROI_PRESETS[roiPresetKey] || undefined;

    const payload = {
      sessionId: state.activeSessionId || undefined,
      platform: 'windows',
      format: 'png',
      width,
      height,
      frameBase64,
      windowTitle: catalog?.windowTitle || (tableHint !== 'auto' ? tableHint : 'Live Baccarat Table'),
      tableHint: tableHint !== 'auto' ? tableHint : undefined,
      roiOverrides,
      timestamp: new Date().toISOString(),
    };

    const res = await apiJson('/api/vision/frame', {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    state.framesSent += 1;
    if (res.sessionId && res.sessionId !== state.activeSessionId) {
      state.activeSessionId = res.sessionId;
      refreshSessionsDropdown(res.sessionId).catch(() => {});
    }
    if (res.analysis) {
      renderAll(res.analysis);
    }

    const tblLabel = res.table?.tableName || res.table?.tableId || 'Chưa rõ bàn';
    $('liveCaptureInfo').textContent = `Đã đọc #${state.framesSent} khung (${width}x${height}) • Bàn: ${tblLabel} • Trạng thái: ${res.state}`;
  } catch (err) {
    $('liveCaptureInfo').textContent = `Cảnh báo đọc khung hình: ${err.message}`;
  } finally {
    state.captureInFlight = false;
  }
}

async function startScreenCapture() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    logEvent('Trình duyệt không hỗ trợ getDisplayMedia(). Hãy dùng tự động quét cửa sổ Windows.', 'alert');
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 5, max: 10 } },
      audio: false,
    });

    state.screenStream = stream;
    state.framesSent = 0;

    const video = $('liveScreenVideo');
    video.srcObject = stream;
    video.classList.add('active');
    $('liveVideoPlaceholder').style.display = 'none';

    $('btnStartScreenShare').disabled = true;
    $('btnStopScreenShare').disabled = false;
    const tag = $('captureStatusTag');
    tag.textContent = 'Đang đọc tab mỗi 700ms';
    tag.className = 'tag tag-ok';

    const [track] = stream.getVideoTracks();
    if (track) {
      track.addEventListener('ended', () => stopScreenCapture());
    }

    state.captureTimer = setInterval(() => {
      captureAndSendLiveFrame();
    }, 700);
    logEvent('Đã bật chia sẻ tab bàn Baccarat real-time (700ms/khung).', 'info');
  } catch (err) {
    logEvent(`Không thể chia sẻ màn hình: ${err.message}`, 'alert');
  }
}

function stopScreenCapture() {
  if (state.captureTimer) {
    clearInterval(state.captureTimer);
    state.captureTimer = null;
  }
  if (state.screenStream) {
    state.screenStream.getTracks().forEach((t) => t.stop());
    state.screenStream = null;
  }
  const video = $('liveScreenVideo');
  if (video) {
    video.srcObject = null;
    video.classList.remove('active');
  }
  const placeholder = $('liveVideoPlaceholder');
  if (placeholder) placeholder.style.display = '';
  $('btnStartScreenShare').disabled = false;
  $('btnStopScreenShare').disabled = true;
  const tag = $('captureStatusTag');
  tag.textContent = 'Đã dừng chia sẻ tab';
  tag.className = 'tag tag-muted';
}

// --- Windows Auto-Watcher UI ---

function renderWatcherStatus(status) {
  if (!status) return;
  state.watcherStatus = status;

  const badge = $('watcherStatusBadge');
  const subtitle = $('watcherStatusSubtitle');
  const attachedTag = $('watcherAttachedTag');
  const toggleBtn = $('btnToggleAutoWatch');

  if (!status.enabled) {
    badge.textContent = 'Đã tạm dừng tự động quét';
    badge.className = 'tag tag-muted';
    subtitle.textContent = 'Tự động quét cửa sổ Bàn Baccarat đang tạm dừng.';
    attachedTag.textContent = 'Chưa khóa cửa sổ';
    attachedTag.className = 'tag tag-muted';
    toggleBtn.textContent = 'Bật tự động quét';
  } else if (status.attachedWindow?.title) {
    badge.textContent = 'Đã khóa cửa sổ Bàn';
    badge.className = 'tag tag-ok';
    subtitle.textContent = `Đã khóa vào cửa sổ: ${status.attachedWindow.title} • Tự động ghi dữ liệu`;
    attachedTag.textContent = `Đang đọc: ${status.attachedWindow.title.slice(0, 32)}`;
    attachedTag.className = 'tag tag-ok';
    toggleBtn.textContent = 'Tạm dừng tự động quét';
  } else {
    badge.textContent = 'Đang quét cửa sổ...';
    badge.className = 'tag tag-warn';
    subtitle.textContent = 'Đang tự động quét cửa sổ Bàn Baccarat... Mở web bàn chơi để AI tự đọc.';
    attachedTag.textContent = 'Chưa tìm thấy bàn Baccarat';
    attachedTag.className = 'tag tag-warn';
    toggleBtn.textContent = 'Tạm dừng tự động quét';
  }

  const readout = status.liveReadout || {};
  $('ocrReadBalance').textContent =
    readout.balance !== null && readout.balance !== undefined ? fmtMoney(readout.balance) : '—';
  const betTxt = readout.betAmount !== null && readout.betAmount !== undefined ? fmtNum(readout.betAmount) : '—';
  const totTxt = readout.totalHands !== null && readout.totalHands !== undefined ? fmtNum(readout.totalHands) : '—';
  $('ocrReadBetTotal').textContent = `${betTxt} / ${totTxt} ván`;
  $('ocrReadBpt').textContent = `${readout.bankerCount ?? 0} / ${readout.playerCount ?? 0} / ${readout.tieCount ?? 0}`;
  $('ocrReadHandState').textContent = readout.handState || 'IDLE';

  const winSelect = $('watcherWindowSelect');
  const windows = Array.isArray(status.detectedWindows) ? status.detectedWindows : [];
  const currentVal = winSelect.value;
  winSelect.innerHTML = [
    '<option value="">Tự động chọn bàn Baccarat tốt nhất</option>',
    ...windows.map(
      (w) =>
        `<option value="${escapeHtml(w.hwnd)}">${escapeHtml(w.title)} (${w.width}x${w.height} • điểm ${w.score ?? 0})</option>`,
    ),
  ].join('');
  if (status.selectedHwnd && windows.some((w) => w.hwnd === status.selectedHwnd)) {
    winSelect.value = status.selectedHwnd;
  } else if (currentVal && windows.some((w) => w.hwnd === currentVal)) {
    winSelect.value = currentVal;
  }

  if (status.lastError) {
    $('watcherHeartbeatInfo').textContent = `Cảnh báo quét nền: ${status.lastError}`;
  } else {
    $('watcherHeartbeatInfo').textContent = `Quét nền: ${status.framesProcessed ?? 0} khung • Tự ghi ${status.handsIngested ?? 0} ván • Phiên: ${status.sessionId || 'chờ bàn'}`;
  }
}

async function refreshWatcherStatus() {
  try {
    const data = await apiJson('/api/watcher/status');
    renderWatcherStatus(data);
  } catch (err) {
    logEvent(`Không lấy được trạng thái tự động quét: ${err.message}`, 'alert');
  }
}

async function toggleAutoWatch() {
  const nextEnabled = !(state.watcherStatus?.enabled ?? true);
  try {
    const data = await apiJson('/api/watcher/control', {
      method: 'POST',
      body: JSON.stringify({
        enabled: nextEnabled,
        hwnd: $('watcherWindowSelect').value || undefined,
        tableHint: $('liveGameHint').value !== 'auto' ? $('liveGameHint').value : undefined,
      }),
    });
    renderWatcherStatus(data);
  } catch (err) {
    logEvent(`Lỗi điều khiển auto-watch: ${err.message}`, 'alert');
  }
}

async function applyWatcherSelection() {
  try {
    const data = await apiJson('/api/watcher/control', {
      method: 'POST',
      body: JSON.stringify({
        enabled: state.watcherStatus?.enabled ?? true,
        hwnd: $('watcherWindowSelect').value || null,
        tableHint: $('liveGameHint').value !== 'auto' ? $('liveGameHint').value : null,
      }),
    });
    renderWatcherStatus(data);
  } catch (err) {
    logEvent(`Lỗi chọn cửa sổ bàn: ${err.message}`, 'alert');
  }
}

// --- Session Creation & 8-Deck Baccarat Replay ---

async function ensureActiveSession(preferredTableId = null) {
  if (state.activeSessionId) return state.activeSessionId;

  const catalogTable = preferredTableId && TABLE_CATALOG[preferredTableId];
  let tableId;
  let tableName;
  let isCommissionFree;

  if (catalogTable) {
    ({ tableId, tableName, isCommissionFree } = catalogTable);
  } else {
    const preset = $('inputTablePreset')?.value?.split('|') || [];
    if (preset.length >= 3) {
      [tableId, tableName, isCommissionFree] = preset;
      isCommissionFree = isCommissionFree === 'true';
    } else {
      ({ tableId, tableName, isCommissionFree } = TABLE_CATALOG['universal-baccarat']);
    }
  }

  const bankroll = Number($('inputBankroll').value) || 100000;
  const baseBet = Number($('inputBaseBet').value) || 1000;
  const res = await apiJson('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({
      tableId,
      tableName,
      provider: 'Live Casino',
      bankroll,
      baseBet,
      isCommissionFree,
    }),
  });
  await refreshSessionsDropdown(res.session.sessionId);
  renderAll(res.analysis);
  return res.session.sessionId;
}

function generateRealisticBaccaratHand(session, handIndex) {
  const r = Math.random();
  const outcome = r < 0.458597 ? 'B' : r < 0.458597 + 0.446247 ? 'P' : 'T';
  const betSide = session.isCommissionFree ? 'P' : 'B';
  const bet = session.baseBet || 1000;

  let win = 0;
  if (outcome === 'T') {
    win = bet;
  } else if (outcome === betSide) {
    win = betSide === 'B' && !session.isCommissionFree ? bet * 1.95 : bet * 2;
  }

  const balanceBefore = session.currentBankroll ?? session.initialBankroll ?? 100000;
  const balanceAfter = Math.max(0, Number((balanceBefore - bet + win).toFixed(2)));
  const bScore = outcome === 'B' ? 7 + Math.floor(Math.random() * 3) : Math.floor(Math.random() * 7);
  const pScore = outcome === 'P' ? 7 + Math.floor(Math.random() * 3) : outcome === 'T' ? bScore : Math.floor(Math.random() * Math.max(1, bScore));

  return {
    sessionId: session.sessionId,
    tableId: session.tableId,
    tableName: session.tableName,
    shoeId: session.shoeId,
    handIndex,
    timestamp: Date.now(),
    outcome,
    betSide,
    betAmount: bet,
    winAmount: Number(win.toFixed(2)),
    balanceBefore,
    balanceAfter,
    isCommissionFree: Boolean(session.isCommissionFree),
    sideEvents: {
      bankerScore: bScore,
      playerScore: pScore,
      natural: bScore >= 8 || pScore >= 8,
    },
    recognitionConfidence: 0.98,
    source: 'replay',
  };
}

async function runReplayHands(count) {
  if (state.replayRunning) return;
  state.replayRunning = true;
  try {
    const sessionId = await ensureActiveSession();
    for (let i = 0; i < count; i += 1) {
      const detail = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}`);
      const session = detail.session;
      if (session.currentBankroll < session.baseBet) {
        logEvent('Số dư không đủ cho ván tiếp theo — dừng replay.', 'stop');
        break;
      }
      const nextIndex = (session.totalHands || 0) + 1;

      const predRes = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/predict`, {
        method: 'POST',
        body: JSON.stringify({ betAmount: session.baseBet, handIndex: nextIndex }),
      });

      const obs = generateRealisticBaccaratHand(session, nextIndex);
      obs.predictionId = predRes.prediction?.predictionId;
      const handRes = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/hands`, {
        method: 'POST',
        body: JSON.stringify(obs),
      });
      renderAll(handRes.analysis);
      if (count > 1) {
        await new Promise((r) => setTimeout(r, 40));
      }
    }
    loadTables();
  } catch (err) {
    logEvent(`Lỗi replay: ${err.message}`, 'alert');
  } finally {
    state.replayRunning = false;
  }
}

async function sendTestOcrSequence() {
  try {
    const sessionId = await ensureActiveSession('baccarat-c07');
    const detail = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}`);
    const nextTotal = (detail.session.totalHands || 0) + 1;
    const bal = detail.session.currentBankroll || 100000;

    await apiJson('/api/vision/frame', {
      method: 'POST',
      body: JSON.stringify({
        sessionId,
        platform: 'windows',
        format: 'ocr',
        width: 1280,
        height: 720,
        windowTitle: 'Baccarat C07',
        tableHint: 'baccarat-c07',
        ocrLines: [
          { text: 'Baccarat C07', x: 40, y: 24, width: 220, height: 32 },
          { text: `B ${nextTotal}`, x: 40, y: 660, width: 80, height: 28 },
          { text: 'P 0', x: 140, y: 660, width: 80, height: 28 },
          { text: 'T 0', x: 240, y: 660, width: 80, height: 28 },
          { text: `Total ${nextTotal}`, x: 340, y: 660, width: 120, height: 28 },
          { text: `Số dư ${bal}`, x: 960, y: 660, width: 220, height: 28 },
          { text: 'Cược 1000', x: 640, y: 660, width: 150, height: 28 },
        ],
        timestamp: new Date().toISOString(),
      }),
    });
    logEvent(`Đã gửi frame OCR kiểm thử tới /api/vision/frame (Total ${nextTotal}).`, 'info');
  } catch (err) {
    logEvent(`Lỗi gửi OCR kiểm thử: ${err.message}`, 'alert');
  }
}

// --- Event Wiring ---

function initEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.chart-pane').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      state.activeChart = btn.dataset.chart;
      const paneId =
        state.activeChart === 'balance'
          ? 'chartPaneBalance'
          : state.activeChart === 'bpt'
            ? 'chartPaneBpt'
            : 'chartPaneCalibration';
      $(paneId).classList.add('active');
      renderActiveChart();
    });
  });

  $('sessionSelect').addEventListener('change', (e) => {
    if (e.target.value) {
      loadSessionAnalysis(e.target.value).catch((err) => logEvent(err.message, 'alert'));
    }
  });

  $('btnNewSessionModal').addEventListener('click', () => {
    const deep = $('deepTelemetrySection');
    if (deep) deep.open = true;
    $('sessionForm').scrollIntoView({ behavior: 'smooth' });
    $('inputBankroll').focus();
  });

  $('sessionForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const [tableId, tableName, isCommFree] = $('inputTablePreset').value.split('|');
    const bankroll = Number($('inputBankroll').value) || 100000;
    const baseBet = Number($('inputBaseBet').value) || 1000;
    try {
      const res = await apiJson('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({
          tableId,
          tableName,
          provider: 'Live Casino',
          bankroll,
          baseBet,
          isCommissionFree: isCommFree === 'true',
        }),
      });
      await refreshSessionsDropdown(res.session.sessionId);
      renderAll(res.analysis);
      loadTables();
    } catch (err) {
      logEvent(`Không tạo được phiên: ${err.message}`, 'alert');
    }
  });

  $('btnToggleAutoWatch').addEventListener('click', toggleAutoWatch);
  $('btnRefreshWindows').addEventListener('click', refreshWatcherStatus);
  $('watcherWindowSelect').addEventListener('change', applyWatcherSelection);
  $('liveGameHint').addEventListener('change', applyWatcherSelection);
  $('btnStartScreenShare').addEventListener('click', startScreenCapture);
  $('btnStopScreenShare').addEventListener('click', stopScreenCapture);

  $('btnLoadTables').addEventListener('click', loadTables);
  $('btnReplay1').addEventListener('click', () => runReplayHands(1));
  $('btnReplay10').addEventListener('click', () => runReplayHands(10));
  $('btnReplay30').addEventListener('click', () => runReplayHands(30));
  $('btnVisionTest').addEventListener('click', sendTestOcrSequence);
  $('btnSaveGemini')?.addEventListener('click', saveGeminiSettings);
  $('btnTestGemini')?.addEventListener('click', runGeminiTest);
}

async function bootstrap() {
  initEvents();
  connectSse();
  await Promise.all([refreshSessionsDropdown(), loadTables(), loadBacktest(), refreshWatcherStatus(), loadNetworkInfo(), loadGeminiStatus()]);
  if (state.activeSessionId) {
    await loadSessionAnalysis(state.activeSessionId);
  }
  logEvent('Baccarat Intel Dashboard sẵn sàng quan sát thời gian thực.', 'info');
}

bootstrap().catch((err) => logEvent(`Khởi tạo thất bại: ${err.message}`, 'alert'));
