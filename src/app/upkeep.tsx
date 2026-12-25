"use client";

import { planIncludes } from "../domain/administration";
import { useEffect, useState, useSyncExternalStore } from "react";
import { addDays, appointmentsFor, calendarNotices, reminderLead } from "../domain/calendar";
import type { Task } from "../domain/workspace";
import { reminderDue, reminderStorageKey, type Suggestion } from "../domain/upkeep";
import { MaintenanceCalendar } from "./maintenance-calendar";
import {
  displayDate, Editor, Field, forProperty, localDay, messageOf, optionalValue,
  readResult, sortTasks, valueOf, type ViewProps,
} from "./workspace-controls";
import "./upkeep.css";

function reminderAccount(workspace: ViewProps["workspace"]) {
  return `${workspace.access?.mode ?? "local"}:${workspace.access?.userId ?? "local"}`;
}

function subscribeReminderSettings(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("housemaintenance-reminders-enabled", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("housemaintenance-reminders-enabled", callback);
  };
}

function remindersEnabledFor(account: string) {
  try {
    return "Notification" in window && Notification.permission === "granted" &&
      localStorage.getItem(`housemaintenance:reminders:enabled:${account}`) === "1";
  } catch { return false; }
}

function leadFor(account: string) {
  try {
    return reminderLead(localStorage.getItem("housemaintenance:reminders:lead:" + account));
  } catch { return 1; }
}

export function ReminderWatcher({ workspace }: ViewProps) {
  const account = reminderAccount(workspace);
  useEffect(() => {
    function checkReminders() {
      if (!("Notification" in window) || Notification.permission !== "granted") return;
      try {
        if (localStorage.getItem(`housemaintenance:reminders:enabled:${account}`) !== "1") return;
        for (const property of workspace.properties) {
          const today = localDay(property.timeZone);
          const tasks = forProperty(workspace.tasks, property.id);
          const visits = appointmentsFor(tasks, forProperty(workspace.requests, property.id));
          for (const notice of calendarNotices(tasks, visits, today, leadFor(account))) {
            const key = reminderStorageKey(account, property.id, notice.id, today);
            if (localStorage.getItem(key)) continue;
            new Notification(notice.title, { body: notice.detail + " · " + property.name });
            localStorage.setItem(key, "1");
          }
        }
      } catch {
        // Storage or notifications can be unavailable in private browser sessions.
      }
    }
    checkReminders();
    const timer = window.setInterval(checkReminders, 60_000);
    window.addEventListener("housemaintenance-reminders-enabled", checkReminders);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("housemaintenance-reminders-enabled", checkReminders);
    };
  }, [account, workspace.properties, workspace.tasks, workspace.requests]);
  return null;
}

function TaskList({ workspace, property, pending, submit, navigateSource, tasks, today }: ViewProps & { tasks: Task[]; today: string }) {
  const [filter, setFilter] = useState("all");
  const propertyId = property.id;
  const canWrite = workspace.access?.role !== "viewer";
  const members = workspace.access?.members ?? [];
  const visible = tasks.filter(task => {
    if (filter === "due") return reminderDue(task, today);
    if (filter === "mine") return task.assigneeId === workspace.access?.userId;
    if (filter === "snoozed") return !!task.snoozedUntil && task.snoozedUntil > today;
    if (filter === "unassigned") return !task.assigneeId;
    return true;
  });
  return <section className="panel" id="open-tasks">
    <div className="section-heading">
      <h2>Upcoming and overdue</h2>
      <select aria-label="Filter open tasks" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">All open tasks ({tasks.length})</option>
        <option value="due">Due now</option>
        {members.length > 0 && <option value="mine">Assigned to me</option>}
        {members.length > 0 && <option value="unassigned">Unassigned</option>}
        <option value="snoozed">Snoozed</option>
      </select>
    </div>
    {!visible.length && <p className="muted">{tasks.length ? "No tasks match this filter." : "No open tasks."}</p>}
    <ul className="record-list">
      {visible.map(task => {
        const assignee = members.find(member => member.id === task.assigneeId)?.name;
        const linked = workspace.requests.some(request => request.propertyId === propertyId && request.taskId === task.id &&
          !["completed", "cancelled"].includes(request.status));
        const snoozed = task.snoozedUntil && task.snoozedUntil > today;
        const key = [task.id, task.dueOn, task.snoozedUntil, task.assigneeId, task.appointmentOn].join(":");
        return <li className="upkeep-task" key={key}>
          <div className="section-heading">
            <h3>{task.title}</h3>
            <span className={task.dueOn <= today ? "badge attention" : "badge"}>
              {task.dueOn < today ? "Overdue" : task.dueOn === today ? "Due today" : "Due"} · {displayDate(task.dueOn)}
            </span>
          </div>
          <p className="small muted">{task.reason}</p>
          {task.alertId && <button className="text-button" type="button"
            onClick={() => navigateSource?.("Prevention")}>View sensor evidence</button>}
          <div className="actions small muted">
            {members.length > 0 && <span>{assignee ? "Assigned to " + assignee : "Unassigned"}</span>}
            {task.intervalMonths && <span>Every {task.intervalMonths} {task.intervalMonths === 1 ? "month" : "months"}</span>}
            {task.appointmentOn && <span>Visit on {displayDate(task.appointmentOn)}</span>}
            {snoozed && <span className="badge">Snoozed until {displayDate(task.snoozedUntil!)}</span>}
          </div>
          {canWrite && <div className="task-actions">
            <details>
              <summary>Schedule and assign</summary>
              <Editor pending={pending} label="Save plan" reset={false} onSave={data => submit({
                type: "updateTaskPlan", propertyId, taskId: task.id, dueOn: valueOf(data, "dueOn"),
                snoozedUntil: valueOf(data, "snoozedUntil"), appointmentOn: valueOf(data, "appointmentOn"),
                assigneeId: valueOf(data, "assigneeId"),
              }, "Plan updated.")}>
                <div className="field-grid">
                  <Field label="Due date"><input name="dueOn" type="date" defaultValue={task.dueOn} required /></Field>
                  <Field label="Snooze until"><input name="snoozedUntil" type="date" defaultValue={task.snoozedUntil} /></Field>
                  <Field label="Appointment date"><input name="appointmentOn" type="date" defaultValue={task.appointmentOn} /></Field>
                  {members.length > 0 && <Field label="Assigned to">
                    <select name="assigneeId" defaultValue={task.assigneeId ?? ""}>
                      <option value="">Unassigned</option>
                      {members.map(member => <option key={member.id} value={member.id}>{member.name}</option>)}
                    </select>
                  </Field>}
                </div>
                {!members.length && <p className="small muted">Set up accounts in Household to assign tasks to a member.</p>}
              </Editor>
            </details>
            {(snoozed || task.dueOn <= today) && <button className="text-button" disabled={pending} type="button" onClick={() =>
              void submit({ type: "updateTaskPlan", propertyId, taskId: task.id, snoozedUntil: snoozed ? "" : addDays(today, 7) },
                snoozed ? "Reminder resumed." : "Reminder snoozed for seven days.")}>
              {snoozed ? "Resume reminders" : "Snooze 7 days"}
            </button>}
            {linked ? <button className="text-button" type="button" onClick={() => navigateSource?.("Service")}>
              Manage linked service
            </button> : <details>
              <summary>Complete task</summary>
              <Editor pending={pending} label="Record completion" onSave={data => submit({
                type: "completeTask", propertyId, taskId: task.id,
                completedOn: valueOf(data, "completedOn"), notes: optionalValue(data, "notes"),
              }, "Task completed.")}>
                <Field label="Completion date"><input name="completedOn" type="date" defaultValue={today} max={today} required /></Field>
                <Field label="Notes (optional)"><textarea name="notes" maxLength={2000} /></Field>
              </Editor>
            </details>}
          </div>}
        </li>;
      })}
    </ul>
  </section>;
}

type PlanningContext = { weather: string; warnings: string[]; priorities: string[]; freezeRisk: boolean };

function Suggestions({ property, workspace, pending, submit }: ViewProps) {
  const [city, setCity] = useState("");
  const [suggestions, setSuggestions] = useState<Suggestion[]>();
  const [notice, setNotice] = useState("");
  const [context, setContext] = useState<PlanningContext>();
  const [loading, setLoading] = useState(false);
  const canWrite = workspace.access?.role !== "viewer";
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ propertyId: property.id });
    void fetch("/api/planning?" + query, { signal: controller.signal, cache: "no-store" })
      .then(readResult<{ suggestions: Suggestion[] }>)
      .then(result => { if (!controller.signal.aborted) setSuggestions(result.suggestions); })
      .catch(error => { if (!controller.signal.aborted) setNotice(messageOf(error)); });
    return () => controller.abort();
  }, [property.id, workspace.assets, workspace.tasks, workspace.history, workspace.dismissedSuggestions]);

  async function getContext(ai: boolean) {
    setLoading(true);
    setNotice("");
    setContext(undefined);
    try {
      setContext(await readResult<PlanningContext>(await fetch("/api/planning", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId: property.id, city, ai }),
      })));
    } catch (error) { setNotice(messageOf(error)); }
    finally { setLoading(false); }
  }

  const canRank = planIncludes(workspace.access?.plan, "plus");
  const priorities = context?.priorities ?? [];
  const rank = (key: string) => priorities.includes(key) ? priorities.indexOf(key) : priorities.length;
  const visible = suggestions?.filter(s => !workspace.dismissedSuggestions.some(item => item.key === s.key) &&
    !workspace.tasks.some(task => task.suggestionKey === s.key)).sort((a, b) => rank(a.key) - rank(b.key));
  return <section className="panel" id="suggestions">
    <div className="section-heading">
      <h2>Seasonal suggestions</h2>
      {visible && <span className="badge">{visible.length} to review</span>}
    </div>
    <p className="muted small">Based on your equipment, service history and open work. Check the manufacturer’s guidance before adding a task.</p>
    {canWrite && <details className="planning-options">
      <summary>{canRank ? "Check weather or rank suggestions online" : "Check weather"}</summary>
      <div className="stack">
        <Field label="City for weather">
          <input value={city} maxLength={100} disabled={loading} placeholder="City, region or country"
            onChange={event => { setCity(event.target.value); setContext(undefined); }} />
        </Field>
        <p className="small muted">Weather checks send the city to Open-Meteo. {canRank
          ? "Online ranking also shares the forecast, suggested equipment reviews and recent service titles with the configured AI provider."
          : "Online ranking requires Plus."}</p>
        <div className="actions">
          <button className="button" type="button" disabled={loading || city.trim().length < 2}
            onClick={() => void getContext(false)}>Get local weather</button>
          {canRank && <button className="button" type="button" disabled={loading || city.trim().length < 2}
            onClick={() => void getContext(true)}>Get weather &amp; online ranking</button>}
        </div>
        {loading && <p role="status">Checking conditions…</p>}
      </div>
    </details>}
    {notice && <p className="notice error" role="alert">{notice}</p>}
    {context?.weather && <p role="status" className={context.freezeRisk ? "notice warning" : "notice"}>{context.weather}</p>}
    {context?.warnings.map(warning => <p role="status" className="muted" key={warning}>{warning}</p>)}
    {visible?.length === 0 && <p className="muted">No seasonal suggestions need review right now.</p>}
    <ul className="record-list">
      {visible?.map(suggestion => {
        const last = workspace.history.filter(item => item.propertyId === property.id && item.assetId === suggestion.assetId)
          .sort((a, b) => b.completedOn.localeCompare(a.completedOn))[0];
        return <li className="upkeep-task" key={suggestion.key}>
          <div className="section-heading">
            <h3>{suggestion.title}</h3>
            {priorities.includes(suggestion.key) && <span className="badge attention">Priority {rank(suggestion.key) + 1}</span>}
          </div>
          <p>{suggestion.reason}</p>
          <p className="small muted">Suggested for {displayDate(suggestion.dueOn)} · {last
            ? "Last work was " + last.title + " on " + displayDate(last.completedOn) : "No recorded service history"}</p>
          {canWrite && <div className="actions">
            <button className="button primary" disabled={pending} type="button" onClick={() => void submit({
              type: "approveSuggestion", propertyId: property.id, key: suggestion.key,
            }, "Suggestion added to your plan.")}>Approve</button>
            <button className="button" disabled={pending} type="button" onClick={() => void submit({
              type: "dismissSuggestion", propertyId: property.id, key: suggestion.key,
            }, "Suggestion dismissed.")}>Dismiss</button>
          </div>}
        </li>;
      })}
    </ul>
  </section>;
}

export function MaintenanceHub(props: ViewProps) {
  const { property, workspace } = props;
  const today = localDay(property.timeZone);
  const account = reminderAccount(workspace);
  const [notice, setNotice] = useState("");
  const lead = useSyncExternalStore(subscribeReminderSettings, () => leadFor(account), () => 1 as const);
  const enabled = useSyncExternalStore(subscribeReminderSettings, () => remindersEnabledFor(account), () => false);
  const tasks = sortTasks(forProperty(workspace.tasks, property.id).filter(task => task.status === "open"));
  const appointments = appointmentsFor(tasks, forProperty(workspace.requests, property.id));

  function changeLead(value: string) {
    try {
      localStorage.setItem("housemaintenance:reminders:lead:" + account, String(reminderLead(value)));
      window.dispatchEvent(new Event("housemaintenance-reminders-enabled"));
      setNotice("Reminder timing updated. Export again to change alarms in your calendar.");
    } catch { setNotice("Could not save your reminder timing in this browser."); }
  }

  function disableNotifications() {
    try {
      localStorage.removeItem(`housemaintenance:reminders:enabled:${account}`);
      window.dispatchEvent(new Event("housemaintenance-reminders-enabled"));
      setNotice("Reminders disabled for this account on this browser.");
    } catch { setNotice("Could not update reminder settings."); }
  }
  async function enableNotifications() {
    if (!("Notification" in window)) { setNotice("This browser does not support notifications."); return; }
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") { setNotice("Notifications were not enabled."); return; }
      localStorage.setItem(`housemaintenance:reminders:enabled:${account}`, "1");
      window.dispatchEvent(new Event("housemaintenance-reminders-enabled"));
      setNotice("Notifications enabled for this account on this browser.");
    } catch { setNotice("Notifications could not be enabled in this browser."); }
  }

  return <div className="stack upkeep">
    <div className="actions plan-links">
      <a href="#open-tasks">Open tasks</a>
      <a href="#suggestions">Suggestions</a>
      {workspace.access?.role !== "viewer" && <a href="#new-task">Add a task</a>}
      <a href="#history">Service history</a>
    </div>
    {notice && <p role="status" className="notice">{notice}</p>}
    <MaintenanceCalendar today={today} tasks={tasks} appointments={appointments} timeZone={property.timeZone}
      lead={lead} onLead={changeLead} enabled={enabled} onToggle={enabled ? disableNotifications : enableNotifications} />
    <TaskList {...props} tasks={tasks} today={today} />
    <Suggestions {...props} />
  </div>;
}
