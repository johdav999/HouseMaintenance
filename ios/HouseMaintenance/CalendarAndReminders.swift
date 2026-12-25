import Foundation
import UserNotifications

struct CalendarVisit: Identifiable {
    let id: String; let date: String; let time: String?
    let task: TaskItem?; let request: ServiceRequest?
}

func calendarVisits(tasks: [TaskItem], requests: [ServiceRequest]) -> [CalendarVisit] {
    let booked = requests.filter { $0.status == "booked" && $0.approval != nil }
    var visits = booked.compactMap { request -> CalendarVisit? in
        guard let approval = request.approval else { return nil }
        return CalendarVisit(id: "booking-\(request.id)", date: approval.appointmentOn, time: approval.time, task: nil, request: request)
    }
    for task in tasks where task.status == "open" {
        guard let date = task.appointmentOn, !booked.contains(where: { $0.taskId == task.id && $0.approval?.appointmentOn == date }) else { continue }
        visits.append(CalendarVisit(id: "task-\(task.id)", date: date, time: nil, task: task, request: nil))
    }
    return visits.sorted { $0.date == $1.date ? ($0.time ?? "") < ($1.time ?? "") : $0.date < $1.date }
}

// Calendar arithmetic uses the property's local day, including across daylight-saving changes.
func reminderDays(dueOn: String, snoozedUntil: String?, lead: Int, zone: String) -> [String] {
    guard [0, 1, 3, 7].contains(lead), let timeZone = TimeZone(identifier: zone) else { return [] }
    let formatter = DateFormatter(); formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.calendar = Calendar(identifier: .gregorian); formatter.timeZone = timeZone; formatter.dateFormat = "yyyy-MM-dd"; formatter.isLenient = false
    guard let due = formatter.date(from: dueOn), formatter.string(from: due) == dueOn else { return [] }
    if let snooze = snoozedUntil, !snooze.isEmpty {
        guard let parsed = formatter.date(from: snooze), formatter.string(from: parsed) == snooze else { return [] }
    }
    var calendar = Calendar(identifier: .gregorian); calendar.timeZone = timeZone
    var days = [max(dueOn, snoozedUntil ?? dueOn)]
    if lead > 0, let earlyDate = calendar.date(byAdding: .day, value: -lead, to: due) {
        let early = formatter.string(from: earlyDate)
        if snoozedUntil == nil || early >= snoozedUntil! { days.append(early) }
    }
    return Array(Set(days)).sorted()
}

func reminderNeedsRemoval(previous: TaskItem, current: TaskItem?) -> Bool {
    guard let current = current else { return true }
    return current.id != previous.id || current.propertyId != previous.propertyId || current.status != previous.status ||
        current.dueOn != previous.dueOn || current.snoozedUntil != previous.snoozedUntil || current.appointmentOn != previous.appointmentOn
}

enum TaskReminders {
    static func identifiers(propertyID: String, taskID: String) -> [String] {
        let base = "task:\(propertyID):\(taskID)"
        return [base, base + ":lead", base + ":due"]
    }
    static func remove(propertyID: String, taskID: String) {
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: identifiers(propertyID: propertyID, taskID: taskID))
    }
    static func removeAll() async {
        let center = UNUserNotificationCenter.current()
        let requests: [UNNotificationRequest] = await withCheckedContinuation { continuation in
            center.getPendingNotificationRequests { continuation.resume(returning: $0) }
        }
        center.removePendingNotificationRequests(withIdentifiers: requests.map(\.identifier).filter { $0.hasPrefix("task:") })
    }
}
