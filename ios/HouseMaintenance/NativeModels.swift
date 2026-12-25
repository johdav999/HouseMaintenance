import Foundation

func httpsOrigin(_ url: URL?) -> String? {
    guard let url = url, let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
          parts.scheme?.lowercased() == "https", let host = parts.host?.lowercased(), !host.isEmpty,
          parts.user == nil, parts.password == nil else { return nil }
    return "https://[\(host)]:\(parts.port ?? 443)"
}

final class SameOriginRedirectDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        guard let original = httpsOrigin(task.originalRequest?.url), original == httpsOrigin(request.url) else {
            completionHandler(nil); return
        }
        completionHandler(request)
    }
}

enum SecureTransport {
    static let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil; configuration.httpShouldSetCookies = false
        configuration.urlCredentialStorage = nil; configuration.urlCache = nil
        return URLSession(configuration: configuration, delegate: SameOriginRedirectDelegate(), delegateQueue: nil)
    }()
}

struct Room: Codable, Identifiable { let id: String; let propertyId: String; let name: String; let floor: String }
struct Contractor: Codable, Identifiable {
    let id: String; let propertyId: String; let name: String; let trade: String
    let email: String?; let phone: String?; let notes: String?; let rating: Int?; let archivedAt: String?
}
struct Suggestion: Codable, Identifiable {
    var id: String { key }
    let key: String; let title: String; let reason: String; let dueOn: String
}
struct SuggestionResponse: Decodable { let suggestions: [Suggestion] }
struct SensorConnection: Codable, Identifiable {
    let id: String; let propertyId: String; let name: String; let metric: String; let state: String
    let assetId: String?; let expectedIntervalMinutes: Int
}
struct SensorSettings: Codable, Identifiable { let id: String; let propertyId: String; let enabled: Bool; let updatedAt: String }
struct SensorReading: Codable, Identifiable {
    let id: String; let propertyId: String; let sensor: String; let metric: String; let value: Double; let recordedAt: String; let sensorId: String?
}
struct SourceDocumentReference: Codable { let id: String; let propertyId: String; let assetId: String }
struct AssistantSource: Codable, Identifiable { let id: String; let label: String; let detail: String?; let section: String?; let document: SourceDocumentReference? }
struct AssistantAnswer: Codable { let text: String; let sources: [AssistantSource]; let method: String; let warning: String?; let urgency: String? }
struct ConversationTurn: Codable, Identifiable { let id: String; let question: String; let answer: AssistantAnswer; let createdAt: String }
struct Conversation: Codable, Identifiable { let id: String; let propertyId: String; let title: String; let turns: [ConversationTurn] }
struct ConversationResponse: Decodable { let conversation: Conversation }
struct LibraryDocument: Codable, Identifiable {
    let id: String; let propertyId: String; let assetId: String; let assetName: String; let type: String; let name: String; let excerpt: String?
}
struct LibraryResponse: Decodable { let documents: [LibraryDocument]; let pdfSearchLimited: Bool? }
struct ProposedField: Codable { let value: String; let excerpt: String; let page: Int? }
struct DocumentProposal: Codable { let kind: String; let fields: [String: ProposedField] }
struct DocumentReview: Codable {
    let document: LibraryDocument; let proposals: [DocumentProposal]; let preview: String?; let localNote: String?; let warning: String?
}

extension Store {
    /// Performs a property-scoped endpoint request using the same HTTPS and bearer rules as workspace commands.
    func api<T: Decodable>(_ path: String, query: [String: String] = [:], body: [String: Any]? = nil, as: T.Type = T.self) async -> T? {
        guard !demoMode, let base = baseURL else { error = "Connect to an HTTPS server to use this feature."; return nil }
        guard var components = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false) else { error = "Invalid server URL."; return nil }
        components.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        guard let url = components.url else { error = "Invalid request URL."; return nil }
        loading = true; error = nil
        defer { loading = false }
        do {
            var request = URLRequest(url: url)
            request.cachePolicy = .reloadIgnoringLocalCacheData
            if !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
            if let body = body { request.httpMethod = "POST"; request.setValue("application/json", forHTTPHeaderField: "Content-Type"); request.httpBody = try JSONSerialization.data(withJSONObject: body) }
            let (data, response) = try await SecureTransport.session.data(for: request)
            guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
            handleStatus(http.statusCode)
            guard (200..<300).contains(http.statusCode) else {
                let message = (try? JSONSerialization.jsonObject(with: data) as? [String: String])?["error"] ?? "The server could not complete the request."
                throw NSError(domain: "HouseMaintenance", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: message])
            }
            return try JSONDecoder().decode(T.self, from: data)
        } catch { if !Task.isCancelled { self.error = error.localizedDescription }; return nil }
    }
}

func propertyDate(_ date: Date, zone: String) -> String {
    let formatter = DateFormatter(); formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = Calendar(identifier: .gregorian); formatter.timeZone = TimeZone(identifier: zone) ?? .current
    formatter.dateFormat = "yyyy-MM-dd"; return formatter.string(from: date)
}

func parsePropertyDate(_ value: String?, zone: String) -> Date {
    let formatter = DateFormatter(); formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = Calendar(identifier: .gregorian); formatter.timeZone = TimeZone(identifier: zone) ?? .current
    formatter.dateFormat = "yyyy-MM-dd"; return formatter.date(from: value ?? "") ?? Date()
}
