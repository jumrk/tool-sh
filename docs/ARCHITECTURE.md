# SlotIntel Cross-Platform Observation Architecture & Baccarat Mathematics

> **Scope & Design Principle:** SlotIntel is a **strictly observation-only** telemetry, statistical analysis, and bankroll-risk decision support system for **8-Deck Punto Banco Baccarat**. It **never** injects mouse/keyboard/touch events, **never** automates bets, **never** guarantees winning outcomes, and **never** bypasses operating-system security boundaries.

---

## 1. Stage 1 Research: 8-Deck Baccarat Mathematics & Honest AI Limits

### 1.1 Exact 8-Deck Probabilities & House Edge (Punto Banco)
Under standard 8-deck (416-card) Punto Banco drawing rules, outcomes are governed by hypergeometric draws without replacement until the cut card:

| Bet Option | Exact 8-Deck Probability | Payout | House Edge / Expected Value (EV) | AI Guidance |
| :--- | :--- | :--- | :--- | :--- |
| **Banker (`B`)** | **45.8597%** (50.68% ex-Tie) | 0.95 : 1 (5% comm.) | **-1.06%** (Super-6: -1.46%) | Default EV-optimal side |
| **Player (`P`)** | **44.6247%** (49.32% ex-Tie) | 1 : 1 | **-1.24%** | Optimal on No-Commission / Super-6 tables |
| **Tie (`T`)** | **9.5156%** | 8 : 1 | **-14.36%** | **Always avoid** (severe negative EV) |

### 1.2 Why Roadmap Patterns Cannot Guarantee Wins
1. **Bead Plate, Big Road & 3 Derived Roads (`Big Eye Boy`, `Small Road`, `Cockroach Pig`)**:
   - Roadmaps summarize **past** outcomes (`B`/`P`/`T` streaks, chops, column symmetry).
   - Because each hand consumes only 4–6 cards out of 416, consecutive hand outcomes exhibit near-zero serial correlation unless specific card ranks (`cardsObserved`) are tracked via **Effect-of-Removal (EOR)** card counting.
   - When only `B/P/T` counts or roadmap pixels are visible (`cardCountingActive: false`), AI transparently uses 8-deck baseline probabilities and explicitly states that neither "theo bệt" (following streaks) nor "bẻ cầu" (fading streaks) guarantees wins on the next hand.
2. **Why Naive Martingale Fails**:
   - Doubling bet size after losses does not alter per-hand negative EV (`-1.06%` / `-1.24%`), but drives exponential bankroll drawdown and rapid ruin against finite bankrolls and table maximum bet limits.
3. **What AI & Risk Management Optimize**:
   - **Strict EV Selection**: Preferring Banker (`-1.06%`) or Player (`-1.24%` on Super-6), while warning against Tie (`-14.36%`) and high-house-edge side bets.
   - **Fractional Sizing & Stop-Loss Protection**: Capping stake sizing (`≤ 2%` of bankroll, `safeBetRange: { min, max }`) and triggering `DỪNG PHIÊN` on drawdown thresholds.
   - **Pre-Outcome Calibration**: Predictions are logged *before* hand outcomes (`logPrediction`) and scored via Brier Score & Expected Calibration Error (ECE).
   - **Table Isolation (`tableId` / `shoeId`)**: Statistics and shoes from Table A never contaminate Table B.

---

## 2. System Architecture & Module Diagram

```mermaid
flowchart LR
    subgraph Clients["Observation-Only Platform Clients"]
        WIN["Windows Client<br/>EnumWindows + PrintWindow/BitBlt<br/>FloatingOverlayForm (WS_EX_TRANSPARENT)"]
        IOS["iOS Client<br/>In-App WKWebView Snapshot + ReplayKit<br/>OnDeviceBaccaratVisionAnalyzer + StandaloneBaccaratEngine"]
        AND["Android Client<br/>MediaProjection + VirtualDisplay<br/>GameOverlayService + Compose"]
    end

    subgraph Server["@slot-intel/server-ui (0.0.0.0:3456)"]
        API["HTTP & SSE Server<br/>POST /api/vision/frame<br/>GET /api/sessions/:id/analysis<br/>GET /api/stream"]
        VIS["@slot-intel/vision<br/>PngCodec + RoadmapRecognizer<br/>OcrEngine + HandDataExtractor"]
        CORE["@slot-intel/core<br/>8-Deck EOR + Roadmap + Derived Roads<br/>Risk Management + SQLite/JSONL"]
        UI["Baccarat Telemetry Dashboard<br/>3 Quick Decisions + Roadmaps + Sample Table"]
    end

    WIN -->|"POST /api/vision/frame (PNG)"| API
    IOS -->|"format: 'ocr' (Remote) OR 100% On-Device Offline"| API
    AND -->|"POST /api/vision/frame (PNG)"| API

    API --> VIS
    VIS -->|"BaccaratHandObservation"| CORE
    CORE -->|"4 Statuses + EV + Roadmap + Risk"| API
    API -->|"SSE: hand_update, roadmap_update, recommendation"| WIN
    API -->|"SSE Stream"| IOS
    API -->|"SSE Stream"| AND
    API --> UI
```

---

## 3. Platform Security Boundaries & Observation Constraints

| Platform | Capture Mechanism | Overlay / Display Mechanism | Enforced Security Boundaries |
| :--- | :--- | :--- | :--- |
| **Windows 10/11** (`clients/windows/`) | Win32 `EnumWindows`, `GetWindowText`, `PrintWindow` (`PW_RENDERFULLCONTENT`), `BitBlt` fallback (`net6.0-windows` WinForms/GDI) | `FloatingOverlayForm` using `WS_EX_TOPMOST \| WS_EX_TOOLWINDOW \| WS_EX_LAYERED` and toggleable `WS_EX_TRANSPARENT` click-through | - Zero `SendInput` / `mouse_event` / `keybd_event` calls.<br/>- Excludes `SlotIntel` / `Slot Intel` / `Baccarat Intel` windows.<br/>- Respects OS DRM / `SetWindowDisplayAffinity`. |
| **iOS 16+** (`clients/ios/`) | In-App `WKWebView.takeSnapshot` (mobile viewport + `WKUIDelegate`) **and** optional `ReplayKit` `RPBroadcastSampleHandler` | Full-screen `TabView` (`WebGameObserverView` + Draggable Mini Pill + `DashboardOverlayView`) | - Public Apple `WebKit`, `ReplayKit`, `Vision` (`VNRecognizeTextRequest`), `CoreGraphics` only.<br/>- Zero JS injection (`evaluateJavaScript` / `WKUserScript`), zero private APIs.<br/>- Dual IPA build (`SlotIntel-unsigned.ipa` plugin-free for Sideloadly + `SlotIntel-with-ReplayKit-unsigned.ipa` for AltStore/Xcode). |
| **Android 8+** (`clients/android/`) | User-consented `MediaProjection` + `VirtualDisplay` + `ImageReader` inside `MediaProjectionCaptureService` (`FOREGROUND_SERVICE_MEDIA_PROJECTION`) | `GameOverlayService` using `TYPE_APPLICATION_OVERLAY` with `FLAG_NOT_FOCUSABLE \| FLAG_NOT_TOUCHABLE` + Compose `DashboardScreen` | - Manifest declares `INTERNET`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MEDIA_PROJECTION`, `SYSTEM_ALERT_WINDOW` **only**.<br/>- **Explicitly omits `BIND_ACCESSIBILITY_SERVICE`** and input-injection permissions. |

---

## 4. Unified `@slot-intel/server-ui` HTTP & SSE API Contract

### 4.1 Endpoints

1. **`GET /api/health` & `GET /api/network`**
   - Verifies server availability and reports reachable LAN IPv4 URLs for iPhone/Android clients.
2. **`POST /api/sessions`**
   - Request: `{ sessionId?, tableId, tableName, provider?, bankroll, baseBet, isCommissionFree? }`
   - Response: `{ ok, session, analysis }`
3. **`POST /api/vision/frame`**
   - Request (`png`/`rgba` or lightweight `ocr`):
     ```json
     {
       "sessionId": "optional-session-id",
       "platform": "windows | ios | android",
       "format": "png | rgba | ocr",
       "width": 1280,
       "height": 720,
       "frameBase64": "<optional for format=ocr>",
       "ocrLines": [{ "text": "B 21", "x": 40, "y": 650, "width": 80, "height": 30 }],
       "windowTitle": "Baccarat C07 - Google Chrome",
       "tableHint": "Baccarat C07",
       "timestamp": "2026-11-28T07:10:00.000Z"
     }
     ```
   - Response: `{ ok, state, table, extraction, observation?, sessionId?, analysis? }`
4. **`GET /api/sessions/:id/analysis`**
   - Response: `{ ok, session, simpleDecision, recommendation, roadmap, evComparison, nextHandForecast, handHistory, risk, analysis }`
   - **`simpleDecision` contract**:
     ```json
     {
       "betSide": "B | P | null",
       "betAction": "ĐẶT NHÀ CÁI (B) | ĐẶT NHÀ CON (P) | ĐỨNG NGOÀI | DỪNG PHIÊN",
       "recommendedBetAmount": 2000,
       "safeBetRange": { "min": 1000, "max": 8000 },
       "evSummary": "EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)",
       "plainReason": "1-sentence plain-Vietnamese explanation"
     }
     ```
5. **`GET /api/stream?sessionId=...`** (`text/event-stream`)
   - Real-time SSE events: `connected`, `session_started`, `vision_state`, `hand_update`, `roadmap_update`, `recommendation`.

### 4.2 Canonical Baccarat Recommendation Statuses

1. `ĐẶT NHÀ CÁI (BANKER)` — Recommend Banker (`-1.06%` House Edge on standard 5% commission tables).
2. `ĐẶT NHÀ CON (PLAYER)` — Recommend Player (`-1.24%` House Edge, optimal on Super-6 / No-Commission tables or favorable EOR).
3. `TẠM DỪNG / QUAN SÁT` — Stand aside to control drawdown or gather initial hands.
4. `DỪNG PHIÊN` — Stop-loss or risk boundary triggered; end session immediately.

---

## 5. Client Directory Layout

- `clients/windows/` (`SlotIntel.Windows.csproj`, `Capture/`, `Overlay/`, `Api/`, `Models/`, `launch-overlay.ps1`) & `clients/windows.Tests/` (`.NET 6.0` WinForms + xUnit tests)
- `clients/ios/` (`Package.swift`, `project.yml`, `App/`, `BroadcastExtension/`, `Sources/SlotIntelIOS/`, `Tests/SlotIntelIOSTests/`, `INSTALL_IPHONE.md`)
- `clients/android/` (`build.gradle.kts`, `src/main/AndroidManifest.xml`, `src/main/java/com/slotintel/android/`, `src/test/java/com/slotintel/android/`)
