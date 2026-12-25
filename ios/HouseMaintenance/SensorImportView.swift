import SwiftUI

struct SensorPreviewRow: Decodable { let value: Double; let recordedAt: String; let duplicate: Bool }
struct SensorPreview: Decodable { let rows: [SensorPreviewRow]; let added: Int; let duplicates: Int }

struct SensorImportView: View {
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) var dismiss
    let connections: [SensorConnection]
    @State private var sensorID = ""; @State private var value = ""; @State private var recorded = Date()
    @State private var preview: SensorPreview?; @State private var previewSensorID = ""; @State private var previewValue = 0.0; @State private var previewTime = ""
    var sensor: SensorConnection? { connections.first { $0.id == sensorID } }
    var number: Double? {
        guard let sensor = sensor, let number = Double(value.replacingOccurrences(of: ",", with: ".")), number.isFinite else { return nil }
        let bounds: [String: ClosedRange<Double>] = ["humidity": 0...100, "temperature": -100...150, "waterFlow": 0...10000, "energy": 0...100000]
        return bounds[sensor.metric]?.contains(number) == true ? number : nil
    }
    var body: some View {
        Form {
            Picker("Active connection", selection: $sensorID) { Text("Select connection").tag(""); ForEach(connections) { Text("\($0.name) · \($0.metric)").tag($0.id) } }
            if let sensor = sensor { Text("Value in \(unit(sensor.metric)); energy is measured per configured interval.").font(.caption) }
            TextField("Value", text: $value).keyboardType(.numbersAndPunctuation)
            DatePicker("Recorded at", selection: $recorded, in: ...Date())
            Text("Manual imports use your household account. The separate property ingestion switch controls device submissions.").font(.caption)
            Button("Preview reading") { Task { await previewReading() } }.disabled(number == nil || store.loading)
            if let preview = preview {
                Section("Preview") {
                    ForEach(Array(preview.rows.enumerated()), id: \.offset) { _, row in Text("\(row.value.formatted()) · \(row.recordedAt) · \(row.duplicate ? "Already recorded" : "New")") }
                    Text("\(preview.added) new, \(preview.duplicates) duplicate.").font(.caption)
                    Button("Import reviewed reading") { Task { await commit() } }.disabled(preview.added == 0 || store.loading)
                }
            }
        }.disabled(!store.canWrite || store.loading).navigationTitle("Import reading")
            .onChange(of: sensorID) { _ in preview = nil }.onChange(of: value) { _ in preview = nil }.onChange(of: recorded) { _ in preview = nil }
    }
    func unit(_ metric: String) -> String { ["humidity": "%", "temperature": "°C", "waterFlow": "L/min", "energy": "kWh"][metric] ?? "the configured unit" }
    func previewReading() async {
        guard let property = store.property, let number = number else { return }
        let id = sensorID; let time = ISO8601DateFormatter().string(from: recorded)
        let body: [String: Any] = ["propertyId": property.id, "sensorId": id, "readings": [["value": number, "recordedAt": time]]]
        if let result: SensorPreview = await store.api("api/sensors/import", body: body) { previewSensorID = id; previewValue = number; previewTime = time; preview = result }
    }
    func commit() async {
        guard let property = store.property, preview != nil else { return }
        await store.send(["type": "importSensorReadings", "propertyId": property.id, "sensorId": previewSensorID, "readings": [["value": previewValue, "recordedAt": previewTime]]])
        if store.error == nil { dismiss() }
    }
}
