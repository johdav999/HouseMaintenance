import SwiftUI
import UniformTypeIdentifiers
import QuickLook

struct AssistantView: View {
    @EnvironmentObject var store: Store
    var conversations: [Conversation] { (store.workspace?.conversations ?? []).filter { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            if store.canWrite { NavigationLink("New conversation") { ConversationView(conversation: nil) } }
            if conversations.isEmpty { Text("No saved conversations.") }
            ForEach(conversations) { conversation in NavigationLink(conversation.title) { ConversationView(conversation: conversation) } }
        }.navigationTitle("Assistant")
    }
}

struct ConversationView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let conversation: Conversation?
    @State private var current: Conversation?; @State private var question = ""; @State private var online = false; @State private var excerpts = false
    @State private var pendingID: String?; @State private var pendingQuestion = ""
    @State private var deleting = false
    var body: some View {
        List {
            Text("For immediate danger, contact emergency services. Guidance does not replace a qualified professional.").font(.caption)
            ForEach(current?.turns ?? []) { turn in
                Section { Text(turn.question).font(.headline); Text(turn.answer.text); if let warning = turn.answer.warning { Text(warning).font(.caption) }
                    DisclosureGroup("Sources (\(turn.answer.sources.count))") { ForEach(turn.answer.sources) { source in
                        if let document = source.document { NavigationLink { SourceDocumentView(reference: document) } label: { SourceLabel(source: source) } }
                        else { SourceLabel(source: source) }
                    } }
                    Text("Answer: \(turn.answer.method)").font(.caption).foregroundStyle(.secondary)
                }
            }
            if store.canWrite { Section("Ask a question") {
                TextField("Question", text: $question, axis: .vertical)
                if store.canUseOnline {
                    Toggle("Use online model for this question", isOn: $online)
                    if online { Toggle("Include matching document excerpts", isOn: $excerpts); Text("The question, recent questions and matching property details are sent to the configured provider. Excerpts are included only when selected.").font(.caption) }
                }
                Button("Ask") { Task { await ask() } }.disabled(question.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.loading)
            } }
            if store.isOwner && current != nil { Button("Delete conversation", role: .destructive) { deleting = true } }
        }.navigationTitle(current?.title ?? "New conversation").onAppear { current = conversation }
            .onChange(of: store.workspace?.access?.plan) { plan in if plan == "free" { online = false; excerpts = false } }
            .confirmationDialog("Delete this saved conversation for the household?", isPresented: $deleting) { Button("Delete", role: .destructive) { if let current = current { Task { await store.send(["type": "deleteConversation", "propertyId": current.propertyId, "conversationId": current.id, "confirmed": true]); if store.error == nil { dismiss() } } } } }
    }
    func ask() async {
        guard let property = store.property else { return }
        let text = question.trimmingCharacters(in: .whitespacesAndNewlines)
        if pendingID == nil || pendingQuestion != text { pendingID = UUID().uuidString; pendingQuestion = text }
        let useOnline = store.canUseOnline && online
        var body: [String: Any] = ["propertyId": property.id, "question": text, "turnId": pendingID!, "online": useOnline, "shareExcerpts": useOnline && excerpts]
        if let id = current?.id { body["conversationId"] = id }
        if let result: ConversationResponse = await store.api("api/intelligence/assistant", body: body) {
            current = result.conversation; question = ""; pendingID = nil; await store.refresh()
        }
    }
}

struct SourceLabel: View {
    let source: AssistantSource
    var body: some View { VStack(alignment: .leading) { Text(source.label); if let detail = source.detail { Text(detail).font(.caption) }; if let section = source.section { Text(section).font(.caption).foregroundStyle(.secondary) } } }
}

struct SourceDocumentView: View {
    @EnvironmentObject var store: Store
    let reference: SourceDocumentReference
    @State private var document: LibraryDocument?
    var body: some View {
        Group { if let document = document { DocumentReviewView(document: document) } else { ProgressView("Loading source") } }
            .task { if let result: DocumentReview = await store.api("api/intelligence/documents", query: ["propertyId": reference.propertyId, "assetId": reference.assetId, "id": reference.id]) { document = result.document } }
    }
}

struct DocumentsView: View {
    @EnvironmentObject var store: Store
    @State private var search = ""; @State private var documents: [LibraryDocument] = []; @State private var limited = false
    var body: some View {
        List {
            if store.canWrite { NavigationLink("Upload document") { DocumentUploadView() } }
            if documents.isEmpty { Text(store.demoMode ? "Document search requires a connected workspace." : "No matching documents.") }
            if limited { Text("Some PDF text was not searched. Narrow the search.").font(.caption) }
            ForEach(documents) { doc in NavigationLink { DocumentReviewView(document: doc) } label: {
                VStack(alignment: .leading) { Text(doc.name); Text("\(doc.assetName) · \(doc.type.capitalized)").font(.caption).foregroundStyle(.secondary); if let excerpt = doc.excerpt { Text(excerpt).font(.caption).lineLimit(2) } }
            } }
        }.navigationTitle("Documents").searchable(text: $search).onSubmit(of: .search) { Task { await load() } }
            .task(id: store.property?.id) { await load() }.refreshable { await load() }
    }
    func load() async { guard !store.demoMode, let id = store.property?.id else { documents = []; return }; if let result: LibraryResponse = await store.api("api/intelligence/documents", query: ["propertyId": id, "q": search]) { documents = result.documents; limited = result.pdfSearchLimited ?? false } }
}

struct DocumentUploadView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    @State private var assetID = ""; @State private var kind = "manual"; @State private var choosing = false
    var body: some View {
        Form {
            Picker("Equipment", selection: $assetID) { Text("Select equipment").tag(""); ForEach(store.assets.filter { $0.retiredOn == nil }) { Text($0.name).tag($0.id) } }
            Picker("Type", selection: $kind) { ForEach(["manual", "warranty", "invoice", "other"], id: \.self) { Text($0.capitalized).tag($0) } }
            Text("Choose a PDF, image or text file up to 8 MiB. The file is uploaded to your household server.").font(.caption)
            Button("Choose and upload file") { choosing = true }.disabled(assetID.isEmpty || store.loading)
        }.disabled(!store.canWrite).navigationTitle("Upload document")
            .fileImporter(isPresented: $choosing, allowedContentTypes: [.pdf, .image, .plainText]) { result in
                switch result { case .success(let url): Task { if await upload(url) { dismiss() } }; case .failure(let error): store.error = error.localizedDescription }
            }
    }
    func upload(_ url: URL) async -> Bool {
        guard let base = store.baseURL, let property = store.property, store.canWrite else { return false }
        let accessed = url.startAccessingSecurityScopedResource(); defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        do {
            let size = try url.resourceValues(forKeys: [.fileSizeKey]).fileSize ?? 0
            guard size > 0 && size <= 8 * 1024 * 1024 else { store.error = "Choose a nonempty file no larger than 8 MiB."; return false }
            let data = try Data(contentsOf: url); guard data.count <= 8 * 1024 * 1024 else { store.error = "The file exceeds 8 MiB."; return false }
            let boundary = UUID().uuidString; var request = URLRequest(url: base.appendingPathComponent("api/attachments")); request.httpMethod = "POST"
            request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
            if !store.token.isEmpty { request.setValue("Bearer \(store.token)", forHTTPHeaderField: "Authorization") }
            var body = Data(); func append(_ value: String) { body.append(Data(value.utf8)) }
            for (key, value) in [("propertyId", property.id), ("assetId", assetID), ("type", kind)] { append("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(key)\"\r\n\r\n\(value)\r\n") }
            let filename = url.lastPathComponent.replacingOccurrences(of: "\"", with: "_").replacingOccurrences(of: "\r", with: "_").replacingOccurrences(of: "\n", with: "_")
            append("--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"; filename=\"\(filename)\"\r\nContent-Type: application/octet-stream\r\n\r\n"); body.append(data); append("\r\n--\(boundary)--\r\n"); request.httpBody = body
            store.loading = true; defer { store.loading = false }
            let (responseData, response) = try await SecureTransport.session.data(for: request)
            if let http = response as? HTTPURLResponse { store.handleStatus(http.statusCode) }
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { let message = (try? JSONSerialization.jsonObject(with: responseData) as? [String: String])?["error"] ?? "Upload failed."; store.error = message; return false }
            return true
        } catch { store.error = error.localizedDescription; return false }
    }
}

struct DocumentReviewView: View {
    @EnvironmentObject var store: Store
    let document: LibraryDocument
    @State private var review: DocumentReview?; @State private var kind = "equipment"; @State private var fields: [String: String] = [:]; @State private var confirm = false
    @State private var online = false; @State private var previewURL: URL?
    let labels: [String: [(String, String)]] = ["equipment": [("manufacturer", "Manufacturer"), ("model", "Model"), ("serialNumber", "Serial number"), ("installedOn", "Installation date"), ("warrantyExpiresOn", "Warranty expiry"), ("serviceIntervalMonths", "Service interval months")], "expense": [("description", "Description"), ("amount", "Amount"), ("date", "Invoice date"), ("supplier", "Supplier"), ("invoiceNumber", "Invoice number")], "maintenance": [("title", "Title"), ("reason", "Instruction"), ("dueOn", "Due date"), ("intervalMonths", "Interval months")]]
    var body: some View {
        Form {
            Section("Document") { Text(document.name); Text("\(document.assetName) · \(document.type)").font(.caption); Button("Open original") { Task { await openOriginal() } }.disabled(store.loading); if let note = review?.localNote { Text(note).font(.caption) }; if let warning = review?.warning { Text(warning).font(.caption) }; if let preview = review?.preview { Text(preview).font(.caption).lineLimit(12) } }
            if store.canWrite && !store.canUseOnline { Text("Applying document details requires Plus in the plan simulator.").font(.caption) }
            if store.canWrite && store.canUseOnline { Section("Review before applying") {
                if store.canUseOnline {
                    Toggle("Allow online extraction", isOn: $online)
                    if online { Text("The server may send document text or the selected file to its configured provider. Review the result before applying.").font(.caption) }
                }
                Button(store.canUseOnline && online ? "Extract with online provider" : "Extract locally") { Task { await extract() } }.disabled(store.loading)
                Picker("Apply as", selection: $kind) { Text("Equipment").tag("equipment"); Text("Expense").tag("expense"); Text("Maintenance").tag("maintenance") }.onChange(of: kind) { _ in populate() }
                ForEach(Array((labels[kind] ?? []).enumerated()), id: \.offset) { _, field in
                    let (key, label) = field
                    TextField(label, text: Binding(get: { fields[key] ?? "" }, set: { fields[key] = $0 }))
                    if let proposed = review?.proposals.first(where: { $0.kind == kind })?.fields[key], !proposed.excerpt.isEmpty { Text("Source: \(proposed.excerpt)\(proposed.page.map { " · page \($0)" } ?? "")").font(.caption).foregroundStyle(.secondary) }
                }
                Text("Check each value against the original. Dates use YYYY-MM-DD; amounts use major currency units.").font(.caption)
                Button("Apply reviewed fields") { confirm = true }.disabled(store.loading)
            } }
        }.navigationTitle("Review document").task { await load() }
            .onChange(of: store.workspace?.access?.plan) { plan in if plan == "free" { online = false } }
            .quickLookPreview($previewURL)
            .onChange(of: previewURL) { value in if value == nil { removePreview() } }
            .onDisappear { removePreview() }
            .confirmationDialog("Apply these reviewed fields?", isPresented: $confirm) { Button("Apply") { Task { await apply() } } }
    }
    func load() async { if let result: DocumentReview = await store.api("api/intelligence/documents", query: ["propertyId": document.propertyId, "assetId": document.assetId, "id": document.id]) { review = result; populate() } }
    func extract() async {
        let body: [String: Any] = ["propertyId": document.propertyId, "assetId": document.assetId, "id": document.id, "action": "extract", "allowOnline": store.canUseOnline && online]
        if let result: DocumentReview = await store.api("api/intelligence/documents", body: body) { review = result; populate() }
    }
    func openOriginal() async {
        guard let base = store.baseURL else { return }
        var components = URLComponents(url: base.appendingPathComponent("api/attachments").appendingPathComponent(document.id), resolvingAgainstBaseURL: false)
        components?.queryItems = [URLQueryItem(name: "propertyId", value: document.propertyId), URLQueryItem(name: "assetId", value: document.assetId)]
        guard let url = components?.url else { return }
        store.loading = true; defer { store.loading = false }
        do {
            var request = URLRequest(url: url); request.cachePolicy = .reloadIgnoringLocalCacheData
            if !store.token.isEmpty { request.setValue("Bearer \(store.token)", forHTTPHeaderField: "Authorization") }
            let (data, response) = try await SecureTransport.session.data(for: request)
            if let http = response as? HTTPURLResponse { store.handleStatus(http.statusCode) }
            guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode), data.count <= 8 * 1024 * 1024 else { throw URLError(.badServerResponse) }
            let directory = FileManager.default.temporaryDirectory.appendingPathComponent("HouseMaintenancePreview", isDirectory: true)
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let safeName = URL(fileURLWithPath: document.name).lastPathComponent
            let destination = directory.appendingPathComponent(safeName)
            try data.write(to: destination, options: [.atomic, .completeFileProtection]); previewURL = destination
        } catch { store.error = error.localizedDescription }
    }
    func removePreview() { let directory = FileManager.default.temporaryDirectory.appendingPathComponent("HouseMaintenancePreview", isDirectory: true); try? FileManager.default.removeItem(at: directory) }
    func populate() { fields = review?.proposals.first(where: { $0.kind == kind })?.fields.mapValues { $0.value } ?? [:] }
    func apply() async {
        struct Applied: Decodable { let application: Application }; struct Application: Decodable { let id: String }
        let values = fields.filter { !$0.value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        let body: [String: Any] = ["propertyId": document.propertyId, "assetId": document.assetId, "id": document.id, "action": "apply", "kind": kind, "fields": values, "confirmed": true]
        if let _: Applied = await store.api("api/intelligence/documents", body: body) { await store.refresh(); if store.error == nil { store.error = "Reviewed fields applied." } }
    }
}
