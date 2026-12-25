import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Workspace } from "../domain/workspace";
import { applyWorkspaceCommand } from "./workspace-commands";
import { projectWorkspace } from "./workspace-planning";
import { demoWorkspace, emptyWorkspace } from "./workspace-seed";

const collections = ["assets", "tasks", "history", "expenses", "diagnoses", "requests", "readings", "alerts"] as const;

export function connectWorkspaceDatabase() {
  const configured = process.env.HOUSEMAINTENANCE_DB_PATH;
  if (configured && !isAbsolute(configured)) {
    throw new Error("HOUSEMAINTENANCE_DB_PATH must be absolute.");
  }
  const path = configured ?? resolve(".data", "workspace.sqlite");
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const database = new DatabaseSync(path);
  try {
    database.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS workspace_metadata (
        key TEXT PRIMARY KEY, value TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS workspace_properties (
        id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK (json_valid(payload))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS workspace_records (
        kind TEXT NOT NULL,
        id TEXT NOT NULL,
        property_id TEXT NOT NULL REFERENCES workspace_properties(id),
        payload TEXT NOT NULL CHECK (json_valid(payload)),
        PRIMARY KEY(kind, id)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS workspace_records_scope ON workspace_records(property_id, kind);
      CREATE TABLE IF NOT EXISTS workspace_attachments (
        id TEXT PRIMARY KEY,
        property_id TEXT NOT NULL REFERENCES workspace_properties(id),
        asset_id TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('manual', 'warranty', 'invoice', 'other')),
        name TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        size INTEGER NOT NULL CHECK (size > 0 AND size <= 8388608),
        created_at TEXT NOT NULL,
        file BLOB NOT NULL CHECK (length(file) = size)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS workspace_attachments_scope ON workspace_attachments(property_id, asset_id);
    `);
    return database;
  } catch (error) {
    database.close();
    throw error;
  }
}

function load(database: DatabaseSync) {
  const workspace = emptyWorkspace();
  workspace.properties = database.prepare("SELECT payload FROM workspace_properties ORDER BY rowid").all()
    .map((row) => JSON.parse(String(row.payload)));
  const records = database.prepare("SELECT payload FROM workspace_records WHERE kind = ? ORDER BY rowid");
  for (const kind of collections) {
    workspace[kind] = records.all(kind).map((row) => JSON.parse(String(row.payload)));
  }
  return workspace;
}

function persist(database: DatabaseSync, original: Workspace, updated: Workspace) {
  const putProperty = database.prepare(`
    INSERT INTO workspace_properties(id, payload) VALUES (?, ?)
    ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
  `);
  const originalProperties = new Map(original.properties.map((item) => [item.id, JSON.stringify(item)]));
  for (const property of updated.properties) {
    const payload = JSON.stringify(property);
    if (originalProperties.get(property.id) !== payload) putProperty.run(property.id, payload);
  }

  const put = database.prepare(`
    INSERT INTO workspace_records(kind, id, property_id, payload) VALUES (?, ?, ?, ?)
    ON CONFLICT(kind, id) DO UPDATE SET payload = excluded.payload
  `);
  const remove = database.prepare("DELETE FROM workspace_records WHERE kind = ? AND id = ?");
  for (const kind of collections) {
    const previous = new Map(original[kind].map((item) => [item.id, JSON.stringify(item)]));
    for (const record of updated[kind]) {
      const payload = JSON.stringify(record);
      if (previous.get(record.id) !== payload) put.run(kind, record.id, record.propertyId, payload);
      previous.delete(record.id);
    }
    for (const id of previous.keys()) remove.run(kind, id);
  }
}

function transaction(change?: { command: unknown }) {
  const database = connectWorkspaceDatabase();
  try {
    database.exec("BEGIN IMMEDIATE");
    const initialized = database.prepare("SELECT value FROM workspace_metadata WHERE key = 'schema-version'").get();
    if (!initialized) {
      if (process.env.HOUSEMAINTENANCE_DEMO !== "0") persist(database, emptyWorkspace(), demoWorkspace());
      database.prepare("INSERT INTO workspace_metadata(key, value) VALUES ('schema-version', '1')").run();
    } else if (initialized.value !== "1") {
      throw new Error("Unsupported workspace database schema version.");
    }
    const original = load(database);
    const workspace = change ? structuredClone(original) : original;
    if (change) {
      applyWorkspaceCommand(workspace, change.command);
      persist(database, original, workspace);
    }
    workspace.forecast = projectWorkspace(workspace);
    database.exec("COMMIT");
    return workspace;
  } finally {
    database.close();
  }
}

export function readWorkspace(): Workspace {
  return transaction();
}

export function writeWorkspace(command: unknown): Workspace {
  return transaction({ command });
}
