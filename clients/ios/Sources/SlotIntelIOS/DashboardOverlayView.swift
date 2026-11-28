#if canImport(SwiftUI)
import SwiftUI

/// SwiftUI live observation dashboard for iPhone & Companion view.
/// Surfaces Game + Balance + Bet header, 3-Card Quick Decision Hero,
/// Next-Spin Empirical Forecast, Per-Symbol Visual Win Rates, and Per-Spin Outcome History.
public struct DashboardOverlayView: View {
    public let snapshot: AnalysisSnapshot
    public let isStreaming: Bool

    public init(snapshot: AnalysisSnapshot, isStreaming: Bool = true) {
        self.snapshot = snapshot
        self.isStreaming = isStreaming
    }

    public var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            headerRow
            quickDecisionHero
            nextSpinForecastCard
            perSymbolStatsCard
            spinHistoryCard
            scatterSection
            rtpAndRiskSection
            disclaimerBanner
        }
        .padding(16)
        .background(Color(red: 0.07, green: 0.09, blue: 0.14))
        .cornerRadius(16)
        .overlay(
            RoundedRectangle(cornerRadius: 16)
                .stroke(Color.white.opacity(0.12), lineWidth: 1)
        )
    }

    private var headerRow: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("SLOT INTEL • iPHONE OBSERVER (READ-ONLY)")
                        .font(.caption2.weight(.bold))
                        .foregroundColor(.gray)
                    Text(snapshot.session?.gameName ?? "Chưa nhận diện trò chơi")
                        .font(.headline)
                        .foregroundColor(.white)
                }
                Spacer()
                HStack(spacing: 6) {
                    Circle()
                        .fill(isStreaming ? Color.green : Color.orange)
                        .frame(width: 8, height: 8)
                    Text("\(snapshot.session?.resolvedSpinCount ?? 0) vòng")
                        .font(.caption.weight(.semibold))
                        .foregroundColor(.white.opacity(0.85))
                }
            }

            HStack(spacing: 12) {
                Text("Số dư: \(StateFormatter.formatCurrency(snapshot.session?.currentBankroll))")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(.mint)
                Spacer()
                Text("Cược hiện tại: \(StateFormatter.formatCurrency(snapshot.session?.currentBet ?? snapshot.recommendation?.currentBet))")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(.white.opacity(0.85))
            }
        }
    }

    private var quickDecisionHero: some View {
        let rec = snapshot.recommendation
        let simple = snapshot.resolvedSimpleDecision
        let betAction = simple?.betAction ?? (rec?.parsedStatus.rawValue ?? RecommendationStatus.keep.rawValue)
        let recAmount = simple?.recommendedBetAmount ?? rec?.suggestedBet ?? rec?.currentBet
        let minSafe = simple?.safeBetRange?.min
        let maxSafe = simple?.safeBetRange?.max
        let buyDecision = simple?.buyBonusDecision ?? "CHƯA ĐỦ DỮ LIỆU MUA HŨ"
        let reasonText = simple?.plainReason ?? rec?.reason ?? "Đang thu thập vòng quay để tính khuyến nghị."

        return VStack(alignment: .leading, spacing: 8) {
            Text("QUYẾT ĐỊNH NHANH CHO BẠN")
                .font(.caption2.weight(.bold))
                .foregroundColor(.cyan)

            VStack(alignment: .leading, spacing: 4) {
                Text("1. Nâng / Giảm / Giữ / Dừng?")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                Text(betAction)
                    .font(.title3.weight(.bold))
                    .foregroundColor(.white)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 8)
                    .background(colorForAction(betAction, fallbackStatus: rec?.parsedStatus ?? .keep))
                    .cornerRadius(10)
                Text(reasonText)
                    .font(.caption)
                    .foregroundColor(.white.opacity(0.85))
            }

            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text("2. Quay bao nhiêu / vòng?")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.75))
                    Text("\(StateFormatter.formatCurrency(recAmount))")
                        .font(.title3.weight(.bold))
                        .foregroundColor(.green)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text("Vùng an toàn")
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.65))
                    Text("\(StateFormatter.formatCurrency(minSafe)) – \(StateFormatter.formatCurrency(maxSafe))")
                        .font(.caption.weight(.semibold))
                        .foregroundColor(.white)
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.06))
            .cornerRadius(10)

            VStack(alignment: .leading, spacing: 2) {
                Text("3. Mua hay Không mua Hũ?")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                HStack {
                    Text(buyDecision)
                        .font(.subheadline.weight(.bold))
                        .foregroundColor(colorForBuyBonus(buyDecision))
                    Spacer()
                    if let maxBuy = simple?.maxSafeBuyPrice, maxBuy > 0 {
                        Text("Tối đa \(StateFormatter.formatCurrency(maxBuy))")
                            .font(.caption)
                            .foregroundColor(.white.opacity(0.8))
                    }
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.06))
            .cornerRadius(10)
        }
    }

    @ViewBuilder
    private var nextSpinForecastCard: some View {
        if let forecast = snapshot.nextSpinForecast {
            VStack(alignment: .leading, spacing: 6) {
                Text("DỰ ĐOÁN LƯỢT TIẾP THEO (THỰC NGHIỆM)")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.cyan)

                HStack {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Xác suất có ăn")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.7))
                        Text(StateFormatter.formatPercentage(forecast.estimatedWinProbPct))
                            .font(.headline.weight(.bold))
                            .foregroundColor(.green)
                    }
                    Spacer()
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Xác suất Scatter")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.7))
                        Text(StateFormatter.formatPercentage(forecast.estimatedScatterProbPct))
                            .font(.headline.weight(.bold))
                            .foregroundColor(.yellow)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 2) {
                        Text("Brier Score")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.7))
                        Text(forecast.calibrationBrierScore.map { String(format: "%.3f", $0) } ?? "--")
                            .font(.subheadline.weight(.semibold))
                            .foregroundColor(.white)
                    }
                }

                if let note = forecast.uncertaintyNote {
                    Text(note)
                        .font(.caption2)
                        .foregroundColor(.white.opacity(0.68))
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.05))
            .cornerRadius(10)
        }
    }

    @ViewBuilder
    private var perSymbolStatsCard: some View {
        let stats = snapshot.perSymbolStats ?? []
        if !stats.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text("TỈ LỆ ĂN CỦA TỪNG HÌNH ẢNH TRONG GAME")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.yellow)

                ForEach(Array(stats.prefix(8).enumerated()), id: \.offset) { _, item in
                    HStack(spacing: 8) {
                        Circle()
                            .fill(colorFromHex(item.colorHex))
                            .frame(width: 10, height: 10)
                        Text(item.symbol)
                            .font(.caption.weight(.semibold))
                            .foregroundColor(.white)
                        Spacer()
                        Text("\(item.appearances) lần")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.75))
                        Text("Ăn \(String(format: "%.0f%%", item.winRateWhenPresentPct))")
                            .font(.caption.weight(.bold))
                            .foregroundColor(item.winRateWhenPresentPct >= 35 ? .green : .orange)
                        Text("TB \(StateFormatter.formatCurrency(item.avgWinWhenPresent))")
                            .font(.caption2)
                            .foregroundColor(.mint)
                    }
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.05))
            .cornerRadius(10)
        }
    }

    @ViewBuilder
    private var spinHistoryCard: some View {
        let history = snapshot.spinHistory ?? []
        if !history.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text("LỊCH SỬ TỪNG VÒNG QUAY")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.mint)

                ForEach(Array(history.prefix(10).enumerated()), id: \.offset) { _, spin in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            Text("#\(spin.spinIndex) • \(spin.outcomeLabel)")
                                .font(.caption.weight(.bold))
                                .foregroundColor(spin.netAmount > 0 ? .green : (spin.winAmount > 0 ? .yellow : .red))
                            Spacer()
                            Text("Cược \(StateFormatter.formatCurrency(spin.betAmount)) → Ăn \(StateFormatter.formatCurrency(spin.winAmount))")
                                .font(.caption2)
                                .foregroundColor(.white)
                            Text("(\(spin.netAmount >= 0 ? "+" : "")\(StateFormatter.formatCurrency(spin.netAmount)))")
                                .font(.caption2.weight(.semibold))
                                .foregroundColor(spin.netAmount >= 0 ? .green : .orange)
                        }
                        if let symSummary = spin.symbolsSummary, !symSummary.isEmpty {
                            Text("Hình: \(symSummary)")
                                .font(.caption2)
                                .foregroundColor(.white.opacity(0.65))
                        }
                    }
                }
            }
            .padding(10)
            .background(Color.white.opacity(0.05))
            .cornerRadius(10)
        }
    }

    private var scatterSection: some View {
        let scatter = snapshot.scatterBonus
        return VStack(alignment: .leading, spacing: 4) {
            Text("Thống kê Scatter & Kiểm định giả thuyết")
                .font(.caption.weight(.semibold))
                .foregroundColor(.yellow)
            Text("Scatter: \(scatter?.resolvedScatterCount ?? 0) • Chuỗi chưa thấy: \(scatter?.spinsSinceLastScatter ?? 0) vòng")
                .font(.caption)
                .foregroundColor(.white)
            Text(scatter?.resolvedVerdict ?? "RNG độc lập — không khẳng định 'sắp nổ Scatter'.")
                .font(.caption2)
                .foregroundColor(.cyan.opacity(0.9))
        }
    }

    private var rtpAndRiskSection: some View {
        let rtp = snapshot.rtpVolatility
        let risk = snapshot.resolvedRisk
        return VStack(alignment: .leading, spacing: 4) {
            Text("RTP quan sát: \(StateFormatter.formatPercentage(rtp?.resolvedObservedRtpPercent)) | Lý thuyết: \(StateFormatter.formatPercentage(rtp?.resolvedTheoreticalRtpPercent)) | Tin cậy: \(StateFormatter.formatConfidence(snapshot.recommendation?.confidence))")
                .font(.caption)
                .foregroundColor(.mint)
            Text("Độ đủ mẫu: \(rtp?.sampleAdequacy ?? snapshot.recommendation?.dataAdequacy ?? "Chưa đủ mẫu")")
                .font(.caption2)
                .foregroundColor(.white.opacity(0.75))
            if let warning = risk?.resolvedWarning ?? snapshot.recommendation?.expectedRisk {
                Text("Cảnh báo rủi ro: \(warning)")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(risk?.isStopTriggered == true ? .red : .orange)
            }
        }
    }

    private var disclaimerBanner: some View {
        Text("ReplayKit + Vision OCR chỉ quan sát màn hình theo quyền hệ thống. Các vòng quay RNG độc lập; công cụ không tự đặt cược.")
            .font(.caption2)
            .foregroundColor(.gray)
    }

    private func colorForAction(_ action: String, fallbackStatus: RecommendationStatus) -> Color {
        switch action {
        case "NÂNG TIỀN": return Color.green
        case "GIẢM TIỀN": return Color.orange
        case "DỪNG CHƠI": return Color.red
        case "GIỮ NGUYÊN": return Color.blue
        default:
            switch fallbackStatus {
            case .keep: return Color.blue
            case .reduceBet: return Color.orange
            case .considerIncrease: return Color.green
            case .doNotBuyBonus: return Color.purple
            case .stopSession: return Color.red
            }
        }
    }

    private func colorForBuyBonus(_ decision: String) -> Color {
        switch decision {
        case "CÓ THỂ CÂN NHẮC MUA HŨ": return .green
        case "KHÔNG NÊN MUA HŨ": return .red
        case "GAME KHÔNG CÓ MUA HŨ": return .gray
        default: return .purple
        }
    }

    private func colorFromHex(_ hex: String?) -> Color {
        switch hex?.uppercased() {
        case "#FACC15": return .yellow
        case "#EF4444": return .red
        case "#22C55E": return .green
        case "#3B82F6": return .blue
        case "#A855F7": return .purple
        case "#F97316": return .orange
        case "#22D3EE": return .cyan
        default: return Color.white.opacity(0.75)
        }
    }
}
#endif
