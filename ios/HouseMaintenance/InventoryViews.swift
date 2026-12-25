import SwiftUI

struct RoomsView: View {
    @EnvironmentObject var store: Store
    @State private var search = ""
    var rooms: [Room] { (store.workspace?.rooms ?? []).filter { $0.propertyId == store.property?.id } }
    var body: some View {
        List {
            if store.canWrite { NavigationLink("Add room") { RoomEditor(room: nil) } }
            ForEach(rooms.filter { search.isEmpty || "\($0.name) \($0.floor)".localizedCaseInsensitiveContains(search) }) { room in
                NavigationLink { RoomDetail(room: room) } label: { VStack(alignment: .leading) { Text(room.name); Text(room.floor).font(.caption).foregroundStyle(.secondary) } }
            }
            Section("Unassigned equipment") {
                ForEach(store.assets.filter { $0.roomId == nil && $0.retiredOn == nil && (search.isEmpty || $0.name.localizedCaseInsensitiveContains(search)) }) { asset in
                    NavigationLink(asset.name) { AssetEditor(asset: asset) }
                }
            }
        }.searchable(text: $search, prompt: "Room or equipment")
            .navigationTitle("Rooms")
    }
}

struct RoomDetail: View {
    @EnvironmentObject var store: Store
    let room: Room
    var current: Room { (store.workspace?.rooms ?? []).first { $0.id == room.id } ?? room }
    var body: some View {
        List {
            Text(current.floor).foregroundStyle(.secondary)
            if store.canWrite { NavigationLink("Edit room") { RoomEditor(room: current) } }
            Section("Equipment") {
                let equipment = store.assets.filter { $0.roomId == room.id && $0.retiredOn == nil }
                if equipment.isEmpty { Text("No equipment in this room.") }
                ForEach(equipment) { asset in NavigationLink { AssetEditor(asset: asset) } label: {
                    VStack(alignment: .leading) { Text(asset.name); Text("\(asset.category) · \((asset.condition ?? "unknown").capitalized)").font(.caption).foregroundStyle(.secondary) }
                } }
            }
        }.navigationTitle(current.name)
    }
}

struct RoomEditor: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let room: Room?
    @State private var name = ""; @State private var floor = ""; @State private var remove = false
    var body: some View {
        Form {
            TextField("Name", text: $name); TextField("Floor", text: $floor)
            Button("Save room") {
                guard let id = store.property?.id else { return }
                var command: [String: Any] = ["type": room == nil ? "addRoom" : "updateRoom", "propertyId": id, "name": name, "floor": floor]
                if let room = room { command["roomId"] = room.id }
                Task { await store.send(command); if store.error == nil { dismiss() } }
            }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || floor.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || store.loading)
            if room != nil && store.isOwner { Button("Remove room", role: .destructive) { remove = true } }
        }.disabled(!store.canWrite).navigationTitle(room == nil ? "Add room" : "Edit room")
            .onAppear { name = room?.name ?? ""; floor = room?.floor ?? "" }
            .confirmationDialog("Remove this room? Equipment will become unassigned.", isPresented: $remove) {
                Button("Remove room", role: .destructive) { if let room = room { Task { await store.send(["type": "removeRoom", "propertyId": room.propertyId, "roomId": room.id]); if store.error == nil { dismiss() } } } }
            }
    }
}

struct AssetEditor: View {
    @EnvironmentObject var store: Store
    let asset: Asset
    @State private var name = ""; @State private var category = ""; @State private var location = ""
    @State private var roomID = ""; @State private var condition = "unknown"
    var body: some View {
        Form {
            Section("Equipment") {
                TextField("Name", text: $name); TextField("Category", text: $category); TextField("Location details", text: $location)
                Picker("Room", selection: $roomID) { Text("Unassigned").tag(""); ForEach((store.workspace?.rooms ?? []).filter { $0.propertyId == asset.propertyId }) { room in Text("\(room.floor) · \(room.name)").tag(room.id) } }
                Picker("Condition", selection: $condition) { ForEach(["unknown", "good", "fair", "poor"], id: \.self) { Text($0.capitalized).tag($0) } }
            }.disabled(!store.canWrite)
            Section("Recorded details") {
                if let value = asset.manufacturer { LabeledContent("Manufacturer", value: value) }
                if let value = asset.model { LabeledContent("Model", value: value) }
                if let value = asset.serialNumber { LabeledContent("Serial number", value: value) }
                if let value = asset.warrantyExpiresOn { LabeledContent("Warranty expires", value: value) }
            }
            if store.canWrite { Button("Save changes") {
                var command: [String: Any] = ["type": "updateAsset", "propertyId": asset.propertyId, "assetId": asset.id, "name": name, "category": category, "location": location, "condition": condition]
                // Preserve fields not edited on this screen.
                command["roomId"] = roomID
                if let value = asset.manufacturer { command["manufacturer"] = value }; if let value = asset.model { command["model"] = value }
                if let value = asset.serialNumber { command["serialNumber"] = value }; if let value = asset.installedOn { command["installedOn"] = value }
                if let value = asset.warrantyExpiresOn { command["warrantyExpiresOn"] = value }; if let value = asset.serviceIntervalMonths { command["serviceIntervalMonths"] = value }
                if let value = asset.serviceCostMinor { command["serviceCostMinor"] = value }; if let value = asset.replacementCostMinor { command["replacementCostMinor"] = value }
                if let value = asset.lifespanYears { command["lifespanYears"] = value }
                Task { await store.send(command) }
            }.disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || category.isEmpty || location.isEmpty || store.loading) }
        }.navigationTitle(asset.name)
            .onAppear { name = asset.name; category = asset.category; location = asset.location; roomID = asset.roomId ?? ""; condition = asset.condition ?? "unknown" }
    }
}
