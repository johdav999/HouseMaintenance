"use client";

import { useState } from "react";
import { equipmentLocation, type Room, type UpkeepAssetFields } from "../domain/upkeep";
import type { Asset } from "../domain/workspace";
import { displayDate, Editor, Field, forProperty, localDay, sortTasks, valueOf, type ViewProps } from "./workspace-controls";
import "./rooms.css";

const unassigned = "unassigned";

function RoomEditor({ room, floors, ...props }: ViewProps & { room?: Room; floors: string[] }) {
  const { property, pending, submit } = props;
  const listId = room ? "current-floors" : "known-floors";
  return (
    <Editor pending={pending} label={room ? "Save room" : "Add room"} reset={!room} onSave={data => {
      const fields = { propertyId: property.id, name: valueOf(data, "name"), floor: valueOf(data, "floor") };
      return room ? submit({ ...fields, type: "updateRoom", roomId: room.id }, "Room updated.")
        : submit({ ...fields, type: "addRoom" }, "Room added.");
    }}>
      <div className="field-grid">
        <Field label="Room name">
          <input name="name" required maxLength={100} defaultValue={room?.name} placeholder="Kitchen" />
        </Field>
        <Field label="Floor or area">
          <input name="floor" list={listId} required maxLength={80} defaultValue={room?.floor} placeholder="Ground floor" />
        </Field>
        <datalist id={listId}>{floors.map(floor => <option key={floor} value={floor} />)}</datalist>
      </div>
    </Editor>
  );
}

function Placement({ asset, rooms, onPlaced, property, pending, submit }: ViewProps & {
  asset: Asset; rooms: Room[]; onPlaced: (room: string) => void;
}) {
  return <Editor label={`Save ${asset.name}`} pending={pending} reset={false} onSave={async data => {
    const roomId = valueOf(data, "roomId");
    const saved = await submit({
      type: "placeAsset", propertyId: property.id, assetId: asset.id, roomId,
      condition: valueOf(data, "condition") as UpkeepAssetFields["condition"],
    }, "Equipment location updated.");
    if (saved) onPlaced(roomId || unassigned);
    return saved;
  }}>
    <div className="field-grid">
      <Field label="Room">
        <select name="roomId" defaultValue={asset.roomId ?? ""}>
          <option value="">Unassigned</option>
          {rooms.map(room => <option key={room.id} value={room.id}>{room.floor} · {room.name}</option>)}
        </select>
      </Field>
      <Field label="Condition">
        <select name="condition" defaultValue={asset.condition ?? "unknown"}>
          <option value="unknown">Unknown</option>
          <option value="good">Good</option>
          <option value="fair">Fair</option>
          <option value="poor">Poor</option>
        </select>
      </Field>
    </div>
  </Editor>;
}

function countLabel(count: number) {
  return `${count} ${count === 1 ? "item" : "items"}`;
}

export function RoomsView(props: ViewProps) {
  const { property, workspace, pending, submit } = props;
  const canWrite = workspace.access?.role !== "viewer";
  const owner = workspace.access?.role === "owner";
  const rooms = forProperty(workspace.rooms, property.id);
  const assets = forProperty(workspace.assets, property.id).filter(asset => !asset.retiredOn);
  const [selected, setSelected] = useState("");
  const [placement, setPlacement] = useState("");
  const [search, setSearch] = useState("");
  const floors = [...new Set(rooms.map(room => room.floor))];
  const unmatched = assets.filter(asset => !asset.roomId);
  const room = selected === unassigned && unmatched.length ? undefined :
    rooms.find(item => item.id === selected) ?? rooms[0];
  const equipment = assets.filter(asset => asset.roomId === room?.id);
  const assignment = assets.find(item => item.id === placement) ?? equipment[0] ?? unmatched[0] ?? assets[0];
  const active = sortTasks(forProperty(workspace.tasks, property.id).filter(task => task.status === "open"));
  const history = forProperty(workspace.history, property.id).sort((a, b) => b.completedOn.localeCompare(a.completedOn));
  const today = localDay(property.timeZone);
  const query = search.trim().toLowerCase();
  const matches = assets.filter(asset =>
    [asset.name, asset.category, asset.model, asset.serialNumber, asset.location].some(value => value?.toLowerCase().includes(query)));
  const visible = rooms.filter(item => !query || [item.floor, item.name].some(value => value.toLowerCase().includes(query)) ||
    matches.some(asset => asset.roomId === item.id));

  function select(id: string) {
    setSelected(id);
    setPlacement("");
  }

  return (
    <div className="stack rooms-view">
      <div className="room-columns">
        <section className="panel">
          <div className="section-heading">
            <h2>Rooms &amp; floors</h2>
            <span className="badge">{rooms.length} {rooms.length === 1 ? "room" : "rooms"} · {countLabel(assets.length)}</span>
          </div>
          {rooms.length > 0 && <input type="search" aria-label="Find a room or equipment" value={search}
            onChange={event => setSearch(event.target.value)} placeholder="Find a room, model or equipment" />}
          {!rooms.length && <p className="muted">Group equipment by room, floor or outdoor area.</p>}
          {query && !visible.length && !matches.length && <p className="muted">No matching rooms or equipment.</p>}
          <div className="floor-map">
            {floors.map(floor => {
              const onFloor = visible.filter(item => item.floor === floor);
              if (!onFloor.length) return null;
              return <div key={floor}>
                <h3>{floor}</h3>
                <div className="floor-grid">
                  {onFloor.map(item => {
                    const contents = assets.filter(asset => asset.roomId === item.id);
                    const issues = contents.filter(asset => asset.condition === "poor").length;
                    return <button key={item.id} type="button" className="room-tile" aria-pressed={room?.id === item.id}
                      onClick={() => select(item.id)}>
                      <strong>{item.name}</strong>
                      <span>{countLabel(contents.length)}</span>
                      {issues > 0 && <span className="attention badge">{issues} in poor condition</span>}
                    </button>;
                  })}
                </div>
              </div>;
            })}
            {unmatched.length > 0 && (!query || matches.some(asset => !asset.roomId)) &&
              <button type="button" className="room-tile loose" aria-pressed={!room} onClick={() => select(unassigned)}>
                <strong>Unassigned</strong><span>{countLabel(unmatched.length)}</span>
              </button>}
          </div>
          {canWrite && <details open={!rooms.length || undefined}>
            <summary>Add a room</summary>
            <RoomEditor {...props} floors={floors} />
          </details>}
        </section>

        <div className="stack">
          <section className="panel room-inspector" aria-label="Selected room">
            <div className="section-heading">
              <div><p className="muted small">{room?.floor ?? "Property inventory"}</p>
                <h2>{room?.name ?? "Unassigned equipment"}</h2></div>
              <span className="badge">{countLabel(equipment.length)}</span>
            </div>
            {equipment.length === 0 && <p className="muted">This room has no equipment yet.</p>}
            {equipment.map(asset => {
              const next = active.find(task => task.assetId === asset.id);
              const last = history.find(entry => entry.assetId === asset.id);
              return <article className="room-record" key={asset.id}>
                <div className="section-heading">
                  <h3>{asset.name}</h3>
                  <span className={`badge condition ${asset.condition === "poor" || asset.condition === "fair" ? "attention" : ""}`}>
                    {asset.condition ?? "Unknown"}
                  </span>
                </div>
                <p className="muted small">{[asset.category, asset.manufacturer, asset.model].filter(Boolean).join(" · ")}</p>
                <dl className="definition-list small">
                  {asset.location !== room?.name && <><dt>Location</dt><dd>{asset.location}</dd></>}
                  <dt>Last work</dt><dd>{last ? displayDate(last.completedOn) : "No recorded work"}</dd>
                  {asset.warrantyExpiresOn && <><dt>Warranty ends</dt><dd>{displayDate(asset.warrantyExpiresOn)}</dd></>}
                  {next && <><dt>Next task</dt><dd className={next.dueOn < today ? "overdue" : ""}>
                    {next.title} · {displayDate(next.dueOn)}</dd></>}
                </dl>
              </article>;
            })}
            {room && canWrite && <details key={room.id}>
              <summary>Edit room</summary>
              <RoomEditor {...props} room={room} floors={floors} />
              {owner && <button className="text-button danger" disabled={pending} type="button" onClick={async () => {
                if (window.confirm(`Remove ${room.name}? Its equipment will become unassigned and keep its history.`)) {
                  if (await submit({ type: "removeRoom", propertyId: property.id, roomId: room.id }, "Room removed.")) {
                    select(unassigned);
                  }
                }
              }}>Remove room</button>}
            </details>}
          </section>
          {canWrite && assets.length > 0 && assignment && <section className="panel">
            <h2>Place equipment</h2>
            <Field label="Equipment to move">
              <select value={assignment.id} onChange={event => setPlacement(event.target.value)}>
                {assets.map(asset => <option key={asset.id} value={asset.id}>{asset.name} · {equipmentLocation(asset, rooms)}</option>)}
              </select>
            </Field>
            <Placement key={[assignment.id, assignment.roomId, assignment.condition].join(":")} {...props} asset={assignment}
              rooms={rooms} onPlaced={select} />
          </section>}
        </div>
      </div>
    </div>
  );
}
