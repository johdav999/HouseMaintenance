"use client";

import { useEffect, useState } from "react";
import { sensorMetrics, type SensorConnection, type SensorPreview, type SensorSample } from "../domain/sensors";
import type { ViewProps } from "./workspace-controls";
import { displayTimestamp, messageOf, readResult } from "./workspace-controls";
import { readingValue } from "./sensors-trends";

const sampleValue = { humidity: 52, temperature: 20, waterFlow: 0.1, energy: 0.25 };

async function postJson<T>(path: string, data: unknown, headers: HeadersInit = {}): Promise<T> {
  return readResult<T>(await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(data),
  }));
}

function parseImport(text: string): SensorSample[] {
  const contents = text.trim();
  if (!contents) throw new Error("Paste readings or choose a file first.");
  if (contents.startsWith("[")) return JSON.parse(contents);
  const [header, ...lines] = contents.split(/\r?\n/).filter(line => line.trim());
  const columns = header.split(",").map(column => column.trim());
  if (columns.join(",") !== "recordedAt,value" && columns.join(",") !== "recordedAt,value,unit") {
    throw new Error("Use a JSON array or CSV headed recordedAt,value with an optional unit column.");
  }
  return lines.map((row, index) => {
    const fields = row.split(",").map(field => field.trim());
    const [recordedAt, raw, unit] = fields;
    if (fields.length !== columns.length || !raw || !Number.isFinite(Number(raw))) {
      throw new Error(`CSV row ${index + 2} needs a timestamp and numeric value.`);
    }
    return { recordedAt, value: Number(raw), unit: unit || undefined };
  });
}

export function SensorImport({ sensor, property, pending, submit }: Pick<ViewProps, "property" | "pending" | "submit"> & { sensor: SensorConnection }) {
  const [text, setText] = useState("");
  const [report, setReport] = useState<SensorPreview>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  function update(value: string) {
    setText(value);
    setReport(undefined);
    setError("");
  }
  async function loadFile(file: File) {
    setLoading(true);
    try {
      if (file.size > 96 * 1024) throw new Error("Choose a file up to 96 KB.");
      update(await file.text());
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setLoading(false);
    }
  }
  async function preview() {
    setLoading(true);
    setError("");
    setReport(undefined);
    try {
      setReport(await postJson<SensorPreview>("/api/sensors/import", {
        propertyId: property.id, sensorId: sensor.id, readings: parseImport(text),
      }));
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setLoading(false);
    }
  }
  async function commit() {
    if (!report) return;
    const readings = report.rows.map(({ value, recordedAt }) => ({ value, recordedAt }));
    if (await submit({ type: "importSensorReadings", propertyId: property.id, sensorId: sensor.id, readings }, "Sensor readings imported.")) update("");
  }
  const disabled = pending || loading;
  return <details className="sensor-tools">
    <summary>Import readings</summary>
    <div className="sensor-tools-body">
      <p className="small muted">Upload or paste up to 250 time-stamped readings as JSON or CSV. Include an explicit time-zone offset. The default unit is {sensorMetrics[sensor.metric].unit}.</p>
      <label className="field"><span>JSON or CSV file</span><input type="file" accept=".json,.csv,application/json,text/csv"
        disabled={disabled} onChange={event => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) void loadFile(file);
        }} /></label>
      <label className="field"><span>Readings</span><textarea rows={5} value={text} disabled={disabled} maxLength={96 * 1024}
        placeholder={`recordedAt,value,unit\n2026-01-15T10:00:00+01:00,${sampleValue[sensor.metric]},${sensorMetrics[sensor.metric].unit}`}
        onChange={event => update(event.currentTarget.value)} /></label>
      {error && <p className="sensor-error" role="alert">{error}</p>}
      <div className="actions">
        <button type="button" className="button" disabled={disabled || !text.trim()} onClick={() => void preview()}>{loading ? "Checking…" : "Preview import"}</button>
        {report && <button type="button" className="button primary" disabled={disabled || report.added === 0}
          onClick={() => void commit()}>Import {report.added} readings</button>}
      </div>
      {report && <div className="sensor-import-report" role="status">
        <p><strong>{report.added} new</strong> · {report.duplicates} duplicates</p>
        <ul className="sensor-reading-list">{report.rows.slice(0, 5).map((row, index) => <li key={`${row.recordedAt}:${index}`}>
          <div>{displayTimestamp(row.recordedAt, property.timeZone)} <span className="small muted">{row.duplicate ? "Duplicate" : "New"}</span></div>
          <strong>{readingValue(row.value, sensor.metric)}</strong>
        </li>)}</ul>
        {report.rows.length > 5 && <p className="small muted">Showing the first five of {report.rows.length} validated readings.</p>}
      </div>}
    </div>
  </details>;
}

function SensorCredential({ sensor, propertyId }: { sensor: SensorConnection; propertyId: string }) {
  const [active, setActive] = useState<boolean>();
  const [token, setToken] = useState("");
  const [testToken, setTestToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [confirm, setConfirm] = useState<"issue" | "revoke">();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({ propertyId, sensorId: sensor.id });
    fetch(`/api/sensors/token?${query}`, { signal: controller.signal })
      .then(readResult<{ active: boolean }>)
      .then(result => setActive(result.active))
      .catch(issue => { if (!controller.signal.aborted) setError(messageOf(issue)); });
    return () => controller.abort();
  }, [sensor.id, propertyId]);

  async function change(action: "issue" | "revoke") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await postJson<{ active: boolean; token?: string }>("/api/sensors/token", { propertyId, sensorId: sensor.id, action });
      setActive(result.active);
      setToken(result.token ?? "");
      setTestToken("");
      setShowToken(false);
      setConfirm(undefined);
      setMessage(result.active ? "Credential issued. Copy it now to configure your device." : "Credential revoked.");
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setBusy(false);
    }
  }

  async function test() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await postJson("/api/sensors/ingest", {
        sensorId: sensor.id, mode: "test", readings: [{ recordedAt: new Date().toISOString(), value: sampleValue[sensor.metric] }],
      }, { Authorization: `Bearer ${testToken.trim() || token}` });
      setMessage("The endpoint accepted the test reading. Test mode leaves the reading history intact.");
    } catch (issue) {
      setError(messageOf(issue));
    } finally {
      setBusy(false);
    }
  }

  return <div className="sensor-tools-body">
    <p className="small muted">Send readings to <code>POST /api/sensors/ingest</code> with a bearer credential for this sensor. Enable automated ingestion before testing.</p>
    <label className="field"><span>Sensor ID</span><input readOnly value={sensor.id} onFocus={event => event.currentTarget.select()} /></label>
    {!confirm && <div className="actions">
      <button type="button" className="button" disabled={busy || (active === undefined && !error)} onClick={() => {
        if (active !== false) setConfirm("issue");
        else void change("issue");
      }}>{active === true ? "Replace credential" : "Issue credential"}</button>
      {active && <button type="button" className="text-button danger" disabled={busy} onClick={() => setConfirm("revoke")}>Revoke</button>}
    </div>}
    {confirm && <div className="sensor-confirm">
      <p className="small">Any device using the current credential will lose access immediately.</p>
      <div className="actions"><button type="button" className="button" disabled={busy} onClick={() => void change(confirm)}>
        {confirm === "issue" ? "Replace now" : "Revoke now"}</button>
      <button type="button" className="text-button" disabled={busy} onClick={() => setConfirm(undefined)}>Cancel</button></div>
    </div>}
    {token && <div className="sensor-secret">
      <label className="field"><span>New credential</span><input value={token} type={showToken ? "text" : "password"} readOnly /></label>
      <div className="actions"><button type="button" className="text-button" onClick={() => setShowToken(value => !value)}>{showToken ? "Hide" : "Show"}</button>
        <button type="button" className="text-button" onClick={() => {
          void navigator.clipboard.writeText(token).then(() => setMessage("Credential copied."), issue => setError(messageOf(issue)));
        }}>Copy</button>
        <button type="button" className="text-button" onClick={() => { setToken(""); setShowToken(false); }}>Clear from view</button>
      </div>
    </div>}
    {active && <div className="sensor-token-test">
      {!token && <label className="field"><span>Credential for test</span><input type="password" autoComplete="off" value={testToken}
        onChange={event => setTestToken(event.target.value)} placeholder="hm_sensor_…" /></label>}
      <button type="button" className="button" disabled={busy || !token && !testToken.trim()} onClick={() => void test()}>Test ingestion</button>
    </div>}
    {message && <p className="small muted" role="status">{message}</p>}
    {error && <p className="sensor-error" role="alert">{error}</p>}
    <details className="sensor-example">
      <summary>Home Assistant request example</summary>
      <p className="small muted">Set the URL and bearer header in <code>secrets.yaml</code>. Use the HTTPS URL for a hub on another machine.</p>
      <pre>{`rest_command:
  house_maintenance_${sensor.metric.toLowerCase()}:
    url: !secret house_maintenance_ingest_url
    method: POST
    headers:
      authorization: !secret house_maintenance_sensor_bearer
    content_type: application/json
    payload: >-
      {{ {"sensorId": "${sensor.id}",
          "readings": [{"value": value | float,
                        "recordedAt": recorded_at,
                        "unit": "${sensorMetrics[sensor.metric].unit}"}]} | to_json }}`}</pre>
    </details>
  </div>;
}

export function SensorDeviceTools({ sensor, propertyId }: { sensor: SensorConnection; propertyId: string }) {
  const [open, setOpen] = useState(false);
  return <details className="sensor-tools" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Connect an automated source</summary>
    {open && <SensorCredential sensor={sensor} propertyId={propertyId} />}
  </details>;
}
