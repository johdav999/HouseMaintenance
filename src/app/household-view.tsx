"use client";

import { AdministrationView } from "./administration";
import { useState } from "react";
import type { HouseholdAccess } from "../domain/household";
import { Editor, Field, messageOf, notifySessionChange, readResult, valueOf } from "./workspace-controls";

function PasswordField({ current = false, label = "New password" }: { current?: boolean; label?: string }) {
  return (
    <Field label={label}>
      <input type="password" name={current ? "currentPassword" : "password"} required minLength={12}
        maxLength={256} autoComplete={current ? "current-password" : "new-password"} />
    </Field>
  );
}

function AccountFields() {
  return <>
    <Field label="Display name"><input name="name" required maxLength={64} autoComplete="name" /></Field>
    <Field label="Username">
      <input name="username" required minLength={3} maxLength={64} autoComplete="username" autoCapitalize="none" />
    </Field>
    <PasswordField />
    <p className="small muted">Use at least 12 characters. Passwords are case-sensitive.</p>
  </>;
}

type AccessProps = { access: HouseholdAccess; refresh: () => Promise<void> };

export function HouseholdView({ access, refresh }: AccessProps) {
  const [managePlan, setManagePlan] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [token, setToken] = useState("");
  const owner = access.role === "owner";
  const claimed = access.mode === "account";

  async function save(payload: Record<string, unknown>, message: string) {
    setPending(true);
    setError("");
    setToken("");
    setNotice("");
    try {
      const result = await fetch("/api/household", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (result.status !== 204) {
        const { deviceToken } = await readResult<{ deviceToken: string }>(result);
        setToken(deviceToken);
      }
      if (payload.action === "claim" || payload.action === "changePassword") notifySessionChange();
      await refresh();
      setNotice(message);
      return true;
    } catch (cause) {
      setError(messageOf(cause));
      return false;
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {owner && claimed && <div className="actions" role="group" aria-label="Household settings">
        <button type="button" className={managePlan ? "button" : "button primary"} aria-pressed={!managePlan}
          disabled={pending} onClick={() => setManagePlan(false)}>Members and devices</button>
        <button type="button" className={managePlan ? "button primary" : "button"} aria-pressed={managePlan}
          disabled={pending} onClick={() => { setToken(""); setNotice(""); setError(""); setManagePlan(true); }}>
          Plans and usage
        </button>
      </div>}
      {claimed && owner && managePlan ? <AdministrationView refresh={refresh} /> : !claimed ? (
        <div className="split-grid">
          <section className="panel">
            <h2>Create your owner account</h2>
            <p className="muted">Keep all existing properties and records. This will require a password each time you sign in.</p>
            <Editor label="Set up household" pending={pending} onSave={data => save({
              action: "claim", name: valueOf(data, "name"), username: valueOf(data, "username"),
              password: data.get("password"), confirmed: data.has("confirmed"),
            }, "Your household is ready. Add members when you want to share access.")}>
              <AccountFields />
              <label className="check-line"><input type="checkbox" name="confirmed" required />
                I understand that this replaces local open access and any shared workspace token.
              </label>
            </Editor>
          </section>
          <section className="panel">
            <h2>One household, all your properties</h2>
            <p>Every member can view the entire household, including expenses, documents and assistant conversations.</p>
            <p className="muted">Your existing iPhone connection will need a personal device token after setup. Generate one here after signing in.</p>
            <p className="muted">Save your owner password in a password manager. This local installation has no email recovery service.</p>
          </section>
        </div>
      ) : (
        <div className="split-grid">
          <div className="stack">
            <section className="panel">
              <h2>Household members</h2>
              <p className="muted">Members share all properties, costs, files and conversations. Only the owner can manage access or approve bookings.</p>
              <ul className="record-list">
                {access.members.map(member => (
                  <li key={member.id}>
                    <div className="record-row">
                      <div><p className="record-title">{member.name}{member.id === access.userId && " (you)"}</p>
                        {member.username && <p className="muted small">{member.username}</p>}
                      </div>
                      <span className="badge">{member.role}</span>
                    </div>
                    {owner && member.role !== "owner" && (
                      <details className="member-actions">
                        <summary>Manage {member.name}</summary>
                        <div className="stack">
                          <p className="small muted">Changes here sign this person out and revoke their device token.</p>
                          <div className="actions">
                            <button type="button" className="button" disabled={pending} onClick={() => {
                              const role = member.role === "viewer" ? "editor" : "viewer";
                              if (window.confirm(`Change ${member.name} to ${role} and sign them out?`)) {
                                void save({ action: "setRole", userId: member.id, role, confirmed: true }, "Member permissions updated.");
                              }
                            }}>Make {member.role === "viewer" ? "editor" : "viewer"}</button>
                            <button type="button" className="text-button danger" disabled={pending} onClick={() => {
                              if (window.confirm(`Remove access for ${member.name}? Their household records will stay.`)) {
                                void save({ action: "removeMember", userId: member.id, confirmed: true }, "Member removed.");
                              }
                            }}>Remove access</button>
                          </div>
                          <Editor pending={pending} label="Reset member password" onSave={async data => {
                            if (!window.confirm(`Reset the password for ${member.name}?`)) return false;
                            return save({ action: "resetPassword", userId: member.id, password: data.get("password"), confirmed: true },
                              "Password reset. Share it privately with the member.");
                          }}><PasswordField /></Editor>
                        </div>
                      </details>
                    )}
                  </li>
                ))}
              </ul>
            </section>
            {owner && (
              <section className="panel">
                <h2>Add a member</h2>
                <p className="muted">Share their username and starting password privately. They can change it after signing in.</p>
                <Editor label="Create account" pending={pending} onSave={data => save({
                  action: "addMember", username: valueOf(data, "username"), name: valueOf(data, "name"),
                  password: data.get("password"), role: valueOf(data, "role"),
                }, "Member added.")}>
                  <AccountFields />
                  <Field label="Permissions"><select name="role">
                    <option value="viewer">Viewer · read records</option>
                    <option value="editor">Editor · manage daily work</option>
                  </select></Field>
                </Editor>
              </section>
            )}
          </div>
          <div className="stack">
            <section className="panel">
              <h2>Personal device token</h2>
              <p className="muted">Use this token in the iPhone app with your server’s HTTPS address. It has your permissions. Generating a new token replaces the old one.</p>
              {token && <div className="stack">
                <p role="status">Copy this token now. It will only be displayed once.</p>
                <Field label="New device token"><input readOnly value={token} onFocus={event => event.target.select()} /></Field>
                <div><button className="button" onClick={() => setToken("")}>Hide token</button></div>
              </div>}
              <Editor pending={pending} label={access.deviceEnabled ? "Replace token" : "Generate token"} onSave={async data => {
                if (access.deviceEnabled && !window.confirm("Replace your current device token?")) return false;
                return save({ action: "issueDevice", currentPassword: data.get("currentPassword") }, "Device token generated.");
              }}>
                <PasswordField current label="Current password" />
              </Editor>
              {access.deviceEnabled && <div>
                <button className="text-button danger" disabled={pending} onClick={() => {
                  if (window.confirm("Disconnect devices using this token?")) {
                    void save({ action: "revokeDevice" }, "Device access revoked.");
                  }
                }}>Revoke token</button>
              </div>}
            </section>
            <section className="panel">
              <h2>Change your password</h2>
              <p className="muted">This signs out other sessions and revokes your device token.</p>
              <Editor pending={pending} label="Change password" onSave={data => save({
                action: "changePassword", currentPassword: data.get("currentPassword"), password: data.get("password"),
              }, "Password changed.")}>
                <PasswordField current label="Current password" />
                <PasswordField label="New password (at least 12 characters)" />
              </Editor>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
