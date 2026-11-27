# SlotIntel Cross-Platform Observation Architecture & Platform Limits

> **Scope & Design Principle:** SlotIntel is a **strictly observation-only** telemetry, statistical analysis, and bankroll-risk decision support system. It **never** injects mouse/keyboard/touch events, **never** automates bets, **never** inspects or interferes with game RNG internals, and **never** bypasses operating-system security boundaries.

---

## 1. Stage 1 Research: Slot RNG Independence & Gambler's Fallacy

### 1.1 Independent Random Number Generation (RNG)
Certified modern video slot machines determine each spin's outcome on the game server using a cryptographically strong pseudo-random number generator (CSPRNG) seeded continuously from hardware entropy sources. Key mathematical properties:

1. **Statistical Independence ($X_t \perp\!\!\!\perp X_1, \dots, X_{t-1}$):**
   Each spin $t$ maps fresh random draws to virtual reel stops. The probability of landing $k$ Scatter symbols or triggering a Free Spin round on spin $t$ is invariant to what occurred on spins $1 \dots t-1$.
2. **Geometric Memorylessness:**
   If the single-spin Scatter trigger probability is $p$, the waiting time $T$ until the next trigger follows a Geometric($p$) distribution:
   $$P(T > n + k \mid T > n) = P(T > k) = (1 - p)^k$$
   A "Scatter drought" of $n$ spins without a Scatter does **not** increase the probability of a Scatter on spin $n+1$.
3. **Observed vs. Theoretical vs. Indeterminable Factors:**
   - **Theoretical metrics** (published RTP, theoretical Scatter hit rate) reflect infinite-horizon expectations ($N \to \infty$), not short-session guarantees.
   - **Observed metrics** (empirical RTP, Scatter drought, hit rate, max drawdown) describe **past variance** in the current sample, accompanied by Wilson/normal confidence intervals and standard error ($\sigma / \sqrt{N}$).
   - **Indeterminable factors** (server RNG state, dynamic reel strip weights if undisclosed, exact remaining session variance) are explicitly flagged in every recommendation payload so users never mistake descriptive statistics for deterministic foresight.

### 1.2 Why Gambler's Fallacy & "Sắp Nổ Scatter" Fail
- **No "Due" Payouts:** Believing a slot is *"sắp nổ Scatter"* after a long dry streak is the classic Gambler's Fallacy. `@slot-intel/core` runs a formal binomial / runs / memorylessness hypothesis test on observed Scatter spacing; absent extraordinary structural anomalies ($p < 0.01$ with adequate sample size), the verdict explicitly states that no statistical evidence supports an imminent Scatter.
- **Why Naive Martingale Fails:** Doubling or escalating bet size after losses does not alter per-spin expected value ($\text{EV} = \text{Bet} \times (\text{RTP} - 1) < 0$), but exponentially increases tail-risk drawdown and probability of ruin against finite bankrolls and table/bet caps.
- **What AI & Statistics Can Actually Optimize:**
  - **Bankroll survival & drawdown control** (stop-loss triggers, fractional bet sizing, rejecting `Buy Feature` when cost exceeds safe bankroll ratio or observed ROI/sample adequacy is insufficient).
  - **Strict per-game isolation (`gameId`)**: Statistics and calibration profiles from `PG-Mahjong` are never mixed into `JILI-SuperAce` or `PP-Gates`.
  - **Pre-outcome calibration:** Every prediction is logged *before* spin outcome observation (`logPrediction`) and reconciled *after* the spin lands, tracking Brier score and Expected Calibration Error (ECE).

---

## 2. System Architecture & Module Diagram

```mermaid
flowchart LR
    subgraph Clients["Observation-Only Platform Clients"]
        WIN["Windows Client<br/>EnumWindows + PrintWindow/BitBlt<br/>FloatingOverlayForm (WS_EX_TRANSPARENT)"]
        IOS["iOS Client<br/>ReplayKit RPBroadcastSampleHandler<br/>VisionOcrAnalyzer + SwiftUI"]
        AND["Android Client<br/>MediaProjection + VirtualDisplay<br/>GameOverlayService + Compose"]
    end

    subgraph Server["@slot-intel/server-ui (127.0.0.1:3456)"]
        API["HTTP & SSE Server<br/>POST /api/vision/frame<br/>GET /api/sessions/:id/analysis<br/>GET /api/stream"]
        VIS["@slot-intel/vision<br/>PngCodec + GameDetector<br/>SymbolRecognizer + OcrEngine<br/>SpinDataExtractor FSM"]
        CORE["@slot-intel/core<br/>10 Analytical Engines<br/>SQLite/JSONL + Calibrator"]
        UI["Web Telemetry Dashboard<br/>Real-time SVG/Canvas + Replay"]
    end

    WIN -->|"POST /api/vision/frame (PNG)"| API
    IOS -->|"POST /api/vision/frame (PNG)"| API
    AND -->|"POST /api/vision/frame (PNG)"| API

    API --> VIS
    VIS -->|"Validated SpinObservation"| CORE
    CORE -->|"5 Statuses + Risk + Scatter Stats"| API
    API -->|"SSE: spin_update, scatter_alert, recommendation"| WIN
    API -->|"SSE Stream"| IOS
    API -->|"SSE Stream"| AND
    API --> UI
```

---

## 3. Platform Security Boundaries & Observation Constraints

Each client operates strictly within documented OS permissions and sandbox rules:

| Platform | Capture Mechanism | Overlay / Display Mechanism | Enforced Security Boundaries |
| :--- | :--- | :--- | :--- |
| **Windows 10/11** (`clients/windows/`) | Win32 `EnumWindows`, `GetWindowText`, `PrintWindow` (`PW_RENDERFULLCONTENT`), `BitBlt` fallback (`net6.0-windows` WinForms/GDI) | `FloatingOverlayForm` using `WS_EX_TOPMOST \| WS_EX_TOOLWINDOW \| WS_EX_LAYERED` and toggleable `WS_EX_TRANSPARENT` click-through | - Zero `SendInput` / `mouse_event` / `keybd_event` calls.<br/>- Self-excludes `SlotIntel` windows & system shell chrome.<br/>- Protected DRM/anti-capture surfaces (`SetWindowDisplayAffinity`) are respected, never bypassed. |
| **iOS 16+** (`clients/ios/`) | Apple `ReplayKit` `RPBroadcastSampleHandler` receiving system-consented `CMSampleBuffer` video frames | `DashboardOverlayView` SwiftUI companion / Picture-in-Picture status view fed via App Group defaults & SSE | - Operates strictly inside Apple's Broadcast Upload Extension sandbox (~50 MB memory cap via `CILanczosScaleTransform` downsampling & `BroadcastFrameRateLimiter`).<br/>- Uses public `Vision` (`VNRecognizeTextRequest`) & `CoreImage` only.<br/>- No private APIs, no touch synthesis, no jailbreak hooks. |
| **Android 8+** (`clients/android/`) | User-consented `MediaProjection` + `VirtualDisplay` + `ImageReader` inside `MediaProjectionCaptureService` (`FOREGROUND_SERVICE_MEDIA_PROJECTION`) | `GameOverlayService` using `TYPE_APPLICATION_OVERLAY` with `FLAG_NOT_FOCUSABLE \| FLAG_NOT_TOUCHABLE` + Compose `DashboardScreen` | - Manifest declares `INTERNET`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PROJECTION`, `SYSTEM_ALERT_WINDOW` **only**.<br/>- **Explicitly omits `BIND_ACCESSIBILITY_SERVICE`** and input-injection permissions.<br/>- Requires interactive OS user consent dialog for screen capture (`MediaProjectionManager`) and overlay permission (`SYSTEM_ALERT_WINDOW`). |

---

## 4. Unified `@slot-intel/server-ui` HTTP & SSE API Contract

All three native clients communicate with `http://127.0.0.1:3456` (configurable for LAN testing) using the following contract:

### 4.1 Endpoints

1. **`GET /api/health`**
   - Verifies server availability before starting capture loops.
2. **`POST /api/sessions`**
   - Request: `{ sessionId?, gameId, gameName, provider?, bankroll, baseBet, theoreticalRtp? }`
   - Response: `{ ok, session, analysis }`
3. **`POST /api/vision/frame`**
   - Request:
     ```json
     {
       "sessionId": "optional-session-id",
       "platform": "windows | ios | android",
       "format": "png | rgba",
       "width": 1280,
       "height": 720,
       "frameBase64": "<base64-encoded-frame>",
       "windowTitle": "Mahjong Ways 2 - Google Chrome",
       "gameHint": "PG-MahjongWays2",
       "roiOverrides": { "reelGrid": { "x": 0.12, "y": 0.16, "w": 0.76, "h": 0.62 } },
       "timestamp": "2026-11-27T07:30:00.000Z"
     }
     ```
   - Supports cascade/tumble spin aggregation (`isCascading` / settle debounce) so multi-cascade wins within one paid spin emit a single `SpinObservation`, plus per-game layout metadata (`4-5-5-5-4` for `PG-MahjongWays2`, `6x5` for `PP-Gates`, `5x4` for `JILI-SuperAce`).
   - Response: `{ ok, state, game, extraction, observation?, sessionId?, analysis? }`
4. **`GET /api/sessions/:id/analysis`**
   - Response: `{ ok, session, simpleDecision, recommendation, symbolStats, scatterBonus, buyFeature, rtpVolatility, risk, patternTrend, calibration, analysis }`
   - **`simpleDecision` contract** (surfaced directly at the top of the Web Dashboard and the Windows Floating Overlay HUD):
     ```json
     {
       "betAction": "NÂNG TIỀN | GIẢM TIỀN | GIỮ NGUYÊN | DỪNG CHƠI",
       "recommendedBetAmount": 5000,
       "safeBetRange": { "min": 2000, "max": 10000 },
       "buyBonusDecision": "KHÔNG NÊN MUA HŨ | CHƯA ĐỦ DỮ LIỆU MUA HŨ | CÓ THỂ CÂN NHẮC MUA HŨ | GAME KHÔNG CÓ MUA HŨ",
       "maxSafeBuyPrice": 150000,
       "plainReason": "1-sentence plain-Vietnamese explanation"
     }
     ```
     Games without a Buy Feature (`hasBuyFeature === false`, e.g. PG Mahjong Ways 2) explicitly return `"GAME KHÔNG CÓ MUA HŨ"`.
5. **`GET /api/stream?sessionId=...`** (`text/event-stream`)
   - Server-Sent Events emitted in real time:
     - `connected`
     - `session_started`
     - `vision_state`
     - `spin_update`
     - `symbol_stats`
     - `scatter_alert`
     - `recommendation` (includes `simpleDecision`)

### 4.2 Real-Time Live Observation Workflows

SlotIntel provides two complementary, strictly read-only live observation paths:

1. **Browser `getDisplayMedia()` Capture (`http://127.0.0.1:3456`)**:
   - Click **"Chọn tab/cửa sổ game để AI đọc trực tiếp"** in the web dashboard to grant standard browser screen/tab capture permission.
   - Captures PNG frames every `700ms`, optionally applying a game preset (`Đường Mạt Chược 2`, `Gates of Olympus`, `Super Ace`, or Auto) and `roiOverrides`, and posts frames to `POST /api/vision/frame`.
   - When playing inside a DRM/protected or fullscreen window that blocks screen capture, use the built-in **1-step Manual Quick-Log** bar to submit Bet / Win / Scatter directly to `POST /api/sessions/:id/spins`.
2. **Windows Native Floating Overlay (`clients/windows/launch-overlay.ps1` / `npm run overlay`)**:
   - Run `powershell -ExecutionPolicy Bypass -File clients/windows/launch-overlay.ps1` (or `npm run overlay`) for 1-click startup: the script verifies `http://127.0.0.1:3456/api/health` (auto-starting `@slot-intel/server-ui` if needed) and launches `SlotIntel.Windows`.
   - `WindowCaptureService` enumerates candidate browser/game windows and streams throttled PNG frames (`PrintWindow` / `BitBlt`) while `FloatingOverlayForm` renders the topmost click-through HUD (`WS_EX_TRANSPARENT`) showing the 3 `simpleDecision` answers (`Nâng/Giảm/Giữ/Dừng`, `Quay bao nhiêu tiền/vòng`, `Mua hay Không mua Hũ`) directly above the game window.

### 4.2 Canonical Recommendation Statuses

Every client renders all 5 Vietnamese decision statuses identically:

1. `GIỮ NGUYÊN` — Maintain base bet; continue collecting observations.
2. `GIẢM CƯỢC` — Reduce bet size due to elevated drawdown or variance risk.
3. `CÂN NHẮC TĂNG` — Conservative increase permitted only under strict bankroll & adequacy bounds.
4. `KHÔNG NÊN MUA BONUS` — Buy Feature cost/ROI or remaining bankroll fails safety thresholds.
5. `DỪNG PHIÊN` — Stop-loss or risk-of-ruin boundary triggered; end session immediately.

---

## 5. Client Directory Layout

- `clients/windows/` (`SlotIntel.Windows.csproj`, `Capture/`, `Overlay/`, `Api/`, `Models/`) & `clients/windows.Tests/` (`.NET 6.0` WinForms + xUnit tests)
- `clients/ios/` (`Package.swift`, `Sources/SlotIntelIOS/`, `Tests/SlotIntelIOSTests/`)
- `clients/android/` (`build.gradle.kts`, `src/main/AndroidManifest.xml`, `src/main/java/com/slotintel/android/`, `src/test/java/com/slotintel/android/`)
