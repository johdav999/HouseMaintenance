import type { ServiceRequest, Task } from "./workspace";

export type Appointment = { id: string; title: string; date: string; time?: string };

export function appointmentsFor(tasks: Task[], requests: ServiceRequest[]): Appointment[] {
  const booked = requests.filter(request => request.status === "booked" && request.approval);
  const items: Appointment[] = booked.map(request => ({
    id: "appointment-" + request.id,
    title: "Appointment: " + request.description,
    date: request.approval!.appointmentOn,
    time: request.approval!.time,
  }));
  for (const task of tasks) {
    if (task.status !== "open" || !task.appointmentOn || booked.some(item =>
      item.taskId === task.id && item.approval?.appointmentOn === task.appointmentOn)) continue;
    items.push({ id: "task-appointment-" + task.id, title: "Appointment: " + task.title, date: task.appointmentOn });
  }
  return items.sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? ""));
}

export function addDays(date: string, days: number) {
  const cursor = new Date(date + "T12:00:00Z");
  cursor.setUTCDate(cursor.getUTCDate() + days);
  return cursor.toISOString().slice(0, 10);
}

function text(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/\r\n|\r|\n/g, "\\n").replace(/[,;]/g, "\\$&")
    .replace(/\p{Cc}/gu, " ");
}

// iCalendar content lines wrap after 75 UTF-8 bytes, including the continuation space.
function fold(line: string) {
  const encoder = new TextEncoder();
  const lines: string[] = [];
  let current = "";
  let size = 0;
  for (const character of line) {
    const bytes = encoder.encode(character).length;
    if (size + bytes > 75) {
      lines.push(current);
      current = " ";
      size = 1;
    }
    current += character;
    size += bytes;
  }
  lines.push(current);
  return lines.join("\r\n");
}

function stamp(date: Date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// Try the UTC offsets on each side of a possible clock change. A spring gap has no
// matching instant. An autumn overlap uses the first occurrence of the local time.
export function appointmentInstant(date: string, time: string, timeZone: string) {
  const wallTime = Date.parse(date + "T" + time + ":00Z");
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const localClock = (instant: number) => {
    const parts = formatter.formatToParts(instant);
    const field = (type: string) => parts.find(part => part.type === type)!.value;
    return Date.parse(field("year").padStart(4, "0") + "-" + field("month") + "-" + field("day")
      + "T" + field("hour") + ":" + field("minute") + ":00Z");
  };
  const possibilities = [-86400000, 0, 86400000].map(delta => {
    const probe = wallTime + delta;
    return wallTime - (localClock(probe) - probe);
  });
  const match = possibilities.sort((a,b) => a - b).find(instant => localClock(instant) === wallTime);
  return match === undefined ? undefined : new Date(match);
}

export type ReminderLead = 0 | 1 | 3 | 7;

export function reminderLead(value: string | null): ReminderLead {
  if (value === "0") return 0;
  if (value === "3") return 3;
  if (value === "7") return 7;
  return 1;
}

// Use property-local calendar days so a change of UTC offset never moves a reminder.
export function calendarNotices(tasks: Task[], visits: Appointment[], today: string, lead: ReminderLead) {
  const early = addDays(today, lead);
  const notices = tasks.filter(task => task.status === "open" &&
    (!task.snoozedUntil || task.snoozedUntil <= today) && (task.dueOn <= today || task.dueOn === early))
    .map(task => ({ id: task.id, title: task.title, detail: "Due " + task.dueOn }));
  for (const visit of visits) {
    if (visit.date !== today && visit.date !== early) continue;
    notices.push({ id: visit.id, title: visit.title, detail: visit.date + (visit.time ? " · " + visit.time : "") });
  }
  return notices;
}

export function buildCalendar(tasks: Task[], appointments: Appointment[], timeZone: string, now = new Date(),
  lead: ReminderLead = 1) {
  const events: (Appointment & { description: string })[] = [
    ...tasks.filter(task => task.status === "open").map(task => ({
      id: task.id, title: task.title, date: task.dueOn, description: task.reason,
    })),
    ...appointments.map(item => ({ ...item, description: "Service appointment" })),
  ];
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//HouseMaintenance//Calendar//EN", "CALSCALE:GREGORIAN"];
  for (const event of events) {
    const instant = event.time && appointmentInstant(event.date, event.time, timeZone);
    if (event.time && !instant) throw new Error("Check the appointment time on " + event.date + " in " + timeZone + ".");
    lines.push(
      "BEGIN:VEVENT", "UID:" + text(event.id) + "@housemaintenance", "DTSTAMP:" + stamp(now),
      instant ? "DTSTART:" + stamp(instant) : "DTSTART;VALUE=DATE:" + event.date.replaceAll("-", ""),
      instant ? "DURATION:PT1H" : "DTEND;VALUE=DATE:" + addDays(event.date, 1).replaceAll("-", ""),
      "SUMMARY:" + text(event.title), "DESCRIPTION:" + text(event.description),
      "BEGIN:VALARM", "ACTION:DISPLAY", lead ? "TRIGGER:-P" + lead + "D" : "TRIGGER:PT0S", "DESCRIPTION:" + text(event.title), "END:VALARM", "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
