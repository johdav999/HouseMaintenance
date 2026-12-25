import assert from "node:assert/strict";
import { hooks } from "./register-typescript.mjs";

const { appointmentInstant, appointmentsFor, buildCalendar, calendarNotices, reminderLead } = await import("../src/domain/calendar.ts");
hooks.deregister();

const timeZone = "Europe/Stockholm";
assert.equal(appointmentInstant("2026-03-29", "02:30", timeZone), undefined);
assert.equal(appointmentInstant("2026-10-25", "02:30", timeZone).toISOString(), "2026-10-25T00:30:00.000Z");
assert.equal(appointmentInstant("2026-04-04", "18:30", "Asia/Kathmandu").toISOString(), "2026-04-04T12:45:00.000Z");
assert.equal(appointmentInstant("2026-04-04", "23:30", "America/New_York").toISOString(), "2026-04-05T03:30:00.000Z");

const tasks = [
  { id: "first", title: "Check pipes, taps; valve", reason: "Rör".repeat(90) + "\r\nBEGIN:VEVENT", status: "open",
    dueOn: "2028-02-29", appointmentOn: "2028-03-01" },
  { id: "second", title: "Done", reason: "Completed", status: "completed", dueOn: "2028-02-28" },
];
const requests = [
  { id: "one", taskId: "first", description: "Plumber", status: "booked", approval: { appointmentOn: "2028-03-01", time: "09:30" } },
  { id: "two", description: "Rejected", status: "cancelled", approval: { appointmentOn: "2028-03-01" } },
];
const appointments = appointmentsFor(tasks, requests);
assert.equal(appointments.length, 1, "Do not duplicate a booked visit and a linked task appointment.");
const snapshot = buildCalendar(tasks, appointments, timeZone, new Date("2028-02-20T13:03:00Z"));
assert.ok(snapshot.split("\r\n").every(line => Buffer.byteLength(line) <= 75));
assert.equal(snapshot.split("\r\nBEGIN:VEVENT\r\n").length - 1, 2);
assert.equal(snapshot.split("\r\nTRIGGER:-P1D\r\n").length - 1, 2);
assert.ok(snapshot.includes("DTSTART;VALUE=DATE:20280229\r\nDTEND;VALUE=DATE:20280301"));
assert.ok(snapshot.includes("DTSTART:20280301T083000Z\r\nDURATION:PT1H"));
assert.ok(snapshot.includes("SUMMARY:Check pipes\\, taps\\; valve"));
assert.ok(snapshot.replaceAll("\r\n ", "").includes("Rör".repeat(90) + "\\nBEGIN:VEVENT"));
assert.ok(snapshot.endsWith("END:VCALENDAR\r\n"));
assert.ok(!snapshot.includes("Done") && !snapshot.includes("Rejected"));
const leadOptions = ["0", "1", "3", "7", null, "4", "-1"].map(reminderLead);
assert.deepEqual(leadOptions, [0, 1, 3, 7, 1, 1, 1]);
assert.equal(appointmentsFor([{ ...tasks[0], status: "completed" }], []).length, 0);
assert.deepEqual(calendarNotices(tasks, appointments, "2028-02-26", 3).map(item => item.id), ["first"]);
assert.deepEqual(calendarNotices(tasks, appointments, "2028-02-27", 3).map(item => item.id), ["appointment-one"]);
assert.equal(calendarNotices([{ ...tasks[0], snoozedUntil: "2028-03-01" }], [], "2028-02-29", 1).length, 0);
assert.equal(calendarNotices(tasks, appointments, "2028-03-01", 0).length, 2);
assert.equal(calendarNotices(tasks, appointments, "2028-03-02", 1).length, 1);
assert.ok(buildCalendar(tasks, appointments, timeZone, new Date(), 7).includes("TRIGGER:-P7D"));
assert.ok(buildCalendar(tasks, appointments, timeZone, new Date(), 0).includes("TRIGGER:PT0S"));
console.log("Calendar export, time zones, early reminders, snoozes and appointment deduplication passed.");
