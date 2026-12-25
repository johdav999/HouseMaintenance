"use client";

import { useEffect, useState } from "react";
import type { Property, Workspace, WorkspaceCommand } from "../domain/workspace";
import { CostsView, DiagnoseView, MaintenanceView, Overview, PreventionView, ServiceView } from "./operations-views";
import { EquipmentEditor, PropertyEditor, PropertyView } from "./property-view";
import { Editor, Field, messageOf, readResult, RequestError, valueOf } from "./workspace-controls";

const navigation = ["Overview", "Property", "Maintenance", "Diagnose", "Costs", "Service", "Prevention"] as const;
type Section = typeof navigation[number];

export function HouseWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [selectedId, setSelectedId] = useState("");
  const [section, setSection] = useState<Section>("Overview");
  const [editor, setEditor] = useState<"property" | "equipment">();
  const [requiresToken, setRequiresToken] = useState(false);
  const [protectedAccess, setProtectedAccess] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/workspace", { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const snapshot = await readResult<Workspace>(response);
        if (controller.signal.aborted) return;
        setProtectedAccess(response.headers.get("X-Workspace-Access") === "protected");
        setWorkspace(snapshot);
        setRequiresToken(false);
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setRequiresToken(cause instanceof RequestError && cause.status === 401);
        setError(messageOf(cause));
      });
    return () => controller.abort();
  }, [reload]);

  async function submit(command: WorkspaceCommand, message: string) {
    setPending(true);
    setError("");
    setNotice("");
    try {
      const updated = await readResult<Workspace>(await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      }));
      if (command.type === "addProperty") {
        const knownIds = new Set(workspace?.properties.map((property) => property.id));
        setSelectedId(updated.properties.find((property) => !knownIds.has(property.id))?.id ?? "");
      }
      setWorkspace(updated);
      setNotice(message);
      return true;
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) {
        setWorkspace(undefined);
        setRequiresToken(true);
      }
      setError(messageOf(cause));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function unlock(data: FormData) {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/workspace/session", {
        method: "POST",
        headers: { Authorization: `Bearer ${valueOf(data, "token")}` },
      });
      if (!response.ok) await readResult<never>(response);
      setReload((count) => count + 1);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setPending(false);
    }
  }

  async function signOut() {
    setPending(true);
    try {
      const response = await fetch("/api/workspace/session", { method: "DELETE" });
      if (!response.ok) await readResult<never>(response);
      setWorkspace(undefined);
      setProtectedAccess(false);
      setRequiresToken(true);
      setError("");
      setNotice("");
      setEditor(undefined);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setPending(false);
    }
  }

  function navigate(next: Section) {
    setSection(next);
    setEditor(undefined);
    setNotice("");
    setError("");
  }

  async function addProperty(details: Omit<Property, "id">) {
    if (!await submit({ type: "addProperty", ...details }, "Property added.")) return false;
    setEditor(undefined);
    setSection("Overview");
    return true;
  }

  if (!workspace) {
    return (
      <main className="standalone">
        <section className="panel">
          <h1>House Maintenance</h1>
          {error && <p className="notice error" role="alert">{error}</p>}
          {requiresToken ? (
            <Editor label="Unlock workspace" pending={pending} onSave={unlock}>
              <Field label="Workspace access token">
                <input type="password" name="token" autoComplete="current-password" required />
              </Field>
            </Editor>
          ) : error ? (
            <div><button className="button" onClick={() => {
              setError("");
              setReload((count) => count + 1);
            }}>Try again</button></div>
          ) : (
            <p role="status">Loading your workspace…</p>
          )}
        </section>
      </main>
    );
  }

  const property = workspace.properties.find((item) => item.id === selectedId) ?? workspace.properties[0];
  const activeSection = property ? section : "Property";
  const view = property ? { property, workspace, pending, submit } : undefined;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <p className="brand">House Maintenance</p>
        <nav className="nav-list" aria-label="Workspace">
          {navigation.map((item) => (
            <button type="button" className="nav-button" key={item}
              aria-current={activeSection === item ? "page" : undefined}
              disabled={!property && item !== "Property"}
              onClick={() => navigate(item)}
            >{item}</button>
          ))}
        </nav>
        {protectedAccess && <button className="nav-button" disabled={pending} onClick={() => void signOut()}>Sign out</button>}
      </aside>
      <main className="workspace">
        <header className="page-header">
          <div className="header-title">
            <h1>{activeSection === "Overview" ? property?.name : activeSection}</h1>
            {property && <p className="muted">
              {activeSection === "Overview" ? property.location : property.name}
              {property.id === "demo-home" && " · Sample property"}
            </p>}
          </div>
          <div className="header-actions">
            {workspace.properties.length > 1 && property && (
              <select aria-label="Current property" className="property-switch" value={property.id} onChange={(event) => {
                setSelectedId(event.target.value);
                setEditor(undefined);
                setError("");
                setNotice("");
              }}>
                {workspace.properties.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            )}
            {activeSection === "Property" && property && (
              <button className="button" onClick={() => setEditor(editor === "property" ? undefined : "property")}>Add property</button>
            )}
            {(activeSection === "Overview" || activeSection === "Property") && property && (
              <button className="button primary" onClick={() => setEditor(editor === "equipment" ? undefined : "equipment")}>Add equipment</button>
            )}
          </div>
        </header>
        {error && <p role="alert" className="notice error">{error}</p>}
        {notice && <p role="status" className="notice">{notice}</p>}
        <div className="stack">
          {(!property || editor === "property") && <PropertyEditor pending={pending} onSave={addProperty} />}
          {editor === "equipment" && view && (
            <EquipmentEditor key={`equipment-${view.property.id}`} {...view} onSaved={() => {
              setEditor(undefined);
              setSection("Property");
            }} />
          )}
          {view && <div key={`section-${view.property.id}`}>
            {activeSection === "Overview" && <Overview {...view} navigate={navigate} />}
            {activeSection === "Property" && <PropertyView {...view} />}
            {activeSection === "Maintenance" && <MaintenanceView {...view} />}
            {activeSection === "Diagnose" && <DiagnoseView {...view} />}
            {activeSection === "Costs" && <CostsView {...view} />}
            {activeSection === "Service" && <ServiceView {...view} />}
            {activeSection === "Prevention" && <PreventionView {...view} />}
          </div>}
        </div>
      </main>
    </div>
  );
}
