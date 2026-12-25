"use client";

import { useEffect, useState } from "react";
import { testPlans, type AccessPlan, type Administration, type SubscriptionAction, type TestPlan } from "../domain/administration";
import { displayDate, displayTimestamp, Field, messageOf, money, readResult } from "./workspace-controls";
import "./administration.css";

const api = "/api/administration";
const actionLabels = {
  select: "Change plan", exit: "Return to local access", renew: "Renew", cancel: "Cancel at period end",
  resume: "Resume subscription", advance: "Advance test date",
};
const statusLabels = {
  local: "All features", free: "Free access", active: "Active", ending: "Ending", ended: "Ended", due: "Renewal due",
};
const accountLabels: Record<string, string> = {
  claim: "Set up the household", addMember: "Added a member", changePassword: "Changed password",
  resetPassword: "Reset password", issueDevice: "Issued a device token", revokeDevice: "Revoked a device token",
  setRole: "Changed a role", removeMember: "Removed a member",
};
function label(plan: AccessPlan) {
  return plan === "local" ? "Local" : testPlans[plan].label;
}

function exportHistory(data: Administration) {
  const blob = new Blob([JSON.stringify({ simulated: true, currency: "SEK", ...data.subscription }, null, 2)],
    { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "test-subscription-history.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

function storageSize(bytes: number) {
  if (bytes < 1024) return bytes + " B";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " KiB";
  return Number((bytes / 1048576).toFixed(2)) + " MiB";
}

function Usage({ data }: { data: Administration }) {
  const { usage, activity } = data;
  return <div className="split-grid">
    <section className="panel">
      <h2>Household usage</h2>
      <dl className="definition-list">
        <dt>Properties</dt><dd>{usage.properties}</dd>
        <dt>Equipment records</dt><dd>{usage.equipment}</dd>
        <dt>Registered sensors</dt><dd>{usage.sensors}</dd>
        <dt>Members</dt><dd>{usage.members}</dd>
        <dt>Device tokens</dt><dd>{usage.devices}</dd>
        <dt>Documents</dt><dd>{usage.documents} of {usage.maxDocuments}</dd>
      </dl>
      <label className="field">
        Attachment storage · {storageSize(usage.bytes)} of {storageSize(usage.maxBytes)}
        <progress className="admin-usage" value={usage.bytes} max={usage.maxBytes} />
      </label>
    </section>
    <section className="panel">
      <h2>Account activity</h2>
      <p className="muted small">The most recent 50 account changes. Times are in UTC.</p>
      {!activity.length && <p>No changes recorded yet.</p>}
      <ol className="record-list admin-history">
        {activity.map((entry, index) => <li key={index}>
          <p className="record-title">{accountLabels[entry.action] ?? "Account changed"} · {entry.member}</p>
          <p className="muted small">{entry.actor} · {displayTimestamp(entry.at, "UTC")}</p>
        </li>)}
      </ol>
    </section>
  </div>;
}

export function AdministrationView({ refresh }: { refresh: () => Promise<void> }) {
  const [data, setData] = useState<Administration>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const [payment, setPayment] = useState<"approve" | "decline">("approve");

  useEffect(() => {
    const abort = new AbortController();
    fetch(api, { cache: "no-store", signal: abort.signal }).then(readResult<Administration>).then(result => {
      if (!abort.signal.aborted) setData(result);
    }).catch(cause => {
      if (!abort.signal.aborted) setError(messageOf(cause));
    });
    return () => abort.abort();
  }, [reload]);

  function reloadPlan() {
    setError("");
    setNotice("");
    setData(undefined);
    setReload(value => value + 1);
  }

  async function change(command: SubscriptionAction) {
    if (!data || pending) return;
    const plan = command.action === "select" ? command.plan : data.subscription.plan;
    const price = "payment" in command && plan !== "local" ? money(testPlans[plan].amountMinor, "SEK") : "";
    const detail = price ? " · " + label(plan) + " · " + price + " · " + (payment === "approve" ? "Approved" : "Declined")
      : command.action === "select" ? " · " + label(plan) : "";
    if (!window.confirm(actionLabels[command.action] + detail + "? This changes the test for the whole household. No money moves.")) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const updated = await readResult<Administration>(await fetch(api, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...command, requestId: crypto.randomUUID(), confirmed: true, revision: data.subscription.revision }),
      }));
      setData(updated);
      setNotice(updated.subscription.history[0].outcome === "declined"
        ? "Test payment declined. Your access is unchanged. Choose approval to retry."
        : "Household access updated. No payment was collected.");
      await refresh();
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setPending(false);
    }
  }

  if (!data) return error ? <section className="panel"><p role="alert">{error}</p>
    <button className="button" onClick={reloadPlan}>Retry</button></section> : <p role="status">Loading household usage…</p>;
  const { plan, status, dueOn, currentDay, history, accessPlan } = data.subscription;
  return <div className="stack">
    <section className="panel">
      <div className="admin-heading">
        <div>
          <h2>Plan simulator</h2>
          <p className="muted">Test household access with sample prices. No card or payment service is connected.</p>
        </div>
        <button className="text-button" disabled={pending} onClick={reloadPlan}>Refresh usage</button>
      </div>
      <div className="admin-status">
        <div>
          <p className="record-title">{label(plan)} <span className="badge">{statusLabels[status]}</span></p>
          {plan === "local" ? <p>All features are available. Choosing a test plan enables its limits for everyone.</p>
            : <p>Current access · {label(accessPlan)}. Existing records stay available.</p>}
          {dueOn && <p className="small">{status === "ending" || status === "ended" ? "End date" : "Renewal date"} · {displayDate(dueOn)}
            {" · "}Test date · {displayDate(currentDay)}</p>}
        </div>
        {plan !== "local" && <button className="button" disabled={pending}
          onClick={() => void change({ action: "exit" })}>Exit simulator</button>}
      </div>
      {error && <p className="notice error" role="alert">{error} <button className="text-button" onClick={reloadPlan}>Reload plan</button></p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      <Field label="Next test payment">
        <select value={payment} onChange={event => setPayment(event.target.value === "decline" ? "decline" : "approve")} disabled={pending}>
          <option value="approve">Approve payment</option><option value="decline">Decline payment</option>
        </select>
      </Field>
      <div className="admin-plans">
        {(Object.keys(testPlans) as TestPlan[]).map(key => {
          const item = testPlans[key];
          const chosen = plan === key && status !== "ended";
          return <div className="admin-plan" data-current={chosen} key={key}>
            <h3>{item.label}</h3>
            <p><strong>{item.amountMinor / 100} SEK</strong> / month</p>
            <p className="small muted">{item.description}</p>
            <button type="button" className="button" disabled={pending || chosen}
              onClick={() => void change(key === "free" ? { action: "select", plan: key } : { action: "select", plan: key, payment })}>
              {chosen ? "Selected" : "Test " + item.label}
            </button>
          </div>;
        })}
      </div>
      {dueOn && status !== "ended" && <>
        <p className="small muted">Payments are manual. Advancing the test date to the next renewal pauses paid features until you renew.
          The app’s maintenance calendar is unaffected.</p>
        <div className="actions">
          {status === "due" && <button className="button primary" disabled={pending} onClick={() => void change({ action: "renew", payment })}>Test renewal</button>}
          {status === "ending" ? <button className="button" disabled={pending} onClick={() => void change({ action: "resume" })}>Resume subscription</button>
            : <button className="button" disabled={pending} onClick={() => void change({ action: "cancel" })}>{status === "due" ? "End subscription" : "Cancel at period end"}</button>}
          {status !== "due" && <button className="button" disabled={pending} onClick={() => void change({ action: "advance" })}>Advance to renewal</button>}
        </div>
      </>}
    </section>
    <Usage data={data} />
    <section className="panel">
      <div className="admin-heading">
        <h2>Test payment history</h2>
        {!!history.length && <button className="text-button" onClick={() => exportHistory(data)}>Download history</button>}
      </div>
      <p className="muted small">Up to 100 changes. Amounts show simulated attempts in SEK, including declined attempts.</p>
      {!history.length && <p>No payment attempts yet.</p>}
      <ul className="record-list admin-history">
        {history.map(event => <li className="record-row" key={event.requestId}>
          <div>
            <p className="record-title">{label(event.plan)} · {actionLabels[event.action]}</p>
            <p className="small muted">{displayTimestamp(event.at, "UTC")} UTC · {event.by} · Test day {displayDate(event.billingDay)}</p>
          </div>
          <span>{event.amountMinor ? money(event.amountMinor, "SEK") : ""} <span className={event.outcome === "declined" ? "badge attention" : "badge"}>{event.outcome}</span></span>
        </li>)}
      </ul>
    </section>
  </div>;
}
