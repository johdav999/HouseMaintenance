"use client";

import { useEffect, useState } from "react";
import { displayDate, Editor, Field, messageOf, readResult } from "./workspace-controls";

interface Attachment {
  id: string;
  type: "manual" | "warranty" | "invoice" | "other";
  name: string;
  size: number;
  createdAt: string;
  duplicate?: boolean;
}

const kinds: Record<Attachment["type"], string> = {
  manual: "Manual",
  warranty: "Warranty",
  invoice: "Invoice",
  other: "Other document",
};

export function Documents({ propertyId, assetId, canWrite = true, canDelete = canWrite }: {
  propertyId: string; assetId: string; canWrite?: boolean; canDelete?: boolean;
}) {
  const [attachments, setAttachments] = useState<Attachment[]>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const query = new URLSearchParams({ propertyId, assetId }).toString();

  useEffect(() => {
    const controller = new AbortController();
    void fetch(`/api/attachments?${query}`, { signal: controller.signal, cache: "no-store" })
      .then(readResult<{ attachments: Attachment[] }>)
      .then((result) => {
        if (!controller.signal.aborted) setAttachments(result.attachments);
      })
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(cause));
      });
    return () => controller.abort();
  }, [query]);

  function attachmentUrl(id: string) {
    return `/api/attachments/${encodeURIComponent(id)}?${query}`;
  }

  async function upload(data: FormData) {
    setPending(true);
    setError("");
    setNotice("");
    data.set("propertyId", propertyId);
    data.set("assetId", assetId);
    try {
      const { attachment } = await readResult<{ attachment: Attachment }>(await fetch("/api/attachments", {
        method: "POST",
        body: data,
      }));
      setAttachments((current) => [attachment, ...(current ?? []).filter((item) => item.id !== attachment.id)]);
      if (attachment.duplicate) setNotice("This file is already attached to this equipment.");
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function remove(document: Attachment) {
    if (!window.confirm(`Remove “${document.name}” from this equipment record?`)) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(attachmentUrl(document.id), {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }),
      });
      if (!response.ok) await readResult<never>(response);
      setAttachments((current) => current?.filter((item) => item.id !== document.id));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {!attachments && !error && <p role="status">Loading documents…</p>}
      {attachments?.length === 0 && <p className="muted">No documents attached to this equipment.</p>}
      <ul className="record-list">
        {attachments?.map((item) => <li className="record-row" key={item.id}>
          <div>
            <a className="text-button" href={attachmentUrl(item.id)}>{item.name}</a>
            <p className="muted small">{kinds[item.type]} · {displayDate(item.createdAt)} · {Math.ceil(item.size / 1024)} KB</p>
          </div>
          {canDelete && <button className="text-button" type="button" disabled={pending} aria-label={`Remove ${item.name}`}
            onClick={() => void remove(item)}>Remove</button>}
        </li>)}
      </ul>
      {canWrite && <details>
        <summary>Attach a document</summary>
        <Editor label="Save document" pending={pending || !attachments} onSave={upload}>
          <Field label="Document type">
            <select name="type">
              {Object.entries(kinds).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
            </select>
          </Field>
          <Field label="File"><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt" required /></Field>
          <p className="muted small">PDF, photo, or text file up to 8 MB.</p>
        </Editor>
      </details>}
    </div>
  );
}
