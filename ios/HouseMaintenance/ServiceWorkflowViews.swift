import SwiftUI

struct ContractorsView: View {
    @EnvironmentObject var store: Store
    @State private var search = ""
    var contractors: [Contractor] { (store.workspace?.contractors ?? []).filter { $0.propertyId == store.property?.id && $0.archivedAt == nil && (search.isEmpty || "\($0.name) \($0.trade) \($0.email ?? "") \($0.phone ?? "")".localizedCaseInsensitiveContains(search)) } }
    var body: some View {
        List {
            if store.canWrite { NavigationLink("Add contractor") { ContractorEditor(contractor: nil) } }
            if contractors.isEmpty { Text("No matching contractors.") }
            ForEach(contractors) { person in NavigationLink { ContractorEditor(contractor: person) } label: { VStack(alignment: .leading) { Text(person.name); Text(person.trade).font(.caption).foregroundStyle(.secondary) } } }
        }.searchable(text: $search).navigationTitle("Contractors")
    }
}

struct ContractorEditor: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let contractor: Contractor?
    @State private var name = ""; @State private var trade = ""; @State private var email = ""; @State private var phone = ""; @State private var notes = ""; @State private var rating = 0; @State private var archive = false
    var body: some View {
        Form {
            TextField("Name", text: $name); TextField("Trade", text: $trade)
            TextField("Email", text: $email).keyboardType(.emailAddress).textInputAutocapitalization(.never)
            TextField("Phone", text: $phone).keyboardType(.phonePad); TextField("Notes", text: $notes, axis: .vertical)
            Picker("Personal rating", selection: $rating) { Text("None").tag(0); ForEach(1...5, id: \.self) { Text("\($0) of 5").tag($0) } }
            if store.canWrite { Button("Save contractor") {
                guard let property = store.property else { return }
                var command: [String: Any] = ["type": contractor == nil ? "addContractor" : "updateContractor", "propertyId": property.id, "name": name, "trade": trade, "email": email, "phone": phone, "notes": notes]
                if rating > 0 { command["rating"] = rating }; if let contractor = contractor { command["contractorId"] = contractor.id }
                Task { await store.send(command); if store.error == nil { dismiss() } }
            }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || trade.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.loading) }
            if store.isOwner && contractor != nil { Button("Archive contractor", role: .destructive) { archive = true } }
        }.navigationTitle(contractor == nil ? "Add contractor" : "Contractor")
            .onAppear { name = contractor?.name ?? ""; trade = contractor?.trade ?? ""; email = contractor?.email ?? ""; phone = contractor?.phone ?? ""; notes = contractor?.notes ?? ""; rating = contractor?.rating ?? 0 }
            .confirmationDialog("Archive this contractor? Existing quotes remain.", isPresented: $archive) { Button("Archive", role: .destructive) { if let person = contractor { Task { await store.send(["type": "archiveContractor", "propertyId": person.propertyId, "contractorId": person.id, "confirmed": true]); if store.error == nil { dismiss() } } } } }
    }
}

struct ReopenRequestView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let request: ServiceRequest
    @State private var reason = ""; @State private var confirm = false
    var body: some View {
        Form {
            Text("Changing approved terms withdraws approval and the recorded appointment. Record and approve a revised quote, then confirm the booking again.")
            TextField("Reason for change", text: $reason, axis: .vertical)
            Button("Change approved terms") { confirm = true }.disabled(reason.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.loading)
        }.disabled(!store.isOwner).navigationTitle("Change terms")
            .confirmationDialog("Withdraw approval and reopen this request?", isPresented: $confirm) { Button("Reopen request") { Task { await store.send(["type": "reopenRequest", "propertyId": request.propertyId, "requestId": request.id, "reason": reason, "confirmed": true]); if store.error == nil { dismiss() } } } }
    }
}

struct CompleteServiceView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let request: ServiceRequest
    @State private var mode = "none"; @State private var amount = ""; @State private var expenseID = ""; @State private var notes = ""; @State private var confirm = false
    var minor: Int? { store.property.flatMap { Money.minorUnits(from: amount, currency: $0.currency) } }
    var eligible: [Expense] { store.expenses.filter { $0.serviceRequestId == nil && $0.assetId == request.assetId } }
    var body: some View {
        Form {
            Picker("Actual cost", selection: $mode) { Text("Leave unrecorded").tag("none"); Text("Record amount").tag("amount"); Text("Link recorded expense").tag("expense") }
            if mode == "amount" { TextField("Actual amount (\(store.property?.currency ?? ""))", text: $amount).keyboardType(.decimalPad) }
            if mode == "expense" { Picker("Expense", selection: $expenseID) { Text("Select expense").tag(""); ForEach(eligible) { Text("\($0.date) · \($0.description) · \(Money.display($0.amountMinor, currency: $0.currency))").tag($0.id) } }; Text("Review and apply an invoice in Documents first to link its expense here.").font(.caption) }
            TextField("Completion notes", text: $notes, axis: .vertical)
            Text("The quote is an estimate and is not recorded as an expense automatically.").font(.caption)
            Button("Complete visit") { confirm = true }.disabled((mode == "amount" && minor == nil) || (mode == "expense" && expenseID.isEmpty) || store.loading)
        }.disabled(!store.isOwner).navigationTitle("Complete service")
            .confirmationDialog("Complete this visit and any linked task?", isPresented: $confirm) { Button("Confirm completion") {
                var command: [String: Any] = ["type": "completeRequest", "propertyId": request.propertyId, "requestId": request.id, "notes": notes]
                if mode == "amount", let value = minor { command["amountMinor"] = value }; if mode == "expense" { command["expenseId"] = expenseID }
                Task { await store.send(command); if store.error == nil { dismiss() } }
            } }
    }
}
