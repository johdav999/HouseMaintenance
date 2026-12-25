import SwiftUI
import PhotosUI
import UIKit

struct AddPropertyView: View {
    @EnvironmentObject var store: Store
    @State private var name = ""
    @State private var location = ""
    @State private var timeZone = TimeZone.current.identifier
    @State private var currency = Locale.current.currency?.identifier ?? "SEK"
    var body: some View {
        Form {
            TextField("Name", text: $name)
            TextField("Location", text: $location)
            TextField("Time zone identifier", text: $timeZone).textInputAutocapitalization(.never)
            TextField("Currency code", text: $currency).textInputAutocapitalization(.characters)
            Button("Save property") {
                Task { await store.send(["type": "addProperty", "name": name, "location": location, "timeZone": timeZone, "currency": currency.uppercased()]) }
            }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || location.isEmpty || timeZone.isEmpty || currency.isEmpty || store.loading)
        }.disabled(!store.isOwner).navigationTitle("Add property")
    }
}

struct EvidenceView: View {
    @EnvironmentObject var store: Store
    @State private var selection: PhotosPickerItem?
    @State private var response: EvidenceResponse?
    @State private var reviewedPropertyID = ""
    @State private var name = ""
    @State private var category = ""
    @State private var location = ""
    @State private var manufacturer = ""
    @State private var model = ""
    @State private var serialNumber = ""
    @State private var installedOn = ""
    @State private var warrantyExpiresOn = ""
    @State private var serviceIntervalMonths = ""
    var body: some View {
        Form {
            Section("Photo evidence") {
                PhotosPicker("Choose photo", selection: $selection, matching: .images)
                Text("The photo is sent to your server and may be sent to its configured online provider for review. Review the result before adding equipment.").font(.caption)
                if store.loading { ProgressView("Reviewing") }
            }
            if let result = response {
                Section("Review proposal") {
                    Text("Source: \(result.proposal.source.name) · \(result.proposal.method)").font(.caption)
                    if !result.proposal.details.isEmpty { Text(result.proposal.details) }
                    ForEach(result.proposal.missingFields, id: \.self) { Text("Missing: \($0)") }
                    ForEach(result.warnings, id: \.self) { Text($0) }
                    TextField("Equipment name", text: $name)
                    TextField("Category", text: $category)
                    TextField("Location", text: $location)
                    TextField("Manufacturer (optional)", text: $manufacturer)
                    TextField("Model (optional)", text: $model)
                    TextField("Serial number (optional)", text: $serialNumber)
                    TextField("Installed date YYYY-MM-DD (optional)", text: $installedOn)
                    TextField("Warranty expiry YYYY-MM-DD (optional)", text: $warrantyExpiresOn)
                    TextField("Service interval in months (optional)", text: $serviceIntervalMonths).keyboardType(.numberPad)
                    Text("Only the reviewed equipment fields below are saved; the photo and proposal are not attached to the record.").font(.caption)
                    Button("Confirm and add equipment") {
                        var payload: [String: Any] = ["type": "addAsset", "propertyId": reviewedPropertyID, "name": name, "category": category, "location": location]
                        if !manufacturer.isEmpty { payload["manufacturer"] = manufacturer }
                        if !model.isEmpty { payload["model"] = model }
                        if !serialNumber.isEmpty { payload["serialNumber"] = serialNumber }
                        if !installedOn.isEmpty { payload["installedOn"] = installedOn }
                        if !warrantyExpiresOn.isEmpty { payload["warrantyExpiresOn"] = warrantyExpiresOn }
                        if let months = Int(serviceIntervalMonths), months > 0 { payload["serviceIntervalMonths"] = months }
                        Task { await store.send(payload) }
                    }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || category.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || location.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.loading || store.property?.id != reviewedPropertyID)
                }
            }
        }.disabled(!store.canWrite || !store.canUseOnline).navigationTitle("Photo evidence")
        .onChange(of: selection) { item in
            response = nil
            guard let item = item, let propertyID = store.property?.id else { return }
            Task {
                do {
                    guard let data = try await item.loadTransferable(type: Data.self), let image = UIImage(data: data), let jpeg = image.jpegData(compressionQuality: 0.8) else { store.error = "The selected photo could not be read."; return }
                    guard jpeg.count <= 8 * 1024 * 1024 else { store.error = "The photo exceeds the 8 MiB upload limit."; return }
                    if let result = await store.uploadEvidence(jpeg) {
                        reviewedPropertyID = propertyID; response = result; name = result.proposal.equipment?.name ?? result.proposal.title; category = ""; location = ""
                        manufacturer = result.proposal.equipment?.manufacturer ?? ""; model = result.proposal.equipment?.model ?? ""; serialNumber = result.proposal.equipment?.serialNumber ?? ""
                        installedOn = result.proposal.equipment?.installedOn ?? ""; warrantyExpiresOn = result.proposal.equipment?.warrantyExpiresOn ?? ""
                        serviceIntervalMonths = result.proposal.equipment?.serviceIntervalMonths.map(String.init) ?? ""
                    }
                } catch { store.error = error.localizedDescription }
            }
        }
    }
}
