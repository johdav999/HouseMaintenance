"use client";

import { planIncludes } from "../domain/administration";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Property, Workspace, WorkspaceCommand } from "../domain/workspace";
import { HouseholdView } from "./household-view";
import { AssistantView, DocumentsView } from "./intelligence";
import { CostsView, DiagnoseView, MaintenanceView, Overview, PreventionView } from "./operations-views";
import { EquipmentEditor, PropertyEditor, PropertyView } from "./property-view";
import { ServiceView } from "./service-view";
import { MaintenanceHub, ReminderWatcher } from "./upkeep";
import { RoomsView } from "./rooms";
import { Editor, Field, messageOf, notifySessionChange, readResult, RequestError, sessionChangeKey, valueOf } from "./workspace-controls";

const icons = {
  Overview: "M3 10 12 3l9 7v10H3z M9 20v-7h6v7",
  Property: "M4 5h16v16H4z M8 5V3h8v2 M8 10h8 M8 14h8 M8 18h4",
  Rooms: "M3 3h18v18H3z M11 3v9h10 M11 16v5 M3 9h4",
  Maintenance: "M4 5h16v16H4z M4 10h16 M8 3v4 M16 3v4 M8 15l3 3 5-5",
  Documents: "M5 3h9l5 5v13H5z M14 3v6h5 M9 13h6 M9 17h4",
  Assistant: "M3 4h18v13H9l-5 4v-4H3z M8 10h.2 M12 10h.2 M16 10h.2",
  Diagnose: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6 M7 10h2l1-2 1 4 1-2h1",
  Costs: "M4 20h17 M6 16v-5h3v5z M12 16V4h3v12z M18 16V8h3v8z",
  Service: "M3 7h18v13H3z M8 7V4h8v3 M3 12h18 M10 12v2h4v-2",
  Prevention: "M12 3l8 3v6q0 6-8 9-8-3-8-9V6z M8 12l3 3 5-6",
  Household: "M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M6 20v-2a6 6 0 0 1 12 0v2z M18 6q5 3 0 6 M6 6q-5 3 0 6 M4 14q-2 1-2 5 M20 14q2 1 2 5",
};
type Section = keyof typeof icons;
const navigation = Object.keys(icons) as Section[];
type Login = "account" | "token";

function Icon({ item }: {item: Section}) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"
    strokeLinejoin="round" width={20} height={20} aria-hidden="true"><path d={icons[item]} /></svg>;
}

// A late fetch must never restore a signed-out user's workspace or overwrite a newer save.
function useRequestSequence() {
  const generation = useRef(0);
  return useCallback(() => {
    const requestId = ++generation.current;
    return () => requestId === generation.current;
  }, []);
}

export function HouseWorkspace() {
  const [workspace, setWorkspace] = useState<Workspace>();
  const [selectedId, setSelectedId] = useState("");
  const [roomAssetId, setRoomAssetId] = useState<string>();
  const [section, setSection] = useState<Section>("Overview");
  const [editor, setEditor] = useState<"property" | "equipment">();
  const [signIn, setSignIn] = useState<Login>();
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [menu, setMenu] = useState(false);
  const begin = useRequestSequence();

  const locked = useCallback((method: Login) => {
    begin();
    setWorkspace(undefined);
    setSignIn(method);
    setSelectedId("");
    setRoomAssetId(undefined);
    setSection("Overview");
    setEditor(undefined);
    setMenu(false);
    setNotice("");
    setError("");
  }, [begin]);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    const current = begin();
    const response = await fetch("/api/workspace", { signal, cache: "no-store" });
    if (signal?.aborted || !current()) return;
    if (response.status === 401) {
      locked(response.headers.get("X-Sign-In") === "account" ? "account" : "token");
      return;
    }
    const snapshot = await readResult<Workspace>(response);
    if (!signal?.aborted && current()) {
      setWorkspace(snapshot);
      setError("");
      setSignIn(undefined);
    }
  }, [begin, locked]);

  useEffect(() => {
    const controller = new AbortController();
    const update = () => {
      void refresh(controller.signal).catch((cause: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(cause));
      });
    };
    const sessionChanged = (event: StorageEvent) => {
      if (event.key !== sessionChangeKey) return;
      locked("account");
      update();
    };
    update();
    window.addEventListener("storage", sessionChanged);
    return () => {
      controller.abort();
      window.removeEventListener("storage", sessionChanged);
    };
  }, [locked, refresh]);

  const mode = workspace?.access?.mode;
  useEffect(() => {
    if (!mode) return;
    const check = () => {
      if (!pending && document.visibilityState === "visible") {
        void refresh().catch((cause: unknown) => setError(messageOf(cause)));
      }
    };
    const timer = window.setInterval(check, 120_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [mode, pending, refresh]);

  async function submit(command: WorkspaceCommand, message: string) {
    setPending(true);
    setError("");
    setNotice("");
    const current = begin();
    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(command),
      });
      if (response.status === 401) {
        locked(response.headers.get("X-Sign-In") === "account" ? "account" : "token");
        return false;
      }
      const updated = await readResult<Workspace>(response);
      if (!current()) return false;
      if (command.type === "addProperty") {
        const knownIds = new Set(workspace?.properties.map((property) => property.id));
        setSelectedId(updated.properties.find((property) => !knownIds.has(property.id))?.id ?? "");
      }
      setWorkspace(updated);
      setNotice(message);
      return true;
    } catch (cause) {
      if (cause instanceof RequestError && (cause.status === 403 || cause.status === 409)) {
        await refresh().catch(() => undefined);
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
      const response = await fetch("/api/workspace/session", signIn === "account" ? {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username: valueOf(data, "username"), password: data.get("password") }),
      } : {
        method: "POST", headers: { Authorization: `Bearer ${valueOf(data, "token")}` },
      });
      if (!response.ok) await readResult<never>(response);
      notifySessionChange();
      await refresh();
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
      notifySessionChange();
      locked(workspace?.access?.mode === "account" ? "account" : "token");
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setPending(false);
    }
  }

  function navigate(next: Section, assetId?: string) {
    setRoomAssetId(next === "Rooms" ? assetId : undefined);
    setSection(next);
    setEditor(undefined);
    setMenu(false);
    setNotice("");
    setError("");
    window.scrollTo({ top: 0 });
  }

  async function addProperty(details: Omit<Property, "id">) {
    if (!await submit({ type: "addProperty", ...details }, "Property added.")) return false;
    setEditor(undefined);
    setSection("Overview");
    return true;
  }

  if (!workspace?.access) {
    return (
      <main className="standalone">
        <section className="panel">
          <div className="brand"><Icon item="Overview" /> House Maintenance</div>
          {signIn && <h1>Welcome back</h1>}
          {error && <p className="notice error" role="alert">{error}</p>}
          {signIn ? (
            <Editor label={signIn === "account" ? "Sign in" : "Unlock workspace"} pending={pending} onSave={unlock}>
              {signIn === "account" ? <>
                <Field label="Username"><input name="username" autoComplete="username" autoCapitalize="none" required /></Field>
                <Field label="Password"><input type="password" name="password" autoComplete="current-password" required /></Field>
              </> : <Field label="Workspace access token">
                <input type="password" name="token" autoComplete="current-password" required />
              </Field>}
            </Editor>
          ) : error ? (
            <div><button className="button" onClick={() => void refresh().catch(cause => setError(messageOf(cause)))}>Try again</button></div>
          ) : (
            <p role="status">Loading your workspace…</p>
          )}
        </section>
      </main>
    );
  }

  const access = workspace.access;
  const property = workspace.properties.find((item) => item.id === selectedId) ?? workspace.properties[0];
  const activeSection = property || section === "Household" ? section : "Property";
  const view = property ? { property, workspace, pending, submit, refresh, navigateSource: navigate } : undefined;
  const owner = access.role === "owner";
  const viewer = access.role === "viewer";
  const canAddProperty = owner && (!property || planIncludes(access.plan, "pro"));

  return (
    <div className="app-shell">
      {view && <ReminderWatcher {...view} />}
      <aside className="sidebar">
        <div className="sidebar-top">
          <p className="brand"><Icon item="Overview" /> House Maintenance</p>
          <button type="button" className="button menu-toggle" aria-expanded={menu} aria-controls="navigation"
            onClick={() => setMenu(!menu)}>{menu ? "Close" : "Menu"}</button>
        </div>
        <div id="navigation" className={`navigation-wrap${menu ? " visible" : ""}`}>
          <nav className="nav-list" aria-label="Workspace">
            {navigation.map((item) => (
              <button type="button" className="nav-button" key={item}
                aria-current={activeSection === item ? "page" : undefined}
                disabled={!property && item !== "Property" && item !== "Household"}
                onClick={() => navigate(item)}
              ><Icon item={item} /> {item}</button>
            ))}
          </nav>
          <div className="access-info">
            <p className="record-title">{access.name}</p>
            <p className="muted small">{access.mode === "account" ? access.role : access.mode === "local" ? "On this computer" : "Shared token"}</p>
            {access.mode !== "local" && <button className="text-button" disabled={pending} onClick={() => void signOut()}>Sign out</button>}
          </div>
        </div>
      </aside>
      <main className="workspace">
        <header className="page-header">
          <div className="header-title">
            <h1>{activeSection === "Overview" ? property?.name : activeSection}</h1>
            {activeSection === "Household" ? <p className="muted">Accounts, devices and household plans</p> : property && <p className="muted">
              {activeSection === "Overview" ? property.location : property.name}
              {property.id === "demo-home" && " · Sample property"}
            </p>}
          </div>
          <div className="header-actions">
            {workspace.properties.length > 1 && property && activeSection !== "Household" && (
              <select aria-label="Current property" className="property-switch" value={property.id} onChange={(event) => {
                setSelectedId(event.target.value);
                setRoomAssetId(undefined);
                setEditor(undefined);
                setError("");
                setNotice("");
              }}>
                {workspace.properties.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            )}
            {activeSection === "Property" && property && canAddProperty && (
              <button className="button" onClick={() => setEditor(editor === "property" ? undefined : "property")}>Add property</button>
            )}
            {["Overview", "Property", "Rooms"].includes(activeSection) && property && !viewer && (
              <button className="button primary" onClick={() => setEditor(editor === "equipment" ? undefined : "equipment")}>
                {editor === "equipment" ? "Close editor" : "Add equipment"}
              </button>
            )}
          </div>
        </header>
        {error && <p role="alert" className="notice error">{error}</p>}
        {notice && <p role="status" className="notice">{notice}</p>}
        {access.plan && access.plan !== "local" && activeSection !== "Household" && <p className="notice">
          The {access.plan} plan simulator is active.{" "}
          {owner && activeSection === "Property" && property && !canAddProperty && "Additional properties require Pro. "}
          {owner
            ? <button className="text-button" onClick={() => navigate("Household")}>Manage in Household</button>
            : "Your household owner manages this test."}
        </p>}
        {viewer && activeSection !== "Household" && <p className="notice">You have read-only access to this household.</p>}
        <div className="stack">
          {activeSection === "Household" && <HouseholdView key={access.userId} access={access} refresh={refresh} />}
          {activeSection !== "Household" && (!property || (editor === "property" && canAddProperty)) && (owner ?
            <PropertyEditor pending={pending} onSave={addProperty} /> : <p>The owner can add a property to get started.</p>)}
          {editor === "equipment" && view && !viewer && (
            <EquipmentEditor key={`equipment-${view.property.id}`} {...view} onSaved={() => {
              setEditor(undefined);
              setSection("Property");
            }} />
          )}
          {view && activeSection !== "Household" && <div className="stack" key={`section-${access.userId}-${view.property.id}`}>
            {activeSection === "Overview" && <Overview {...view} navigate={navigate} />}
            {activeSection === "Property" && <PropertyView {...view} />}
            {activeSection === "Rooms" && <RoomsView key={roomAssetId} {...view} focusAssetId={roomAssetId} />}
            {activeSection === "Maintenance" && <>
              <MaintenanceHub {...view} />
              <MaintenanceView {...view} />
            </>}
            {activeSection === "Documents" && <DocumentsView {...view} />}
            {activeSection === "Assistant" && <AssistantView {...view} />}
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
