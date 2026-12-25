"use client";

import { useState } from "react";
import { addDays, buildCalendar, type Appointment, type ReminderLead } from "../domain/calendar";
import type { Task } from "../domain/workspace";
import { displayDate, messageOf } from "./workspace-controls";

function shiftMonth(date: string, delta: number) {
  const cursor = new Date(date + "T12:00:00Z");
  const originalDay = cursor.getUTCDate();
  cursor.setUTCMonth(cursor.getUTCMonth() + delta + 1, 0);
  cursor.setUTCDate(Math.min(originalDay, cursor.getUTCDate()));
  return cursor.toISOString().slice(0, 10);
}

type CalendarProps = {
  today: string;
  timeZone: string;
  tasks: Task[];
  appointments: Appointment[];
  lead: ReminderLead;
  onLead: (value: string) => void;
  enabled: boolean;
  onToggle: () => void;
};

export function MaintenanceCalendar({ today, timeZone, tasks, appointments, enabled, onToggle, lead, onLead }: CalendarProps) {
  const [selectedDay, setSelectedDay] = useState(today);
  const [error, setError] = useState("");
  const first = selectedDay.slice(0, 7) + "-01";
  const firstDate = new Date(first + "T12:00:00Z");
  const monthLabel = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric", timeZone: "UTC" }).format(firstDate);
  const offset = (firstDate.getUTCDay() + 6) % 7;
  const start = addDays(first, -offset);
  const days = Number(addDays(shiftMonth(first, 1), -1).slice(-2));
  const selectedTasks = tasks.filter(task => task.dueOn === selectedDay);
  const selectedAppointments = appointments.filter(item => item.date === selectedDay);
  const month = first.slice(0, 7);
  const agenda = [
    ...tasks.map(task => ({ id: task.id, title: task.title, date: task.dueOn, kind: "Due" })),
    ...appointments.map(item => ({ ...item, kind: item.time || "Visit" })),
  ].filter(item => item.date.startsWith(month)).sort((a, b) => a.date.localeCompare(b.date));
  const dayCounts = new Map<string, number>();
  for (const item of agenda) dayCounts.set(item.date, (dayCounts.get(item.date) ?? 0) + 1);

  function download() {
    try {
      setError("");
      const content = buildCalendar(tasks, appointments, timeZone, new Date(), lead);
      const url = URL.createObjectURL(new Blob([content], { type: "text/calendar;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "maintenance.ics";
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (cause) {
      setError(messageOf(cause));
    }
  }

  return <section className="panel planner-calendar">
    <div className="section-heading">
      <h2>Calendar &amp; reminders</h2>
      <div className="actions">
        <button className="text-button" type="button" onClick={onToggle}>
          {enabled ? "Disable local reminders" : "Enable local reminders"}
        </button>
        <button className="button" type="button" onClick={download} disabled={!tasks.length && !appointments.length}>
          Export calendar (.ics)
        </button>
      </div>
    </div>
    <div className="plan-month">
      <div>
        <div className="section-heading month-controls">
          <h3 aria-live="polite">{monthLabel}</h3>
          <div className="actions">
            <button type="button" className="button" aria-label="Previous month" disabled={month === "0001-01"}
              onClick={() => setSelectedDay(shiftMonth(selectedDay, -1))}>‹</button>
            <button type="button" className="button" onClick={() => setSelectedDay(today)}>Today</button>
            <button type="button" className="button" aria-label="Next month" disabled={month === "9000-12"}
              onClick={() => setSelectedDay(shiftMonth(selectedDay, 1))}>›</button>
          </div>
        </div>
        <div className="upkeep-calendar" role="group" aria-label="Maintenance calendar">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(day =>
            <strong className="upkeep-weekday" key={day}>{day}</strong>)}
          {Array.from({ length: Math.ceil((days + offset) / 7) * 7 }, (_, index) => {
            const date = addDays(start, index);
            if (!date.startsWith(month)) return <span aria-hidden="true" key={date} />;
            const count = dayCounts.get(date) ?? 0;
            return <button type="button" className="upkeep-day" key={date} onClick={() => setSelectedDay(date)}
              aria-label={displayDate(date) + (count ? " · " + count + (count === 1 ? " item" : " items") : "")}
              aria-pressed={selectedDay === date} aria-current={date === today ? "date" : undefined}>
              {index + 1 - offset}
              {count > 0 && <span className="day-dot" />}
            </button>;
          })}
        </div>
      </div>
      <div className="plan-agenda">
        <div className="upkeep-selected" aria-live="polite">
          <h3>{displayDate(selectedDay)}</h3>
          {selectedTasks.map(task => <p key={task.id}>Due · {task.title}</p>)}
          {selectedAppointments.map(item => <p key={item.id}>{item.time && item.time + " · "}{item.title}</p>)}
          {!selectedTasks.length && !selectedAppointments.length && <p className="muted small">No work scheduled for this date.</p>}
        </div>
        <div className="section-heading">
          <h3>Month agenda</h3>
          <span className="muted small">{timeZone.replaceAll("_", " ")}</span>
        </div>
        {agenda.length ? <ul className="record-list month-agenda">
          {agenda.map(item => <li key={item.id}>
            <button type="button" onClick={() => setSelectedDay(item.date)}>
              <span className="agenda-date">{Number(item.date.slice(-2))}</span>
              <span>{item.title}<small>{item.kind}</small></span>
            </button>
          </li>)}
        </ul> : <p className="muted small">No appointments or deadlines this month.</p>}
      </div>
    </div>
    <div className="calendar-reminder-settings">
      <label className="field">Reminder timing
        <select value={lead} onChange={event => onLead(event.target.value)}>
          <option value="0">On the day</option>
          <option value="1">1 day before</option>
          <option value="3">3 days before</option>
          <option value="7">1 week before</option>
        </select>
      </label>
      <p className="muted small">Reminders are {enabled ? "on" : "off"} for this account in this browser.
      {" "}Keep the app open for task and visit reminders. You’ll also get a reminder on the day.
        {" "}Calendar exports use the timing selected here. Export again after changes.</p>
    </div>
    {error && <p role="alert" className="notice error">{error}</p>}
  </section>;
}
