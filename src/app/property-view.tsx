"use client";

import { planIncludes } from "../domain/administration";
import { useState } from "react";
import { equipmentLocation } from "../domain/upkeep";
import type { Asset, AssetDetails, Property } from "../domain/workspace";
import type { EvidenceProposal } from "../integrations/evidence";
import { Documents } from "./documents";
import {
  currencyScale, displayDate, Editor, Field, forProperty, messageOf, minorUnits,
  optionalNumber, optionalValue, readResult, valueOf, type ViewProps,
} from "./workspace-controls";

export function PropertyEditor({
  pending,
  property,
  onSave,
}: {
  pending?: boolean;
  property?: Property;
  onSave: (details: Omit<Property, "id">) => Promise<boolean>;
}) {
  const defaultZone = property?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <section className="panel">
      <h2>{property ? "Property details" : "Add a property"}</h2>
      <Editor pending={pending} label={property ? "Save property" : "Create property"} reset={!property}
        onSave={(data) => onSave({
          name: valueOf(data, "name"),
          location: valueOf(data, "location"),
          timeZone: valueOf(data, "timeZone"),
          currency: valueOf(data, "currency").toUpperCase(),
        })}>
        <div className="field-grid">
          <Field label="Property name"><input name="name" defaultValue={property?.name} placeholder="My Home" required maxLength={100} /></Field>
          <Field label="Location"><input name="location" defaultValue={property?.location} placeholder="City or region" required maxLength={120} /></Field>
          <Field label="Time zone"><input name="timeZone" defaultValue={defaultZone} required maxLength={100} /></Field>
          <Field label="Currency"><input name="currency" defaultValue={property?.currency ?? "SEK"} required minLength={3} maxLength={3} pattern="[A-Za-z]{3}" /></Field>
        </div>
      </Editor>
    </section>
  );
}

function EquipmentForm({
  asset, values, property, workspace, pending, submit, onSaved,
}: Pick<ViewProps, "property" | "workspace" | "pending" | "submit"> & {
  asset?: Asset;
  values?: Partial<AssetDetails>;
  onSaved?: () => void;
}) {
  const initial = asset ?? values;
  const rooms = forProperty(workspace.rooms, property.id);
  const [roomId, setRoomId] = useState(initial?.roomId ?? "");
  const selectedRoom = rooms.find(room => room.id === roomId);
  const previousRoom = rooms.find(room => room.id === initial?.roomId);
  const locationNote = previousRoom && initial?.location === previousRoom.name ? "" : initial?.location;
  const scale = currencyScale(property.currency);

  async function save(data: FormData) {
    const details: AssetDetails = {
      name: valueOf(data, "name"),
      category: valueOf(data, "category"),
      location: valueOf(data, "location") || selectedRoom?.name || "",
      roomId: selectedRoom?.id ?? "",
      condition: valueOf(data, "condition") as AssetDetails["condition"],
      manufacturer: optionalValue(data, "manufacturer"),
      model: optionalValue(data, "model"),
      serialNumber: optionalValue(data, "serialNumber"),
      installedOn: optionalValue(data, "installedOn"),
      warrantyExpiresOn: optionalValue(data, "warrantyExpiresOn"),
      serviceIntervalMonths: optionalNumber(data, "serviceIntervalMonths"),
      serviceCostMinor: minorUnits(data, "serviceCost", property.currency),
      replacementCostMinor: minorUnits(data, "replacementCost", property.currency),
      lifespanYears: optionalNumber(data, "lifespanYears"),
    };
    const propertyId = property.id;
    const result = asset
      ? await submit({ type: "updateAsset", propertyId, assetId: asset.id, ...details }, "Equipment updated.")
      : await submit({ type: "addAsset", propertyId, ...details }, "Equipment added.");
    if (result) onSaved?.();
    return result;
  }

  return (
    <Editor pending={pending} label={asset ? "Save equipment" : "Add equipment"} onSave={save} reset={false}>
      <div className="field-grid">
        <Field label="Equipment name"><input name="name" defaultValue={initial?.name} required maxLength={100} /></Field>
        <Field label="Category"><input name="category" defaultValue={initial?.category} placeholder="Heating, appliance, roof" required maxLength={80} /></Field>
        {rooms.length > 0 && <Field label="Room">
          <select value={selectedRoom?.id ?? ""} onChange={event => setRoomId(event.target.value)}>
            <option value="">Unassigned</option>
            {rooms.map(room => <option key={room.id} value={room.id}>{room.floor} · {room.name}</option>)}
          </select>
        </Field>}
        <Field label={selectedRoom ? "Location in room (optional)" : "Location"}>
          <input name="location" defaultValue={locationNote} placeholder={selectedRoom ? "Cabinet or shelf" : "Room or area"}
            required={!selectedRoom} maxLength={160} />
        </Field>
        <Field label="Condition">
          <select name="condition" defaultValue={initial?.condition ?? "unknown"}>
            <option value="unknown">Unknown</option>
            <option value="good">Good</option>
            <option value="fair">Fair</option>
            <option value="poor">Poor</option>
          </select>
        </Field>
        <Field label="Manufacturer"><input name="manufacturer" defaultValue={initial?.manufacturer} maxLength={100} /></Field>
        <Field label="Model"><input name="model" defaultValue={initial?.model} maxLength={100} /></Field>
        <Field label="Serial number"><input name="serialNumber" defaultValue={initial?.serialNumber} maxLength={100} /></Field>
        <Field label="Installation date"><input name="installedOn" type="date" defaultValue={initial?.installedOn} /></Field>
        <Field label="Warranty expiration"><input name="warrantyExpiresOn" type="date" defaultValue={initial?.warrantyExpiresOn} /></Field>
        <Field label="Service interval in months">
          <input name="serviceIntervalMonths" type="number" min={1} max={120} step={1} defaultValue={initial?.serviceIntervalMonths} />
        </Field>
        <Field label={`Estimated service cost (${property.currency})`}>
          <input name="serviceCost" type="number" min={0} step={1 / scale}
            defaultValue={initial?.serviceCostMinor === undefined ? undefined : initial.serviceCostMinor / scale} />
        </Field>
        <Field label={`Estimated replacement cost (${property.currency})`}>
          <input name="replacementCost" type="number" min={0} step={1 / scale}
            defaultValue={initial?.replacementCostMinor === undefined ? undefined : initial.replacementCostMinor / scale} />
        </Field>
        <Field label="Expected life in years">
          <input name="lifespanYears" type="number" min={1} max={150} step={1} defaultValue={initial?.lifespanYears} />
        </Field>
      </div>
    </Editor>
  );
}

type Capture = {
  proposal: EvidenceProposal & { equipment?: Partial<AssetDetails> };
  warnings: string[];
};

export function EquipmentEditor(props: ViewProps & { onSaved: () => void }) {
  const [capture, setCapture] = useState<Capture>();
  const [capturePending, setCapturePending] = useState(false);
  const [captureError, setCaptureError] = useState("");
  const [values, setValues] = useState<Partial<AssetDetails>>();
  const [formKey, setFormKey] = useState(0);

  async function processFile(form: FormData) {
    setCapturePending(true);
    setCaptureError("");
    setCapture(undefined);
    form.set("propertyId", props.property.id);
    try {
      const response = await fetch("/api/evidence", { method: "POST", body: form });
      setCapture(await readResult<Capture>(response));
      return true;
    } catch (error) {
      setCaptureError(messageOf(error));
      return false;
    } finally {
      setCapturePending(false);
    }
  }

  return (
    <section className="panel">
      <h2>Add equipment</h2>
      {planIncludes(props.workspace.access?.plan, "plus") ? <details>
        <summary>Extract details from a photo, note, or document</summary>
        <div className="stack">
          <Editor label="Review evidence" pending={capturePending || props.pending} onSave={processFile}>
            <Field label="Photo, document, or voice note">
              <input type="file" name="file" accept=".txt,.md,.jpg,.jpeg,.png,.webp,.pdf,.m4a,.mp3,.wav,.ogg,.webm" required />
            </Field>
            <p className="muted small">Files up to 8 MB. If online extraction is configured, the file is sent to the configured provider.</p>
          </Editor>
          {captureError && <p className="notice error" role="alert">{captureError}</p>}
          {capture && (
            <div className="panel">
              <h3>{capture.proposal.title || capture.proposal.source.name}</h3>
              {capture.proposal.details && <p>{capture.proposal.details}</p>}
              {capture.proposal.missingFields.length > 0 && <p className="muted small">Review: {capture.proposal.missingFields.join(", ")}</p>}
              {capture.warnings.map((warning) => <p className="muted small" key={warning}>{warning}</p>)}
              {(capture.proposal.title || capture.proposal.equipment) && (
                <div><button className="button" type="button" onClick={() => {
                  setValues({ name: capture.proposal.title, ...capture.proposal.equipment });
                  setFormKey((key) => key + 1);
                }}>Fill equipment form for review</button></div>
              )}
            </div>
          )}
        </div>
      </details> : <p className="muted small">Enter equipment details below. Extracting them from a file requires Plus.</p>}
      <EquipmentForm key={formKey} {...props} values={values} />
    </section>
  );
}

export function PropertyView({ workspace, property, pending, submit }: ViewProps) {
  const canWrite = workspace.access?.role !== "viewer";
  const isOwner = !workspace.access || workspace.access.role === "owner";
  const assets = forProperty(workspace.assets, property.id);
  const [selectedDocumentAsset, setSelectedDocumentAsset] = useState("");
  const documentAsset = assets.find((asset) => asset.id === selectedDocumentAsset) ?? assets[0];
  return (
    <div className="stack">
      <section className="panel">
        <h2>Equipment inventory</h2>
        {assets.length === 0 && <p className="muted">Add equipment to track service dates, history, and warranties.</p>}
        <ul className="record-list">
          {assets.map((asset) => (
            <li key={asset.id}>
              <details>
                <summary className="record-row">
                  <span>{asset.name} <span className="muted small">· {equipmentLocation(asset, workspace.rooms)}</span></span>
                  {asset.retiredOn && <span className="badge">Retired</span>}
                </summary>
                <div className="stack">
                  {asset.retiredOn ? <p className="muted">Retired on {displayDate(asset.retiredOn)}. Service records and expenses remain available.</p> : (
                    <>
                      {canWrite ? <EquipmentForm key={JSON.stringify(asset)} workspace={workspace} asset={asset} property={property} pending={pending} submit={submit} /> : <p>{asset.category} · {equipmentLocation(asset, workspace.rooms)}{asset.manufacturer ? ` · ${asset.manufacturer}` : ""}{asset.model ? ` · ${asset.model}` : ""}</p>}
                      {isOwner && <div><button className="button" disabled={pending} onClick={() => {
                        if (window.confirm(`Retire ${asset.name} and close its open maintenance tasks?`)) {
                          void submit({ type: "retireAsset", propertyId: property.id, assetId: asset.id }, "Equipment retired.");
                        }
                      }}>Retire equipment</button></div>}
                    </>
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      </section>
      {documentAsset && (
        <section className="panel">
          <h2>Equipment documents</h2>
          <Field label="Equipment">
            <select value={documentAsset.id} onChange={(event) => setSelectedDocumentAsset(event.target.value)}>
              {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.name}</option>)}
            </select>
          </Field>
          <Documents key={documentAsset.id} propertyId={property.id} assetId={documentAsset.id} canWrite={canWrite} canDelete={isOwner} />
        </section>
      )}
      {isOwner && <PropertyEditor key={property.id} property={property} pending={pending}
        onSave={(details) => submit({ type: "updateProperty", propertyId: property.id, ...details }, "Property updated.")} />}
    </div>
  );
}
