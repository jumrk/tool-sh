#if canImport(SwiftUI)
import SwiftUI

/// SwiftUI live observation dashboard for iPhone & Companion view.
/// Responsive down to 375pt iPhone portrait widths and landscape orientation.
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
            nextSpinForecastCard
            perSymbolStatsCard
            spinHistoryCard
            scatterSection
            rtpAndRiskSection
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
                    Text("SLOT INTEL • iPHONE OBSERVER (READ-ONLY)")
                        .font(.caption2.weight(.bold))
                        .foregroundColor(.gray)
                        .lineLimit(1)
                        .minimumScaleFactor(0.8)
                    Text(snapshot.session?.gameName ?? "Chưa nhận diện trò chơi")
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
                    Text("\(snapshot.session?.resolvedSpinCount ?? 0) vòng")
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
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .frame(maxWidth: .infinity, alignment: .center)
                    .padding(.vertical, 8)
                    .background(colorForAction(betAction, fallbackStatus: rec?.parsedStatus ?? .keep))
                    .cornerRadius(10)
                Text(reasonText)
                    .font(.caption)
                    .foregroundColor(.white.opacity(0.85))
                    .fixedSize(horizontal: false, vertical: true)
            }

            HStack(spacing: 8) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("2. Quay bao nhiêu / vòng?")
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
                    Text("Vùng an toàn")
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
                Text("3. Mua hay Không mua Hũ?")
                    .font(.caption2)
                    .foregroundColor(.white.opacity(0.75))
                HStack(spacing: 6) {
                    Text(buyDecision)
                        .font(.subheadline.weight(.bold))
                        .foregroundColor(colorForBuyBonus(buyDecision))
                        .lineLimit(1)
                        .minimumScaleFactor(0.75)
                    Spacer(minLength: 4)
                    if let maxBuy = simple?.maxSafeBuyPrice, maxBuy > 0 {
                        Text("Tối đa \(StateFormatter.formatCurrency(maxBuy))")
                            .font(.caption)
                            .foregroundColor(.white.opacity(0.8))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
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

                HStack(spacing: 8) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Xác suất có ăn")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.7))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text(StateFormatter.formatPercentage(forecast.estimatedWinProbPct))
                            .font(.headline.weight(.bold))
                            .foregroundColor(.green)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    Spacer(minLength: 4)
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Xác suất Scatter")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.7))
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text(StateFormatter.formatPercentage(forecast.estimatedScatterProbPct))
                            .font(.headline.weight(.bold))
                            .foregroundColor(.yellow)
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
                    HStack(spacing: 6) {
                        Circle()
                            .fill(colorFromHex(item.colorHex))
                            .frame(width: 9, height: 9)
                        Text(item.symbol)
                            .font(.caption.weight(.semibold))
                            .foregroundColor(.white)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Spacer(minLength: 4)
                        Text("\(item.appearances)l")
                            .font(.caption2)
                            .foregroundColor(.white.opacity(0.75))
                            .lineLimit(1)
                        Text("Ăn \(String(format: "%.0f%%", item.winRateWhenPresentPct))")
                            .font(.caption.weight(.bold))
                            .foregroundColor(item.winRateWhenPresentPct >= 35 ? .green : .orange)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                        Text("TB \(StateFormatter.formatCurrency(item.avgWinWhenPresent))")
                            .font(.caption2)
                            .foregroundColor(.mint)
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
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
            VStack(alignment: .leading, spacing: 8) {
                Text("LỊCH SỬ TỪNG VÒNG QUAY")
                    .font(.caption2.weight(.bold))
                    .foregroundColor(.mint)

                ForEach(Array(history.prefix(10).enumerated()), id: \.offset) { _, spin in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text("#\(spin.spinIndex) • \(spin.outcomeLabel)")
                                .font(.caption.weight(.bold))
                                .foregroundColor(spin.netAmount > 0 ? .green : (spin.winAmount > 0 ? .yellow : .red))
                                .lineLimit(1)
                            Spacer(minLength: 4)
                            Text("Lãi/Lỗ: \(spin.netAmount >= 0 ? "+" : "")\(StateFormatter.formatCurrency(spin.netAmount))")
                                .font(.caption2.weight(.semibold))
                                .foregroundColor(spin.netAmount >= 0 ? .green : .orange)
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                        }
                        HStack(spacing: 6) {
                            Text("Cược \(StateFormatter.formatCurrency(spin.betAmount)) → Ăn \(StateFormatter.formatCurrency(spin.winAmount))")
                                .font(.caption2)
                                .foregroundColor(.white.opacity(0.85))
                                .lineLimit(1)
                                .minimumScaleFactor(0.8)
                            Spacer(minLength: 4)
                            if let symSummary = spin.symbolsSummary, !symSummary.isEmpty {
                                Text(symSummary)
                                    .font(.caption2)
                                    .foregroundColor(.white.opacity(0.62))
                                    .lineLimit(1)
                                    .minimumScaleFactor(0.75)
                            }
                        }
                    }
                    .padding(.vertical, 2)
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
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var rtpAndRiskSection: some View {
        let rtp = snapshot.rtpVolatility
        let risk = snapshot.resolvedRisk
        return VStack(alignment: .leading, spacing: 4) {
            Text("RTP: \(StateFormatter.formatPercentage(rtp?.resolvedObservedRtpPercent)) / \(StateFormatter.formatPercentage(rtp?.resolvedTheoreticalRtpPercent)) | Tin cậy: \(StateFormatter.formatConfidence(snapshot.recommendation?.confidence))")
                .font(.caption)
                .foregroundColor(.mint)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
            Text("Độ đủ mẫu: \(rtp?.sampleAdequacy ?? snapshot.recommendation?.dataAdequacy ?? "Chưa đủ mẫu")")
                .font(.caption2)
                .foregroundColor(.white.opacity(0.75))
            if let warning = risk?.resolvedWarning ?? snapshot.recommendation?.expectedRisk {
                Text("Cảnh báo rủi ro: \(warning)")
                    .font(.caption.weight(.semibold))
                    .foregroundColor(risk?.isStopTriggered == true ? .red : .orange)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    private var disclaimerBanner: some View {
        Text("Quan sát màn hình chỉ đọc theo quyền hệ thống. Các vòng quay RNG độc lập; công cụ không tự đặt cược.")
            .font(.caption2)
            .foregroundColor(.gray)
            .fixedSize(horizontal: false, vertical: true)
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
