"use client";

import { useState } from "react";
import { reviewEquipment, reviewLabels, type ReviewState } from "../domain/property-review";
import type { Workspace } from "../domain/workspace";
import "./property-review.css";

export function PropertyReview({ workspace, propertyId, today, navigate }: {
  workspace: Workspace;
  propertyId: string;
  today: string;
  navigate: (section: "Rooms" | "Prevention" | "Maintenance", assetId?: string) => void;
}) {
  const [filter, setFilter] = useState<"all" | ReviewState>("all");
  const [limit, setLimit] = useState(5);
  const rows = reviewEquipment(workspace, propertyId, today);
  if (!rows.length) return null;
  const filtered = rows.filter(row => filter === "all" || row.state === filter);
  const missing = rows.filter(row => !row.asset.condition || row.asset.condition === "unknown").length;
  return <section className="panel property-review" aria-label="Property health">
    <div className="section-heading">
      <h2>Property health</h2>
      <select aria-label="Filter equipment by review status" value={filter}
        onChange={event => { setFilter(event.target.value as "all" | ReviewState); setLimit(5); }}>
        <option value="all">All equipment ({rows.length})</option>
        {(Object.keys(reviewLabels) as ReviewState[]).map(state => <option key={state} value={state}>
          {reviewLabels[state]} ({rows.filter(row => row.state === state).length})
        </option>)}
      </select>
    </div>
    <p className="muted small">Based on recorded condition, open alerts and work overdue or due in the next 30 days.
      {" "}Condition recorded for {rows.length - missing} of {rows.length} {rows.length === 1 ? "item" : "items"}.</p>
    {!filtered.length && <p className="muted">No equipment matches this status.</p>}
    <ul className="record-list">
      {filtered.slice(0, limit).map(({ asset, location, state, reasons, task, alert }) =>
        <li key={asset.id} className="review-item">
          <div className="review-heading">
            <button type="button" className="text-button" onClick={() => navigate("Rooms", asset.id)}
              aria-label={"Locate " + asset.name + " in Rooms"}>{asset.name}</button>
            <span className={"badge review-" + state}>{reviewLabels[state]}</span>
          </div>
          <p className="small muted">{asset.category} · {location}</p>
          <p className="small">{reasons.join(". ")}.</p>
          {(task || alert) && <div className="actions">
            {task && <button type="button" className="text-button" onClick={() => navigate("Maintenance")}>Review schedule</button>}
            {alert && <button type="button" className="text-button" onClick={() => navigate("Prevention")}>View alerts</button>}
          </div>}
        </li>)}
    </ul>
    {limit < filtered.length && <button type="button" className="text-button" onClick={() => setLimit(value => value + 10)}>
      Show more equipment ({filtered.length - limit} remaining)
    </button>}
    <details>
      <summary>How to read these statuses</summary>
      <p className="small muted">Review now flags poor condition, open sensor alerts or work due today or earlier. Monitor covers fair condition and work due within 30 days. Missing assessments stay visible even when another flag takes priority. This summary covers active equipment and its linked records. A lack of flags cannot confirm safe operation.</p>
    </details>
  </section>;
}
