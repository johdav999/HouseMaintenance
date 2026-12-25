import Foundation
import XCTest
@testable import HouseMaintenance

final class NativeContractTests: XCTestCase {
    func testOlderWorkspaceWithoutNewCollectionsDecodes() throws {
        let json = #"{"properties":[{"id":"p","name":"Home","location":"Town","timeZone":"Europe/Stockholm","currency":"SEK"}],"assets":[],"tasks":[],"expenses":[],"diagnoses":[]}"#
        let workspace = try JSONDecoder().decode(Workspace.self, from: Data(json.utf8))
        XCTAssertEqual(workspace.properties.first?.id, "p")
        XCTAssertNil(workspace.rooms)
        XCTAssertNil(workspace.sensorConnections)
    }

    func testNewOptionalFieldsAndAssistantSourcesDecode() throws {
        let json = #"{"properties":[],"assets":[{"id":"a","propertyId":"p","name":"Pump","category":"Heating","location":"Cellar","roomId":"r","condition":"poor"}],"tasks":[{"id":"t","propertyId":"p","title":"Service","reason":"Routine","dueOn":"2027-01-02","status":"open","assigneeId":"u"}],"expenses":[],"diagnoses":[],"conversations":[{"id":"c","propertyId":"p","title":"Pump","turns":[{"id":"turn","question":"When?","createdAt":"2026-01-01T00:00:00Z","answer":{"text":"Soon","sources":[{"id":"s","label":"Service task"}],"method":"local"}}]}]}"#
        let workspace = try JSONDecoder().decode(Workspace.self, from: Data(json.utf8))
        XCTAssertEqual(workspace.assets.first?.condition, "poor")
        XCTAssertEqual(workspace.tasks.first?.assigneeId, "u")
        XCTAssertEqual(workspace.conversations?.first?.turns.first?.answer.sources.first?.label, "Service task")
    }

    func testMoneyRejectsFractionalMinorUnitsAndOverflow() {
        XCTAssertEqual(Money.minorUnits(from: "12.34", currency: "SEK"), 1234)
        XCTAssertNil(Money.minorUnits(from: "12.345", currency: "SEK"))
        XCTAssertNil(Money.minorUnits(from: "-1", currency: "SEK"))
        XCTAssertNil(Money.minorUnits(from: "9999999999999", currency: "SEK"))
    }

    func testPlanningAndDocumentResponsesDecode() throws {
        let planning = #"{"suggestions":[{"key":"p:season:a","title":"Review pump","reason":"Seasonal","dueOn":"2027-01-02","assetId":"a"}]}"#
        let suggestions = try JSONDecoder().decode(SuggestionResponse.self, from: Data(planning.utf8))
        XCTAssertEqual(suggestions.suggestions.first?.key, "p:season:a")
        let library = #"{"documents":[{"id":"d","propertyId":"p","assetId":"a","assetName":"Pump","type":"invoice","name":"invoice.pdf","mimeType":"application/pdf","size":10,"createdAt":"2026-01-01T00:00:00Z"}],"pdfSearchLimited":false}"#
        let documents = try JSONDecoder().decode(LibraryResponse.self, from: Data(library.utf8))
        XCTAssertEqual(documents.documents.first?.assetName, "Pump")
        XCTAssertEqual(documents.pdfSearchLimited, false)
    }

    func testPropertyDateUsesPropertyTimeZone() throws {
        let date = try XCTUnwrap(ISO8601DateFormatter().date(from: "2027-01-01T23:30:00Z"))
        XCTAssertEqual(propertyDate(date, zone: "Europe/Stockholm"), "2027-01-02")
        XCTAssertEqual(propertyDate(date, zone: "America/Los_Angeles"), "2027-01-01")
    }

    func testFinanceAndSensorResponsesDecode() throws {
        let finance = #"{"currency":"SEK","asOf":"2026-01-01","inflationBps":250,"years":[{"year":2026,"actualMinor":100,"committedMinor":0,"maintenanceMinor":50,"replacementMinor":0,"renovationMinor":0,"totalMinor":150,"closingReserveMinor":-10,"assumptions":[]}],"budget":{"year":2026,"actualMinor":100,"committedMinor":0},"projects":[{"id":"p1","name":"Roof","plannedOn":"2027-01-01","estimateMinor":500,"status":"planned","expenseIds":["e1"],"actualMinor":100,"remainingMinor":400}],"assumptions":[],"suggestedMonthlySavingsMinor":10}"#
        let report = try JSONDecoder().decode(FinanceReport.self, from: Data(finance.utf8))
        XCTAssertEqual(report.projects.first?.expenseIds, ["e1"])
        XCTAssertEqual(report.years.first?.closingReserveMinor, -10)
        let preview = #"{"rows":[{"value":19.5,"recordedAt":"2026-01-01T00:00:00.000Z","duplicate":false}],"added":1,"duplicates":0}"#
        let result = try JSONDecoder().decode(SensorPreview.self, from: Data(preview.utf8))
        XCTAssertEqual(result.added, 1)
        XCTAssertEqual(result.rows.first?.value, 19.5)
    }

    func testAlertTaskAndPlanDecode() throws {
        let json = #"{"properties":[],"assets":[],"tasks":[{"id":"t","propertyId":"p","title":"Review moisture","reason":"Sensor alert","dueOn":"2027-01-02","status":"completed","alertId":"a"}],"expenses":[],"diagnoses":[],"access":{"role":"editor","plan":"free"},"alerts":[{"id":"a","propertyId":"p","title":"Moisture","explanation":"High","recommendation":"Review","status":"open"}]}"#
        let workspace = try JSONDecoder().decode(Workspace.self, from: Data(json.utf8))
        XCTAssertEqual(workspace.tasks.first?.alertId, workspace.alerts?.first?.id)
        XCTAssertEqual(workspace.tasks.first?.status, "completed")
        XCTAssertEqual(workspace.access?.plan, "free")
    }

    func testSimulationKeepsExistingRecordsAndFirstPropertyAvailable() async {
        await MainActor.run {
            let store = Store()
            var sample = Workspace.demo
            sample.access = HouseholdAccess(role: "owner", plan: "free")
            store.workspace = sample
            XCTAssertFalse(store.canUseOnline)
            XCTAssertFalse(store.hasProFeatures)
            XCTAssertFalse(store.planAllowsProperty)
            XCTAssertFalse(store.assets.isEmpty)
            sample.properties = []
            store.workspace = sample
            XCTAssertTrue(store.planAllowsProperty)
            sample.access?.plan = "plus"
            store.workspace = sample
            XCTAssertTrue(store.canUseOnline)
            XCTAssertFalse(store.hasProFeatures)
            sample.access?.plan = "local"
            store.workspace = sample
            XCTAssertTrue(store.hasProFeatures)
        }
    }

    func testDenialKeepsWorkspaceAndUnauthorizedClearsIt() async {
        await MainActor.run {
            let store = Store(); store.workspace = .demo
            store.handleStatus(403)
            XCTAssertNotNil(store.workspace)
            store.handleStatus(401)
            XCTAssertNil(store.workspace)
        }
    }

    func testHTTPSOriginSeparatesHostsPortsAndCredentials() {
        XCTAssertEqual(httpsOrigin(URL(string: "https://EXAMPLE.com/path")), httpsOrigin(URL(string: "https://example.com:443/other")))
        XCTAssertNotEqual(httpsOrigin(URL(string: "https://example.com")), httpsOrigin(URL(string: "https://example.com:8443")))
        XCTAssertNil(httpsOrigin(URL(string: "http://example.com")))
        XCTAssertNil(httpsOrigin(URL(string: "https://user@example.com")))
    }

    func testRedirectDelegateRejectsCrossOrigin() throws {
        let origin = try XCTUnwrap(URL(string: "https://house.example/api/workspace"))
        let other = try XCTUnwrap(URL(string: "https://other.example/collect"))
        let session = URLSession(configuration: .ephemeral)
        defer { session.invalidateAndCancel() }
        let task = session.dataTask(with: origin)
        let response = try XCTUnwrap(HTTPURLResponse(url: origin, statusCode: 302, httpVersion: nil, headerFields: nil))
        var forwarded: URLRequest?
        SameOriginRedirectDelegate().urlSession(session, task: task, willPerformHTTPRedirection: response, newRequest: URLRequest(url: other)) { forwarded = $0 }
        XCTAssertNil(forwarded)
    }

    func testCalendarVisitsIncludeStandaloneBookingWithoutDuplicateTaskAppointment() throws {
        let json = #"{"properties":[],"assets":[],"tasks":[{"id":"t1","propertyId":"p","title":"Boiler","reason":"Service","dueOn":"2027-04-04","status":"open","appointmentOn":"2027-04-02"},{"id":"t2","propertyId":"p","title":"Filter","reason":"Check","dueOn":"2027-04-06","status":"open","appointmentOn":"2027-04-03"}],"expenses":[],"diagnoses":[],"requests":[{"id":"r1","propertyId":"p","description":"Boiler visit","status":"booked","taskId":"t1","quotes":[],"approval":{"id":"q1","provider":"A","scope":"Service","amountMinor":100,"appointmentOn":"2027-04-02","time":"10:30"}},{"id":"r2","propertyId":"p","description":"Roof visit","status":"booked","quotes":[],"approval":{"id":"q2","provider":"B","scope":"Review","amountMinor":100,"appointmentOn":"2027-04-02"}},{"id":"r3","propertyId":"p","description":"Unconfirmed","status":"approved","quotes":[]}] }"#
        let workspace = try JSONDecoder().decode(Workspace.self, from: Data(json.utf8))
        let visits = calendarVisits(tasks: workspace.tasks, requests: workspace.requests ?? [])
        XCTAssertEqual(visits.count, 3)
        XCTAssertEqual(visits.filter { $0.date == "2027-04-02" }.count, 2)
        XCTAssertTrue(visits.contains { $0.request?.id == "r2" && $0.request?.taskId == nil })
        XCTAssertTrue(visits.contains { $0.request?.id == "r1" && $0.time == "10:30" })
        XCTAssertFalse(visits.contains { $0.task?.id == "t1" })
        XCTAssertTrue(visits.contains { $0.task?.id == "t2" })
        var changed = try XCTUnwrap(workspace.tasks.first)
        let original = changed
        XCTAssertFalse(reminderNeedsRemoval(previous: original, current: changed))
        changed.dueOn = "2027-04-08"
        XCTAssertTrue(reminderNeedsRemoval(previous: original, current: changed))
        changed = original; changed.status = "completed"
        XCTAssertTrue(reminderNeedsRemoval(previous: original, current: changed))
        changed = original; changed.snoozedUntil = "2027-04-05"
        XCTAssertTrue(reminderNeedsRemoval(previous: original, current: changed))
        XCTAssertTrue(reminderNeedsRemoval(previous: original, current: nil))
    }

    func testReminderLeadPreservesDayOfAndRespectsSnoozeAcrossClockChange() {
        XCTAssertEqual(reminderDays(dueOn: "2027-03-29", snoozedUntil: nil, lead: 3, zone: "Europe/Stockholm"), ["2027-03-26", "2027-03-29"])
        XCTAssertEqual(reminderDays(dueOn: "2027-03-29", snoozedUntil: "2027-03-28", lead: 3, zone: "Europe/Stockholm"), ["2027-03-29"])
        XCTAssertEqual(reminderDays(dueOn: "2027-03-29", snoozedUntil: "2027-03-30", lead: 7, zone: "Europe/Stockholm"), ["2027-03-30"])
        XCTAssertEqual(reminderDays(dueOn: "2027-03-29", snoozedUntil: nil, lead: 0, zone: "Europe/Stockholm"), ["2027-03-29"])
        XCTAssertTrue(reminderDays(dueOn: "invalid", snoozedUntil: nil, lead: 1, zone: "Europe/Stockholm").isEmpty)
        XCTAssertEqual(TaskReminders.identifiers(propertyID: "p", taskID: "t"), ["task:p:t", "task:p:t:lead", "task:p:t:due"])
    }
}
