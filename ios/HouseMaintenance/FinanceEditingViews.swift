import SwiftUI

struct FinanceBudgetEditor: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let year: Int
    let budgetMinor: Int?
    @State private var budgetYear = ""; @State private var amount = ""
    var minor: Int? { store.property.flatMap { Money.minorUnits(from: amount, currency: $0.currency) } }
    var body: some View {
        Form {
            TextField("Year", text: $budgetYear).keyboardType(.numberPad)
            TextField("Budget (\(store.property?.currency ?? ""))", text: $amount).keyboardType(.decimalPad)
            Button("Save budget") {
                guard let property = store.property, let year = Int(budgetYear), let minor = minor else { return }
                Task { await store.send(["type": "setFinanceBudget", "propertyId": property.id, "year": year, "budgetMinor": minor]); if store.error == nil { dismiss() } }
            }.disabled(!store.isOwner || minor == nil || !(1...9000).contains(Int(budgetYear) ?? 0) || store.loading)
        }.navigationTitle("Annual budget").onAppear { budgetYear = String(year); if let budgetMinor = budgetMinor { amount = Money.editable(budgetMinor, currency: store.property?.currency ?? "SEK") } }
    }
}

struct FinanceProjectEditor: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let project: FinanceProject?
    let reservedExpenseIDs: Set<String>
    @State private var name = ""; @State private var planned = Date(); @State private var amount = ""; @State private var status = "planned"; @State private var notes = ""
    @State private var linked: Set<String> = []; @State private var requestID = UUID().uuidString
    var minor: Int? { store.property.flatMap { Money.minorUnits(from: amount, currency: $0.currency) } }
    var body: some View {
        Form {
            Section("Project") {
                TextField("Name", text: $name)
                DatePicker("Planned date", selection: $planned, displayedComponents: .date).environment(\.timeZone, TimeZone(identifier: store.property?.timeZone ?? "") ?? .current)
                TextField("Estimate (\(store.property?.currency ?? ""))", text: $amount).keyboardType(.decimalPad)
                Picker("Status", selection: $status) { Text("Planned").tag("planned"); Text("In progress").tag("inProgress"); Text("Completed").tag("completed"); Text("Cancelled").tag("cancelled") }
                TextField("Notes", text: $notes, axis: .vertical)
            }.disabled(!store.canWrite)
            if store.canWrite { Button("Save project") {
                guard let property = store.property, let minor = minor else { return }
                var command: [String: Any] = ["type": project == nil ? "addFinanceProject" : "updateFinanceProject", "propertyId": property.id, "name": name, "plannedOn": propertyDate(planned, zone: property.timeZone), "estimateMinor": minor, "status": status, "notes": notes]
                if let project = project { command["projectId"] = project.id } else { command["requestId"] = requestID }
                Task { await store.send(command); if store.error == nil { dismiss() } }
            }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || minor == nil || store.loading) }
            if let project = project { Section("Linked expenses") {
                Text("Apply an invoice in Documents first, then link its recorded expense. Each expense can belong to one project.").font(.caption)
                if store.expenses.isEmpty { Text("No recorded expenses.") }
                ForEach(store.expenses.filter { $0.currency == store.property?.currency }) { expense in
                    HStack {
                        VStack(alignment: .leading) { Text(expense.description); Text("\(expense.date) · \(Money.display(expense.amountMinor, currency: expense.currency))\(expense.sourceAttachmentId == nil ? "" : " · document")").font(.caption) }
                        Spacer()
                        if reservedExpenseIDs.contains(expense.id) { Text("Linked to another project").font(.caption) }
                        else if store.canWrite { Button(linked.contains(expense.id) ? "Unlink" : "Link") { changeLink(expense: expense, project: project) }.disabled(store.loading) }
                        else if linked.contains(expense.id) { Text("Linked").font(.caption) }
                    }
                }
            } }
        }.navigationTitle(project == nil ? "Add project" : "Project")
            .onAppear { if let project = project { name = project.name; planned = parsePropertyDate(project.plannedOn, zone: store.property?.timeZone ?? TimeZone.current.identifier); amount = Money.editable(project.estimateMinor, currency: store.property?.currency ?? "SEK"); status = project.status; notes = project.notes ?? ""; linked = Set(project.expenseIds) } }
    }
    func changeLink(expense: Expense, project: FinanceProject) {
        guard let property = store.property else { return }; let shouldLink = !linked.contains(expense.id)
        Task { await store.send(["type": "setFinanceExpenseLink", "propertyId": property.id, "projectId": project.id, "expenseId": expense.id, "linked": shouldLink]); if store.error == nil { if shouldLink { linked.insert(expense.id) } else { linked.remove(expense.id) } } }
    }
}
