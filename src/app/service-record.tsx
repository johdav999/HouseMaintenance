"use client";

import { useState } from "react";
import type { ServiceRequest, Workspace } from "../domain/workspace";
import { displayDate, money, type ViewProps } from "./workspace-controls";

function saveFile(filename: string, contents: Blob) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(contents);
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}

function invoiceReview(workspace: Workspace, propertyId: string, expenseId?: string) {
  return workspace.documentApplications.find(review => review.kind === "expense" && review.propertyId === propertyId &&
    review.recordId === expenseId);
}

export function InvoiceDownload({ workspace, propertyId, expenseId }: {
  workspace: Workspace; propertyId: string; expenseId?: string;
}) {
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const review = invoiceReview(workspace, propertyId, expenseId);
  if (!review) return null;
  const { attachmentId, assetId, attachmentName } = review;

  async function download() {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ propertyId, assetId });
      const response = await fetch("/api/attachments/" + encodeURIComponent(attachmentId) + "?" + query, { cache: "no-store" });
      if (!response.ok) {
        setError(response.status === 404 ? "The original invoice is no longer in Documents." : "Unable to retrieve this invoice.");
        return;
      }
      saveFile(attachmentName, await response.blob());
    } catch {
      setError("Unable to retrieve this invoice. Check your connection.");
    } finally {
      setLoading(false);
    }
  }

  return <div>
    <button className="text-button" type="button" disabled={loading} onClick={() => void download()}>
      {loading ? "Preparing invoice…" : "Download invoice"}
    </button>
    {error && <p className="muted small" role="alert">{error}</p>}
  </div>;
}

export function ServiceRecordDownload({ request, workspace, property }: ViewProps & { request: ServiceRequest }) {
  const approval = request.approval;
  if (!approval || (request.status !== "booked" && request.status !== "completed")) return null;
  const completion = request.completion;
  const actual = completion?.amountMinor;
  const delta = actual === undefined ? undefined : actual - approval.amountMinor;
  const variance = delta === undefined ? undefined : delta === 0 ? "Matches the approved price"
    : money(Math.abs(delta), property.currency) + (delta < 0 ? " below" : " above") + " the approved price";
  const invoice = invoiceReview(workspace, property.id, completion?.expenseId);
  const asset = workspace.assets.find(row => row.propertyId === property.id && row.id === request.assetId);
  const task = workspace.tasks.find(row => row.propertyId === property.id && row.id === request.taskId);

  function download() {
    if (!approval) return;
    const lines = [
      "HOUSE MAINTENANCE · SERVICE RECORD",
      "Status · " + (completion ? "Completed" : "Booked"),
      "Property · " + property.name,
      "Work · " + request.description,
      asset && "Equipment · " + asset.name,
      task && "Linked task · " + task.title,
      "Provider · " + approval.provider,
      "Approved scope · " + approval.scope,
      "Approved price · " + money(approval.amountMinor, property.currency),
      "Visit · " + approval.appointmentOn + " " + (approval.time ?? "Time unspecified") + " (" + property.timeZone + ")",
      request.booking && "Confirmation · " + request.booking.reference,
      completion && "Completed · " + completion.completedOn,
      completion?.notes && "Notes · " + completion.notes,
      completion && "Actual cost · " + (actual === undefined ? "Unrecorded" : money(actual, property.currency)),
      variance && "Difference · " + variance,
      invoice && "Reviewed invoice · " + (invoice.invoiceNumber || invoice.attachmentName),
      "Record ID · " + request.id,
    ].filter((line): line is string => !!line).map(line => line.replace(/[\r\n]+/g, " "));
    saveFile("service-" + request.id + ".txt", new Blob([lines.join("\r\n") + "\r\n"], { type: "text/plain;charset=utf-8" }));
  }

  return <div>
    {variance && <p className="muted small">{variance}</p>}
    <div className="actions">
      <button type="button" className="text-button" onClick={download}>Download service record</button>
      {completion && <InvoiceDownload propertyId={property.id} expenseId={completion.expenseId} workspace={workspace} />}
    </div>
    {invoice && <p className="muted small">Invoice reviewed {displayDate(invoice.appliedAt)}</p>}
  </div>;
}
