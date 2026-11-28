import Foundation

public actor AnalysisApiClient {
    public let baseURL: URL
    private let session: URLSession
    private let decoder: JSONDecoder
    private let encoder: JSONEncoder

    public init(baseURL: URL = URL(string: "http://127.0.0.1:3456")!, session: URLSession = .shared) {
        self.baseURL = baseURL
        self.session = session
        self.decoder = JSONDecoder()
        self.encoder = JSONEncoder()
    }

    public func sendVisionFrame(_ request: VisionFrameRequest) async throws -> VisionFrameResponse {
        var urlRequest = URLRequest(url: baseURL.appendingPathComponent("api/vision/frame"))
        urlRequest.httpMethod = "POST"
        urlRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        urlRequest.httpBody = try encoder.encode(request)

        let (data, response) = try await session.data(for: urlRequest)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try decoder.decode(VisionFrameResponse.self, from: data)
    }

    public func fetchSessionAnalysis(sessionId: String) async throws -> SessionAnalysisResponse {
        let endpoint = baseURL.appendingPathComponent("api/sessions/\(sessionId)/analysis")
        let (data, response) = try await session.data(from: endpoint)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }
        return try decoder.decode(SessionAnalysisResponse.self, from: data)
    }

    public func streamEvents(
        sessionId: String?,
        onSnapshot: @escaping @Sendable (AnalysisSnapshot) async -> Void
    ) async throws {
        var components = URLComponents(url: baseURL.appendingPathComponent("api/stream"), resolvingAgainstBaseURL: false)!
        if let sessionId, !sessionId.isEmpty {
            components.queryItems = [URLQueryItem(name: "sessionId", value: sessionId)]
        }
        var request = URLRequest(url: components.url!)
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")

        let (bytes, response) = try await session.bytes(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw URLError(.badServerResponse)
        }

        var dataLines: [String] = []
        for try await line in bytes.lines {
            if Task.isCancelled { break }
            if line.isEmpty {
                if !dataLines.isEmpty {
                    let payload = dataLines.joined(separator: "\n")
                    dataLines.removeAll(keepingCapacity: true)
                    if let snapshot = Self.decodeSnapshotFromSseData(payload, decoder: decoder) {
                        await onSnapshot(snapshot)
                    }
                }
            } else if line.hasPrefix("data:") {
                let value = line.dropFirst(5).trimmingCharacters(in: .whitespaces)
                dataLines.append(value)
            }
        }
    }

    public static func decodeSnapshotFromSseData(_ payload: String, decoder: JSONDecoder = JSONDecoder()) -> AnalysisSnapshot? {
        guard let data = payload.data(using: .utf8) else { return nil }
        if let wrapped = try? decoder.decode(VisionFrameResponse.self, from: data), let analysis = wrapped.analysis {
            return analysis
        }
        if let full = try? decoder.decode(SessionAnalysisResponse.self, from: data) {
            return full.resolvedSnapshot()
        }
        if let direct = try? decoder.decode(AnalysisSnapshot.self, from: data),
           direct.recommendation != nil || direct.roadmap != nil || direct.nextHandForecast != nil || direct.geminiAdvisor != nil {
            return direct
        }
        return nil
    }
}
