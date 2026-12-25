"use client";

import { useEffect, useState } from "react";
import {
  attachmentLink, documentKinds, reviewFields, type DocumentApplication, type DocumentProposal,
  type DocumentProposalKind, type DocumentReview, type LibraryDocument,
} from "../domain/intelligence";
import type { Asset, Property } from "../domain/workspace";
import { currencyScale, displayDate, Editor, Field, messageOf, readResult, valueOf } from "./workspace-controls";

const reviewLabels: Record<DocumentProposalKind, string> = {
  equipment: "Equipment details",
  expense: "Invoice expense",
  maintenance: "Maintenance task",
};

function documentRequest(document: LibraryDocument, data: Record<string, unknown>) {
  return fetch("/api/intelligence/documents", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ propertyId: document.propertyId, assetId: document.assetId, id: document.id, ...data }),
  });
}

function BinaryPreview({ document }: { document: LibraryDocument }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const source = attachmentLink(document);
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    void fetch(source, { signal: controller.signal, cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error("Preview unavailable.");
      const body = await response.blob();
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(body);
      setUrl(objectUrl);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [source]);
  if (failed) return <p className="muted small">The preview could not be loaded. Download the original to view it.</p>;
  if (!url) return <p className="muted small" role="status">Loading preview…</p>;
  if (document.mimeType === "application/pdf") {
    return <object className="intelligence-document-preview" data={url} type={document.mimeType} aria-label={document.name}>
      <a href={source}>Download PDF</a>
    </object>;
  }
  // eslint-disable-next-line @next/next/no-img-element -- An authenticated, local object URL cannot use the image optimizer.
  return <img className="intelligence-document-image" src={url} alt={document.name} />;
}

function ReviewForm({ kind, proposal, property, asset, busy, onApply }: {
  kind: DocumentProposalKind;
  proposal?: DocumentProposal;
  property: Property;
  asset?: Asset;
  busy: boolean;
  onApply: (fields: Record<string, string>) => Promise<boolean>;
}) {
  const fields: Record<string, string> = reviewFields[kind];
  const required = kind === "expense" ? ["description", "amount", "date"] : kind === "maintenance" ? ["title", "reason", "dueOn"] : [];
  return (
    <Editor label={`Apply ${reviewLabels[kind].toLowerCase()}`} pending={busy} reset={false} onSave={(data) => onApply(
      Object.fromEntries(Object.keys(fields).map((field) => [field, valueOf(data, field)])),
    )}>
      {kind === "expense" && <p className="muted small">Review the total in {property.currency} before recording the expense.</p>}
      {kind === "equipment" && <p className="muted small">Leave a field blank to keep its recorded value.</p>}
      <div className="field-grid">
        {Object.entries(fields).map(([field, label]) => {
          const extracted = proposal?.fields[field];
          const current = kind === "equipment" && asset ? asset[field as keyof Asset] : undefined;
          const date = ["date", "installedOn", "warrantyExpiresOn", "dueOn"].includes(field);
          const monthly = ["serviceIntervalMonths", "intervalMonths"].includes(field);
          const amount = field === "amount";
          return (
            <div className="intelligence-review-field" key={field}>
              <Field label={amount ? `${label} (${property.currency})` : label}>
                {field === "reason" ? <textarea name={field} rows={2} defaultValue={extracted?.value} required maxLength={2000} />
                  : <input name={field} defaultValue={extracted?.value} required={required.includes(field)}
                    type={date ? "date" : monthly || amount ? "number" : "text"}
                    min={monthly ? 1 : amount ? 0 : undefined} max={monthly ? 120 : undefined}
                    step={monthly ? 1 : amount ? 1 / currencyScale(property.currency) : undefined}
                    maxLength={field === "description" ? 500 : 160} />}
              </Field>
              {current !== undefined && <p className="muted small">Recorded value · {String(current)}</p>}
              {extracted?.excerpt && <blockquote className="intelligence-field-evidence small">
                {extracted.page && <strong>Page {extracted.page} · </strong>}{extracted.excerpt}
              </blockquote>}
            </div>
          );
        })}
      </div>
      <label className="intelligence-checkbox">
        <input type="checkbox" required />
        I checked these fields against the document.
      </label>
    </Editor>
  );
}

export function DocumentReviewPanel({ document, property, asset, canWrite, canDelete, onRemove, refresh }: {
  document: LibraryDocument;
  property: Property;
  asset?: Asset;
  canWrite: boolean;
  canDelete: boolean;
  onRemove: () => Promise<boolean>;
  refresh: () => Promise<void>;
}) {
  const [review, setReview] = useState<DocumentReview>();
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [consent, setConsent] = useState(false);
  const [draftKind, setDraftKind] = useState<DocumentProposalKind>();
  const search = new URLSearchParams({ propertyId: document.propertyId, assetId: document.assetId, id: document.id });
  const path = `/api/intelligence/documents?${search}`;

  useEffect(() => {
    const controller = new AbortController();
    void fetch(path, { signal: controller.signal, cache: "no-store" }).then(readResult<DocumentReview>)
      .then((result) => { if (!controller.signal.aborted) setReview(result); })
      .catch((cause) => { if (!controller.signal.aborted) setError(messageOf(cause)); });
    return () => controller.abort();
  }, [path]);

  async function onlineExtract() {
    if (!consent || working) return;
    setWorking(true);
    setError("");
    setStatus("");
    try {
      const result = await readResult<DocumentReview>(await documentRequest(document, { action: "extract", allowOnline: true }));
      setReview(result);
      setStatus(result.method === "openai" ? "Online extraction is ready for review." : "");
      setDraftKind(undefined);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setConsent(false);
      setWorking(false);
    }
  }

  async function apply(kind: DocumentProposalKind, fields: Record<string, string>) {
    setWorking(true);
    setError("");
    setStatus("");
    try {
      const { application } = await readResult<{ application: DocumentApplication }>(await documentRequest(document,
        { action: "apply", confirmed: true, kind, fields }));
      setReview((current) => current && { ...current, applied: [...current.applied, application] });
      setDraftKind(undefined);
      setStatus(`${reviewLabels[kind]} applied.`);
      await refresh().catch(() => undefined);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="panel intelligence-document-detail" aria-label="Document preview and review">
      <div className="section-heading">
        <div>
          <h2>{document.name}</h2>
          <p className="muted small">{document.assetName} · {documentKinds[document.type]} · {displayDate(document.createdAt)}</p>
        </div>
        <div className="actions">
          <a className="button" href={attachmentLink(document)}>Download</a>
          {canDelete && <button className="text-button" type="button" disabled={working} onClick={() => void onRemove()}>Remove</button>}
        </div>
      </div>
      {error && <p className="notice error" role="alert">{error}</p>}
      {status && <p className="notice" role="status">{status}</p>}
      {document.mimeType === "text/plain" ? review?.preview
        ? <>
          <pre className="intelligence-text-preview">{review.preview}</pre>
          {review.truncated && <p className="muted small">Download the original to read the full text.</p>}
        </>
        : !error && <p className="muted small" role="status">Loading text…</p>
        : <BinaryPreview key={document.id} document={document} />}
      {review && <div className="stack intelligence-review">
        <h3>Document review</h3>
        {review.localNote && <p className="muted small">{review.localNote}</p>}
        {!!review.previewPages?.length && <details>
          <summary>Extracted PDF text</summary>
          <div className="stack">
            {review.previewPages.map((part) => <div key={part.page}>
              <p className="small">Page {part.page}</p>
              <pre className="intelligence-text-preview">{part.text}</pre>
            </div>)}
            {review.truncated && <p className="muted small">Open the original PDF to read the full text.</p>}
          </div>
        </details>}
        {review.warning && <p className="notice warning" role="status">{review.warning}</p>}
        {review.applied.length > 0 && <ul className="compact-list">
          {review.applied.map((item) => <li key={item.id}>{reviewLabels[item.kind]} applied on {displayDate(item.appliedAt)}</li>)}
        </ul>}
        {canWrite && <>
          {review.onlineAvailable && <div className="stack intelligence-consent">
            <label>
              <input type="checkbox" checked={consent} disabled={working} onChange={(event) => setConsent(event.target.checked)} />
              Send this document to OpenAI for extraction
            </label>
            <div><button className="button" type="button" disabled={!consent || working}
              onClick={() => void onlineExtract()}>{working && consent ? "Extracting…" : "Extract with OpenAI"}</button></div>
          </div>}
          {review.proposals.length === 0 && <p className="muted small">No fields were extracted. Review the document and enter any details you want to apply.</p>}
          <div className="section-tabs">
            {(Object.keys(reviewLabels) as DocumentProposalKind[]).filter((kind) =>
              !review.applied.some((item) => item.kind === kind) && (!asset?.retiredOn || kind === "expense"))
              .map((kind) => <button key={kind} className="button" type="button" disabled={working}
                aria-pressed={draftKind === kind} onClick={() => setDraftKind(draftKind === kind ? undefined : kind)}>
                {reviewLabels[kind]}{review.proposals.some((proposal) => proposal.kind === kind) ? " · review" : ""}
              </button>)}
          </div>
          {draftKind && <ReviewForm key={`${draftKind}-${review.method}`} kind={draftKind}
            proposal={review.proposals.find((item) => item.kind === draftKind)} property={property} asset={asset}
            busy={working} onApply={(fields) => apply(draftKind, fields)} />}
        </>}
      </div>}
    </section>
  );
}
