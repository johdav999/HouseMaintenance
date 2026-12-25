"use client";

import { planIncludes } from "../domain/administration";
import { useEffect, useState } from "react";
import { attachmentLink, documentKinds, type LibraryDocument } from "../domain/intelligence";
import { DocumentReviewPanel } from "./intelligence-document-review";
import { Editor, Field, messageOf, readResult, type ViewProps } from "./workspace-controls";
import "./intelligence.css";

export { AssistantView } from "./intelligence-assistant";

export function DocumentsView({ property, workspace, pending, refresh }: ViewProps) {
  const assets = workspace.assets.filter((asset) => asset.propertyId === property.id);
  const [documents, setDocuments] = useState<LibraryDocument[]>();
  const [pdfSearchLimited, setPdfSearchLimited] = useState(false);
  const [selected, setSelected] = useState<LibraryDocument>();
  const [query, setQuery] = useState("");
  const [filterAsset, setFilterAsset] = useState("");
  const [filterType, setFilterType] = useState("");
  const [revision, setRevision] = useState(0);
  const [limit, setLimit] = useState(24);
  const [showUpload, setShowUpload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const canWrite = workspace.access?.role !== "viewer";
  const canProcess = planIncludes(workspace.access?.plan, "plus");
  const canDelete = !workspace.access || workspace.access.role === "owner";
  const search = new URLSearchParams({ propertyId: property.id, q: query, assetId: filterAsset, type: filterType });
  const path = `/api/intelligence/documents?${search}`;

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void fetch(path, { signal: controller.signal, cache: "no-store" })
        .then(readResult<{ documents: LibraryDocument[]; pdfSearchLimited: boolean }>)
        .then((result) => {
          if (!controller.signal.aborted) {
            setDocuments(result.documents);
            setPdfSearchLimited(result.pdfSearchLimited);
            setLimit(24);
          }
        })
        .catch((cause) => { if (!controller.signal.aborted) setError(messageOf(cause)); });
    }, 180);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [path, revision]);

  async function upload(data: FormData) {
    setBusy(true);
    setError("");
    setStatus("");
    data.set("propertyId", property.id);
    try {
      const { attachment } = await readResult<{ attachment: Omit<LibraryDocument, "assetName"> & { duplicate?: boolean } }>(
        await fetch("/api/attachments", { method: "POST", body: data }),
      );
      setSelected({
        ...attachment,
        assetName: assets.find((asset) => asset.id === attachment.assetId)?.name ?? "Equipment",
      });
      setStatus(attachment.duplicate ? "This file is already attached to this equipment. The existing document is open." : "Document added.");
      setShowUpload(false);
      setFilterAsset("");
      setFilterType("");
      setQuery("");
      setRevision((value) => value + 1);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!selected || !window.confirm(`Remove “${selected.name}” from the document library?`)) return false;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch(attachmentLink(selected), {
        method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirmed: true }),
      });
      if (!response.ok) await readResult<never>(response);
      setSelected(undefined);
      setDocuments((current) => current?.filter((item) => item.id !== selected.id));
      setStatus("Document removed.");
      setRevision((value) => value + 1);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function changeFilters(change: () => void) {
    change();
    setError("");
    setDocuments(undefined);
    setPdfSearchLimited(false);
  }

  return (
    <div className="stack">
      <section className="panel intelligence-library-heading">
        <div className="section-heading">
          <h2>Document library</h2>
          {canWrite && assets.length > 0 && <button type="button" className="button primary"
            disabled={pending || busy} aria-expanded={showUpload} onClick={() => setShowUpload(!showUpload)}>
            {showUpload ? "Close upload" : "Add document"}
          </button>}
        </div>
        <div className="intelligence-filters">
          <Field label="Search documents">
            <input type="search" value={query} maxLength={160} placeholder="Title, equipment, or text"
              onChange={(event) => changeFilters(() => setQuery(event.target.value))} />
          </Field>
          <Field label="Equipment">
            <select value={filterAsset} onChange={(event) => changeFilters(() => setFilterAsset(event.target.value))}>
              <option value="">All equipment</option>
              {assets.map((asset) => <option value={asset.id} key={asset.id}>{asset.name}</option>)}
            </select>
          </Field>
          <Field label="Document type">
            <select value={filterType} onChange={(event) => changeFilters(() => setFilterType(event.target.value))}>
              <option value="">All types</option>
              {Object.entries(documentKinds).map(([kind, label]) => <option value={kind} key={kind}>{label}</option>)}
            </select>
          </Field>
        </div>
        {canWrite && !canProcess && <p className="small muted">You can upload, search and read documents. Applying document details to records requires Plus.</p>}
        {showUpload && canWrite && <Editor label="Attach file" pending={pending || busy} onSave={upload}>
          <div className="field-grid">
            <Field label="Attach to">
              <select name="assetId" defaultValue={selected?.assetId ?? filterAsset} required>
                <option value="">Choose equipment</option>
                {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
              </select>
            </Field>
            <Field label="Document type">
              <select name="type" defaultValue={filterType || "manual"}>
                {Object.entries(documentKinds).map(([kind, label]) => <option value={kind} key={kind}>{label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="File"><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,.txt" required /></Field>
          <p className="muted small">PDF, photo, or UTF-8 text file up to 8 MB.</p>
        </Editor>}
      </section>
      {error && <p className="notice error" role="alert">{error}</p>}
      {status && <p className="notice" role="status">{status}</p>}
      <div className={selected ? "intelligence-layout documents-layout" : "stack"}>
        <section className="panel intelligence-library-list" aria-label="Document search results">
          <h2>{documents ? `${documents.length} ${documents.length === 1 ? "document" : "documents"}` : "Documents"}</h2>
          {!documents && !error && <p className="muted small" role="status">Loading documents…</p>}
          {pdfSearchLimited && <p className="muted small" role="status">Some PDF text was outside this search’s reading limit. Search by document title or narrow the equipment filter.</p>}
          {documents?.length === 0 && <p className="muted">
            {query || filterAsset || filterType ? "No documents match these filters." : assets.length
              ? "Attach manuals, warranties, or invoices to equipment to start the library."
              : "Add equipment to the property before attaching documents."}
          </p>}
          {documents && documents.length > 0 && <ul className="intelligence-document-list">
            {documents.slice(0, limit).map((document) => <li key={document.id}>
              <button type="button" className="intelligence-document-card" disabled={busy}
                aria-pressed={selected?.id === document.id} onClick={() => setSelected(document)}>
                <span className="intelligence-file-icon" aria-hidden="true">{document.name.split(".").at(-1)?.toUpperCase()}</span>
                <span>
                  <strong>{document.name}</strong>
                  <span className="muted small">{document.assetName} · {documentKinds[document.type]}</span>
                  {document.excerpt && <span className="muted small">
                    {document.excerptPage && `Page ${document.excerptPage} · `}{document.excerpt}
                  </span>}
                </span>
              </button>
            </li>)}
          </ul>}
          {documents && documents.length > limit && <div><button className="button" type="button"
            onClick={() => setLimit((value) => value + 24)}>Show more documents</button></div>}
        </section>
        {selected && <DocumentReviewPanel key={selected.id} document={selected} property={property}
          asset={assets.find((asset) => asset.id === selected.assetId)} canWrite={canWrite && canProcess && !busy && !pending}
          canDelete={canDelete && !busy && !pending} onRemove={remove} refresh={refresh} />}
      </div>
    </div>
  );
}
