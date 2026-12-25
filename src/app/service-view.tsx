"use client";

import { planIncludes } from "../domain/administration";
import { ServiceRecordDownload } from "./service-record";
import { useState } from "react";
import type { Contractor, ContractorDetails } from "../domain/service";
import type { Quote, ServiceRequest } from "../domain/workspace";
import {
  currencyScale, displayDate, displayTimestamp, Editor, Field, forProperty, localDay, minorUnits, money,
  optionalNumber, optionalValue, valueOf, type ViewProps,
} from "./workspace-controls";
import "./service.css";

const states = {
  draft: "Draft",
  authorized: "Collecting quotes",
  approved: "Awaiting confirmation",
  booked: "Booked",
  completed: "Work completed",
  cancelled: "Cancelled",
};

type RequestProps = ViewProps & { request: ServiceRequest };

function ContractorForm({ property, pending, submit, contact }: ViewProps & { contact?: Contractor }) {
  return (
    <Editor label={contact ? "Save contact" : "Add contractor"} pending={pending} reset={!contact} onSave={data => {
      const details: ContractorDetails = {
        name: valueOf(data, "name"), trade: valueOf(data, "trade"), email: optionalValue(data, "email"),
        phone: optionalValue(data, "phone"), notes: optionalValue(data, "notes"), rating: optionalNumber(data, "rating"),
      };
      return contact ? submit({ type: "updateContractor", propertyId: property.id, contractorId: contact.id, ...details }, "Contact updated.")
        : submit({ type: "addContractor", propertyId: property.id, ...details }, "Contractor added.");
    }}>
      <Field label="Name or company"><input name="name" required maxLength={160} defaultValue={contact?.name} /></Field>
      <Field label="Trade"><input name="trade" required maxLength={100} defaultValue={contact?.trade} placeholder="Heating and ventilation" /></Field>
      <Field label="Email"><input name="email" type="email" maxLength={254} defaultValue={contact?.email} /></Field>
      <div className="field-grid">
        <Field label="Phone"><input name="phone" type="tel" maxLength={40} defaultValue={contact?.phone} /></Field>
        <Field label="Your rating">
          <select name="rating" defaultValue={contact?.rating ?? ""}>
            <option value="">Unrated</option>
            {[5, 4, 3, 2, 1].map(score => <option key={score} value={score}>{score} / 5</option>)}
          </select>
        </Field>
      </div>
      <Field label="Notes"><textarea name="notes" rows={2} maxLength={1000} defaultValue={contact?.notes} /></Field>
    </Editor>
  );
}

function Directory(props: ViewProps) {
  const { property, workspace, pending, submit } = props;
  const [query, setQuery] = useState("");
  const contacts = forProperty(workspace.contractors, property.id)
    .filter(contact => !contact.archivedAt && [contact.name, contact.trade, contact.email, contact.phone]
      .some(text => text?.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <div className="service-columns">
      <section className="panel">
        <h2>Contractor directory</h2>
        <Field label="Find a contractor"><input type="search" value={query} onChange={event => setQuery(event.target.value)}
          placeholder="Search by trade, name, email or phone" /></Field>
        {!contacts.length && <p className="muted">{query ? "No contacts match your search." : "Save the contractors you use for this property."}</p>}
        <ul className="record-list">
          {contacts.map(contact => <li key={contact.id}>
            <details>
              <summary className="record-row">
                <div><p className="record-title">{contact.name}</p><p className="muted small">{contact.trade}</p></div>
                {contact.rating && <span className="badge">{contact.rating} / 5</span>}
              </summary>
              <div className="stack">
                <p>{[contact.email, contact.phone].filter(Boolean).join(" · ") || "No contact details saved"}</p>
                {contact.notes && <p className="muted">{contact.notes}</p>}
                {workspace.access?.role !== "viewer" && <details>
                  <summary>Edit contact</summary>
                  <ContractorForm {...props} contact={contact} />
                </details>}
                {workspace.access?.role === "owner" && <div>
                  <button className="text-button danger" disabled={pending} onClick={() => {
                    if (window.confirm("Archive this contact? Existing quotes will remain in the service history.")) {
                      void submit({ type: "archiveContractor", propertyId: property.id, contractorId: contact.id, confirmed: true }, "Contact archived.");
                    }
                  }}>Archive contact</button>
                </div>}
              </div>
            </details>
          </li>)}
        </ul>
      </section>
      {workspace.access?.role !== "viewer" && <section className="panel">
        <h2>New contractor</h2>
        <ContractorForm {...props} />
      </section>}
    </div>
  );
}

function RequestForm({ property, workspace, pending, submit }: ViewProps) {
  const [assetId, setAssetId] = useState("");
  const tasks = workspace.tasks.filter(task => task.propertyId === property.id && task.status === "open" &&
    (task.assetId ?? "") === assetId && !workspace.requests.some(request => request.taskId === task.id &&
      request.status !== "completed" && request.status !== "cancelled"));
  return <Editor label="Create draft" pending={pending} onSave={async data => {
    const saved = await submit({
      type: "addRequest", propertyId: property.id, description: valueOf(data, "description"),
      assetId: assetId || undefined, taskId: optionalValue(data, "taskId"),
    }, "Draft created. Open the request to authorize contact.");
    if (saved) setAssetId("");
    return saved;
  }}>
    <Field label="Equipment">
      <select value={assetId} onChange={event => setAssetId(event.target.value)}>
        <option value="">Entire property</option>
        {forProperty(workspace.assets, property.id).filter(asset => !asset.retiredOn)
          .map(asset => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
      </select>
    </Field>
    {!!tasks.length && <Field label="Link an open task">
      <select key={assetId} name="taskId">
        <option value="">Separate service visit</option>
        {tasks.map(task => <option key={task.id} value={task.id}>{task.title} · {displayDate(task.dueOn)}</option>)}
      </select>
    </Field>}
    <Field label="Work needed"><textarea name="description" rows={4} maxLength={2000} required placeholder="Describe the job and what the price should include." /></Field>
    <p className="muted small">A linked task closes with the job. Drafts stay in this workspace until you choose to share them.</p>
  </Editor>;
}

function draftLink(email: string | undefined, subject: string, text: string) {
  return "mailto:" + encodeURIComponent(email ?? "").replace("%40", "@") + "?subject=" +
    encodeURIComponent(subject) + "&body=" + encodeURIComponent(text);
}

function ContactDraft({ workspace, property, request, pending, submit }: RequestProps) {
  const [contactId, setContactId] = useState("");
  const asset = workspace.assets.find(item => item.id === request.assetId);
  const contacts = forProperty(workspace.contractors, property.id).filter(contact => !contact.archivedAt);
  const contact = contacts.find(item => item.id === contactId);
  const equipment = asset && [asset.name, asset.manufacturer, asset.model].filter(Boolean).join(" · ");
  const draft = [
    contact ? "Hello " + contact.name + "," : "Hello,",
    "Could you provide a quotation for the following work?", request.description, equipment,
    "Please include your proposed date, scope, exclusions and total price in " + property.currency + ".",
  ].filter(Boolean).join("\n\n");
  return <details>
    <summary>Prepare a quote request</summary>
    <div className="stack">
      <Field label="Recipient">
        <select value={contact?.id ?? ""} onChange={event => setContactId(event.target.value)}>
          <option value="">Choose in mail app</option>
          {contacts.map(item => <option key={item.id} value={item.id}>{item.name} · {item.trade}</option>)}
        </select>
      </Field>
      {contact && <p>{[contact.email, contact.phone].filter(Boolean).join(" · ") || "Enter the recipient in your mail app."}</p>}
      <p className="draft-body">{draft}</p>
      <div className="actions">
        <a className="button" href={draftLink(contact?.email, "Home maintenance quotation", draft)}>Open email draft</a>
        {contact && <button className="text-button" disabled={pending} onClick={() => {
          if (window.confirm(`Have you already contacted ${contact.name}?`)) {
            void submit({ type: "recordContact", propertyId: property.id, requestId: request.id, contractorId: contact.id,
              confirmed: true }, "Contact recorded.");
          }
        }}>Record contact</button>}
      </div>
      <p className="small muted">Review and send the message in your own mail app. Record contact after sending or calling.</p>
    </div>
  </details>;
}

function QuoteForm({ request, workspace, property, pending, submit }: RequestProps) {
  const [contactId, setContactId] = useState("");
  const contacts = forProperty(workspace.contractors, property.id).filter(item => !item.archivedAt);
  const contact = contacts.find(item => item.id === contactId);
  return (
    <details>
      <summary>Enter a quote</summary>
      <Editor pending={pending} label="Record quote" onSave={async data => {
        const saved = await submit({
          type: "addQuote", propertyId: property.id, requestId: request.id, contractorId: contact?.id,
          provider: contact?.name ?? valueOf(data, "provider"), scope: valueOf(data, "scope"),
          amountMinor: minorUnits(data, "amount", property.currency) ?? 0, appointmentOn: valueOf(data, "appointmentOn"),
          time: optionalValue(data, "time"),
        }, "Quote recorded.");
        if (saved) setContactId("");
        return saved;
      }}>
        {!!contacts.length && <Field label="Contractor">
          <select value={contact?.id ?? ""} onChange={event => setContactId(event.target.value)}>
            <option value="">Enter provider name</option>
            {contacts.map(item => <option key={item.id} value={item.id}>{item.name} · {item.trade}</option>)}
          </select>
        </Field>}
        {!contact && <Field label="Provider"><input name="provider" required maxLength={160} /></Field>}
        <Field label="Scope of work"><textarea name="scope" rows={3} required maxLength={2000} /></Field>
        <Field label={`Total quote (${property.currency})`}><input name="amount" type="number" min={0} step={1 / currencyScale(property.currency)} required /></Field>
        <div className="field-grid">
          <Field label="Proposed date"><input name="appointmentOn" type="date" min={localDay(property.timeZone)} required /></Field>
          <Field label="Time at property"><input name="time" type="time" /></Field>
        </div>
      </Editor>
    </details>
  );
}

function visit(quote: Quote) {
  return displayDate(quote.appointmentOn) + (quote.time ? " · " + quote.time : "");
}

function Comparison({ request, workspace, property, pending, submit }: RequestProps) {
  const [sort, setSort] = useState("price");
  const owner = workspace.access?.role === "owner";
  const today = localDay(property.timeZone);
  const active = request.quotes.filter(quote => !quote.supersededAt && quote.appointmentOn >= today);
  const best = Math.min(...active.map(quote => quote.amountMinor));
  const when = (quote: Quote) => quote.appointmentOn + (quote.time ?? "24:00");
  const rows = [...request.quotes].sort((a, b) => Number(!!a.supersededAt) - Number(!!b.supersededAt) ||
    (sort === "price" ? a.amountMinor - b.amountMinor : when(a).localeCompare(when(b))));
  if (!rows.length) return null;
  return <section className="stack">
    <div className="section-heading">
      <h3>Quotes ({rows.length})</h3>
      {rows.length > 1 && <select aria-label="Compare quotes by" value={sort} onChange={event => setSort(event.target.value)}>
        <option value="price">Lowest price</option><option value="date">Earliest date</option>
      </select>}
    </div>
    <ul className="quote-list">
      {rows.map(quote => {
        const contractor = workspace.contractors.find(item => item.id === quote.contractorId);
        const expired = quote.appointmentOn < today;
        const chosen = request.approvedQuoteId === quote.id;
        return <li key={quote.id} className={chosen ? "chosen" : undefined}>
          <div className="section-heading"><h3>{quote.provider}</h3>
            <strong className="amount">{money(quote.amountMinor, property.currency)}</strong></div>
          <p className="small muted">{visit(quote)}{contractor?.rating && ` · Your rating ${contractor.rating}/5`}</p>
          <p>{quote.scope}</p>
          <div className="actions">
            {chosen && <span className="badge">Approved</span>}
            {quote.supersededAt ? <span className="badge">Superseded</span> : request.status === "authorized" &&
              (expired ? <span className="badge attention">Date passed</span> : <>
                {active.length > 1 && quote.amountMinor === best && <span className="badge">Lowest price</span>}
                {owner && <button className="button" disabled={pending} onClick={() => {
                  if (window.confirm(`Approve ${quote.provider} for ${money(quote.amountMinor, property.currency)} on ${visit(quote)}?\n\n${quote.scope}\n\nYou will still need to confirm the visit with the contractor.`)) {
                    void submit({ type: "approveQuote", propertyId: property.id, requestId: request.id, quoteId: quote.id, approved: true },
                      "Quote approved. Record the booking when the contractor confirms.");
                  }
                }}>Approve quote</button>}
              </>)}
          </div>
        </li>;
      })}
    </ul>
  </section>;
}

function Booking({ request, workspace, property, pending, submit }: RequestProps) {
  const { approval } = request;
  if (!approval) return null;
  const contact = workspace.contractors.find(item => item.id === approval.contractorId && !item.archivedAt && item.name === approval.provider);
  const text = `Hello ${approval.provider},\n\nPlease confirm this booking for ${visit(approval)} (${property.timeZone}).\n\n${approval.scope}\nApproved price: ${money(approval.amountMinor, property.currency)}\n\nPlease send confirmation and a booking reference.`;
  return <div className="stack">
    <h3>Confirm with {approval.provider}</h3>
    <p className="muted small">Send or call first. Record confirmation here only after the provider agrees to the price, scope and date.</p>
    <div><a className="button" href={draftLink(contact?.email, "Confirm maintenance appointment", text)}>Open booking email</a></div>
    <Editor label="Record confirmed booking" pending={pending} onSave={data => submit({
      type: "confirmBooking", propertyId: property.id, requestId: request.id, quoteId: approval.id,
      reference: valueOf(data, "reference"), confirmed: true,
    }, "Confirmed visit added to your maintenance calendar.")}>
      <Field label="Provider reference or confirmation note"><input name="reference" required maxLength={300} /></Field>
      <label className="check-line"><input type="checkbox" required />The provider confirmed the approved terms.</label>
    </Editor>
  </div>;
}

function Completion({ request, workspace, property, pending, submit }: RequestProps) {
  const [mode, setMode] = useState("new");
  const today = localDay(property.timeZone);
  const visitOn = request.approval?.appointmentOn;
  const expenses = forProperty(workspace.expenses, property.id)
    .filter(item => item.assetId === request.assetId && !item.serviceRequestId)
    .sort((a, b) => b.date.localeCompare(a.date));
  if (visitOn && visitOn > today) return <p className="muted small">You can close the work from {displayDate(visitOn)}.</p>;
  return <details>
    <summary>Record completed work</summary>
    <Editor label="Complete service" pending={pending} onSave={async data => {
      if (!window.confirm("Close this request and save the service history and any selected cost?")) return false;
      return submit({
        type: "completeRequest", propertyId: property.id, requestId: request.id, completedOn: valueOf(data, "completedOn"),
        notes: optionalValue(data, "notes"), amountMinor: mode === "new" ? minorUnits(data, "amount", property.currency) : undefined,
        expenseId: mode === "existing" ? valueOf(data, "expenseId") : undefined,
      }, "Service history updated.");
    }}>
      <Field label="Date of work"><input name="completedOn" type="date" min={visitOn} max={today} defaultValue={today} required /></Field>
      <Field label="Service notes"><textarea name="notes" rows={3} maxLength={1500} /></Field>
      <Field label="Cost record">
        <select value={mode} onChange={event => setMode(event.target.value)}>
          <option value="new">Record actual cost</option>
          {!!expenses.length && <option value="existing">Link a recorded expense</option>}
          <option value="skip">No cost to record</option>
        </select>
      </Field>
      {mode === "new" && <Field label={`Actual cost (${property.currency})`}>
        <input name="amount" type="number" min={0} step={1 / currencyScale(property.currency)} required />
      </Field>}
      {mode === "existing" && <Field label="Recorded expense">
        <select name="expenseId" required defaultValue="">
          <option value="">Choose an expense</option>
          {expenses.map(item => <option key={item.id} value={item.id}>{displayDate(item.date)} · {item.description} · {money(item.amountMinor, property.currency)}</option>)}
        </select>
      </Field>}
    </Editor>
  </details>;
}

function ServiceRecord(props: RequestProps) {
  const { request, workspace, property, pending, submit } = props;
  const owner = workspace.access?.role === "owner";
  const editor = owner || workspace.access?.role === "editor";
  const reference = { requestId: request.id, propertyId: property.id };
  const task = workspace.tasks.find(task => task.id === request.taskId);
  const closed = ["completed", "cancelled"].includes(request.status);
  return (
    <div className="stack service-detail">
      {task && <p className="small muted">Linked task · {task.title}</p>}
      {request.status === "draft" && owner && <div>
        <button className="button primary" disabled={pending} onClick={() => {
          if (window.confirm("Authorize using this description and equipment details to request quotes? No email will be sent automatically.")) {
            void submit({ ...reference, type: "authorizeRequest", approved: true }, "Contact authorized. Choose a contractor to prepare a draft.");
          }
        }}>Authorize requesting quotes</button>
      </div>}
      {!owner && !closed && <p className="muted small">The household owner manages contact, approval, confirmation and completion.</p>}
      {request.status === "authorized" && <>
        {owner && <ContactDraft {...props} />}
        {editor && <QuoteForm {...props} />}
      </>}
      <Comparison {...props} />
      {request.status === "approved" && owner && <Booking {...props} />}
      {request.booking && <p className="notice">Booking reference · {request.booking.reference}</p>}
      {request.status === "booked" && owner && <Completion {...props} />}
      {request.completion && <section className="stack">
        <h3>Completed {displayDate(request.completion.completedOn)}</h3>
        {request.completion.notes && <p>{request.completion.notes}</p>}
        {request.completion.amountMinor !== undefined && <p>Actual cost · {money(request.completion.amountMinor, property.currency)}</p>}
      </section>}
      <ServiceRecordDownload {...props} />
      {["approved", "booked"].includes(request.status) && owner && (
        <details>
          <summary>Change approved terms</summary>
          <Editor label="Return to quotes" pending={pending} onSave={async data => {
            if (!window.confirm("Withdraw approval and supersede this quote? Confirm any booking changes directly with the contractor.")) return false;
            return submit({ ...reference, type: "reopenRequest", reason: valueOf(data, "reason"), confirmed: true },
              "Approval withdrawn. Enter and approve a new quote before booking.");
          }}>
            <Field label="What changed?"><textarea name="reason" required maxLength={500} rows={2} /></Field>
            <p className="small muted">This removes the calendar entry and requires fresh approval. Coordinate changes with the provider separately.</p>
          </Editor>
        </details>
      )}
      {!!request.events?.length && <details>
        <summary>Activity ({request.events.length})</summary>
        <ol className="service-events">
          {[...request.events].reverse().map(event => (
            <li key={event.id}><p>{event.detail}</p><p className="small muted">{event.by} · {displayTimestamp(event.at, property.timeZone)}</p></li>
          ))}
        </ol>
      </details>}
      {!closed && owner && <div>
        <button type="button" className="text-button danger" disabled={pending} onClick={() => {
          if (window.confirm("Cancel the request here? You must contact the provider separately to cancel an appointment.")) {
            void submit({ ...reference, type: "cancelRequest" }, "Request cancelled locally.");
          }
        }}>Cancel request</button>
      </div>}
    </div>
  );
}

export function ServiceView(props: ViewProps) {
  const { property, workspace } = props;
  const [directory, setDirectory] = useState(false);
  const [filter, setFilter] = useState("all");
  const requests = forProperty(workspace.requests, property.id)
    .filter(request => filter === "all" || (filter === "open") !== ["completed", "cancelled"].includes(request.status))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return (
    <div className="stack">
      <div className="section-tabs">
        <button type="button" aria-pressed={!directory} className={`button${!directory ? " primary" : ""}`} onClick={() => setDirectory(false)}>Requests</button>
        <button type="button" aria-pressed={directory} className={`button${directory ? " primary" : ""}`} onClick={() => setDirectory(true)}>Contractors</button>
      </div>
      {directory ? <Directory {...props} /> : <div className="service-columns">
        <section className="panel">
          <div className="section-heading">
            <h2>Service requests</h2>
            <select aria-label="Filter requests" value={filter} onChange={event => setFilter(event.target.value)}>
              <option value="all">All requests</option><option value="open">Active</option><option value="closed">Closed</option>
            </select>
          </div>
          {!requests.length && <p className="muted">{filter === "all" ?
            "No service requests for this property yet." : "No matching requests."}</p>}
          <ul className="record-list">
            {requests.map(request => <li key={request.id}>
              <details>
                <summary className="record-row">
                  <div>
                    <p className="record-title">{request.description}</p>
                    <p className="muted small">
                      {workspace.assets.find(asset => asset.id === request.assetId)?.name ?? "Entire property"}
                      {request.approval ? " · " + visit(request.approval) : " · " + displayDate(request.createdAt)}
                    </p>
                  </div>
                  <span className="badge">{states[request.status]}</span>
                </summary>
                <ServiceRecord {...props} request={request} />
              </details>
            </li>)}
          </ul>
        </section>
        {workspace.access?.role !== "viewer" && <section className="panel">
          <h2>Prepare a request</h2>
          {planIncludes(workspace.access?.plan, "pro") ? <RequestForm {...props} />
            : <p className="muted">New requests require Pro. You can continue working with existing requests.</p>}
        </section>}
      </div>}
    </div>
  );
}
