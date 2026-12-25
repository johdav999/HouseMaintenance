import SwiftUI

struct FinanceYear: Decodable, Identifiable {
    var id: Int { year }; let year: Int; let actualMinor: Int; let committedMinor: Int; let maintenanceMinor: Int; let replacementMinor: Int; let renovationMinor: Int; let totalMinor: Int; let closingReserveMinor: Int; let assumptions: [String]
}
struct FinanceBudget: Decodable { let year: Int; let budgetMinor: Int?; let actualMinor: Int; let committedMinor: Int; let varianceMinor: Int? }
struct FinanceProject: Decodable, Identifiable { let id: String; let name: String; let plannedOn: String; let estimateMinor: Int; let status: String; let notes: String?; let expenseIds: [String]; let actualMinor: Int; let remainingMinor: Int }
struct FinanceReport: Decodable { let currency: String; let asOf: String; let inflationBps: Int; let years: [FinanceYear]; let budget: FinanceBudget; let projects: [FinanceProject]; let assumptions: [String]; let suggestedMonthlySavingsMinor: Int; let firstShortfallYear: Int? }

struct FinanceView: View {
    @EnvironmentObject var store: Store
    @State private var horizon = 5; @State private var scenario = "base"; @State private var budgetYear = 0; @State private var report: FinanceReport?
    var effectiveBudgetYear: Int { budgetYear == 0 ? (Int(propertyDate(Date(), zone: store.property?.timeZone ?? TimeZone.current.identifier).prefix(4)) ?? 2026) : budgetYear }
    var body: some View {
        List {
            Picker("Years", selection: $horizon) { ForEach([5, 10, 20], id: \.self) { Text(String($0)).tag($0) } }.pickerStyle(.segmented)
            Picker("Scenario", selection: $scenario) { ForEach(["low", "base", "high"], id: \.self) { Text($0.capitalized).tag($0) } }.pickerStyle(.segmented)
            Stepper("Budget year: \(effectiveBudgetYear)", value: Binding(get: { effectiveBudgetYear }, set: { budgetYear = $0 }), in: 1...9000)
            if store.demoMode { Text("Finance scenarios require a connected workspace. The demo forecast is available separately.") }
            if let report = report {
                Section("Plan as of \(report.asOf)") {
                    LabeledContent("Inflation", value: String(format: "%.2f%%", Double(report.inflationBps) / 100))
                    LabeledContent("Suggested monthly savings", value: Money.display(report.suggestedMonthlySavingsMinor, currency: report.currency))
                    if let year = report.firstShortfallYear { Text("First projected reserve shortfall: \(year)") }
                    ForEach(report.assumptions, id: \.self) { Text($0).font(.caption) }
                }
                Section("Budget \(report.budget.year)") {
                    if let budget = report.budget.budgetMinor { LabeledContent("Budget", value: Money.display(budget, currency: report.currency)) }
                    LabeledContent("Actual", value: Money.display(report.budget.actualMinor, currency: report.currency))
                    LabeledContent("Committed", value: Money.display(report.budget.committedMinor, currency: report.currency))
                    if let variance = report.budget.varianceMinor { LabeledContent("Variance", value: Money.display(variance, currency: report.currency)) }
                    if store.isOwner { NavigationLink("Set annual budget") { FinanceBudgetEditor(year: report.budget.year, budgetMinor: report.budget.budgetMinor) } }
                }
                ForEach(report.years) { year in Section(String(year.year)) {
                    LabeledContent("Actual", value: Money.display(year.actualMinor, currency: report.currency))
                    if year.committedMinor != 0 { LabeledContent("Committed", value: Money.display(year.committedMinor, currency: report.currency)) }
                    LabeledContent("Maintenance", value: Money.display(year.maintenanceMinor, currency: report.currency))
                    LabeledContent("Replacement", value: Money.display(year.replacementMinor, currency: report.currency))
                    LabeledContent("Renovation", value: Money.display(year.renovationMinor, currency: report.currency))
                    LabeledContent("Total", value: Money.display(year.totalMinor, currency: report.currency))
                    LabeledContent("Closing reserve", value: Money.display(year.closingReserveMinor, currency: report.currency))
                    ForEach(year.assumptions, id: \.self) { Text($0).font(.caption) }
                } }
                Section("Projects") { if store.canWrite { NavigationLink("Add project") { FinanceProjectEditor(project: nil, reservedExpenseIDs: []) } }; if report.projects.isEmpty { Text("No projects.") }; ForEach(report.projects) { project in NavigationLink { FinanceProjectEditor(project: project, reservedExpenseIDs: Set(report.projects.filter { $0.id != project.id }.flatMap { $0.expenseIds })) } label: { VStack(alignment: .leading) { Text(project.name).font(.headline); Text("\(project.plannedOn) · \(project.status)"); Text("Estimate \(Money.display(project.estimateMinor, currency: report.currency)) · Actual \(Money.display(project.actualMinor, currency: report.currency))") } } } }
            }
        }.navigationTitle("Finance scenarios").task(id: "\(store.property?.id ?? "")-\(horizon)-\(scenario)-\(effectiveBudgetYear)") { await load() }.refreshable { await load() }
    }
    func load() async {
        report = nil; guard !store.demoMode, let id = store.property?.id else { return }
        let selectedHorizon = horizon; let selectedScenario = scenario; let selectedYear = effectiveBudgetYear
        let result: FinanceReport? = await store.api("api/finance", query: ["propertyId": id, "horizon": String(selectedHorizon), "scenario": selectedScenario, "budgetYear": String(selectedYear)])
        guard !Task.isCancelled, store.property?.id == id, horizon == selectedHorizon, scenario == selectedScenario, effectiveBudgetYear == selectedYear else { return }
        report = result
    }
}

struct SensorConnectionsView: View {
    @EnvironmentObject var store: Store
    @State private var sensorID = ""
    var connections: [SensorConnection] { (store.workspace?.sensorConnections ?? []).filter { $0.propertyId == store.property?.id } }
    var readings: [SensorReading] { (store.workspace?.readings ?? []).filter { $0.propertyId == store.property?.id && (sensorID.isEmpty || $0.sensorId == sensorID) }.sorted { $0.recordedAt > $1.recordedAt } }
    var settings: SensorSettings? { store.workspace?.sensorSettings?.first { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            Section("Connections") {
                if let settings = settings { Text(settings.enabled ? "Property ingestion enabled" : "Property ingestion disabled").font(.caption) }
                else { Text("Property ingestion is not configured.").font(.caption) }
                if connections.isEmpty { Text("No configured connections.") }
                ForEach(connections) { sensor in VStack(alignment: .leading) { Text(sensor.name).font(.headline); Text("\(sensor.metric) · \(sensor.state) · every \(sensor.expectedIntervalMinutes) min").font(.caption) } }
            }
            Section("Recent readings") {
                if store.canWrite && connections.contains(where: { $0.state == "active" }) { NavigationLink("Import a reading") { SensorImportView(connections: connections.filter { $0.state == "active" }) } }
                Picker("Connection", selection: $sensorID) { Text("All readings").tag(""); ForEach(connections) { Text($0.name).tag($0.id) } }
                if readings.isEmpty { Text("No readings recorded.") }
                ForEach(Array(readings.prefix(100))) { reading in VStack(alignment: .leading) { Text("\(reading.sensor): \(reading.value.formatted()) \(unit(reading.metric))"); Text(localTime(reading.recordedAt)).font(.caption).foregroundStyle(.secondary) } }
                Text("Energy is kWh per configured measurement interval.").font(.caption)
            }
        }.navigationTitle("Sensors")
    }
    func unit(_ metric: String) -> String { ["humidity": "%", "temperature": "°C", "waterFlow": "L/min", "energy": "kWh"][metric] ?? "" }
    func localTime(_ value: String) -> String {
        let iso = ISO8601DateFormatter(); iso.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = iso.date(from: value) ?? ISO8601DateFormatter().date(from: value)
        guard let date = date else { return value }
        let formatter = DateFormatter(); formatter.dateStyle = .medium; formatter.timeStyle = .short
        formatter.timeZone = TimeZone(identifier: store.property?.timeZone ?? "") ?? .current
        return formatter.string(from: date) + " · " + (store.property?.timeZone ?? TimeZone.current.identifier)
    }
}
