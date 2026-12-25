import SwiftUI

struct ForecastView: View {
    @EnvironmentObject var store: Store
    var entries: [Forecast] { (store.workspace?.forecast ?? []).filter { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            if entries.isEmpty { Text("No forecast available yet.") }
            ForEach(entries, id: \.year) { entry in
                Section(String(entry.year)) {
                    LabeledContent("Actual", value: money(entry.actualMinor, entry.currency))
                    LabeledContent("Maintenance", value: money(entry.maintenanceMinor, entry.currency))
                    LabeledContent("Replacement", value: money(entry.replacementMinor, entry.currency))
                    LabeledContent("Total", value: money(entry.totalMinor, entry.currency))
                    ForEach(Array(entry.assumptions.enumerated()), id: \.offset) { _, assumption in Text(assumption).font(.caption) }
                }
            }
        }.navigationTitle("Cost forecast")
    }
}

private func money(_ amount: Int, _ currency: String) -> String {
    (Decimal(amount) / 100).formatted(.currency(code: currency))
}

struct SensorAlertsView: View {
    @EnvironmentObject var store: Store
    var alerts: [SensorAlert] { (store.workspace?.alerts ?? []).filter { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            NavigationLink("Record reading") { AddReadingView() }.disabled(store.property == nil)
            if alerts.isEmpty { Text("No sensor alerts.") }
            ForEach(alerts) { alert in
                VStack(alignment: .leading, spacing: 6) {
                    Text(alert.title).font(.headline); Text(alert.status.capitalized).font(.caption)
                    Text(alert.explanation); Text(alert.recommendation)
                    if alert.status == "open" { Button("Dismiss") { Task { await store.send(["type": "dismissAlert", "propertyId": alert.propertyId, "alertId": alert.id]) } }.disabled(store.loading) }
                }
            }
        }.navigationTitle("Sensor attention")
    }
}

struct ServiceRequestsView: View {
    @EnvironmentObject var store: Store
    @State private var description = ""
    var requests: [ServiceRequest] { (store.workspace?.requests ?? []).filter { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            Section("New request") {
                TextField("Describe work needed", text: $description, axis: .vertical)
                Button("Create draft") { if let id = store.property?.id { Task { await store.send(["type": "addRequest", "propertyId": id, "description": description]) } } }.disabled(description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.property == nil || store.loading)
            }
            Section("Requests") {
                if requests.isEmpty { Text("No service requests.") }
                ForEach(requests) { request in NavigationLink { ServiceRequestDetail(request: request) } label: { VStack(alignment: .leading) { Text(request.description); Text(request.status.capitalized).font(.caption).foregroundStyle(.secondary) } } }
            }
        }.navigationTitle("Service requests")
    }
}

struct ServiceRequestDetail: View {
    @EnvironmentObject var store: Store
    let request: ServiceRequest
    @State private var confirmingAuthorization = false
    @State private var quoteToApprove: Quote?
    var current: ServiceRequest { store.workspace?.requests?.first(where: { $0.id == request.id }) ?? request }
    var body: some View {
        List {
            Section("Request") {
                Text(current.description); Text(current.status.capitalized)
                if current.status == "draft" { Button("Authorize request") { confirmingAuthorization = true } }
                if current.status == "approved" {
                    Button("Mark service complete") { Task { await store.send(["type": "completeRequest", "propertyId": current.propertyId, "requestId": current.id]) } }.disabled(store.loading)
                }
            }
            Section("Quotes") {
                if current.status == "authorized" { NavigationLink("Record quote") { AddQuoteView(request: current) } }
                if current.quotes.isEmpty { Text("No quotes yet.") }
                ForEach(current.quotes) { quote in
                    VStack(alignment: .leading, spacing: 5) {
                        Text(quote.provider).font(.headline); Text(quote.scope); Text(quote.appointmentOn)
                        Text(money(quote.amountMinor, store.property?.currency ?? "SEK"))
                        if current.status == "authorized" { Button("Approve quote") { quoteToApprove = quote } }
                    }
                }
            }
        }.navigationTitle("Service request")
        .confirmationDialog("Authorize this service request?", isPresented: $confirmingAuthorization) {
            Button("Authorize") { Task { await store.send(["type": "authorizeRequest", "propertyId": current.propertyId, "requestId": current.id, "approved": true]) } }
        } message: { Text("This records your explicit authorization.") }
        .confirmationDialog("Approve this quote?", isPresented: Binding(get: { quoteToApprove != nil }, set: { if !$0 { quoteToApprove = nil } })) {
            Button("Approve") { if let quote = quoteToApprove { Task { await store.send(["type": "approveQuote", "propertyId": current.propertyId, "requestId": current.id, "quoteId": quote.id, "approved": true]); quoteToApprove = nil } } }
        } message: { if let quote = quoteToApprove { Text("\(quote.provider): \(money(quote.amountMinor, store.property?.currency ?? "SEK"))") } }
    }
}

private func dateOnly(_ date: Date, timeZone: String) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = Calendar(identifier: .gregorian)
    formatter.timeZone = TimeZone(identifier: timeZone) ?? .current
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
}

struct AddQuoteView: View {
    @EnvironmentObject var store: Store
    let request: ServiceRequest
    @State private var provider = ""
    @State private var scope = ""
    @State private var amount = ""
    @State private var appointment = Date()
    var amountMinor: Int? {
        guard let value = Decimal(string: amount.replacingOccurrences(of: ",", with: ".")), value >= 0, value <= 1_000_000_000 else { return nil }
        let rounded = NSDecimalNumber(decimal: value * 100).rounding(accordingToBehavior: NSDecimalNumberHandler(roundingMode: .plain, scale: 0, raiseOnExactness: false, raiseOnOverflow: false, raiseOnUnderflow: false, raiseOnDivideByZero: false))
        return rounded.intValue
    }
    var body: some View {
        Form {
            TextField("Provider", text: $provider)
            TextField("Scope of work", text: $scope, axis: .vertical)
            TextField("Amount (\(store.property?.currency ?? ""))", text: $amount).keyboardType(.decimalPad)
            DatePicker("Appointment", selection: $appointment, displayedComponents: .date)
                .environment(\.timeZone, TimeZone(identifier: store.property?.timeZone ?? "") ?? .current)
            Button("Save quote") {
                guard let minor = amountMinor else { return }
                let date = dateOnly(appointment, timeZone: store.property?.timeZone ?? TimeZone.current.identifier)
                Task { await store.send(["type": "addQuote", "propertyId": request.propertyId, "requestId": request.id, "provider": provider, "scope": scope, "amountMinor": minor, "appointmentOn": date]) }
            }.disabled(provider.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || scope.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || amountMinor == nil || store.loading)
        }.navigationTitle("Record quote")
    }
}

struct AddReadingView: View {
    @EnvironmentObject var store: Store
    @State private var sensor = ""
    @State private var metric = "humidity"
    @State private var value = ""
    @State private var recorded = Date()
    @State private var assetID = ""
    var number: Double? {
        guard let result = Double(value.replacingOccurrences(of: ",", with: ".")), result.isFinite else { return nil }
        let bounds: [String: ClosedRange<Double>] = ["humidity": 0...100, "temperature": -100...150, "waterFlow": 0...10000, "energy": 0...100000]
        guard bounds[metric]?.contains(result) == true else { return nil }
        return result
    }
    var body: some View {
        Form {
            TextField("Sensor name", text: $sensor)
            Picker("Metric", selection: $metric) {
                Text("Humidity (%)").tag("humidity")
                Text("Temperature (°C)").tag("temperature")
                Text("Water flow (L/min)").tag("waterFlow")
                Text("Energy (kWh)").tag("energy")
            }
            TextField("Value", text: $value).keyboardType(.numbersAndPunctuation)
            DatePicker("Recorded at", selection: $recorded, in: ...Date())
            Picker("Equipment", selection: $assetID) {
                Text("None").tag("")
                ForEach(store.assets) { asset in Text(asset.name).tag(asset.id) }
            }
            Button("Save reading") {
                guard let propertyID = store.property?.id, let value = number else { return }
                var payload: [String: Any] = ["type": "addReading", "propertyId": propertyID, "sensor": sensor, "metric": metric, "value": value, "recordedAt": ISO8601DateFormatter().string(from: recorded)]
                if !assetID.isEmpty { payload["assetId"] = assetID }
                Task { await store.send(payload) }
            }.disabled(sensor.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || number == nil || store.property == nil || store.loading)
        }.navigationTitle("Record reading")
    }
}
