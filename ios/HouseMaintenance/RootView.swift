import SwiftUI
import PhotosUI
import UIKit

private let forest = Color(red: 0.114, green: 0.353, blue: 0.275)

struct RootView: View {
    @EnvironmentObject var store: Store
    var body: some View {
        TabView {
            NavigationStack { TodayView() }.tabItem { Label("Today", systemImage: "house") }
            NavigationStack { PropertyView() }.tabItem { Label("Property", systemImage: "square.grid.2x2") }
            NavigationStack { TasksView() }.tabItem { Label("Tasks", systemImage: "checklist") }
            NavigationStack { CostsView() }.tabItem { Label("Costs", systemImage: "creditcard") }
        }.tint(forest).task { await store.refresh() }
        .alert("House Maintenance", isPresented: Binding(get: { store.error != nil }, set: { if !$0 { store.error = nil } })) {
            Button("OK", role: .cancel) { store.error = nil }
        } message: { Text(store.error ?? "") }
    }
}

struct TodayView: View {
    @EnvironmentObject var store: Store
    var body: some View {
        List {
            if store.demoMode { Section { Label("Demo data · read only", systemImage: "info.circle") } }
            if store.loading { ProgressView("Loading workspace") }
            Section("My Home") {
                if let property = store.property { Text(property.name).font(.headline); Text(property.location).foregroundStyle(.secondary) }
                else { Text("No property available. Add one in Property.") }
            }
            Section("Next task") {
                if let task = store.tasks.filter({ $0.status == "open" }).sorted(by: { $0.dueOn < $1.dueOn }).first {
                    VStack(alignment: .leading, spacing: 6) { Text(task.title).font(.headline); Text("Due \(task.dueOn)").foregroundStyle(.secondary) }
                } else { Text("No upcoming tasks.") }
                NavigationLink("Diagnose an issue") { DiagnoseView() }
            }
            Section("More") {
                NavigationLink("Sensor attention") { SensorAlertsView() }
                NavigationLink("Service requests") { ServiceRequestsView() }
                NavigationLink("Contractors") { ContractorsView() }
                NavigationLink("Documents") { DocumentsView() }
                NavigationLink("Assistant") { AssistantView() }
                NavigationLink("Settings") { SettingsView() }
                Button("Refresh") { Task { await store.refresh() } }
            }
        }.navigationTitle("Today").refreshable { await store.refresh() }
    }
}

struct PropertyView: View {
    @EnvironmentObject var store: Store
    var body: some View {
        List {
            Section("Property") {
                if let properties = store.workspace?.properties, !properties.isEmpty {
                    Picker("Selected property", selection: Binding(get: { store.property?.id ?? "" }, set: { store.selectedPropertyID = $0 })) {
                        ForEach(properties) { property in Text(property.name).tag(property.id) }
                    }
                    if let property = store.property { Text(property.location).foregroundStyle(.secondary) }
                if let access = store.workspace?.access { Text("\(access.name ?? "Household member") · \(access.role.capitalized)").font(.caption).foregroundStyle(.secondary) }
                } else { Text("No property yet.") }
                if store.isOwner && store.planAllowsProperty { NavigationLink("Add property") { AddPropertyView() } }
                if store.isOwner && !store.planAllowsProperty { Text("Adding a second property requires Pro in the plan simulator.").font(.caption) }
            }
            Section("Equipment") {
                NavigationLink("Rooms and condition") { RoomsView() }
                if store.assets.isEmpty { Text("No equipment yet.") }
                ForEach(store.assets.filter { $0.retiredOn == nil }) { asset in NavigationLink { AssetEditor(asset: asset) } label: { VStack(alignment: .leading) { Text(asset.name); Text("\(asset.category) · \(asset.location)").font(.caption).foregroundStyle(.secondary) } } }
            }
            if store.canWrite { NavigationLink("Add equipment") { AddAssetView() }.disabled(store.property == nil) }
            if store.canWrite && store.canUseOnline { NavigationLink("Review photo evidence") { EvidenceView() }.disabled(store.property == nil) }
        }.navigationTitle("Property").refreshable { await store.refresh() }
    }
}

struct TasksView: View {
    @EnvironmentObject var store: Store
    @State private var date = Date()
    @State private var selectedDayOnly = false
    var zone: String { store.property?.timeZone ?? TimeZone.current.identifier }
    var selectedDay: String { propertyDate(date, zone: zone) }
    var visits: [CalendarVisit] {
        calendarVisits(tasks: store.tasks, requests: (store.workspace?.requests ?? []).filter { $0.propertyId == store.property?.id })
            .filter { !selectedDayOnly || $0.date == selectedDay }
    }
    var body: some View {
        List {
            if store.canWrite { NavigationLink("Add task") { NewTaskView() } }
            NavigationLink("Review suggestions") { SuggestionsView() }
            Section("Calendar") {
                DatePicker("Date", selection: $date, displayedComponents: .date).datePickerStyle(.graphical).environment(\.timeZone, TimeZone(identifier: store.property?.timeZone ?? "") ?? .current)
                Toggle("Show selected date only", isOn: $selectedDayOnly)
            }
            if store.tasks.isEmpty { Text("No maintenance tasks yet.") }
            ForEach(store.tasks.filter { !selectedDayOnly || $0.dueOn == selectedDay }.sorted { $0.dueOn < $1.dueOn }) { task in
                NavigationLink { TaskDetail(task: task) } label: { VStack(alignment: .leading, spacing: 6) {
                    Text(task.title).font(.headline); Text("\(task.dueOn) · \(task.status.capitalized)").foregroundStyle(.secondary); Text(task.reason).font(.caption)
                }.padding(.vertical, 4) }
            }
            Section("Appointments") {
                if visits.isEmpty { Text("No appointments\(selectedDayOnly ? " on this date" : "").") }
                ForEach(visits) { visit in
                    if let request = visit.request { NavigationLink { ServiceRequestDetail(request: request) } label: { visitLabel(visit, title: request.description) } }
                    else if let task = visit.task { NavigationLink { TaskDetail(task: task) } label: { visitLabel(visit, title: task.title) } }
                }
            }
        }.navigationTitle("Tasks").refreshable { await store.refresh() }
    }
    func visitLabel(_ visit: CalendarVisit, title: String) -> some View {
        VStack(alignment: .leading) { Text(title); Text([visit.date, visit.time, zone].compactMap { $0 }.joined(separator: " · ")).font(.caption).foregroundStyle(.secondary) }
    }
}

struct CostsView: View {
    @EnvironmentObject var store: Store
    var body: some View {
        List {
            if store.expenses.isEmpty { Text("No costs recorded yet.") }
            ForEach(store.expenses) { expense in
                HStack { VStack(alignment: .leading) { Text(expense.description); Text(expense.date).font(.caption).foregroundStyle(.secondary) }; Spacer(); Text(Money.display(expense.amountMinor, currency: expense.currency)) }
            }
            if store.canWrite { NavigationLink("Record cost") { AddCostView() }.disabled(store.property == nil) }
            NavigationLink("Cost forecast") { ForecastView() }
            NavigationLink("Finance scenarios") { FinanceView() }
        }.navigationTitle("Costs").refreshable { await store.refresh() }
    }
}

struct AddAssetView: View {
    @EnvironmentObject var store: Store
    @State private var name = ""; @State private var category = ""; @State private var location = ""
    var body: some View {
        Form { TextField("Name", text: $name); TextField("Category", text: $category); TextField("Location", text: $location)
            Button("Save equipment") { if let id = store.property?.id { Task { await store.send(["type": "addAsset", "propertyId": id, "name": name, "category": category, "location": location]) } } }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || category.isEmpty || location.isEmpty || store.loading)
        }.disabled(!store.canWrite).navigationTitle("Add equipment")
    }
}

struct AddCostView: View {
    @EnvironmentObject var store: Store
    @State private var description = ""; @State private var amount = ""; @State private var date = Date()
    var body: some View {
        Form { TextField("Description", text: $description); TextField("Amount", text: $amount).keyboardType(.decimalPad); DatePicker("Date", selection: $date, displayedComponents: .date)
            Button("Save cost") { if let property = store.property, let minor = Money.minorUnits(from: amount, currency: property.currency) {
                let formatter = DateFormatter(); formatter.calendar = Calendar(identifier: .gregorian); formatter.locale = Locale(identifier: "en_US_POSIX"); formatter.timeZone = TimeZone(identifier: store.property?.timeZone ?? "") ?? .current; formatter.dateFormat = "yyyy-MM-dd"
                Task { await store.send(["type": "addExpense", "propertyId": property.id, "description": description, "amountMinor": minor, "date": formatter.string(from: date)]) }
            } }.disabled(description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.property.flatMap { Money.minorUnits(from: amount, currency: $0.currency) } == nil || store.loading)
        }.disabled(!store.canWrite).navigationTitle("Record cost")
    }
}

struct DiagnoseView: View {
    @EnvironmentObject var store: Store
    @State private var symptoms = ""
    var body: some View {
        Form { if store.canWrite { Section("Describe the issue") { TextField("Symptoms", text: $symptoms, axis: .vertical); Button("Get guidance") { if let id = store.property?.id { Task { await store.send(["type": "addDiagnosis", "propertyId": id, "symptoms": symptoms]) } } }.disabled(symptoms.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.property == nil || store.loading) } }
            Section("Guidance") { Text("Guidance does not replace a qualified professional. For immediate danger, contact emergency services.").font(.caption); if store.diagnoses.isEmpty { Text("No guidance yet.") }; ForEach(store.diagnoses.reversed()) { diagnosis in VStack(alignment: .leading, spacing: 8) { Text(diagnosis.urgency.capitalized).font(.headline); Text(diagnosis.summary); ForEach(diagnosis.checks, id: \.self) { Text("• \($0)") }; ForEach(diagnosis.questions, id: \.self) { Text($0) }; ForEach(diagnosis.sources, id: \.self) { Text($0).font(.caption) } } } }
        }.navigationTitle("Diagnose")
    }
}

struct SettingsView: View {
    @EnvironmentObject var store: Store
    @State private var url = ""; @State private var token = ""; @State private var demo = true; @State private var changing = false
    var body: some View {
        Form { Toggle("Demo mode", isOn: $demo); TextField("Server URL", text: $url).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled(); SecureField("New bearer token (optional)", text: $token).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("Save and connect") {
                let newURL = url.trimmingCharacters(in: .whitespacesAndNewlines)
                let oldOrigin = httpsOrigin(URL(string: store.serverURL)); let newOrigin = httpsOrigin(URL(string: newURL))
                let newToken = token.trimmingCharacters(in: .whitespacesAndNewlines)
                let clearReminders = oldOrigin != newOrigin || (!newToken.isEmpty && newToken != store.token) || (!store.demoMode && demo)
                changing = true; store.changingConnection = true
                Task {
                    if clearReminders { await TaskReminders.removeAll() }
                    if !newToken.isEmpty { store.token = newToken }
                    else if oldOrigin == nil || oldOrigin != newOrigin { store.token = "" }
                    store.serverURL = newURL; store.demoMode = demo; store.workspace = nil; token = ""; await store.refresh(); changing = false; store.changingConnection = false
                }
            }.disabled(changing)
            Button("Remove saved token", role: .destructive) { changing = true; store.changingConnection = true; Task { await TaskReminders.removeAll(); token = ""; store.token = ""; store.workspace = nil; changing = false; store.changingConnection = false } }.disabled(changing)
            Text("Leave the token blank to keep it for the same HTTPS host. A different host requires its own token.").font(.caption)
            Text("In the web app, sign in and open Household > Personal device token. Generate a token, copy it once, and paste it here with the HTTPS server address. The token is stored in this device Keychain and has your household role.").font(.caption).foregroundStyle(.secondary)
        }.navigationTitle("Settings").onAppear { url = store.serverURL; token = ""; demo = store.demoMode }
    }
}
