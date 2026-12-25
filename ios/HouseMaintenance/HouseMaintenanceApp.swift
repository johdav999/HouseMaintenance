import SwiftUI
import Security

@main
@MainActor
struct HouseMaintenanceApp: App {
    @StateObject private var store = Store()
    var body: some Scene { WindowGroup { RootView().environmentObject(store) } }
}

struct Property: Codable, Identifiable { let id: String; var name: String; var location: String; var timeZone: String; var currency: String }
struct Asset: Codable, Identifiable { let id: String; let propertyId: String; var name: String; var category: String; var location: String }
struct TaskItem: Codable, Identifiable { let id: String; let propertyId: String; var title: String; var reason: String; var dueOn: String; var status: String }
struct Expense: Codable, Identifiable { let id: String; let propertyId: String; var description: String; var amountMinor: Int; var date: String; var currency: String }
struct Diagnosis: Codable, Identifiable { let id: String; let propertyId: String; var symptoms: String; var urgency: String; var summary: String; var checks: [String]; var questions: [String]; var sources: [String] }
struct Forecast: Codable { let propertyId: String; let year: Int; let currency: String; let actualMinor: Int; let maintenanceMinor: Int; let replacementMinor: Int; let totalMinor: Int; let assumptions: [String] }
struct SensorAlert: Codable, Identifiable { let id: String; let propertyId: String; let title: String; let explanation: String; let recommendation: String; let status: String }
struct Quote: Codable, Identifiable {
    let id: String
    let provider: String
    let scope: String
    let amountMinor: Int
    let appointmentOn: String
    let time: String?
    let supersededAt: String?
}
struct ServiceRequest: Codable, Identifiable { let id: String; let propertyId: String; let description: String; let status: String; let quotes: [Quote]; let approvedQuoteId: String? }
struct HouseholdAccess: Codable { let role: String }
struct Workspace: Codable {
    var properties: [Property]; var assets: [Asset]; var tasks: [TaskItem]; var expenses: [Expense]; var diagnoses: [Diagnosis]
    var access: HouseholdAccess? = nil; var forecast: [Forecast]? = nil; var alerts: [SensorAlert]? = nil; var requests: [ServiceRequest]? = nil
    static var demo: Workspace { Workspace(properties: [.init(id: "home", name: "My Home", location: "Example property", timeZone: "Europe/Stockholm", currency: "SEK")], assets: [.init(id: "heat", propertyId: "home", name: "Heat pump", category: "Heating", location: "Utility room")], tasks: [.init(id: "task", propertyId: "home", title: "Heat pump service", reason: "Regular service", dueOn: "2027-06-12", status: "open")], expenses: [.init(id: "cost", propertyId: "home", description: "Heat pump inspection", amountMinor: 129000, date: "2026-06-01", currency: "SEK")], diagnoses: []) }
}

struct EvidenceResponse: Decodable { let proposal: EvidenceProposal; let warnings: [String] }
struct EvidenceProposal: Decodable { let title: String; let details: String; let missingFields: [String]; let source: EvidenceSource; let method: String; let equipment: EvidenceEquipment? }
struct EvidenceSource: Decodable { let name: String; let type: String }
struct EvidenceEquipment: Decodable { let name: String?; let manufacturer: String?; let model: String?; let serialNumber: String?; let installedOn: String?; let warrantyExpiresOn: String?; let serviceIntervalMonths: Int? }

enum Keychain {
    static let service = "io.github.johdav999.housemaintenance"
    static func read() -> String {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess, let data = result as? Data else { return "" }
        return String(data: data, encoding: .utf8) ?? ""
    }
    static func save(_ value: String) {
        let query: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service]
        SecItemDelete(query as CFDictionary)
        if !value.isEmpty {
            var item = query; item[kSecValueData as String] = Data(value.utf8); item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            SecItemAdd(item as CFDictionary, nil)
        }
    }
}

@MainActor final class Store: ObservableObject {
    @AppStorage("serverURL") var serverURL = ""
    @AppStorage("demoMode") var demoMode = true
    @Published var workspace: Workspace? = .demo
    @Published var loading = false
    @Published var error: String?
    var token: String { get { Keychain.read() } set { Keychain.save(newValue) } }
    @AppStorage("selectedPropertyID") var selectedPropertyID = ""
    var canWrite: Bool { !demoMode && (workspace?.access?.role == "owner" || workspace?.access?.role == "editor") }
    var isOwner: Bool { !demoMode && workspace?.access?.role == "owner" }
    var property: Property? { workspace?.properties.first(where: { $0.id == selectedPropertyID }) ?? workspace?.properties.first }
    var assets: [Asset] { workspace?.assets.filter { $0.propertyId == property?.id } ?? [] }
    var tasks: [TaskItem] { workspace?.tasks.filter { $0.propertyId == property?.id } ?? [] }
    var expenses: [Expense] { workspace?.expenses.filter { $0.propertyId == property?.id } ?? [] }
    var diagnoses: [Diagnosis] { workspace?.diagnoses.filter { $0.propertyId == property?.id } ?? [] }
    private var baseURL: URL? {
        guard let components = URLComponents(string: serverURL), components.scheme?.lowercased() == "https", let host = components.host, !host.isEmpty, components.user == nil, components.password == nil, components.query == nil, components.fragment == nil else { return nil }
        return components.url
    }
    func uploadEvidence(_ image: Data) async -> EvidenceResponse? {
        guard canWrite else { error = "This account cannot add equipment."; return nil }
        guard let property = property, let base = baseURL else { error = "Select a property and configure a valid HTTPS server URL."; return nil }
        loading = true; error = nil
        defer { loading = false }
        do {
            let boundary = UUID().uuidString
            var request = URLRequest(url: base.appendingPathComponent("api/evidence"))
            request.httpMethod = "POST"
            request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            if !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
            var body = Data()
            func append(_ text: String) { body.append(Data(text.utf8)) }
            append("--\(boundary)\r\nContent-Disposition: form-data; name=\"propertyId\"\r\n\r\n\(property.id)\r\n")
            append("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"evidence.jpg\"\r\nContent-Type: image/jpeg\r\n\r\n")
            body.append(image); append("\r\n--\(boundary)--\r\n")
            request.httpBody = body
            let (data, response) = try await URLSession.shared.data(for: request)
            if let http = response as? HTTPURLResponse, http.statusCode == 401 || http.statusCode == 403 { workspace = nil }
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                let message = (try? JSONSerialization.jsonObject(with: data) as? [String: String])?["error"] ?? "Evidence could not be reviewed."
                throw NSError(domain: "HouseMaintenance", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
            }
            return try JSONDecoder().decode(EvidenceResponse.self, from: data)
        } catch { self.error = error.localizedDescription; return nil }
    }
    func refresh() async {
        if demoMode { workspace = .demo; error = nil; return }
        await request(nil)
    }
    func send(_ payload: [String: Any]) async {
        guard canWrite else { error = "This account has read-only access."; return }
        let ownerCommands: Set<String> = ["addProperty", "updateProperty", "retireAsset", "authorizeRequest", "approveQuote", "confirmBooking", "completeRequest", "cancelRequest", "removeExpense"]
        if let type = payload["type"] as? String, ownerCommands.contains(type), !isOwner {
            error = "Only a household owner can perform this action."; return
        }
        await request(payload)
    }
    private func request(_ payload: [String: Any]?) async {
        guard let base = baseURL else { error = "Enter a valid HTTPS server URL in Settings."; return }
        loading = true; error = nil
        defer { loading = false }
        do {
            var request = URLRequest(url: base.appendingPathComponent("api/workspace"))
            if !token.isEmpty { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
            if let payload = payload { request.httpMethod = "POST"; request.setValue("application/json", forHTTPHeaderField: "Content-Type"); request.httpBody = try JSONSerialization.data(withJSONObject: payload) }
            let (data, response) = try await URLSession.shared.data(for: request)
            if let http = response as? HTTPURLResponse, http.statusCode == 401 || http.statusCode == 403 { workspace = nil }
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
                let message = (try? JSONSerialization.jsonObject(with: data) as? [String: String])?["error"] ?? "The server could not complete the request."
                throw NSError(domain: "HouseMaintenance", code: 1, userInfo: [NSLocalizedDescriptionKey: message])
            }
            workspace = try JSONDecoder().decode(Workspace.self, from: data)
        } catch { self.error = error.localizedDescription }
    }
}
