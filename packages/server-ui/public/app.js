// Slot Intel Real-Time Telemetry & Quick-Decision Dashboard Client (ESM, zero dependencies)

const state = {
  activeSessionId: null,
  sessions: [],
  analysis: null,
  backtest: null,
  calibrationHistory: [],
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

const GAME_CATALOG = {
  'universal-slot': {
    gameId: 'universal-slot',
    gameName: 'Nổ Hũ (Tự động)',
    provider: 'Universal',
    theoreticalRtp: 96.5,
    hasBuyFeature: null,
    windowTitle: 'Nổ Hũ (Tự động)',
  },
  'PG-MahjongWays2': {
    gameId: 'PG-MahjongWays2',
    gameName: 'Mahjong Ways 2',
    provider: 'PG Soft',
    theoreticalRtp: 96.95,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Mahjong Ways 2',
  },
  'PG-MahjongWays1': {
    gameId: 'PG-MahjongWays1',
    gameName: 'Mahjong Ways 1',
    provider: 'PG Soft',
    theoreticalRtp: 96.92,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Mahjong Ways 1',
  },
  'PG-Mahjong': {
    gameId: 'PG-Mahjong',
    gameName: 'Mahjong Ways 2',
    provider: 'PG Soft',
    theoreticalRtp: 96.95,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Mahjong Ways 2',
  },
  'PP-Gates': {
    gameId: 'PP-Gates',
    gameName: 'Gates of Olympus',
    provider: 'Pragmatic Play',
    theoreticalRtp: 96.5,
    hasBuyFeature: true,
    windowTitle: 'Pragmatic Play - Gates of Olympus',
  },
  'PP-SweetBonanza': {
    gameId: 'PP-SweetBonanza',
    gameName: 'Sweet Bonanza',
    provider: 'Pragmatic Play',
    theoreticalRtp: 96.51,
    hasBuyFeature: true,
    windowTitle: 'Pragmatic Play - Sweet Bonanza',
  },
  'PP-StarlightPrincess': {
    gameId: 'PP-StarlightPrincess',
    gameName: 'Starlight Princess',
    provider: 'Pragmatic Play',
    theoreticalRtp: 96.5,
    hasBuyFeature: true,
    windowTitle: 'Pragmatic Play - Starlight Princess',
  },
  'PP-SugarRush': {
    gameId: 'PP-SugarRush',
    gameName: 'Sugar Rush',
    provider: 'Pragmatic Play',
    theoreticalRtp: 96.5,
    hasBuyFeature: true,
    windowTitle: 'Pragmatic Play - Sugar Rush',
  },
  'JILI-SuperAce': {
    gameId: 'JILI-SuperAce',
    gameName: 'Super Ace',
    provider: 'JILI',
    theoreticalRtp: 97.0,
    hasBuyFeature: false,
    windowTitle: 'JILI - Super Ace',
  },
  'JILI-BoxingKing': {
    gameId: 'JILI-BoxingKing',
    gameName: 'Boxing King',
    provider: 'JILI',
    theoreticalRtp: 96.5,
    hasBuyFeature: false,
    windowTitle: 'JILI - Boxing King',
  },
  'PG-FortuneTiger': {
    gameId: 'PG-FortuneTiger',
    gameName: 'Fortune Tiger',
    provider: 'PG Soft',
    theoreticalRtp: 96.81,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Fortune Tiger',
  },
  'PG-FortuneOx': {
    gameId: 'PG-FortuneOx',
    gameName: 'Fortune Ox',
    provider: 'PG Soft',
    theoreticalRtp: 96.75,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Fortune Ox',
  },
  'PG-FortuneRabbit': {
    gameId: 'PG-FortuneRabbit',
    gameName: 'Fortune Rabbit',
    provider: 'PG Soft',
    theoreticalRtp: 96.75,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Fortune Rabbit',
  },
  'PG-WildBandito': {
    gameId: 'PG-WildBandito',
    gameName: 'Wild Bandito',
    provider: 'PG Soft',
    theoreticalRtp: 96.73,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Wild Bandito',
  },
  'PG-TreasuresOfAztec': {
    gameId: 'PG-TreasuresOfAztec',
    gameName: 'Treasures of Aztec',
    provider: 'PG Soft',
    theoreticalRtp: 96.71,
    hasBuyFeature: false,
    windowTitle: 'PG Soft - Treasures of Aztec',
  },
  'classic-fortune-5x3': {
    gameId: 'classic-fortune-5x3',
    gameName: 'Classic Fortune 5x3',
    provider: 'SlotIntel-Demo',
    theoreticalRtp: 96.5,
    hasBuyFeature: true,
    windowTitle: 'Classic Fortune 5x3',
  },
};

const ROI_PRESETS = {
  default: null,
  desktop16x9: {
    reelGrid: { x: 0.22, y: 0.14, width: 0.56, height: 0.66 },
    betAmount: { x: 0.18, y: 0.86, width: 0.16, height: 0.10 },
    winAmount: { x: 0.42, y: 0.86, width: 0.16, height: 0.10 },
    balance: { x: 0.68, y: 0.86, width: 0.18, height: 0.10 },
  },
  mobilePortrait: {
    reelGrid: { x: 0.28, y: 0.18, width: 0.44, height: 0.56 },
    betAmount: { x: 0.30, y: 0.82, width: 0.13, height: 0.09 },
    winAmount: { x: 0.44, y: 0.82, width: 0.13, height: 0.09 },
    balance: { x: 0.58, y: 0.82, width: 0.14, height: 0.09 },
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
  item.className = `log-item ${tone === 'alert' ? 'log-alert' : tone === 'spin' ? 'log-spin' : tone === 'stop' ? 'log-stop' : ''}`;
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

// --- Quick 3-Card Hero Rendering ---

function mapQuickActionClass(action) {
  switch (action) {
    case 'NÂNG TIỀN':
      return 'q-increase';
    case 'GIẢM TIỀN':
      return 'q-reduce';
    case 'DỪNG CHƠI':
      return 'q-stop';
    case 'GIỮ NGUYÊN':
    default:
      return 'q-hold';
  }
}

function mapBuyBadgeClass(verdict) {
  if (!verdict) return 'q-badge-warn';
  if (verdict.includes('KHÔNG NÊN MUA')) return 'q-badge-danger';
  if (verdict.includes('KHÔNG CÓ MUA')) return 'q-badge-muted';
  if (verdict.includes('CÓ THỂ CÂN NHẮC')) return 'q-badge-ok';
  return 'q-badge-warn';
}

function renderQuickDecisionHero(session, analysis) {
  const rec = analysis?.recommendation || {};
  const sd = analysis?.simpleDecision || rec.simpleDecision || {};

  const action = sd.betAction || 'GIỮ NGUYÊN';
  const actionCard = $('quickActionCard');
  actionCard.className = `quick-card ${mapQuickActionClass(action)}`;
  $('quickBetAction').textContent = action;
  $('quickPlainReason').textContent =
    sd.plainReason || rec.reason || 'Chờ dữ liệu vòng quay để tính mức cược an toàn theo vốn.';

  const suggested = sd.recommendedBetAmount ?? rec.suggestedBet ?? session?.baseBet;
  $('quickBetAmount').textContent = suggested !== undefined && suggested !== null ? fmtMoney(suggested) : '—';

  const range = sd.safeBetRange;
  $('quickSafeRange').textContent = range
    ? `${fmtMoney(range.min)} – ${fmtMoney(range.max)}`
    : '—';

  const buyVerdict = sd.buyBonusDecision || 'CHƯA ĐỦ DỮ LIỆU MUA HŨ';
  const buyBadge = $('quickBuyVerdict');
  buyBadge.textContent = buyVerdict;
  buyBadge.className = `q-badge ${mapBuyBadgeClass(buyVerdict)}`;

  const maxBuy = sd.maxSafeBuyPrice;
  $('quickMaxBuyPrice').textContent =
    buyVerdict.includes('KHÔNG CÓ MUA')
      ? 'Không áp dụng'
      : maxBuy !== undefined && maxBuy !== null
        ? fmtMoney(maxBuy)
        : '—';

  $('heroSessionTag').textContent = session
    ? `${session.gameName} • ${fmtNum(session.totalSpins ?? 0)} vòng`
    : 'Chưa có phiên';
  $('heroBankrollTag').textContent = session
    ? `Số dư: ${fmtMoney(session.currentBankroll)}`
    : 'Số dư: —';
}

// --- Deep Telemetry Rendering ---

function mapStatusClass(status) {
  switch (status) {
    case 'GIẢM CƯỢC':
      return 'status-reduce';
    case 'CÂN NHẮC TĂNG':
      return 'status-increase';
    case 'KHÔNG NÊN MUA BONUS':
      return 'status-nobuy';
    case 'DỪNG PHIÊN':
      return 'status-stop';
    case 'GIỮ NGUYÊN':
    default:
      return 'status-hold';
  }
}

function renderSessionInfo(session, analysis) {
  const rtpVol = analysis?.rtpVolatility || {};
  const summary = analysis?.sessionSummary || analysis?.sessionHistory?.currentSummary || {};

  $('kpiGameName').textContent = session?.gameName || '—';
  $('kpiGameSub').textContent = session ? `ID: ${session.gameId} • ${session.provider || 'N/A'}` : 'ID: —';
  $('kpiStartedAt').textContent = session?.startedAt ? fmtTime(session.startedAt) : '—';
  $('kpiDuration').textContent = session ? `Phiên: ${session.sessionId.slice(0, 12)}` : 'Chờ dữ liệu';

  const totalSpins = session?.totalSpins ?? summary.totalSpins ?? 0;
  const totalBet = session?.totalBet ?? summary.totalBet ?? 0;
  const totalWin = session?.totalWin ?? summary.totalWin ?? 0;
  const initialBal = session?.initialBankroll ?? 0;
  const currentBal = session?.currentBankroll ?? initialBal;
  const netPnl = totalWin - totalBet;

  $('kpiTotalSpins').textContent = fmtNum(totalSpins);
  $('kpiHitRate').textContent = `Tỷ lệ trúng: ${rtpVol.hitRate !== undefined ? fmtPct(rtpVol.hitRate * 100, 1) : '—'}`;
  $('kpiTotalBet').textContent = fmtNum(totalBet);
  $('kpiAvgBet').textContent = `Cược TB: ${totalSpins > 0 ? fmtNum(totalBet / totalSpins, 1) : 0}`;
  $('kpiTotalWin').textContent = fmtNum(totalWin);
  $('kpiNetPnl').textContent = `Lãi/Lỗ ròng: ${netPnl >= 0 ? '+' : ''}${fmtNum(netPnl)}`;
  $('kpiBalances').textContent = `${fmtNum(initialBal)} / ${fmtNum(currentBal)}`;
  $('kpiDrawdown').textContent = `Sụt giảm tối đa: ${rtpVol.maxDrawdownDisplayPct !== undefined ? fmtPct(rtpVol.maxDrawdownDisplayPct, 1) : '0.0%'}`;

  const obsRtp = rtpVol.observedRtpPct ?? (totalBet > 0 ? (totalWin / totalBet) * 100 : null);
  const theoRtp = session?.theoreticalRtpPct ?? rtpVol.theoreticalRtpPct ?? 96.5;
  $('kpiRtp').textContent = `${obsRtp !== null ? fmtPct(obsRtp, 2) : '—'} vs ${fmtPct(theoRtp, 2)}`;

  const adequacy = rtpVol.sampleAdequacy || analysis?.recommendation?.dataAdequacy || 'Chưa đủ mẫu';
  const badge = $('kpiRtpBadge');
  badge.textContent = adequacy;
  badge.className = `tag ${totalSpins >= 100 ? 'tag-ok' : totalSpins >= 30 ? 'tag-warn' : 'tag-muted'}`;

  const se = rtpVol.standardErrorPct !== undefined ? `±${fmtPct(rtpVol.standardErrorPct, 2)}` : '—';
  const ror = rtpVol.riskOfRuinPct !== undefined ? ` | Nguy cơ cháy vốn: ${fmtPct(rtpVol.riskOfRuinPct, 1)}` : '';
  $('kpiRtpNote').textContent = `Sai số chuẩn (SE): ${se}${ror}`;

  const clampedObs = Math.max(0, Math.min(140, obsRtp ?? 0));
  const clampedTheo = Math.max(0, Math.min(100, (theoRtp / 140) * 100));
  $('rtpObservedFill').style.width = `${(clampedObs / 140) * 100}%`;
  $('rtpTheoreticalMarker').style.left = `${clampedTheo}%`;

  if (session?.lastSource) {
    $('metaPlatform').textContent = `Nguồn: ${session.lastSource}`;
  }
}

function renderDecision(analysis) {
  const rec = analysis?.recommendation || {};
  const scatter = analysis?.scatterBonus || {};
  const hero = $('decisionHero');

  const status = rec.status || 'GIỮ NGUYÊN';
  hero.className = `decision-hero ${mapStatusClass(status)}`;
  $('decisionStatus').textContent = status;
  $('decisionCurrentBet').textContent = fmtNum(rec.currentBet ?? 0);
  $('decisionSuggestedBet').textContent = fmtNum(rec.suggestedBet ?? rec.currentBet ?? 0);
  $('decisionReason').textContent = rec.reason || 'Chưa đủ dữ liệu vòng quay để phân tích thống kê và mức độ rủi ro.';
  $('decisionBasis').textContent = rec.statisticalBasisSummary || (typeof rec.statisticalBasis === 'string' ? rec.statisticalBasis : 'Chờ tích lũy mẫu quan sát.');
  $('decisionTimestamp').textContent = rec.timestamp ? fmtTime(rec.timestamp) : '—';

  const confPct = Math.round((rec.confidence ?? 0) * 100);
  $('decisionConfidence').textContent = `${confPct}%`;
  $('decisionConfidenceBar').style.width = `${Math.max(0, Math.min(100, confPct))}%`;
  $('decisionAdequacy').textContent = rec.dataAdequacy || 'Thiếu dữ liệu';
  $('decisionExpectedRisk').textContent = rec.expectedRiskSummary || (typeof rec.expectedRisk === 'string' ? rec.expectedRisk : 'Chưa xác định');

  const factors = Array.isArray(rec.indeterminableFactors) && rec.indeterminableFactors.length > 0
    ? rec.indeterminableFactors
    : [
        'Trạng thái RNG (seed/bộ đếm) của máy slot là ẩn và mỗi vòng quay độc lập về mặt xác suất.',
        'Bảng trọng số cuộn (reel strip weights) thực tế không được công khai đầy đủ.',
      ];
  $('indeterminableList').innerHTML = factors.map((f) => `<li>${escapeHtml(f)}</li>`).join('');

  const hyp = scatter.hypothesisTest || {};
  const testBadge = $('scatterTestBadge');
  if (hyp.tested) {
    const hasEvidence = Boolean(hyp.statisticallySignificant);
    testBadge.textContent = hasEvidence ? 'Có lệch thống kê (cảnh giác)' : 'Không có bằng chứng "sắp nổ"';
    testBadge.className = `tag ${hasEvidence ? 'tag-warn' : 'tag-ok'}`;
    $('scatterTestVerdict').textContent = hyp.conclusion || hyp.verdict || 'Không bác bỏ giả thuyết độc lập RNG.';
    $('scatterTestStats').textContent = `p-value: ${hyp.pValue !== undefined ? Number(hyp.pValue).toFixed(4) : '—'} | Chuỗi vắng hiện tại: ${scatter.spinsSinceLastScatter ?? 0} vòng | TB lịch sử: ${scatter.avgSpinsBetweenScatters ? fmtNum(scatter.avgSpinsBetweenScatters, 1) : '—'}`;
  } else {
    testBadge.textContent = 'Chưa đủ mẫu kiểm định';
    testBadge.className = 'tag tag-muted';
    $('scatterTestVerdict').textContent =
      hyp.conclusion || 'Chưa đủ vòng quay để kiểm định. Trên hệ RNG chuẩn, chuỗi vắng Scatter không làm tăng xác suất nổ.';
    $('scatterTestStats').textContent = `Vòng chưa ra Scatter: ${scatter.spinsSinceLastScatter ?? 0}`;
  }
}

function renderSymbolTable(analysis) {
  const tbody = $('symbolTableBody');
  const rows = analysis?.symbolStats || analysis?.probability?.symbols || [];
  const totalSpins = analysis?.sessionSummary?.totalSpins ?? state.analysis?.session?.totalSpins ?? 0;
  $('symbolSampleNote').textContent = `${fmtNum(totalSpins)} vòng quan sát`;

  if (!Array.isArray(rows) || rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-cell">Chưa có dữ liệu biểu tượng.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .map((sym) => {
      const name = sym.label || sym.symbol || sym.name;
      const isSpecial = ['Scatter', 'Wild', 'Bonus', 'FreeSpin'].includes(name);
      const freq = sym.empiricalFrequency ?? sym.frequency ?? 0;
      const ciLow = sym.ci95?.lower ?? sym.ciLower ?? 0;
      const ciHigh = sym.ci95?.upper ?? sym.ciUpper ?? 0;
      const drought = sym.spinsSinceLast ?? sym.drought ?? '—';
      return `
        <tr>
          <td><span class="symbol-pill ${isSpecial ? 'sym-special' : ''}">${escapeHtml(name)}</span></td>
          <td class="num">${fmtNum(sym.count ?? 0)}</td>
          <td class="num">${fmtPct(freq * 100, 2)}</td>
          <td class="num">[${fmtPct(ciLow * 100, 2)} – ${fmtPct(ciHigh * 100, 2)}]</td>
          <td class="num">${drought === '—' ? '—' : fmtNum(drought)}</td>
        </tr>
      `;
    })
    .join('');
}

function renderBuyBonus(analysis) {
  const buy = analysis?.buyFeature || {};
  $('buyCost').textContent = buy.buyCost ? fmtNum(buy.buyCost) : '—';
  $('buyAvgPayout').textContent = buy.purchaseCount > 0 ? fmtNum(buy.averagePayout, 1) : '—';
  $('buyObservedRoi').textContent = buy.purchaseCount > 0 ? fmtPct(buy.observedRoiPct, 1) : '—';
  $('buyLossRisk').textContent = buy.lossProbability !== undefined && buy.purchaseCount > 0
    ? fmtPct(buy.lossProbability * 100, 1)
    : '—';
  $('buyBankrollRatio').textContent = buy.costToBankrollRatio !== undefined
    ? fmtPct(buy.costToBankrollRatio * 100, 1)
    : '—';
  $('buyAdviceText').textContent = buy.recommendationReason || buy.note || 'Chưa đủ mẫu Buy Bonus để đánh giá ROI thực tế.';

  const tag = $('buyRecommendationTag');
  const minReq = buy.minRequiredSamples ?? 15;
  if (buy.hasBuyFeature === false) {
    tag.textContent = 'Không có Buy Bonus';
    tag.className = 'tag tag-muted';
  } else if (buy.shouldAvoidBuy ?? buy.shouldAvoid) {
    tag.textContent = 'KHÔNG NÊN MUA';
    tag.className = 'tag tag-danger';
  } else if ((buy.purchaseCount || 0) < minReq) {
    tag.textContent = `Thiếu mẫu (${buy.purchaseCount || 0}/${minReq})`;
    tag.className = 'tag tag-warn';
  } else {
    tag.textContent = 'Đủ mẫu theo dõi';
    tag.className = 'tag tag-ok';
  }
}

// --- Charts (Pure SVG) ---

function renderBalanceRtpChart(session, analysis) {
  const svg = $('svgBalanceRtp');
  const series = analysis?.charts?.balanceRtpSeries || [];
  if (!series.length) {
    svg.innerHTML = `<text x="360" y="125" text-anchor="middle" fill="#64748b" font-size="13">Chưa có dữ liệu chuỗi vòng quay</text>`;
    return;
  }

  const W = 720;
  const H = 240;
  const pad = { l: 54, r: 50, t: 18, b: 28 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;

  const balances = series.map((p) => p.balance);
  const minBal = Math.min(...balances) * 0.96;
  const maxBal = Math.max(...balances) * 1.04 || 1;
  const theoRtp = session?.theoreticalRtpPct ?? 96.5;
  const maxRtp = Math.max(130, ...series.map((p) => p.observedRtpPct || 0));

  const xAt = (i) => pad.l + (series.length === 1 ? innerW / 2 : (i / (series.length - 1)) * innerW);
  const yBal = (v) => pad.t + innerH - ((v - minBal) / Math.max(1, maxBal - minBal)) * innerH;
  const yRtp = (v) => pad.t + innerH - (Math.max(0, Math.min(maxRtp, v)) / maxRtp) * innerH;

  const balPath = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yBal(p.balance).toFixed(1)}`).join(' ');
  const rtpPath = series.map((p, i) => `${i === 0 ? 'M' : 'L'}${xAt(i).toFixed(1)},${yRtp(p.observedRtpPct).toFixed(1)}`).join(' ');
  const theoY = yRtp(theoRtp).toFixed(1);

  svg.innerHTML = `
    <line x1="${pad.l}" y1="${pad.t}" x2="${pad.l}" y2="${H - pad.b}" stroke="#334155" />
    <line x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" stroke="#334155" />
    <line x1="${pad.l}" y1="${theoY}" x2="${W - pad.r}" y2="${theoY}" stroke="#fde047" stroke-dasharray="5 4" stroke-opacity="0.7" />
    <text x="${W - pad.r + 4}" y="${Number(theoY) + 4}" fill="#fde047" font-size="10">${theoRtp.toFixed(1)}%</text>
    <text x="6" y="${pad.t + 8}" fill="#22d3ee" font-size="10">${fmtNum(maxBal)}</text>
    <text x="6" y="${H - pad.b}" fill="#22d3ee" font-size="10">${fmtNum(minBal)}</text>
    <path d="${balPath}" fill="none" stroke="#22d3ee" stroke-width="2.2" />
    <path d="${rtpPath}" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-opacity="0.9" />
    <text x="${W / 2}" y="${H - 7}" text-anchor="middle" fill="#64748b" font-size="10">Vòng quay 1 → ${series.length}</text>
  `;
}

function renderScatterDistChart(analysis) {
  const svg = $('svgScatterDist');
  const gaps = analysis?.scatterBonus?.gapDistribution || [];
  if (!gaps.length) {
    svg.innerHTML = `<text x="360" y="125" text-anchor="middle" fill="#64748b" font-size="13">Cần ít nhất 2 lần xuất hiện Scatter để vẽ phân phối khoảng cách</text>`;
    return;
  }

  const bins = [
    { label: '1-5', min: 1, max: 5, count: 0 },
    { label: '6-10', min: 6, max: 10, count: 0 },
    { label: '11-20', min: 11, max: 20, count: 0 },
    { label: '21-35', min: 21, max: 35, count: 0 },
    { label: '36+', min: 36, max: Infinity, count: 0 },
  ];
  for (const g of gaps) {
    const b = bins.find((item) => g >= item.min && g <= item.max);
    if (b) b.count += 1;
  }

  const W = 720;
  const H = 240;
  const pad = { l: 44, r: 24, t: 22, b: 32 };
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;
  const maxC = Math.max(1, ...bins.map((b) => b.count));
  const barW = innerW / bins.length;

  const barsSvg = bins
    .map((b, i) => {
      const h = (b.count / maxC) * innerH;
      const x = pad.l + i * barW + barW * 0.18;
      const w = barW * 0.64;
      const y = pad.t + innerH - h;
      return `
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="#10b981" fill-opacity="0.75" />
        <text x="${(x + w / 2).toFixed(1)}" y="${(y - 5).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="11">${b.count}</text>
        <text x="${(x + w / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle" fill="#94a3b8" font-size="11">${b.label} vòng</text>
      `;
    })
    .join('');

  svg.innerHTML = `
    <line x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" stroke="#334155" />
    ${barsSvg}
  `;
}

function renderCalibrationChart(analysis) {
  const svg = $('svgCalibration');
  const strip = $('backtestSummaryStrip');
  const cal = analysis?.calibration || {};
  const bt = state.backtest?.report || state.backtest;

  const history = Array.isArray(cal.recentEvaluations) ? cal.recentEvaluations : state.calibrationHistory;
  if (!history.length) {
    svg.innerHTML = `<text x="360" y="125" text-anchor="middle" fill="#64748b" font-size="13">Chưa có lịch sử đối chiếu dự đoán trước kết quả</text>`;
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
        const pred = Math.max(0, Math.min(1, item.predictedWinProb ?? item.predictedProb ?? 0.3));
        const actual = item.actualHit ? 1 : 0;
        const x = pad.l + i * barW;
        const ph = pred * innerH;
        return `
          <rect x="${(x + 2).toFixed(1)}" y="${(pad.t + innerH - ph).toFixed(1)}" width="${Math.max(4, barW - 4).toFixed(1)}" height="${ph.toFixed(1)}" fill="#6366f1" fill-opacity="0.7" />
          <circle cx="${(x + barW / 2).toFixed(1)}" cy="${(pad.t + innerH - actual * innerH * 0.92).toFixed(1)}" r="3.5" fill="${actual ? '#10b981' : '#f43f5e'}" />
        `;
      })
      .join('');

    svg.innerHTML = `
      <line x1="${pad.l}" y1="${H - pad.b}" x2="${W - pad.r}" y2="${H - pad.b}" stroke="#334155" />
      <text x="${pad.l}" y="14" fill="#94a3b8" font-size="10.5">Cột tím: Xác suất dự đoán trước vòng quay • Chấm xanh/đỏ: Thực tế trúng/trượt</text>
      ${bars}
    `;
  }

  const brier = cal.brierScore !== null && cal.brierScore !== undefined ? Number(cal.brierScore).toFixed(4) : '—';
  const mae = cal.calibrationError !== null && cal.calibrationError !== undefined ? Number(cal.calibrationError).toFixed(4) : '—';
  const agg = bt?.aggregate;
  const btAvailable = Boolean(bt && (agg || bt.perGame || bt.summary || bt.games));

  strip.innerHTML = `
    <div class="bt-pill"><span>Brier Score (Phiên)</span><strong>${brier}</strong></div>
    <div class="bt-pill"><span>Sai số hiệu chuẩn (Phiên)</span><strong>${mae}</strong></div>
    <div class="bt-pill"><span>Số mẫu đối chiếu</span><strong>${fmtNum(cal.evaluatedCount ?? history.length)}</strong></div>
    <div class="bt-pill"><span>Backtest Out-of-Sample</span><strong>${
      agg
        ? `${fmtNum(agg.totalEvaluationSpins)} vòng • MAE ${(agg.calibrationMae * 100).toFixed(2)}%`
        : btAvailable
          ? 'Đã sẵn sàng'
          : 'Chưa chạy'
    }</strong></div>
    ${
      agg
        ? `<div class="bt-pill"><span>Bác bỏ "Sắp nổ"</span><strong>${(agg.scatterFallacyRejectionRate * 100).toFixed(1)}%</strong></div>
           <div class="bt-pill"><span>Hit Brier (Backtest)</span><strong>${Number(agg.hitBrierScore).toFixed(4)}</strong></div>`
        : ''
    }
  `;
}

function renderActiveChart() {
  const session = state.analysis?.session;
  if (state.activeChart === 'balance') {
    renderBalanceRtpChart(session, state.analysis);
  } else if (state.activeChart === 'scatter') {
    renderScatterDistChart(state.analysis);
  } else {
    renderCalibrationChart(state.analysis);
  }
}

function renderNextSpinForecast(analysis) {
  const f = analysis?.nextSpinForecast;
  if (!f) {
    $('forecastWinProb').textContent = '—';
    $('forecastWinBand').textContent = 'Khoảng bất định: —';
    $('forecastScatterProb').textContent = '—';
    $('forecastExpectedMult').textContent = 'Hệ số thưởng TB: —';
    $('forecastCalibrationTag').textContent = 'Brier: —';
    return;
  }

  $('forecastWinProb').textContent = fmtPct(f.estimatedWinProbPct, 1);
  const wLow = f.winCredibleInterval95Pct?.lower;
  const wHigh = f.winCredibleInterval95Pct?.upper;
  $('forecastWinBand').textContent =
    wLow !== undefined && wHigh !== undefined
      ? `Khoảng bất định 95%: ${fmtPct(wLow, 1)} – ${fmtPct(wHigh, 1)}`
      : 'Khoảng bất định: —';

  $('forecastScatterProb').textContent = fmtPct(f.estimatedScatterProbPct, 1);
  $('forecastExpectedMult').textContent =
    f.expectedPayoutMultiplier !== undefined
      ? `Hệ số thưởng kỳ vọng: ${Number(f.expectedPayoutMultiplier).toFixed(2)}x`
      : 'Hệ số thưởng TB: —';

  const brier = f.calibrationBrierScore !== null && f.calibrationBrierScore !== undefined
    ? Number(f.calibrationBrierScore).toFixed(4)
    : '—';
  const err = f.calibrationError !== null && f.calibrationError !== undefined
    ? `${(Number(f.calibrationError) * 100).toFixed(1)}%`
    : '—';
  $('forecastCalibrationTag').textContent = `Brier: ${brier} • MAE: ${err}`;

  if (f.uncertaintyNote) {
    $('forecastUncertaintyNote').textContent = f.uncertaintyNote;
  }
}

function renderSymbolWinRates(analysis) {
  const tbody = $('symbolWinRatesBody');
  const rows = analysis?.perSymbolStats || [];
  $('symbolWinRatesCount').textContent = `${fmtNum(rows.length)} hình ảnh`;

  if (!Array.isArray(rows) || rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Chưa có dữ liệu hình ảnh từng vòng quay.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .map((item) => {
      const isSpecial = ['Scatter', 'Wild', 'Bonus', 'FreeSpin'].includes(item.symbol);
      const net = Number(item.avgNetWhenPresent ?? 0);
      const netClass = net > 0 ? 'net-pos' : net < 0 ? 'net-neg' : '';
      return `
        <tr>
          <td><span class="symbol-pill ${isSpecial ? 'sym-special' : ''}">${escapeHtml(item.symbol)}</span></td>
          <td class="num">${fmtNum(item.appearances ?? 0)}</td>
          <td class="num">${fmtPct(item.appearanceRatePct ?? 0, 1)}</td>
          <td class="num">${fmtPct(item.winRateWhenPresentPct ?? 0, 1)}</td>
          <td class="num">${fmtMoney(item.avgWinWhenPresent ?? 0)}</td>
          <td class="num ${netClass}">${net >= 0 ? '+' : ''}${fmtMoney(net)}</td>
        </tr>
      `;
    })
    .join('');
}

function renderSpinHistory(analysis) {
  const tbody = $('spinHistoryBody');
  const rows = analysis?.spinHistory || [];
  $('spinHistoryCount').textContent = `${fmtNum(rows.length)} vòng gần nhất`;

  if (!Array.isArray(rows) || rows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-cell">Chưa có vòng quay nào được ghi nhận.</td></tr>';
    return;
  }

  tbody.innerHTML = rows
    .slice(0, 30)
    .map((s) => {
      const outcomeCls =
        s.outcomeLabel === 'ĂN' ? 'outcome-win' : s.outcomeLabel === 'HÒA' ? 'outcome-even' : 'outcome-loss';
      const net = Number(s.netAmount ?? 0);
      const netClass = net > 0 ? 'net-pos' : net < 0 ? 'net-neg' : '';
      const syms = Array.isArray(s.symbolsPresent) && s.symbolsPresent.length > 0
        ? s.symbolsPresent.slice(0, 5).join(', ')
        : (s.scatterCount > 0 ? `Scatter x${s.scatterCount}` : '—');
      return `
        <tr>
          <td class="num">#${fmtNum(s.spinIndex)}</td>
          <td class="num">${fmtMoney(s.betAmount)}</td>
          <td><span class="outcome-pill ${outcomeCls}">${escapeHtml(s.outcomeLabel || 'KHÔNG ĂN')}</span></td>
          <td class="num">${fmtMoney(s.winAmount)}</td>
          <td class="num ${netClass}">${net >= 0 ? '+' : ''}${fmtMoney(net)}</td>
          <td>${escapeHtml(syms)}</td>
        </tr>
      `;
    })
    .join('');
}

function renderAll(payload) {
  if (!payload) return;
  state.analysis = payload;
  const session = payload.session || state.sessions.find((s) => s.sessionId === state.activeSessionId);
  renderQuickDecisionHero(session, payload);
  renderNextSpinForecast(payload);
  renderSymbolWinRates(payload);
  renderSpinHistory(payload);
  renderSessionInfo(session, payload);
  renderDecision(payload);
  renderSymbolTable(payload);
  renderBuyBonus(payload);
  renderActiveChart();
}

function renderGamesFooter(games) {
  const container = $('gamesCards');
  if (!Array.isArray(games) || games.length === 0) {
    container.innerHTML = '<span class="muted-text">Chưa có dữ liệu game nào được ghi nhận.</span>';
    return;
  }
  container.innerHTML = games
    .map((g) => `
      <div class="game-card">
        <strong>${escapeHtml(g.gameName || g.gameId)}</strong>
        <span class="muted-text">ID: ${escapeHtml(g.gameId)} • Phiên: ${fmtNum(g.sessionCount ?? 0)}</span>
        <span class="mono">Vòng quay: ${fmtNum(g.totalSpins ?? 0)} | RTP: ${g.observedRtpPct !== undefined ? fmtPct(g.observedRtpPct, 2) : '—'}</span>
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
    .map((s) => `<option value="${escapeHtml(s.sessionId)}">${escapeHtml(s.gameName)} (${s.totalSpins} vòng)</option>`)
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

async function loadGames() {
  try {
    const data = await apiJson('/api/games');
    renderGamesFooter(data.games || []);
  } catch (err) {
    logEvent(`Lỗi tải danh sách game: ${err.message}`, 'alert');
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
    if (urls.length > 0) {
      el.textContent = urls.join('  •  ');
    } else {
      el.textContent = `http://127.0.0.1:${data.port || 3456} (chưa thấy IP Wi-Fi/Hotspot LAN)`;
    }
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
    logEvent(`Phiên mới: ${data.session?.gameName || data.sessionId}`, 'info');
    await refreshSessionsDropdown(data.sessionId);
    if (data.analysis) renderAll(data.analysis);
    loadGames();
  });

  es.addEventListener('spin_update', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.sessionId === state.activeSessionId || !state.activeSessionId) {
      state.activeSessionId = data.sessionId;
      if (data.analysis) renderAll(data.analysis);
      const obs = data.observation;
      if (obs) {
        logEvent(
          `Vòng #${obs.spinIndex} [${obs.source || 'api'}]: Cược ${fmtNum(obs.betAmount)} → Thắng ${fmtNum(obs.winAmount)} | Scatter: ${obs.scatterCount ?? 0}`,
          'spin',
        );
      }
    }
    refreshSessionsDropdown(state.activeSessionId).catch(() => {});
  });

  es.addEventListener('scatter_alert', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    logEvent(`CẢNH BÁO SCATTER: ${data.message || 'Phát hiện Scatter / chuỗi vắng đáng chú ý'}`, 'alert');
  });

  es.addEventListener('symbol_stats', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    if (data.sessionId === state.activeSessionId) {
      if (data.perSymbolStats) renderSymbolWinRates(data);
      if (data.nextSpinForecast) renderNextSpinForecast(data);
    }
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
      $('ocrReadSpinState').textContent = data.state;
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

    const gameHint = $('liveGameHint').value;
    const roiPresetKey = $('liveRoiPreset').value;
    const catalog = GAME_CATALOG[gameHint];
    const roiOverrides = ROI_PRESETS[roiPresetKey] || undefined;

    const payload = {
      sessionId: state.activeSessionId || undefined,
      platform: 'windows',
      format: 'png',
      width,
      height,
      frameBase64,
      windowTitle: catalog?.windowTitle || (gameHint !== 'auto' ? gameHint : 'Live Browser Game'),
      gameHint: gameHint !== 'auto' ? gameHint : undefined,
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

    const gameLabel = res.game?.gameName || res.game?.gameId || 'Chưa rõ game';
    $('liveCaptureInfo').textContent = `Đã đọc #${state.framesSent} khung (${width}x${height}) • Game: ${gameLabel} • Trạng thái: ${res.state}`;
  } catch (err) {
    $('liveCaptureInfo').textContent = `Cảnh báo đọc khung hình: ${err.message}`;
  } finally {
    state.captureInFlight = false;
  }
}

async function startScreenCapture() {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    logEvent('Trình duyệt không hỗ trợ getDisplayMedia(). Hãy dùng nhập nhanh 1 vòng hoặc Windows Overlay.', 'alert');
    return;
  }

  try {
    const hint = $('liveGameHint').value;
    if (hint !== 'auto' && !state.activeSessionId) {
      await ensureActiveSession(hint);
    }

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
    tag.textContent = 'Đang đọc màn hình mỗi 700ms';
    tag.className = 'tag tag-ok';

    const [track] = stream.getVideoTracks();
    if (track) {
      track.addEventListener('ended', () => stopScreenCapture());
    }

    state.captureTimer = setInterval(() => {
      captureAndSendLiveFrame();
    }, 700);
    logEvent('Đã bật chia sẻ màn hình real-time (700ms/khung).', 'info');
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
  tag.textContent = 'Đã dừng chia sẻ màn hình';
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
    subtitle.textContent = 'Tự động quét cửa sổ Web Game đang tạm dừng. Nhấn "Bật tự động quét" để tiếp tục.';
    attachedTag.textContent = 'Chưa khóa cửa sổ';
    attachedTag.className = 'tag tag-muted';
    toggleBtn.textContent = 'Bật tự động quét';
  } else if (status.attachedWindow?.title) {
    badge.textContent = 'Đã khóa cửa sổ Game';
    badge.className = 'tag tag-ok';
    subtitle.textContent = `Đã khóa vào cửa sổ: ${status.attachedWindow.title} • Tự động ghi dữ liệu`;
    attachedTag.textContent = `Đang đọc: ${status.attachedWindow.title.slice(0, 32)}`;
    attachedTag.className = 'tag tag-ok';
    toggleBtn.textContent = 'Tạm dừng tự động quét';
  } else {
    badge.textContent = 'Đang quét cửa sổ...';
    badge.className = 'tag tag-warn';
    subtitle.textContent = 'Đang tự động quét cửa sổ Web Game... Chỉ cần mở tab/cửa sổ game trên Windows.';
    attachedTag.textContent = 'Chưa tìm thấy cửa sổ game';
    attachedTag.className = 'tag tag-warn';
    toggleBtn.textContent = 'Tạm dừng tự động quét';
  }

  const readout = status.liveReadout || {};
  $('ocrReadBalance').textContent =
    readout.balance !== null && readout.balance !== undefined ? fmtMoney(readout.balance) : '—';
  $('ocrReadBet').textContent =
    readout.betAmount !== null && readout.betAmount !== undefined ? fmtMoney(readout.betAmount) : '—';
  $('ocrReadWin').textContent =
    readout.winAmount !== null && readout.winAmount !== undefined ? fmtMoney(readout.winAmount) : '—';
  $('ocrReadSpinState').textContent = readout.spinState || 'IDLE';

  const winSelect = $('watcherWindowSelect');
  const windows = Array.isArray(status.detectedWindows) ? status.detectedWindows : [];
  const currentVal = winSelect.value;
  winSelect.innerHTML = [
    '<option value="">Tự động chọn cửa sổ game tốt nhất</option>',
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
    $('watcherHeartbeatInfo').textContent = `Quét nền: ${status.framesProcessed ?? 0} khung • Tự ghi ${status.spinsIngested ?? 0} vòng quay • Phiên: ${status.sessionId || 'chờ game'}`;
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
        gameHint: $('liveGameHint').value !== 'auto' ? $('liveGameHint').value : undefined,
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
        gameHint: $('liveGameHint').value !== 'auto' ? $('liveGameHint').value : null,
      }),
    });
    renderWatcherStatus(data);
  } catch (err) {
    logEvent(`Lỗi chọn cửa sổ game: ${err.message}`, 'alert');
  }
}

// --- Session Creation & Replay ---

async function ensureActiveSession(preferredGameId = null) {
  if (state.activeSessionId) return state.activeSessionId;

  const catalogGame = preferredGameId && GAME_CATALOG[preferredGameId];
  let gameId;
  let gameName;
  let provider;
  let theoreticalRtp;
  let hasBuyFeature;

  if (catalogGame) {
    ({ gameId, gameName, provider, theoreticalRtp, hasBuyFeature } = catalogGame);
  } else {
    const preset = $('inputGamePreset')?.value?.split('|') || [];
    if (preset.length >= 4) {
      [gameId, gameName, provider, theoreticalRtp, hasBuyFeature] = preset;
      theoreticalRtp = Number(theoreticalRtp);
      hasBuyFeature = hasBuyFeature === 'true';
    } else {
      ({ gameId, gameName, provider, theoreticalRtp, hasBuyFeature } = GAME_CATALOG['universal-slot']);
    }
  }

  const bankroll = Number($('inputBankroll').value) || 100000;
  const baseBet = Number($('inputBaseBet').value) || 1000;
  const res = await apiJson('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({
      gameId,
      gameName,
      provider,
      bankroll,
      baseBet,
      theoreticalRtp,
      hasBuyFeature,
    }),
  });
  await refreshSessionsDropdown(res.session.sessionId);
  renderAll(res.analysis);
  return res.session.sessionId;
}

function generateRealisticSpin(session, spinIndex) {
  const bet = session.baseBet || 1000;
  const r = Math.random();
  let win = 0;
  let scatterCount = 0;
  let wildCount = 0;
  let bonusCount = 0;
  let freeSpinCount = 0;

  if (r < 0.025) {
    scatterCount = 3;
    freeSpinCount = 10;
    win = bet * (12 + Math.floor(Math.random() * 25));
  } else if (r < 0.09) {
    scatterCount = Math.random() < 0.5 ? 1 : 2;
    win = Math.random() < 0.4 ? Math.round(bet * 1.5) : 0;
  } else if (r < 0.31) {
    wildCount = Math.random() < 0.35 ? 1 : 0;
    win = Math.round(bet * (0.4 + Math.random() * 2.8));
  }
  if (r > 0.985) {
    bonusCount = 1;
    win = Math.max(win, bet * 18);
  }

  const grid = Array.from({ length: 3 }, (_, row) =>
    Array.from({ length: 5 }, (_, col) => {
      if (row === 1 && col < scatterCount) return 'Scatter';
      if (row === 0 && col < wildCount) return 'Wild';
      if (row === 2 && col < bonusCount) return 'Bonus';
      return `S${1 + Math.floor(Math.random() * 6)}`;
    }),
  );

  const symbolsDetected = {};
  for (const row of grid) {
    for (const sym of row) {
      symbolsDetected[sym] = (symbolsDetected[sym] || 0) + 1;
    }
  }

  const balanceBefore = session.currentBankroll ?? session.initialBankroll ?? 100000;
  const balanceAfter = Math.max(0, balanceBefore - bet + win);

  return {
    sessionId: session.sessionId,
    gameId: session.gameId,
    gameName: session.gameName,
    provider: session.provider || 'PG Soft',
    spinIndex,
    timestamp: Date.now(),
    betAmount: bet,
    winAmount: win,
    balanceBefore,
    balanceAfter,
    reelGrid: grid,
    symbolsDetected,
    scatterCount,
    wildCount,
    bonusCount,
    freeSpinCount,
    isFreeSpin: false,
    buyFeatureCost: 0,
    isBuyFeature: false,
    recognitionConfidence: 0.96,
    source: 'replay',
  };
}

async function runReplaySpins(count) {
  if (state.replayRunning) return;
  state.replayRunning = true;
  try {
    const sessionId = await ensureActiveSession();
    for (let i = 0; i < count; i += 1) {
      const detail = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}`);
      const session = detail.session;
      if (session.currentBankroll < session.baseBet) {
        logEvent('Số dư không đủ cho vòng cược tiếp theo — dừng replay.', 'stop');
        break;
      }
      const nextIndex = (session.totalSpins || 0) + 1;

      const predRes = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/predict`, {
        method: 'POST',
        body: JSON.stringify({ betAmount: session.baseBet, spinIndex: nextIndex }),
      });

      const obs = generateRealisticSpin(session, nextIndex);
      obs.predictionId = predRes.prediction?.predictionId;
      const spinRes = await apiJson(`/api/sessions/${encodeURIComponent(sessionId)}/spins`, {
        method: 'POST',
        body: JSON.stringify(obs),
      });
      renderAll(spinRes.analysis);
      if (count > 1) {
        await new Promise((r) => setTimeout(r, 40));
      }
    }
    loadGames();
  } catch (err) {
    logEvent(`Lỗi replay: ${err.message}`, 'alert');
  } finally {
    state.replayRunning = false;
  }
}

async function sendSyntheticVisionFrame() {
  try {
    const sessionId = await ensureActiveSession();
    const width = 320;
    const height = 180;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#104e38';
    ctx.fillRect(16, 4, 288, 14);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 14px monospace';
    ctx.fillText('BET 1000  WIN 2500  BAL 101500', 24, 155);

    const imgData = ctx.getImageData(0, 0, width, height).data;
    const bytes = new Uint8Array(imgData.buffer);
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    const frameBase64 = btoa(binary);

    const res = await apiJson('/api/vision/frame', {
      method: 'POST',
      body: JSON.stringify({
        sessionId,
        platform: 'windows',
        format: 'rgba',
        width,
        height,
        windowTitle: 'PG Soft - Mahjong Ways 2',
        gameHint: 'PG-Mahjong',
        frameBase64,
        timestamp: new Date().toISOString(),
      }),
    });
    logEvent(
      `Vision frame processed (${res.state}) • Game: ${res.game?.gameId || 'unknown'}`,
      'info',
    );
  } catch (err) {
    logEvent(`Lỗi gửi Vision frame: ${err.message}`, 'alert');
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
          : state.activeChart === 'scatter'
            ? 'chartPaneScatter'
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
    const [gameId, gameName, provider, theo, hasBuy] = $('inputGamePreset').value.split('|');
    const bankroll = Number($('inputBankroll').value) || 100000;
    const baseBet = Number($('inputBaseBet').value) || 1000;
    try {
      const res = await apiJson('/api/sessions', {
        method: 'POST',
        body: JSON.stringify({
          gameId,
          gameName,
          provider,
          bankroll,
          baseBet,
          theoreticalRtp: Number(theo),
          hasBuyFeature: hasBuy === 'true',
        }),
      });
      await refreshSessionsDropdown(res.session.sessionId);
      renderAll(res.analysis);
      loadGames();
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

  $('btnLoadGames').addEventListener('click', loadGames);
  $('btnReplay1').addEventListener('click', () => runReplaySpins(1));
  $('btnReplay10').addEventListener('click', () => runReplaySpins(10));
  $('btnReplay40').addEventListener('click', () => runReplaySpins(40));
  $('btnVisionTest').addEventListener('click', sendSyntheticVisionFrame);
}

async function bootstrap() {
  initEvents();
  connectSse();
  await Promise.all([refreshSessionsDropdown(), loadGames(), loadBacktest(), refreshWatcherStatus(), loadNetworkInfo()]);
  if (state.activeSessionId) {
    await loadSessionAnalysis(state.activeSessionId);
  }
  logEvent('Dashboard sẵn sàng quan sát tự động thời gian thực.', 'info');
}

bootstrap().catch((err) => logEvent(`Khởi tạo thất bại: ${err.message}`, 'alert'));
