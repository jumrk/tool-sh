import Foundation

public struct GeminiParsedAdvice: Sendable, Equatable {
    public let suggestedSide: String
    public let confidence: Double
    public let patternRead: String
    public let vietnameseReason: String
    public let followStreak: Bool
    public let caution: String

    public init(
        suggestedSide: String,
        confidence: Double,
        patternRead: String = "",
        vietnameseReason: String = "",
        followStreak: Bool = false,
        caution: String = "Không đảm bảo trúng; chỉ hỗ trợ đọc cầu và EV."
    ) {
        self.suggestedSide = suggestedSide
        self.confidence = confidence
        self.patternRead = patternRead
        self.vietnameseReason = vietnameseReason
        self.followStreak = followStreak
        self.caution = caution
    }
}

public struct GeminiConnectionTestResult: Sendable, Equatable {
    public let ok: Bool
    public let model: String
    public let latencyMs: Int
    public let error: String?

    public init(ok: Bool, model: String, latencyMs: Int, error: String? = nil) {
        self.ok = ok
        self.model = model
        self.latencyMs = latencyMs
        self.error = error
    }
}

public enum GeminiAdvisorError: Error, LocalizedError, Equatable {
    case missingApiKey
    case emptyResponse
    case invalidJson(String)
    case httpError(Int, String)

    public var errorDescription: String? {
        switch self {
        case .missingApiKey:
            return "Chưa nhập GEMINI_API_KEY"
        case .emptyResponse:
            return "Gemini trả về phản hồi rỗng"
        case .invalidJson(let msg):
            return "JSON Gemini không hợp lệ: \(msg)"
        case .httpError(let code, let msg):
            return "HTTP \(code): \(msg)"
        }
    }
}

/// Pure Swift URLSession client for Google Gemini (`generativelanguage.googleapis.com/v1beta`).
/// Supports verified fallback models, fenced/array JSON unwrapping, strict Tie rejection (`B`/`P` only),
/// stop-loss / stand-aside protection, modest EV tilt (`evGap <= 0.25 && confidence >= 0.58`),
/// and never stores or logs any hardcoded API key.
public actor GeminiAdvisorClient {
    public static let defaultModel = "gemini-3.5-flash-lite"
    public static let verifiedModels: [String] = [
        "gemini-3.5-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-3.6-flash",
        "gemini-3-flash-preview"
    ]

    public typealias Transport = @Sendable (URLRequest) async throws -> (Data, HTTPURLResponse)

    private static let endpointPrefix = "https://generativelanguage.googleapis.com/v1beta/models/"

    private let transport: Transport
    private var cache: [String: (advice: GeminiParsedAdvice, model: String)] = [:]

    public init(session: URLSession = .shared) {
        self.transport = { request in
            let (data, response) = try await session.data(for: request)
            guard let http = response as? HTTPURLResponse else {
                throw URLError(.badServerResponse)
            }
            return (data, http)
        }
    }

    public init(transport: @escaping Transport) {
        self.transport = transport
    }

    public func clearCache() {
        cache.removeAll()
    }

    public static func modelCandidates(preferredModel: String) -> [String] {
        let trimmed = preferredModel.trimmingCharacters(in: .whitespacesAndNewlines)
        var ordered: [String] = []
        if !trimmed.isEmpty {
            ordered.append(trimmed)
        }
        for model in verifiedModels where !ordered.contains(model) {
            ordered.append(model)
        }
        return ordered
    }

    public static func parseGeminiJson(_ raw: String) throws -> GeminiParsedAdvice {
        var text = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else {
            throw GeminiAdvisorError.emptyResponse
        }

        // Strip markdown code fences if present (e.g. ```json ... ```).
        if let firstFence = text.range(of: "```") {
            let afterOpen = text[firstFence.upperBound...]
            if let newline = afterOpen.firstIndex(of: "\n") {
                let body = afterOpen[afterOpen.index(after: newline)...]
                if let closeFence = body.range(of: "```") {
                    text = String(body[..<closeFence.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
                }
            }
        }

        if let data = text.data(using: .utf8),
           let decoded = try? JSONSerialization.jsonObject(with: data) {
            if let arr = decoded as? [[String: Any]], let first = arr.first {
                return normalizeAdviceDictionary(first)
            }
            if let dict = decoded as? [String: Any] {
                return normalizeAdviceDictionary(dict)
            }
        }

        // Fallback bracket/brace slicing for responses with surrounding prose.
        if let arrStart = text.firstIndex(of: "["),
           let arrEnd = text.lastIndex(of: "]"),
           arrStart < arrEnd {
            let slice = String(text[arrStart...arrEnd])
            if let data = slice.data(using: .utf8),
               let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]],
               let first = arr.first {
                return normalizeAdviceDictionary(first)
            }
        }

        if let objStart = text.firstIndex(of: "{"),
           let objEnd = text.lastIndex(of: "}"),
           objStart < objEnd {
            let slice = String(text[objStart...objEnd])
            if let data = slice.data(using: .utf8),
               let dict = try? JSONSerialization.jsonObject(with: data) as? [String: Any] {
                return normalizeAdviceDictionary(dict)
            }
        }

        throw GeminiAdvisorError.invalidJson("Không tìm thấy JSON object hợp lệ")
    }

    private static func normalizeAdviceDictionary(_ dict: [String: Any]) -> GeminiParsedAdvice {
        let rawSide = (dict["suggestedSide"] as? String ?? dict["side"] as? String ?? dict["betSide"] as? String ?? "B")
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .uppercased()

        // Strictly reject Tie ("T"/"TIE"/"HÒA"): only P or B is permitted.
        let suggestedSide: String
        if rawSide == "P" || rawSide == "PLAYER" || rawSide == "CON" || rawSide == "NHÀ CON" {
            suggestedSide = "P"
        } else {
            suggestedSide = "B"
        }

        let rawConf: Double
        if let num = dict["confidence"] as? Double {
            rawConf = num
        } else if let intVal = dict["confidence"] as? Int {
            rawConf = Double(intVal)
        } else if let strVal = dict["confidence"] as? String, let parsed = Double(strVal) {
            rawConf = parsed
        } else {
            rawConf = 0.45
        }
        let confidence = min(0.85, max(0.05, rawConf.isFinite ? rawConf : 0.45))

        let patternRead = String((dict["patternRead"] as? String ?? dict["pattern"] as? String ?? "").prefix(280))
        let vietnameseReason = String((dict["vietnameseReason"] as? String ?? dict["reason"] as? String ?? "").prefix(420))
        let followStreak = (dict["followStreak"] as? Bool) ?? false
        let rawCaution = String((dict["caution"] as? String ?? "").prefix(280))
        let caution = rawCaution.isEmpty ? "Không đảm bảo trúng; chỉ hỗ trợ đọc cầu và EV." : rawCaution

        return GeminiParsedAdvice(
            suggestedSide: suggestedSide,
            confidence: (confidence * 1000).rounded() / 1000,
            patternRead: patternRead,
            vietnameseReason: vietnameseReason,
            followStreak: followStreak,
            caution: caution
        )
    }

    public static func applyAdvice(
        to snapshot: AnalysisSnapshot,
        advice: GeminiParsedAdvice,
        model: String,
        statusOverride: String = "ready"
    ) -> AnalysisSnapshot {
        let rec = snapshot.recommendation
        let sd = snapshot.resolvedSimpleDecision
        let currentStatus = rec?.status ?? ""
        let currentAction = sd?.betAction ?? ""
        let upperStatus = currentStatus.uppercased()
        let upperAction = currentAction.uppercased()

        let blocked = upperStatus.contains("DỪNG PHIÊN")
            || upperStatus.contains("TẠM DỪNG")
            || upperAction.contains("DỪNG PHIÊN")
            || upperAction.contains("ĐỨNG NGOÀI")

        var applied = "commentary-only"
        var nextSide = sd?.betSide
        var nextStatus = rec?.status ?? RecommendationStatus.pauseObserve.rawValue
        var nextAction = sd?.betAction ?? nextStatus
        var nextReason = sd?.plainReason ?? rec?.reason ?? ""

        let evGap: Double
        if let ev = snapshot.evComparison {
            evGap = abs(ev.bankerEvPct - ev.playerEvPct)
        } else {
            evGap = 99.0
        }

        if !blocked && (advice.suggestedSide == "B" || advice.suggestedSide == "P") {
            if advice.suggestedSide == nextSide {
                applied = "gemini-agrees"
                if !advice.vietnameseReason.isEmpty {
                    nextReason = "\(nextReason) Gemini: \(advice.vietnameseReason)".trimmingCharacters(in: .whitespaces)
                }
            } else if evGap <= 0.25 && advice.confidence >= 0.58 {
                applied = "gemini-tilt"
                nextSide = advice.suggestedSide
                if nextSide == "P" {
                    nextStatus = RecommendationStatus.betPlayer.rawValue
                    nextAction = "ĐẶT NHÀ CON (P)"
                } else {
                    nextStatus = RecommendationStatus.betBanker.rawValue
                    nextAction = "ĐẶT NHÀ CÁI (B)"
                }
                if !advice.vietnameseReason.isEmpty {
                    nextReason = "\(advice.vietnameseReason) (EV B/P gần nhau, Gemini nghiêng \(nextSide ?? "B").)"
                }
            } else {
                applied = "ev-keeps-primary"
                if !advice.vietnameseReason.isEmpty {
                    nextReason = "\(nextReason) Gemini nghiêng \(advice.suggestedSide) nhưng EV vẫn giữ \(nextSide ?? "cửa toán học")."
                        .trimmingCharacters(in: .whitespaces)
                }
            }
        } else if !advice.vietnameseReason.isEmpty && !blocked {
            nextReason = "\(nextReason) Gemini: \(advice.vietnameseReason)".trimmingCharacters(in: .whitespaces)
        }

        let payload = GeminiAdvisorPayload(
            enabled: true,
            status: statusOverride,
            model: model,
            suggestedSide: advice.suggestedSide,
            confidence: advice.confidence,
            patternRead: advice.patternRead,
            vietnameseReason: advice.vietnameseReason,
            followStreak: advice.followStreak,
            caution: advice.caution,
            applied: applied,
            guarantee: false
        )

        let updatedSimple = SimpleDecisionPayload(
            betSide: nextSide,
            betAction: nextAction,
            recommendedBetAmount: sd?.recommendedBetAmount,
            safeBetRange: sd?.safeBetRange,
            evSummary: sd?.evSummary,
            plainReason: nextReason
        )

        let updatedRec = RecommendationPayload(
            predictionId: rec?.predictionId,
            status: nextStatus,
            currentBet: rec?.currentBet,
            suggestedBet: rec?.suggestedBet,
            reason: nextReason,
            statisticalBasis: rec?.statisticalBasis,
            confidence: rec?.confidence,
            expectedRisk: rec?.expectedRisk,
            indeterminableFactors: rec?.indeterminableFactors,
            dataAdequacy: rec?.dataAdequacy,
            simpleDecision: updatedSimple,
            timestamp: rec?.timestamp
        )

        return snapshot.withGeminiMerged(
            geminiAdvisor: payload,
            simpleDecision: updatedSimple,
            recommendation: updatedRec
        )
    }

    public func testConnection(apiKey: String, model: String = defaultModel) async -> GeminiConnectionTestResult {
        let cleanKey = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard cleanKey.count > 8 else {
            return GeminiConnectionTestResult(ok: false, model: model, latencyMs: 0, error: "Chưa nhập GEMINI_API_KEY hợp lệ")
        }

        let pingPrompt = #"Trả đúng JSON: {"ok":true,"suggestedSide":"B","confidence":0.5,"vietnameseReason":"Kết nối Gemini thành công."}"#
        var lastErr = "Không kết nối được Gemini"
        for candidate in Self.modelCandidates(preferredModel: model) {
            let started = Date()
            do {
                let rawText = try await sendGenerateContent(prompt: pingPrompt, model: candidate, apiKey: cleanKey, timeout: 4.5, maxOutputTokens: 256)
                _ = try Self.parseGeminiJson(rawText)
                let elapsed = max(1, Int(Date().timeIntervalSince(started) * 1000))
                return GeminiConnectionTestResult(ok: true, model: candidate, latencyMs: elapsed, error: nil)
            } catch {
                lastErr = error.localizedDescription
            }
        }
        return GeminiConnectionTestResult(ok: false, model: model, latencyMs: 0, error: lastErr)
    }

    public func enhance(
        snapshot: AnalysisSnapshot,
        apiKey: String,
        preferredModel: String = defaultModel
    ) async -> AnalysisSnapshot {
        let cleanKey = apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        guard cleanKey.count > 8 else {
            let disabled = GeminiAdvisorPayload(
                enabled: false,
                status: "disabled",
                model: nil,
                suggestedSide: nil,
                confidence: 0,
                vietnameseReason: "Chưa cấu hình GEMINI_API_KEY trong Cài đặt.",
                guarantee: false
            )
            return snapshot.withGeminiMerged(geminiAdvisor: disabled)
        }

        let cacheKey = Self.buildCacheKey(snapshot: snapshot, preferredModel: preferredModel)
        if let cached = cache[cacheKey] {
            return Self.applyAdvice(to: snapshot, advice: cached.advice, model: cached.model)
        }

        let prompt = Self.buildPrompt(snapshot: snapshot)
        var lastError = "Gemini request failed"
        let candidates = Self.modelCandidates(preferredModel: preferredModel)

        for (idx, candidate) in candidates.enumerated() {
            let timeout: TimeInterval = (idx < candidates.count - 1) ? 3.8 : 6.0
            do {
                let rawText = try await sendGenerateContent(prompt: prompt, model: candidate, apiKey: cleanKey, timeout: timeout, maxOutputTokens: 768)
                let advice = try Self.parseGeminiJson(rawText)
                cache[cacheKey] = (advice: advice, model: candidate)
                if cache.count > 60, let firstKey = cache.keys.first {
                    cache.removeValue(forKey: firstKey)
                }
                return Self.applyAdvice(to: snapshot, advice: advice, model: candidate)
            } catch {
                lastError = error.localizedDescription
            }
        }

        let fallbackSide = (snapshot.resolvedSimpleDecision?.betSide == "P") ? "P" : "B"
        let fallbackAdvice = GeminiParsedAdvice(
            suggestedSide: fallbackSide,
            confidence: 0.2,
            patternRead: "",
            vietnameseReason: "Không gọi được Gemini (\(lastError)). Giữ cửa theo EV 8 bộ bài.",
            followStreak: false,
            caution: "Fallback EV — không đảm bảo trúng."
        )
        return Self.applyAdvice(to: snapshot, advice: fallbackAdvice, model: preferredModel, statusOverride: "error")
    }

    private func sendGenerateContent(
        prompt: String,
        model: String,
        apiKey: String,
        timeout: TimeInterval,
        maxOutputTokens: Int
    ) async throws -> String {
        let encodedModel = model.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? model
        guard let url = URL(string: "\(Self.endpointPrefix)\(encodedModel):generateContent") else {
            throw GeminiAdvisorError.invalidJson("Model URL không hợp lệ")
        }

        let payload: [String: Any] = [
            "contents": [
                [
                    "role": "user",
                    "parts": [["text": prompt]]
                ]
            ],
            "generationConfig": [
                "temperature": 0.15,
                "maxOutputTokens": maxOutputTokens,
                "responseMimeType": "application/json"
            ]
        ]

        var request = URLRequest(url: url, timeoutInterval: timeout)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(apiKey, forHTTPHeaderField: "x-goog-api-key")
        request.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, http) = try await transport(request)
        guard (200..<300).contains(http.statusCode) else {
            let apiMsg = extractErrorMessage(from: data) ?? "HTTP \(http.statusCode)"
            throw GeminiAdvisorError.httpError(http.statusCode, apiMsg)
        }

        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let candidates = json["candidates"] as? [[String: Any]],
              let content = candidates.first?["content"] as? [String: Any],
              let parts = content["parts"] as? [[String: Any]] else {
            throw GeminiAdvisorError.emptyResponse
        }

        let text = parts.compactMap { $0["text"] as? String }.joined()
        if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            throw GeminiAdvisorError.emptyResponse
        }
        return text
    }

    private func extractErrorMessage(from data: Data) -> String? {
        guard let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let error = json["error"] as? [String: Any] else {
            return nil
        }
        return error["message"] as? String
    }

    private static func buildCacheKey(snapshot: AnalysisSnapshot, preferredModel: String) -> String {
        let shoe = snapshot.session?.shoeId ?? "shoe"
        let hands = snapshot.roadmap?.totalHands ?? snapshot.session?.resolvedHandCount ?? 0
        let tail = snapshot.roadmap?.beadPlate.suffix(20).joined() ?? ""
        let side = snapshot.resolvedSimpleDecision?.betSide ?? ""
        return "\(preferredModel)|\(shoe)|\(hands)|\(tail)|\(side)"
    }

    private static func buildPrompt(snapshot: AnalysisSnapshot) -> String {
        let outcomes = snapshot.roadmap?.beadPlate.suffix(48).joined() ?? ""
        let summaryDict: [String: Any] = [
            "table": snapshot.session?.resolvedTableName ?? "Baccarat",
            "shoeId": snapshot.session?.shoeId ?? "",
            "totalHands": snapshot.roadmap?.totalHands ?? snapshot.session?.resolvedHandCount ?? 0,
            "outcomes": outcomes,
            "counts": [
                "B": snapshot.roadmap?.bankerCount ?? 0,
                "P": snapshot.roadmap?.playerCount ?? 0,
                "T": snapshot.roadmap?.tieCount ?? 0
            ],
            "currentStreak": [
                "side": snapshot.roadmap?.currentStreakSide ?? "",
                "length": snapshot.roadmap?.currentStreakLength ?? 0
            ],
            "bigEyeLatest": snapshot.roadmap?.bigEyeBoy.last ?? "",
            "smallRoadLatest": snapshot.roadmap?.smallRoad.last ?? "",
            "cockroachLatest": snapshot.roadmap?.cockroachPig.last ?? "",
            "bankerProbPct": snapshot.nextHandForecast?.bankerProbPct ?? 45.86,
            "playerProbPct": snapshot.nextHandForecast?.playerProbPct ?? 44.62,
            "tieProbPct": snapshot.nextHandForecast?.tieProbPct ?? 9.52,
            "evEngineSide": snapshot.resolvedSimpleDecision?.betSide ?? "B"
        ]
        let jsonData = (try? JSONSerialization.data(withJSONObject: summaryDict)) ?? Data()
        let jsonStr = String(data: jsonData, encoding: .utf8) ?? "{}"

        return [
            "Bạn là cố vấn Baccarat Punto Banco 8 bộ bài. Nhiệm vụ: đọc Bảng cầu (Bead Plate / Big Road / 3 đường phụ) và nêu cửa B hoặc P cho ván kế tiếp.",
            "Ràng buộc bắt buộc:",
            "- KHÔNG được khẳng định đảm bảo trúng. Baccarat có house edge; cầu chỉ mô tả quá khứ.",
            "- KHÔNG bao giờ đề xuất cửa Hòa (Tie). Tie EV khoảng -14.36%.",
            "- KHÔNG đề xuất Martingale / gấp thếp.",
            "- Ưu tiên Nhà Cái (B) trên bàn hoa hồng 5% trừ khi Super-6/không hoa hồng hoặc EOR nghiêng Player.",
            "- Nếu EV engine đã chọn B hoặc P, chỉ nghiêng ngược lại khi cầu rất rõ (bệt >= 4 hoặc chop 1-1 rõ) và bạn nêu lý do khiêm tốn.",
            "Trả JSON đúng schema: suggestedSide (B|P), confidence (0-1), patternRead, vietnameseReason (1-2 câu tiếng Việt), followStreak (boolean), caution.",
            "Dữ liệu bàn: \(jsonStr)"
        ].joined(separator: "\n")
    }
}
