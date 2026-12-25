"use client";

import { useState } from "react";
import type { ReadingMetric, ServiceRequest, Task } from "../domain/workspace";
import {
  AssetField, currencyScale, displayDate, displayTimestamp, Editor, Field, forProperty, localDay, messageOf,
  minorUnits, money, optionalNumber, optionalValue, readResult, sortTasks, valueOf, type ViewProps,
} from "./workspace-controls";

function DueDate({ task, today }: { task: Task; today: string }) {
  const overdue = task.dueOn < today;
  return <span className={overdue ? "badge attention" : "muted small"}>
    {overdue && "Overdue · "}{displayDate(task.dueOn)}
  </span>;
}

export function Overview({ property, workspace, navigate }: ViewProps & {
  navigate: (section: "Property" | "Maintenance" | "Diagnose" | "Costs" | "Prevention") => void;
}) {
  const today = localDay(property.timeZone);
  const tasks = sortTasks(forProperty(workspace.tasks, property.id).filter((task) => task.status === "open"));
  const expenses = forProperty(workspace.expenses, property.id)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const alerts = forProperty(workspace.alerts, property.id).filter((alert) => alert.status === "open");
  const upcoming = tasks.filter((task) => task.source !== "warranty").slice(0, 5);
  const nearFuture = new Date(Date.parse(today) + 45 * 86_400_000).toISOString().slice(0, 10);
  const warranties = tasks.filter((task) => task.source === "warranty" && task.dueOn <= nearFuture).slice(0, 4);

  return (
    <div className="dashboard-grid">
      <div className="stack">
        <section className="panel">
          <div className="section-heading">
            <h2>Upcoming maintenance</h2>
            <button type="button" className="text-button" onClick={() => navigate("Maintenance")}>View maintenance</button>
          </div>
          {upcoming.length === 0 && <p className="muted">Add equipment or create a task to start your maintenance plan.</p>}
          <ul className="record-list">
            {upcoming.map((task) => (
              <li key={task.id} className="record-row">
                <div><p className="record-title">{task.title}</p><p className="muted small">{task.reason}</p></div>
                <DueDate task={task} today={today} />
              </li>
            ))}
          </ul>
        </section>
        <div><button className="button" onClick={() => navigate("Diagnose")}>Diagnose an issue</button></div>
      </div>
      <div className="stack">
        <section className="panel attention-panel">
          <h2>Needs attention</h2>
          {!warranties.length && !alerts.length && <p className="muted">No upcoming warranty deadlines or open sensor alerts.</p>}
          <ul className="record-list">
            {warranties.map((task) => (
              <li className="record-row" key={task.id}>
                <button className="text-button" onClick={() => navigate("Property")}>{task.title}</button>
                <DueDate task={task} today={today} />
              </li>
            ))}
            {alerts.slice(0, 4).map((alert) => (
              <li key={alert.id}><button className="text-button" onClick={() => navigate("Prevention")}>{alert.title}</button></li>
            ))}
          </ul>
        </section>
        <section className="panel">
          <div className="section-heading">
            <h2>Recent costs</h2>
            <button className="text-button" onClick={() => navigate("Costs")}>View costs</button>
          </div>
          {!expenses.length && <p className="muted">No expenses recorded.</p>}
          <ul className="record-list">
            {expenses.map((item) => <li className="record-row" key={item.id}>
              <div>{item.description}</div><span className="amount">{money(item.amountMinor, item.currency)}</span>
            </li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function MaintenanceView({ property, workspace, pending, submit }: ViewProps) {
  const propertyId = property.id;
  const today = localDay(property.timeZone);
  const assets = forProperty(workspace.assets, propertyId);
  const openTasks = sortTasks(forProperty(workspace.tasks, propertyId).filter((task) => task.status === "open"));
  const history = forProperty(workspace.history, propertyId).sort((a, b) => b.completedOn.localeCompare(a.completedOn));

  return (
    <div className="split-grid">
      <section className="panel">
        <h2>Open tasks</h2>
        {!openTasks.length && <p className="muted">No open tasks. Add one or enter a service interval for equipment.</p>}
        <ul className="record-list">
          {openTasks.map((task) => (
            <li key={task.id}>
              <details>
                <summary className="record-row"><span>{task.title}</span><DueDate task={task} today={today} /></summary>
                <div className="stack">
                  <p>{task.reason}</p>
                  {task.intervalMonths && <p className="small muted">Repeats every {task.intervalMonths} months after completion.</p>}
                  <Editor pending={pending} label="Record completion" onSave={(data) => submit({
                    type: "completeTask", propertyId, taskId: task.id,
                    completedOn: optionalValue(data, "completedOn"), notes: optionalValue(data, "notes"),
                  }, "Maintenance completed.")}>
                    <Field label="Completion date"><input name="completedOn" type="date" defaultValue={today} max={today} /></Field>
                    <Field label="Service notes"><textarea name="notes" rows={2} maxLength={1000} /></Field>
                  </Editor>
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
      <div className="stack">
        <section className="panel">
          <h2>Add a task</h2>
          <Editor pending={pending} label="Save task" onSave={(data) => submit({
            type: "addTask", propertyId, assetId: optionalValue(data, "assetId"),
            title: valueOf(data, "title"), reason: valueOf(data, "reason"), dueOn: valueOf(data, "dueOn"),
            intervalMonths: optionalNumber(data, "intervalMonths"),
          }, "Maintenance task added.")}>
            <AssetField assets={assets} />
            <Field label="Task"><input name="title" required maxLength={120} /></Field>
            <Field label="Why it’s needed"><textarea name="reason" required rows={2} maxLength={600} /></Field>
            <div className="field-grid">
              <Field label="Due date"><input name="dueOn" type="date" required /></Field>
              <Field label="Repeat interval in months"><input name="intervalMonths" type="number" min={1} max={120} /></Field>
            </div>
          </Editor>
        </section>
        <section className="panel">
          <h2>Service history</h2>
          {!history.length && <p className="muted">Completed work will appear here.</p>}
          <ul className="record-list">
            {history.map((item) => <li key={item.id} className="record-row">
              <div><p className="record-title">{item.title}</p>{item.notes && <p className="muted small">{item.notes}</p>}</div>
              <span className="muted small">{displayDate(item.completedOn)}</span>
            </li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}

export function DiagnoseView({ property, workspace, pending, submit }: ViewProps) {
  const propertyId = property.id;
  const assets = forProperty(workspace.assets, propertyId);
  const sessions = forProperty(workspace.diagnoses, propertyId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const urgency = { routine: "Routine checks", professional: "Qualified professional needed", emergency: "Urgent safety concern" };
  return (
    <div className="split-grid">
      <section className="panel">
        <h2>Describe the issue</h2>
        <Editor pending={pending} label="Review symptoms" onSave={(data) => submit({
          type: "addDiagnosis", propertyId, assetId: optionalValue(data, "assetId"), symptoms: valueOf(data, "symptoms"),
        }, "Troubleshooting guidance is ready.")}>
          <AssetField assets={assets} />
          <Field label="Symptoms and observations">
            <textarea name="symptoms" rows={5} required maxLength={2000}
              placeholder="The bedroom radiator is cold at the top. The other radiators are warm." />
          </Field>
        </Editor>
      </section>
      <section className="panel">
        <h2>Troubleshooting history</h2>
        {!sessions.length && <p className="muted">Describe a problem to get guidance based on the equipment record and your observations.</p>}
        <ul className="record-list">
          {sessions.map((item, index) => <li key={item.id}>
            <details open={index === 0 ? true : undefined}>
              <summary className="record-row"><span>{assets.find((asset) => asset.id === item.assetId)?.name ?? "Property issue"}</span>
                <span className={`badge ${item.urgency === "routine" ? "" : "attention"}`}>{urgency[item.urgency]}</span></summary>
              <div className="stack">
                <p className="muted">{item.symptoms}</p>
                <p>{item.summary}</p>
                {item.checks.length > 0 && <ul className="compact-list">{item.checks.map((check) => <li key={check}>{check}</li>)}</ul>}
                {item.questions.length > 0 && <div>
                  <h3>What else have you observed?</h3>
                  <ul className="compact-list">{item.questions.map((question) => <li key={question}>{question}</li>)}</ul>
                </div>}
                {item.sources.length > 0 && <p className="muted small">Based on {item.sources.join(", ")}</p>}
              </div>
            </details>
          </li>)}
        </ul>
      </section>
    </div>
  );
}

export function CostsView({ property, workspace, pending, submit }: ViewProps) {
  const propertyId = property.id;
  const assets = forProperty(workspace.assets, propertyId);
  const expenses = forProperty(workspace.expenses, propertyId).sort((a, b) => b.date.localeCompare(a.date));
  const forecast = forProperty(workspace.forecast, propertyId);
  return (
    <div className="stack">
      <div className="split-grid">
        <section className="panel">
          <h2>Recorded expenses</h2>
          {!expenses.length && <p className="muted">No expenses recorded.</p>}
          <ul className="record-list">
            {expenses.map((item) => <li key={item.id} className="record-row">
              <div>
                <p className="record-title">{item.description}</p>
                <p className="muted small">{displayDate(item.date)}{item.category ? ` · ${item.category}` : ""}</p>
              </div>
              <div className="actions">
                <span className="amount">{money(item.amountMinor, item.currency)}</span>
                <button className="text-button" aria-label={`Remove ${item.description}`} disabled={pending} onClick={() => {
                  if (window.confirm(`Remove the expense “${item.description}”?`)) {
                    void submit({ type: "removeExpense", propertyId, expenseId: item.id }, "Expense removed.");
                  }
                }}>Remove</button>
              </div>
            </li>)}
          </ul>
        </section>
        <section className="panel">
          <h2>Record an expense</h2>
          <Editor pending={pending} label="Save expense" onSave={(data) => submit({
            type: "addExpense", propertyId, assetId: optionalValue(data, "assetId"), description: valueOf(data, "description"),
            amountMinor: minorUnits(data, "amount", property.currency) ?? 0,
            date: valueOf(data, "date"), category: optionalValue(data, "category"),
          }, "Expense recorded.")}>
            <AssetField assets={assets} />
            <Field label="Description"><input name="description" required maxLength={160} /></Field>
            <div className="field-grid">
              <Field label={`Amount (${property.currency})`}><input name="amount" type="number" min={0} step={1 / currencyScale(property.currency)} required /></Field>
              <Field label="Date"><input name="date" type="date" required defaultValue={localDay(property.timeZone)} /></Field>
            </div>
            <Field label="Category"><input name="category" maxLength={80} /></Field>
          </Editor>
        </section>
      </div>
      <section className="panel">
        <h2>Cost forecast</h2>
        <p className="muted">Update service and replacement assumptions on individual equipment records.</p>
        <ul className="record-list">
          {forecast.map((year) => <li key={year.year}>
            <details>
              <summary className="record-row"><span>{year.year}</span><span className="amount">{money(year.totalMinor, year.currency)}</span></summary>
              <div className="stack">
                <dl className="definition-list">
                  <dt>Actual spending</dt><dd>{money(year.actualMinor, year.currency)}</dd>
                  <dt>Estimated maintenance</dt><dd>{money(year.maintenanceMinor, year.currency)}</dd>
                  <dt>Estimated replacements</dt><dd>{money(year.replacementMinor, year.currency)}</dd>
                </dl>
                {year.assumptions.length > 0 && <ul className="compact-list">{year.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>}
              </div>
            </details>
          </li>)}
        </ul>
      </section>
    </div>
  );
}

const requestStatus = {
  draft: "Draft",
  authorized: "Contact authorized",
  approved: "Quote approved",
  completed: "Work completed",
  cancelled: "Cancelled",
};

function ServiceRecord({ request, property, pending, submit }: Pick<ViewProps, "property" | "pending" | "submit"> & {
  request: ServiceRequest;
}) {
  const reference = { propertyId: property.id, requestId: request.id };
  const quotes = [...request.quotes].sort((a, b) => a.amountMinor - b.amountMinor || a.appointmentOn.localeCompare(b.appointmentOn));
  return (
    <div className="stack">
      {request.status === "draft" && <div>
        <button className="button primary" disabled={pending} onClick={() => {
          if (window.confirm("Authorize using this service description to request quotes?")) {
            void submit({ ...reference, type: "authorizeRequest", approved: true }, "Provider contact authorized.");
          }
        }}>Authorize requesting quotes</button>
      </div>}
      {request.status === "authorized" && <>
        <div><a className="button" href={`mailto:?subject=${encodeURIComponent("Home maintenance quote request")}&body=${encodeURIComponent(request.description)}`}>Open email draft</a></div>
        <Editor pending={pending} label="Record quote" onSave={(data) => submit({
          ...reference, type: "addQuote", provider: valueOf(data, "provider"), scope: valueOf(data, "scope"),
          amountMinor: minorUnits(data, "amount", property.currency) ?? 0, appointmentOn: valueOf(data, "appointmentOn"),
        }, "Quote recorded.")}>
          <div className="field-grid">
            <Field label="Provider"><input name="provider" required maxLength={120} /></Field>
            <Field label="Proposed appointment"><input name="appointmentOn" type="date" required /></Field>
          </div>
          <Field label="Scope of work"><textarea name="scope" rows={2} required maxLength={1000} /></Field>
          <Field label={`Quote amount (${property.currency})`}><input name="amount" type="number" min={0} step={1 / currencyScale(property.currency)} required /></Field>
        </Editor>
      </>}
      <ul className="record-list">
        {quotes.map((quote) => <li key={quote.id} className="record-row">
          <div>
            <p className="record-title">{quote.provider} · {money(quote.amountMinor, property.currency)}</p>
            <p className="muted small">{displayDate(quote.appointmentOn)} · {quote.scope}</p>
          </div>
          {request.approvedQuoteId === quote.id && <span className="badge">Approved</span>}
          {request.status === "authorized" && <button className="button" disabled={pending} onClick={() => {
            if (window.confirm(`Approve ${quote.provider} for ${money(quote.amountMinor, property.currency)} on ${displayDate(quote.appointmentOn)}?\n\n${quote.scope}`)) {
              void submit({ ...reference, type: "approveQuote", quoteId: quote.id, approved: true }, "Quote approved. Contact the provider to confirm.");
            }
          }}>Approve quote</button>}
        </li>)}
      </ul>
      {request.status === "approved" && <div>
        <button className="button primary" disabled={pending} onClick={() => {
          if (window.confirm("Record this service as completed?")) {
            void submit({ ...reference, type: "completeRequest" }, "Service marked complete.");
          }
        }}>Record completed work</button>
      </div>}
      {request.status !== "completed" && request.status !== "cancelled" && <div>
        <button className="text-button" disabled={pending} onClick={() => {
          if (window.confirm("Cancel this service request in your workspace?")) {
            void submit({ ...reference, type: "cancelRequest" }, "Service request cancelled.");
          }
        }}>Cancel request</button>
      </div>}
    </div>
  );
}

export function ServiceView({ property, workspace, pending, submit }: ViewProps) {
  const propertyId = property.id;
  const assets = forProperty(workspace.assets, propertyId);
  const requests = forProperty(workspace.requests, propertyId).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="split-grid">
      <section className="panel">
        <h2>Service requests</h2>
        {!requests.length && <p className="muted">Create a request to collect, compare, and approve quotes.</p>}
        <ul className="record-list">
          {requests.map((request) => <li key={request.id}>
            <details>
              <summary className="record-row"><span>{request.description}</span><span className="badge">{requestStatus[request.status]}</span></summary>
              <ServiceRecord request={request} property={property} pending={pending} submit={submit} />
            </details>
          </li>)}
        </ul>
      </section>
      <section className="panel">
        <h2>Prepare a request</h2>
        <p className="muted">Approve the request before opening an email draft. Confirm the appointment with the provider after approving their quote.</p>
        <Editor pending={pending} label="Create draft" onSave={(data) => submit({
          type: "addRequest", propertyId, assetId: optionalValue(data, "assetId"), description: valueOf(data, "description"),
        }, "Service request created.")}>
          <AssetField assets={assets} />
          <Field label="Work needed"><textarea name="description" rows={4} maxLength={1000} required /></Field>
        </Editor>
      </section>
    </div>
  );
}

const metrics: Record<ReadingMetric, string> = {
  humidity: "Relative humidity (%)",
  temperature: "Temperature (°C)",
  waterFlow: "Water flow (L/min)",
  energy: "Energy (kWh)",
};

type WeatherResult = {
  location: string;
  forecastDate: string;
  lowC: number;
  freezeRisk: boolean;
  recommendation: string | null;
  source: string;
};

function WeatherCard({ propertyId }: { propertyId: string }) {
  const [forecast, setForecast] = useState<WeatherResult>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function check(data: FormData) {
    setPending(true);
    setError("");
    setForecast(undefined);
    try {
      const response = await fetch("/api/weather", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ propertyId, city: valueOf(data, "city") }),
      });
      setForecast(await readResult<WeatherResult>(response));
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="panel">
      <h2>Freeze forecast</h2>
      <Editor pending={pending} label="Check forecast" onSave={check} reset={false}>
        <Field label="City"><input name="city" required maxLength={80} placeholder="Stockholm" /></Field>
        <p className="muted small">The city is sent to Open-Meteo to check the next three days.</p>
      </Editor>
      {error && <p className="notice error" role="alert">{error}</p>}
      {forecast && <div role="status" className={forecast.freezeRisk ? "notice warning" : "notice"}>
        <p><strong>{forecast.location}</strong> · {forecast.lowC} °C on {displayDate(forecast.forecastDate)}</p>
        <p>{forecast.recommendation ?? "No freezing temperature in the three-day forecast."}</p>
      </div>}
    </section>
  );
}

export function PreventionView({ property, workspace, pending, submit }: ViewProps) {
  const propertyId = property.id;
  const assets = forProperty(workspace.assets, propertyId);
  const alerts = forProperty(workspace.alerts, propertyId).filter((alert) => alert.status === "open");
  const readings = forProperty(workspace.readings, propertyId).sort((a, b) => b.recordedAt.localeCompare(a.recordedAt)).slice(0, 10);
  return (
    <div className="split-grid">
      <div className="stack">
        <section className="panel attention-panel">
          <h2>Sensor alerts</h2>
          {!alerts.length && <p className="muted">No open alerts. Add readings for the same sensor to track trends.</p>}
          <ul className="record-list">
            {alerts.map((alert) => <li className="record-row" key={alert.id}>
              <div><p className="record-title">{alert.title}</p><p>{alert.explanation}</p><p className="muted">{alert.recommendation}</p></div>
              <button className="text-button" disabled={pending} onClick={() =>
                void submit({ type: "dismissAlert", propertyId, alertId: alert.id }, "Alert dismissed.")
              }>Dismiss</button>
            </li>)}
          </ul>
        </section>
        <WeatherCard key={propertyId} propertyId={propertyId} />
      </div>
      <div className="stack">
        <section className="panel">
          <h2>Add a reading</h2>
          <Editor pending={pending} label="Record reading" onSave={(data) => {
            const date = optionalValue(data, "recordedAt");
            return submit({
              type: "addReading", propertyId, assetId: optionalValue(data, "assetId"), sensor: valueOf(data, "sensor"),
              metric: valueOf(data, "metric") as ReadingMetric, value: Number(valueOf(data, "value")),
              recordedAt: date ? new Date(date).toISOString() : new Date().toISOString(),
            }, "Sensor reading recorded.");
          }}>
            <AssetField assets={assets} />
            <Field label="Sensor name"><input name="sensor" required maxLength={100} placeholder="Attic sensor" /></Field>
            <div className="field-grid">
              <Field label="Measurement"><select name="metric">
                {Object.entries(metrics).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select></Field>
              <Field label="Value"><input name="value" type="number" step="any" required /></Field>
            </div>
            <Field label="Recorded at (your device time)"><input name="recordedAt" type="datetime-local" /></Field>
          </Editor>
        </section>
        <section className="panel">
          <h2>Recent readings</h2>
          {!readings.length && <p className="muted">No readings recorded.</p>}
          <ul className="record-list">
            {readings.map((reading) => <li className="record-row" key={reading.id}>
              <div><p className="record-title">{reading.sensor}</p><p className="muted small">{metrics[reading.metric]} · {displayTimestamp(reading.recordedAt, property.timeZone)}</p></div>
              <span className="amount">{reading.value}</span>
            </li>)}
          </ul>
        </section>
      </div>
    </div>
  );
}
