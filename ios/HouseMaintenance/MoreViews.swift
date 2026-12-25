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
    Money.display(amount, currency: currency)
}

struct SensorAlertsView: View {
    @EnvironmentObject var store: Store
    var alerts: [SensorAlert] { (store.workspace?.alerts ?? []).filter { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            NavigationLink("Connections and readings") { SensorConnectionsView() }
            if store.canWrite { NavigationLink("Record reading") { AddReadingView() }.disabled(store.property == nil) }
            if alerts.isEmpty { Text("No sensor alerts.") }
            ForEach(alerts) { alert in
                VStack(alignment: .leading, spacing: 6) {
                    Text(alert.title).font(.headline); Text(alert.status.capitalized).font(.caption)
                    Text(alert.explanation); Text(alert.recommendation)
                    if let task = store.tasks.first(where: { $0.alertId == alert.id }) {
                        NavigationLink { TaskDetail(task: task) } label: { Text("Review task: \(task.title) · \(task.status.capitalized)") }
                    } else if store.canWrite && alert.status == "open" {
                        Button("Add review task") { Task { await store.send(["type": "planAlert", "propertyId": alert.propertyId, "alertId": alert.id]) } }.disabled(store.loading)
                    }
                    if let ids = alert.readingIds, !ids.isEmpty { DisclosureGroup("Related readings") {
                        ForEach((store.workspace?.readings ?? []).filter { $0.propertyId == alert.propertyId && ids.contains($0.id) && (alert.sensorId == nil || $0.sensorId == alert.sensorId) }) { reading in
                            Text("\(reading.sensor): \(reading.value.formatted()) · \(reading.recordedAt)").font(.caption)
                        }
                    } }
                    if store.canWrite && alert.status == "open" { Button("Dismiss") { Task { await store.send(["type": "dismissAlert", "propertyId": alert.propertyId, "alertId": alert.id]) } }.disabled(store.loading) }
                }
            }
        }.navigationTitle("Sensor attention")
    }
}

struct ServiceRequestsView: View {
    @EnvironmentObject var store: Store
    @State private var description = ""
    @State private var assetID = ""
    @State private var taskID = ""
    var requests: [ServiceRequest] { (store.workspace?.requests ?? []).filter { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            NavigationLink("Contractors") { ContractorsView() }
            if store.canWrite && !store.hasProFeatures { Text("New requests require Pro in the plan simulator. Existing requests stay available.").font(.caption) }
            if store.canWrite && store.hasProFeatures { Section("New request") {
                TextField("Describe work needed", text: $description, axis: .vertical)
                Picker("Equipment", selection: $assetID) { Text("Whole property").tag(""); ForEach(store.assets.filter { $0.retiredOn == nil }) { Text($0.name).tag($0.id) } }.onChange(of: assetID) { _ in taskID = "" }
                Picker("Linked task", selection: $taskID) { Text("None").tag(""); ForEach(store.tasks.filter { $0.status == "open" && (assetID.isEmpty || $0.assetId == assetID) }) { Text($0.title).tag($0.id) } }
                Button("Create draft") { if let id = store.property?.id { var payload: [String: Any] = ["type": "addRequest", "propertyId": id, "description": description]; if !assetID.isEmpty { payload["assetId"] = assetID }; if !taskID.isEmpty { payload["taskId"] = taskID }; Task { await store.send(payload); if store.error == nil { description = ""; taskID = ""; assetID = "" } } } }.disabled(description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.property == nil || store.loading)
            }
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
    @State private var bookingReference = ""
    @State private var confirmingBooking = false
    @State private var confirmingCancellation = false
    @State private var contactID = ""
    @State private var confirmingContact = false
    var current: ServiceRequest { store.workspace?.requests?.first(where: { $0.id == request.id }) ?? request }
    var today: String { dateOnly(Date(), timeZone: store.property?.timeZone ?? TimeZone.current.identifier) }
    var approvedQuote: Quote? { current.quotes.first { $0.id == current.approvedQuoteId && $0.supersededAt == nil } }
    var body: some View {
        List {
            Section("Request") {
                Text(current.description); Text(current.status.capitalized)
                if store.isOwner && current.status == "draft" { Button("Authorize request") { confirmingAuthorization = true } }
                if store.isOwner && current.status == "authorized" {
                    Picker("Contractor contacted", selection: $contactID) { Text("Select contractor").tag(""); ForEach((store.workspace?.contractors ?? []).filter { $0.propertyId == current.propertyId && $0.archivedAt == nil }) { Text($0.name).tag($0.id) } }
                    Text("Contact the contractor yourself before recording it here.").font(.caption)
                    Button("Record contact") { confirmingContact = true }.disabled(contactID.isEmpty || store.loading)
                }
                if store.isOwner && current.status == "approved" {
                    Text("First confirm the appointment directly with the provider.").font(.caption)
                    TextField("Booking reference or confirmation details", text: $bookingReference)
                    Button("Record confirmed booking") { confirmingBooking = true }
                        .disabled(bookingReference.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ||
                            (approvedQuote?.appointmentOn ?? "") < today || store.loading)
                }
                if store.isOwner && current.status == "booked" {
                    NavigationLink("Complete service and reconcile cost") { CompleteServiceView(request: current) }
                        .disabled(approvedQuote == nil || (approvedQuote?.appointmentOn ?? "") > today || store.loading)
                }
                if store.isOwner && (current.status == "approved" || current.status == "booked") { NavigationLink("Change approved terms") { ReopenRequestView(request: current) } }
                if store.isOwner && current.status != "completed" && current.status != "cancelled" { Button("Cancel request", role: .destructive) { confirmingCancellation = true } }
            }
            Section("Quotes") {
                if store.canWrite && current.status == "authorized" { NavigationLink("Record quote") { AddQuoteView(request: current) } }
                if current.quotes.isEmpty { Text("No quotes yet.") }
                ForEach(current.quotes) { quote in
                    VStack(alignment: .leading, spacing: 5) {
                        Text(quote.provider).font(.headline)
                        Text(quote.scope)
                        Text([quote.appointmentOn, quote.time, store.property?.timeZone].compactMap { $0 }.joined(separator: " · "))
                        Text(money(quote.amountMinor, store.property?.currency ?? "SEK"))
                        if quote.supersededAt != nil {
                            Text("Superseded").font(.caption).foregroundStyle(.secondary)
                        } else if current.approvedQuoteId == quote.id {
                            Text("Approved terms").font(.caption).bold()
                        } else if store.isOwner && current.status == "authorized" {
                            Button("Approve quote") { quoteToApprove = quote }
                                .disabled(quote.appointmentOn < today || store.loading)
                        }
                    }
                }
            }
            if let events = current.events, !events.isEmpty { Section("Activity") { ForEach(events) { event in VStack(alignment: .leading) { Text(event.detail); Text("\(event.by) · \(event.at)").font(.caption).foregroundStyle(.secondary) } } } }
        }.navigationTitle("Service request")
        .confirmationDialog("Have you contacted this contractor?", isPresented: $confirmingContact) { Button("Record contact") { Task { await store.send(["type": "recordContact", "propertyId": current.propertyId, "requestId": current.id, "contractorId": contactID, "confirmed": true]) } } }
        .confirmationDialog("Have you confirmed this appointment with the provider?", isPresented: $confirmingBooking) {
            Button("Yes, record booking") {
                if let quoteID = current.approvedQuoteId {
                    Task { await store.send(["type": "confirmBooking", "propertyId": current.propertyId, "requestId": current.id, "quoteId": quoteID, "confirmed": true, "reference": bookingReference.trimmingCharacters(in: .whitespacesAndNewlines)]) }
                }
            }
        } message: { Text("This saves the confirmation in your household records.") }
        .confirmationDialog("Cancel this household record?", isPresented: $confirmingCancellation) { Button("Cancel request", role: .destructive) { Task { await store.send(["type": "cancelRequest", "propertyId": current.propertyId, "requestId": current.id]) } } } message: { Text("This does not contact the provider.") }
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
    @State private var contractorID = ""
    @State private var time = ""
    var amountMinor: Int? {
        guard let currency = store.property?.currency else { return nil }
        return Money.minorUnits(from: amount, currency: currency)
    }
    var body: some View {
        Form {
            Picker("Contractor", selection: $contractorID) { Text("Other provider").tag(""); ForEach((store.workspace?.contractors ?? []).filter { $0.propertyId == request.propertyId && $0.archivedAt == nil }) { Text($0.name).tag($0.id) } }
            if contractorID.isEmpty { TextField("Provider", text: $provider) }
            TextField("Scope of work", text: $scope, axis: .vertical)
            TextField("Amount (\(store.property?.currency ?? ""))", text: $amount).keyboardType(.decimalPad)
            DatePicker("Appointment", selection: $appointment, displayedComponents: .date)
                .environment(\.timeZone, TimeZone(identifier: store.property?.timeZone ?? "") ?? .current)
            TextField("Time HH:mm (optional)", text: $time).keyboardType(.numbersAndPunctuation)
            Button("Save quote") {
                guard let minor = amountMinor else { return }
                let date = dateOnly(appointment, timeZone: store.property?.timeZone ?? TimeZone.current.identifier)
                var payload: [String: Any] = ["type": "addQuote", "propertyId": request.propertyId, "requestId": request.id, "provider": provider, "scope": scope, "amountMinor": minor, "appointmentOn": date]
                if !contractorID.isEmpty { payload["contractorId"] = contractorID }; if !time.isEmpty { payload["time"] = time }
                Task { await store.send(payload) }
            }.disabled((contractorID.isEmpty && provider.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) || scope.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || amountMinor == nil || store.loading)
        }.disabled(!store.canWrite).navigationTitle("Record quote")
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
        }.disabled(!store.canWrite).navigationTitle("Record reading")
    }
}
