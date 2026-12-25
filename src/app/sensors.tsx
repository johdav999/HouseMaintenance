"use client";

import { planIncludes } from "../domain/administration";
import { AlertTask } from "./alert-task";
import { useEffect, useMemo, useState } from "react";
import { sensorBaseline, sensorFreshness, sensorMetrics, sensorReadings, type SensorConnection } from "../domain/sensors";
import type { Alert, Asset, Reading, ReadingMetric } from "../domain/workspace";
import { SensorDeviceTools, SensorImport } from "./sensors-tools";
import { readingValue, SensorReadingList, SensorTrend } from "./sensors-trends";
import { displayTimestamp, Editor, Field, optionalValue, valueOf, type ViewProps } from "./workspace-controls";
import "./sensors.css";

function SensorEditor({ sensor, property, workspace, pending, submit }: ViewProps & { sensor?: SensorConnection }) {
  const assets = workspace.assets.filter(asset => asset.propertyId === property.id && (!asset.retiredOn || asset.id === sensor?.assetId));
  return <Editor pending={pending} label={sensor ? "Save sensor settings" : "Add sensor"} reset={!sensor} onSave={data => {
    const details = {
      propertyId: property.id, name: valueOf(data, "name"), assetId: optionalValue(data, "assetId"),
      expectedIntervalMinutes: Number(valueOf(data, "expectedIntervalMinutes")),
    };
    if (sensor) return submit({ type: "updateSensor", sensorId: sensor.id, ...details,
      state: valueOf(data, "state") === "paused" ? "paused" : "active" }, "Sensor settings saved.");
    return submit({ type: "createSensor", ...details, metric: valueOf(data, "metric") as ReadingMetric }, "Sensor added.");
  }}>
    <div className="field-grid">
      <Field label="Sensor name"><input name="name" required maxLength={100} defaultValue={sensor?.name} placeholder="Attic humidity" /></Field>
      {sensor ? <Field label="Automated source"><select name="state" defaultValue={sensor.state}>
        <option value="active">Active</option><option value="paused">Paused</option>
      </select></Field> : <Field label="Measurement"><select name="metric" defaultValue="humidity">
        {Object.entries(sensorMetrics).map(([key, info]) => <option key={key} value={key}>{info.label} · {info.unit}</option>)}
      </select></Field>}
      <Field label="Equipment"><select name="assetId" defaultValue={sensor?.assetId ?? ""}>
        <option value="">Entire property</option>
        {assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name}{asset.retiredOn ? " (retired)" : ""}</option>)}
      </select></Field>
      <Field label="Reporting interval (minutes)"><input name="expectedIntervalMinutes" type="number" min="1" max="1440" required
        defaultValue={sensor?.expectedIntervalMinutes ?? 15} /></Field>
    </div>
    {!sensor && <p className="muted small">For energy, send the kWh used during each reporting interval.</p>}
  </Editor>;
}

function SensorAlerts({ alerts, readings, timeZone, dismiss, view }: {
  view: ViewProps;
  alerts: Alert[];
  readings: Reading[];
  timeZone: string;
  dismiss?: (alertId: string) => void;
}) {
  const lookup = new Map(readings.map(row => [row.id, row]));
  return <ul className="sensor-alert-list">
    {alerts.map(alert => {
      const evidence = alert.readingIds.map(id => lookup.get(id)).filter((row): row is Reading => Boolean(row));
      return <li key={alert.id}>
        <div className="section-heading"><h3>{alert.title}</h3>
          {dismiss && <button className="text-button" type="button" onClick={() => dismiss(alert.id)}>Dismiss</button>}
        </div>
        <p>{alert.explanation}</p>
        <p className="small muted">{alert.recommendation}</p>
        <AlertTask view={view} alert={alert} />
        {evidence.length > 0 && <details><summary>View {evidence.length} supporting readings</summary>
          <SensorReadingList timeZone={timeZone} readings={evidence} /></details>}
      </li>;
    })}
  </ul>;
}

const ranges = [{ value: 1, title: "24 hours" }, { value: 7, title: "7 days" }, { value: 30, title: "30 days" }];

function SensorDetail({ sensor, enabled, assets, canEdit, canManage, props, now }: {
  sensor: SensorConnection;
  enabled: boolean;
  assets: Asset[];
  canEdit: boolean;
  canManage: boolean;
  props: ViewProps;
  now: number;
}) {
  const { property, workspace, pending, submit } = props;
  const [range, setRange] = useState(7);
  const readings = useMemo(() => sensorReadings(sensor, workspace.readings), [sensor, workspace.readings]);
  const baseline = useMemo(() => sensorBaseline(sensor, readings, property.timeZone), [sensor, readings, property.timeZone]);
  const alerts = workspace.alerts.filter(alert => alert.propertyId === property.id && alert.sensorId === sensor.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const openAlerts = alerts.filter(alert => alert.status === "open");
  const dismissedAlerts = alerts.filter(alert => alert.status === "dismissed");
  const latest = readings.at(-1);
  const end = latest ? Math.max(now, Date.parse(latest.recordedAt)) : now;
  const start = end - range * 86_400_000;
  const plotted = useMemo(() => readings.filter(row => Date.parse(row.recordedAt) >= start), [readings, start]);
  const asset = assets.find(item => item.id === sensor.assetId);
  const status = sensor.state === "paused" ? "Source paused" : !enabled ? "Automation off" : sensorFreshness(sensor, latest, now);
  return <div className="sensor-detail">
    <header className="sensor-detail-heading">
      <div><h3>{sensor.name}</h3><p className="small muted">{sensorMetrics[sensor.metric].label} · {asset?.name ?? "Entire property"}</p></div>
      <span className={`badge ${status === "Readings delayed" ? "attention" : ""}`}>{status}</span>
    </header>
    <div className="sensor-stats">
      <div><span className="small muted">Latest reading</span><strong>{latest ? readingValue(latest.value, sensor.metric) : "—"}</strong>
        <span className="small muted">{latest ? displayTimestamp(latest.recordedAt, property.timeZone) : "Awaiting readings"}</span></div>
      <div><span className="small muted">Typical reading</span><strong>{baseline.center === undefined ? "Learning" : readingValue(baseline.center, sensor.metric)}</strong>
        <span className="small muted">{baseline.samples} readings across {baseline.days} {baseline.days === 1 ? "day" : "days"}</span></div>
      <div><span className="small muted">Expected interval</span><strong>{sensor.expectedIntervalMinutes} min</strong>
        <span className="small muted">{readings.length} {readings.length === 1 ? "reading" : "readings"} on file</span></div>
    </div>
    <div className="section-heading"><h3>Reading trend</h3>
      <div className="sensor-range" role="group" aria-label="Trend time range">
        {ranges.map(option => <button key={option.value} type="button" aria-pressed={range === option.value}
          onClick={() => setRange(option.value)}>{option.title}</button>)}
      </div>
    </div>
    <SensorTrend sensor={sensor} readings={plotted} start={start} end={end} timeZone={property.timeZone} baseline={baseline.center} />
    <p className="small muted">{baseline.center === undefined
      ? "Alerts begin after the sensor builds a baseline from at least eight historical readings across three days."
      : "The baseline uses the median of historical daily medians. Gaps in the line mark missed readings."}</p>
    {sensor.metric === "waterFlow" && sensor.expectedIntervalMinutes > 15 && <p className="small muted">Sustained-flow alerts need a reporting interval of 15 minutes or less.</p>}
    {openAlerts.length > 0 && <SensorAlerts view={props} alerts={openAlerts} readings={readings} timeZone={property.timeZone}
      dismiss={canEdit && !pending ? alertId => void submit({ type: "dismissAlert", propertyId: property.id, alertId }, "Alert dismissed.") : undefined} />}
    {dismissedAlerts.length > 0 && <details className="sensor-tools"><summary>Dismissed alerts ({dismissedAlerts.length})</summary>
      <SensorAlerts view={props} alerts={dismissedAlerts} readings={readings} timeZone={property.timeZone} /></details>}
    {latest && <details className="sensor-tools"><summary>Recent readings</summary>
      <SensorReadingList readings={readings.slice(-20).reverse()} timeZone={property.timeZone} /></details>}
    {canEdit && <SensorImport sensor={sensor} property={property} pending={pending} submit={submit} />}
    {canManage && <><SensorDeviceTools sensor={sensor} propertyId={property.id} />
      <details className="sensor-tools"><summary>Edit sensor</summary><div className="sensor-tools-body">
        <SensorEditor {...props} sensor={sensor} /></div></details></>}
  </div>;
}

export function SensorsView(props: ViewProps) {
  const { property, workspace, pending, submit } = props;
  const [selectedId, setSelectedId] = useState("");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const sensors = workspace.sensorConnections.filter(sensor => sensor.propertyId === property.id).sort((a, b) => a.name.localeCompare(b.name));
  const selected = sensors.find(sensor => sensor.id === selectedId) ?? sensors[0];
  const enabled = workspace.sensorSettings.some(settings => settings.propertyId === property.id && settings.enabled);
  const canEdit = workspace.access?.role !== "viewer";
  const canManage = !workspace.access || workspace.access.role === "owner";
  const canRegister = canManage && planIncludes(workspace.access?.plan, "pro");
  const assets = workspace.assets.filter(asset => asset.propertyId === property.id);
  const counts = new Map<string, number>();
  for (const alert of workspace.alerts) {
    if (alert.sensorId && alert.propertyId === property.id && alert.status === "open") {
      counts.set(alert.sensorId, (counts.get(alert.sensorId) ?? 0) + 1);
    }
  }
  return <section className="panel sensor-monitor" aria-label="Sensor monitoring">
    <div className="sensor-monitor-heading">
      <div><h2>Sensor monitoring</h2><p className="small muted">Track readings and check changes for {property.name}.</p></div>
      <span className="badge">{enabled ? "Automated ingestion on" : "Automated ingestion off"}</span>
    </div>
    <div className="sensor-monitor-body">
      <aside className="sensor-sidebar" aria-label="Property sensors">
        <h3>Sensors</h3>
        {sensors.length > 0 ? <ul className="sensor-list">
          {sensors.map(sensor => <li key={sensor.id}>
            <button type="button" aria-pressed={selected?.id === sensor.id} onClick={() => setSelectedId(sensor.id)}>
              <span><strong>{sensor.name}</strong><small>{sensorMetrics[sensor.metric].label}</small></span>
              {!!counts.get(sensor.id) && <span className="badge attention">{counts.get(sensor.id)} {counts.get(sensor.id) === 1 ? "alert" : "alerts"}</span>}
            </button>
          </li>)}
        </ul> : <p className="small muted">No sensors registered for this property.</p>}
        {canManage && !canRegister && <p className="small muted">Adding a sensor requires Pro. Manual readings remain available.</p>}
        {canRegister && <details className="sensor-tools sensor-add" open={sensors.length ? undefined : true}>
          <summary>Add a sensor</summary><div className="sensor-tools-body"><SensorEditor {...props} /></div>
        </details>}
      </aside>
      {selected ? <SensorDetail key={selected.id} sensor={selected} enabled={enabled} assets={assets} canEdit={canEdit} canManage={canManage} props={props} now={now} /> :
        <div className="sensor-empty">
          <h3>Build a reading history</h3><p className="muted">Bring in readings from a file or connect a compatible device. Each sensor has its own trend, baseline and alerts.</p>
          <ul>{Object.values(sensorMetrics).map(metric => <li key={metric.label}>{metric.label}</li>)}</ul>
        </div>}
    </div>
    {canManage && <div className="sensor-privacy">
      <div><h3>Automated ingestion for this property</h3><p className="small muted">Each connected source uses a credential scoped to one sensor. Turning ingestion off pauses incoming device requests.</p></div>
      <button type="button" className={`button ${enabled ? "" : "primary"}`} disabled={pending} onClick={() =>
        void submit({ type: "setSensorIngestion", propertyId: property.id, enabled: !enabled }, enabled ? "Automated ingestion paused." : "Automated ingestion enabled.")
      }>{enabled ? "Pause ingestion" : "Enable ingestion"}</button>
    </div>}
  </section>;
}
