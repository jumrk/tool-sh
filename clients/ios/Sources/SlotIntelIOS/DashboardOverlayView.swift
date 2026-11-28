#if canImport(SwiftUI)
import SwiftUI

/// SwiftUI live Baccarat AI observation dashboard for iPhone & Companion view.
/// Surfaces Table + Shoe/Hand + Balance + Bet header, 3-Card Quick Decision Hero,
/// Bead Plate + Big Road + 3 Derived Roads, Next-Hand 8-Deck Probabilities, and Hand History.
public struct DashboardOverlayView: View {
    public let snapshot: AnalysisSnapshot
    public let isStreaming: Bool

    public init(snapshot: AnalysisSnapshot, isStreaming: Bool = true) {
        self.snapshot = snapshot
        self.isStreaming = isStreaming
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            headerRow
            quickDecisionHero
            geminiAdvisorCard
            nextHandForecastCard
            roadmapCard
            handHistoryCard
            riskSection
            disclaimerBanner
        }
        .padding(14)
        .background(Color(red: 0.07, green: 0.09, blue: 0.14))
        .cornerRadius(16)
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .stroke(Color.white.opacity(0.12), lineWidth: 1)
        )
    }

    private var headerRow: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                ZStack {
                    RoundedRectangle(cornerRadius: 8)
                        .fill(
                            LinearGradient(
                                colors: [Color(red: 0.08, green: 0.16, blue: 0.28), Color(red: 0.12, green: 0.28, blue: 0.42)],
                                startPoint: .topLeading,
                                endPoint: .bottomTrailing
                            )
                        )
                        .frame(width: 30, height: 30)
                        .overlay(
                            RoundedRectangle(cornerRadius: 8)
                                .stroke(Color.cyan.opacity(0.55), lineWidth: 1)
                        )
                    Image(systemName: "diamond.fill")
                        .font(.system(size: 13, weight: .bold))
                        .foregroundColor(.yellow)
                }

                VStack(alignment: .leading, spacing: 2) {
                    Text("SLOT INTEL • BACCARAT AI (CHỈ QUAN SÁT)")
                        .font(.caption2.weight(.bold))
                        .foregroundColor(.gray)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text(snapshot.session?.resolvedTableName ?? "Chưa nhận diện bàn Baccarat")
                        .font(.headline)
                        .foregroundColor(.white)
                        .lineLimit(2)
                        .minimumScaleFactor(0.85)
                }
                Spacer(minLength: 6)
                HStack(spacing: 5) {
                    Circle()
                        .fill(isStreaming ? Color.green : Color.orange)
                        .frame(width: 8, height: 8)
                    Text("\(snapshot.session?.resolvedHandCount ?? 0) ván")
                        .font(.caption.weight(.semibold))
                        .foregroundColor(.white.opacity(0.85))
                        .lineLimit(1)
                }
            }

            HStack(spacing: 10) {
                Text("Số dư: \(StateFormatter.formatCurrency(snapshot.session?.currentBankroll))")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(.mint)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                Spacer(minLength: 6)
                Text("Cược: \(StateFormatter.formatCurrency(snapshot.session?.currentBet ?? snapshot.recommendation?.currentBet))")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(.white.opacity(0.85))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
        }
    }

    private var quickDecisionHero: some View {
        let rec = snapshot.recommendation
        let simple = snapshot.resolvedSimpleDecision
        let betAction = simple?.betAction ?? (rec?.parsedStatus.rawValue ?? RecommendationStatus.pauseObserve.rawValue)
        let recAmount = simple?.recommendedBetAmount ?? rec?.suggestedBet ?? rec?.currentBet
        let minSafe = simple?.safeBetRange?.min
        let maxSafe = simple?.safeBetRange?.max
        let evSummary = simple?.evSummary ?? "EV: B -1.06% | P -1.24% | Tránh Hòa (-14.36%)"
        let reasonText = simple?.plainReason ?? rec?.reason ?? "Ưu tiên Nhà Cái (1.06% House Edge) hoặc đứng ngoài giữ vốn."

        return VStack(alignment: .leading, spacing: 8) {
            Text("QUYẾT ĐỊNH NHANH BACCARAT")
                .font(.caption2.weight(.bold))
                .foregroundColor(.cyan)

            VStack(alignment: .leading, spacing: 4) {
                Text("1. Đặt Nhà Cái / Nhà Con / Đứng ngoài?")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                Text(betAction)
                    .font(.title3.weight(.bold))
                    .foregroundColor(.white)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 8)
                    .background(colorForAction(betAction, fallbackStatus: rec?.parsedStatus ?? .pauseObserve))
                    .cornerRadius(10)
                Text(reasonText)
                    .font(.caption)
                    .foregroundColor(.white.opacity(0.85))
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("2. Đặt bao nhiêu tiền / ván?")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.75))
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text("\(StateFormatter.formatCurrency(recAmount))")
                        .font(.title3.weight(.bold))
                        .foregroundColor(.green)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                Spacer(minLength: 6)
                VStack(alignment: .trailing, spacing: 2) {
                    Text("Vùng an toàn (≤2% vốn)")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.65))
                    Text("\(StateFormatter.formatCurrency(minSafe)) – \(StateFormatter.formatCurrency(maxSafe))")
                        .font(.caption.weight(.semibold))
                        .foregroundColor(.white)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.06))
            .cornerRadius(10)

            VStack(alignment: .leading, spacing: 3) {
                Text("3. So sánh EV & Cảnh báo Cửa Hòa")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                Text(evSummary)
                    .font(.caption.weight(.bold))
                    .foregroundColor(.orange)
                    .fixedSize(horizontal: false, vertical: true)
                if let tieWarn = snapshot.evComparison?.tieWarning {
                    Text(tieWarn)
                        .font(.caption2)
                        .foregroundColor(.red.opacity(0.9))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.06))
            .cornerRadius(10)
        }
    }

    @ViewBuilder
    private var geminiAdvisorCard: some View {
        if let gemini = snapshot.geminiAdvisor {
            VStack(alignment: .leading, spacing: 6) {
                HStack(spacing: 6) {
                    Image(systemName: "sparkles")
                        .font(.caption.weight(.bold))
                        .foregroundColor(.purple)
                    Text("CỐ VẤN AI GEMINI")
                        .font(.caption2.weight(.bold))
                        .foregroundColor(.purple)
                    Spacer(minLength: 4)
                    if let side = gemini.suggestedSide, gemini.enabled {
                        Text("\(side == "P" ? "P" : "B") • \(StateFormatter.formatConfidence(gemini.confidence))")
                            .font(.caption2.weight(.bold))
                            .foregroundColor(.white)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2)
                            .background(side == "P" ? Color.blue.opacity(0.8) : Color.red.opacity(0.8))
                            .cornerRadius(5)
                    } else if let st = gemini.status {
                        Text(st.uppercased())
                            .font(.caption2.weight(.bold))
                            .foregroundColor(.orange)
                    }
                }

                if let model = gemini.model, !model.isEmpty {
                    Text("Model: \(model) • Trạng thái: \(gemini.status ?? "ready")")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.65))
                        .lineLimit(1)
                }

                if let pattern = gemini.patternRead, !pattern.isEmpty {
                    Text("Đọc cầu: \(pattern)")
                        .font(.caption.weight(.semibold))
                        .foregroundColor(.cyan)
                        .fixedSize(horizontal: false, vertical: true)
                }

                if let reason = gemini.vietnameseReason, !reason.isEmpty {
                    Text("Lý do: \(reason)")
                        .font(.caption)
                        .foregroundColor(.white.opacity(0.88))
                        .fixedSize(horizontal: false, vertical: true)
                }

                Text(gemini.caution?.isEmpty == false ? "\(gemini.caution!) • Không đảm bảo trúng" : "Không đảm bảo trúng — chỉ hỗ trợ đọc cầu & EV.")
                    .font(.caption2)
                    .foregroundColor(.orange.opacity(0.9))
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(10)
            .background(Color.purple.opacity(0.10))
            .cornerRadius(10)
            .overlay(
                RoundedRectangle(cornerRadius: 10)
                    .stroke(Color.purple.opacity(0.35), lineWidth: 1)
            )
        } else {
            HStack(spacing: 6) {
                Image(systemName: "sparkles")
                    .font(.caption)
                    .foregroundColor(.purple.opacity(0.8))
                Text("Cố vấn AI Gemini: Vào Cài đặt → Trợ lý AI Gemini để nhập key & bật phân tích cầu.")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.65))
                    .fixedSize(horizontal: false, vertical: true)
            }
            .padding(9)
            .background(Color.white.opacity(0.04))
            .cornerRadius(10)
        }
    }

    @ViewBuilder
    private var nextHandForecastCard: some View {
        let forecast = snapshot.nextHandForecast ?? NextHandForecastPayload()
        VStack(alignment: .leading, spacing: 6) {
            Text("DỰ ĐOÁN XÁC SUẤT VÁN TỚI (8 BỘ BÀI)")
                .font(.caption2.weight(.bold))
                .foregroundColor(.cyan)

            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Nhà Cái (B)")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.7))
                    Text(StateFormatter.formatPercentage(forecast.bankerProbPct))
                        .font(.headline.weight(.bold))
                        .foregroundColor(.red)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                Spacer(minLength: 4)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Nhà Con (P)")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.7))
                    Text(StateFormatter.formatPercentage(forecast.playerProbPct))
                        .font(.headline.weight(.bold))
                        .foregroundColor(.blue)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                Spacer(minLength: 4)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Hòa (T)")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.7))
                    Text(StateFormatter.formatPercentage(forecast.tieProbPct))
                        .font(.headline.weight(.bold))
                        .foregroundColor(.green)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                }
                Spacer(minLength: 4)
                VStack(alignment: .trailing, spacing: 2) {
                    Text("Brier")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.7))
                    Text(forecast.calibrationBrierScore.map { String(format: "%.3f", $0) } ?? "--")
                        .font(.subheadline.weight(.semibold))
                        .foregroundColor(.white)
                        .lineLimit(1)
                }
            }

            if let note = forecast.uncertaintyNote {
                Text(note)
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.68))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(10)
        .background(Color.white.opacity(0.05))
        .cornerRadius(10)
    }

    @ViewBuilder
    private var roadmapCard: some View {
        if let road = snapshot.roadmap {
            VStack(alignment: .leading, spacing: 6) {
                Text("BẢNG CẦU TRỰC QUAN (BEAD PLATE & 3 ĐƯỜNG PHỤ)")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.yellow)

                HStack(spacing: 10) {
                    Text("B: \(road.bankerCount)")
                        .font(.caption.weight(.bold))
                        .foregroundColor(.red)
                    Text("P: \(road.playerCount)")
                        .font(.caption.weight(.bold))
                        .foregroundColor(.blue)
                    Text("T: \(road.tieCount)")
                        .font(.caption.weight(.bold))
                        .foregroundColor(.green)
                    Spacer()
                    if let side = road.currentStreakSide, road.currentStreakLength > 0 {
                        Text("Bệt \(side) × \(road.currentStreakLength)")
                            .font(.caption.weight(.semibold))
                            .foregroundColor(.yellow)
                    }
                }

                if !road.beadPlate.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 4) {
                            ForEach(Array(road.beadPlate.suffix(18).enumerated()), id: \.offset) { _, sym in
                                Text(sym)
                                    .font(.caption2.weight(.bold))
                                    .foregroundColor(.white)
                                    .frame(width: 20, height: 20)
                                    .background(sym == "B" ? Color.red : (sym == "P" ? Color.blue : Color.green))
                                    .clipShape(Circle())
                            }
                        }
                    }
                }

                Text("Big Eye: \(road.bigEyeBoy.suffix(8).joined()) • Small: \(road.smallRoad.suffix(8).joined()) • Cockroach: \(road.cockroachPig.suffix(8).joined())")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                    .lineLimit(1)
                    .minimumScaleFactor(0.75)

                if let note = road.patternNote {
                    Text(note)
                        .font(.caption2)
                        .foregroundColor(.cyan.opacity(0.85))
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.05))
            .cornerRadius(10)
        }
    }

    @ViewBuilder
    private var handHistoryCard: some View {
        let history = snapshot.handHistory ?? []
        if !history.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text("LỊCH SỬ TỪNG VÁN BACCARAT")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.mint)

                ForEach(Array(history.prefix(10).enumerated()), id: \.offset) { _, hand in
                    HStack(spacing: 6) {
                        Text("#\(hand.handIndex) • Ra \(hand.outcome)")
                            .font(.caption.weight(.bold))
                            .foregroundColor(hand.outcome == "B" ? .red : (hand.outcome == "P" ? .blue : .green))
                            .lineLimit(1)
                        if let betSide = hand.betSide {
                            Text("(Đặt \(betSide))")
                                .font(.caption2)
                                .foregroundColor(.white.opacity(0.75))
                        }
                        Spacer(minLength: 4)
                        Text(hand.outcomeLabel)
                            .font(.caption2.weight(.bold))
                            .foregroundColor(hand.netAmount > 0 ? .green : (hand.netAmount < 0 ? .orange : .white))
                        Text("\(hand.netAmount >= 0 ? "+" : "")\(StateFormatter.formatCurrency(hand.netAmount))")
                            .font(.caption2.weight(.semibold))
                            .foregroundColor(hand.netAmount >= 0 ? .green : .orange)
                            .lineLimit(1)
                    }
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.05))
            .cornerRadius(10)
        }
    }

    private var riskSection: some View {
        let risk = snapshot.resolvedRisk
        return VStack(alignment: .leading, spacing: 4) {
            Text("Độ tin cậy: \(StateFormatter.formatConfidence(snapshot.recommendation?.confidence)) | Mẫu: \(snapshot.recommendation?.dataAdequacy ?? "Chưa đủ")")
                .font(.caption)
                .foregroundColor(.mint)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            if let warning = risk?.resolvedWarning ?? snapshot.recommendation?.expectedRisk {
                Text("Quản trị vốn: \(warning)")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(risk?.isStopTriggered == true ? .red : .orange)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var disclaimerBanner: some View {
        Text("Công cụ chỉ quan sát màn hình — không tự đặt cược, không gấp thếp Martingale, và không đảm bảo thắng chắc chắn.")
            .font(.caption2)
            .foregroundColor(.gray)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func colorForAction(_ action: String, fallbackStatus: RecommendationStatus) -> Color {
        let upper = action.uppercased()
        if upper.contains("DỪNG") { return Color.red }
        if upper.contains("NHÀ CÁI") || upper.contains("(B)") { return Color(red: 0.78, green: 0.18, blue: 0.22) }
        if upper.contains("NHÀ CON") || upper.contains("(P)") { return Color(red: 0.14, green: 0.42, blue: 0.85) }
        if upper.contains("ĐỨNG NGOÀI") || upper.contains("QUAN SÁT") { return Color.orange }
        switch fallbackStatus {
        case .betBanker: return Color(red: 0.78, green: 0.18, blue: 0.22)
        case .betPlayer: return Color(red: 0.14, green: 0.42, blue: 0.85)
        case .pauseObserve: return Color.orange
        case .stopSession: return Color.red
        }
    }
}
#endif
