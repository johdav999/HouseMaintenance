import SwiftUI
import UserNotifications

struct TaskDetail: View {
    @EnvironmentObject var store: Store
    let task: TaskItem
    @State private var due = Date(); @State private var appointment = Date(); @State private var snooze = Date()
    @State private var hasAppointment = false; @State private var hasSnooze = false; @State private var assignee = ""
    @State private var note = ""; @State private var reminderStatus = ""
    @State private var reminderLead = 1; @State private var scheduling = false
    var current: TaskItem { store.tasks.first { $0.id == task.id } ?? task }
    var zone: String { store.property?.timeZone ?? TimeZone.current.identifier }
    var body: some View {
        Form {
            Section("Task") { Text(current.reason); Text("Status: \(current.status.capitalized)"); if let months = current.intervalMonths { Text("Repeats every \(months) months") } }
            Section("Schedule") {
                DatePicker("Due", selection: $due, displayedComponents: .date)
                Toggle("Appointment", isOn: $hasAppointment)
                if hasAppointment { DatePicker("Appointment date", selection: $appointment, displayedComponents: .date) }
                Toggle("Snoozed", isOn: $hasSnooze)
                if hasSnooze { DatePicker("Snooze until", selection: $snooze, displayedComponents: .date) }
                Picker("Assigned to", selection: $assignee) { Text("Unassigned").tag(""); ForEach(store.workspace?.access?.members ?? []) { Text("\($0.name) · \($0.role)").tag($0.id) } }
                if store.canWrite && current.status == "open" { Button("Save schedule") {
                    let command: [String: Any] = ["type": "updateTaskPlan", "propertyId": task.propertyId, "taskId": task.id,
                        "dueOn": propertyDate(due, zone: zone), "appointmentOn": hasAppointment ? propertyDate(appointment, zone: zone) : "",
                        "snoozedUntil": hasSnooze ? propertyDate(snooze, zone: zone) : "", "assigneeId": assignee]
                    Task { await store.send(command) }
                }.disabled(store.loading || scheduling) }
            }.environment(\.timeZone, TimeZone(identifier: zone) ?? .current).disabled(!store.canWrite || current.status != "open")
            if store.canWrite && current.status == "open" { Section("Complete") {
                TextField("Notes (optional)", text: $note, axis: .vertical)
                Button("Mark complete") { Task { await store.send(["type": "completeTask", "propertyId": task.propertyId, "taskId": task.id, "notes": note]) } }.disabled(store.loading || scheduling)
            } }
            Section("On-device reminder") {
                Text("Choose an advance reminder. A day-of reminder is also scheduled at 9:00 in the property time zone; snoozing defers reminders. Schedule again after changing the task.").font(.caption)
                Picker("Advance notice", selection: $reminderLead) { Text("Day of only").tag(0); Text("1 day before").tag(1); Text("3 days before").tag(3); Text("7 days before").tag(7) }
                Button("Schedule reminder") { scheduling = true; Task { await scheduleReminder(); scheduling = false } }.disabled(current.status != "open" || store.demoMode || store.loading || store.changingConnection || scheduling)
                Button("Remove reminder") { TaskReminders.remove(propertyID: task.propertyId, taskID: task.id); reminderStatus = "Reminders removed." }.disabled(scheduling)
                if !reminderStatus.isEmpty { Text(reminderStatus).font(.caption) }
            }
        }.navigationTitle(task.title).onAppear { load() }
    }
    func load() {
        due = parsePropertyDate(current.dueOn, zone: zone); hasAppointment = current.appointmentOn != nil; appointment = parsePropertyDate(current.appointmentOn, zone: zone)
        hasSnooze = current.snoozedUntil != nil; snooze = parsePropertyDate(current.snoozedUntil, zone: zone); assignee = current.assigneeId ?? ""
    }
    func scheduleReminder() async {
        let server = store.serverURL; let credential = store.token; let scheduledTask = current; let scheduledZone = zone
        func stillCurrent() -> Bool {
            guard !store.demoMode, !store.changingConnection, store.serverURL == server, store.token == credential, zone == scheduledZone,
                  let latest = store.tasks.first(where: { $0.id == task.id && $0.propertyId == task.propertyId }) else { return false }
            return latest.status == "open" && latest.dueOn == scheduledTask.dueOn && latest.snoozedUntil == scheduledTask.snoozedUntil && latest.appointmentOn == scheduledTask.appointmentOn
        }
        do {
            let center = UNUserNotificationCenter.current()
            guard try await center.requestAuthorization(options: [.alert, .sound]) else { reminderStatus = "Notifications are disabled in Settings."; return }
            guard stillCurrent() else { reminderStatus = "The connection or task changed. Schedule again."; return }
            let days = reminderDays(dueOn: current.dueOn, snoozedUntil: current.snoozedUntil, lead: reminderLead, zone: zone)
            guard !days.isEmpty else { reminderStatus = "The task date or property time zone is invalid."; return }
            var calendar = Calendar(identifier: .gregorian); calendar.timeZone = TimeZone(identifier: zone) ?? .current
            let future = days.filter { day in
                var parts = calendar.dateComponents([.year, .month, .day], from: parsePropertyDate(day, zone: zone)); parts.hour = 9; parts.timeZone = calendar.timeZone
                return calendar.date(from: parts).map { $0 > Date() } ?? false
            }
            guard !future.isEmpty else { reminderStatus = "The reminder times have passed. Update the schedule first."; return }
            TaskReminders.remove(propertyID: task.propertyId, taskID: task.id)
            let ids = TaskReminders.identifiers(propertyID: task.propertyId, taskID: task.id)
            let dueDay = max(current.dueOn, current.snoozedUntil ?? current.dueOn)
            for day in future {
                var components = calendar.dateComponents([.year, .month, .day], from: parsePropertyDate(day, zone: zone)); components.hour = 9; components.timeZone = calendar.timeZone
                let content = UNMutableNotificationContent(); content.title = "Maintenance due"; content.body = current.title; content.sound = .default
                try await center.add(UNNotificationRequest(identifier: day == dueDay ? ids[2] : ids[1], content: content, trigger: UNCalendarNotificationTrigger(dateMatching: components, repeats: false)))
                guard stillCurrent() else { TaskReminders.remove(propertyID: task.propertyId, taskID: task.id); reminderStatus = "The connection or task changed. Schedule again."; return }
            }
            reminderStatus = "Scheduled for \(future.joined(separator: ", ")) at 9:00 in \(zone)."
        } catch { TaskReminders.remove(propertyID: task.propertyId, taskID: task.id); reminderStatus = error.localizedDescription }
    }
}

struct NewTaskView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    @State private var title = ""; @State private var reason = ""; @State private var due = Date(); @State private var assetID = ""; @State private var interval = ""
    var body: some View {
        Form {
            TextField("Title", text: $title); TextField("Reason", text: $reason, axis: .vertical)
            DatePicker("Due", selection: $due, displayedComponents: .date).environment(\.timeZone, TimeZone(identifier: store.property?.timeZone ?? "") ?? .current)
            Picker("Equipment", selection: $assetID) { Text("None").tag(""); ForEach(store.assets.filter { $0.retiredOn == nil }) { Text($0.name).tag($0.id) } }
            TextField("Repeat interval in months (optional)", text: $interval).keyboardType(.numberPad)
            Button("Add task") {
                guard let property = store.property else { return }
                var command: [String: Any] = ["type": "addTask", "propertyId": property.id, "title": title, "reason": reason, "dueOn": propertyDate(due, zone: property.timeZone)]
                if !assetID.isEmpty { command["assetId"] = assetID }; if let value = Int(interval) { command["intervalMonths"] = value }
                Task { await store.send(command); if store.error == nil { dismiss() } }
            }.disabled(title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || (!interval.isEmpty && (Int(interval) ?? 0) <= 0) || store.loading)
        }.disabled(!store.canWrite).navigationTitle("Add task")
    }
}

struct SuggestionsView: View {
    @EnvironmentObject var store: Store
    @State private var suggestions: [Suggestion] = []
    var body: some View {
        List {
            Text("Review equipment instructions and local conditions before approving a suggestion.").font(.caption)
            if suggestions.isEmpty { Text(store.demoMode ? "Suggestions require a connected workspace." : "No suggestions available.") }
            ForEach(suggestions) { item in
                VStack(alignment: .leading, spacing: 6) {
                    Text(item.title).font(.headline); Text("Proposed: \(item.dueOn)"); Text(item.reason).font(.caption)
                    if store.canWrite { HStack {
                        Button("Approve") { act("approveSuggestion", item.key) }
                        Button("Dismiss") { act("dismissSuggestion", item.key) }
                    }.disabled(store.loading) }
                }
            }
        }.navigationTitle("Suggestions").task(id: store.property?.id) { await load() }.refreshable { await load() }
    }
    func load() async { guard !store.demoMode, let id = store.property?.id else { suggestions = []; return }; if let result: SuggestionResponse = await store.api("api/planning", query: ["propertyId": id]) { suggestions = result.suggestions } }
    func act(_ type: String, _ key: String) { guard let id = store.property?.id else { return }; Task { await store.send(["type": type, "propertyId": id, "key": key]); if store.error == nil { await load() } } }
}
