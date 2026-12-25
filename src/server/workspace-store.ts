import type { ScopedRecord, Workspace } from "../domain/workspace";
import { applyWorkspaceCommand } from "./workspace-commands";
import { initializedKey, putMetadata, readMetadata, schemaKey, withDatabaseTransaction } from "./workspace-database.mjs";
import type { Transaction } from "./workspace-database.mjs";
import { projectWorkspace } from "./workspace-planning";
import { demoWorkspace, emptyWorkspace } from "./workspace-seed";

const collections = ["assets", "tasks", "history", "expenses", "diagnoses", "requests", "readings", "alerts",
  "rooms", "contractors", "conversations", "dismissedSuggestions", "documentApplications",
  "financeSettings", "financeBudgets", "financeProjects", "sensorSettings", "sensorConnections"] as const;

async function load(database: Transaction) {
  const workspace = emptyWorkspace();
  const properties = await database.all("SELECT payload FROM workspace_properties ORDER BY position, id");
  workspace.properties = properties.map(({ payload }) => JSON.parse(String(payload)));
  const records = await database.all("SELECT kind, payload FROM workspace_records ORDER BY kind, position, id");
  for (const record of records) {
    const kind = record.kind as typeof collections[number];
    if (collections.includes(kind)) (workspace[kind] as ScopedRecord[]).push(JSON.parse(String(record.payload)));
  }
  return workspace;
}

async function persist(database: Transaction, original: Workspace, updated: Workspace) {
  const originalProperties = new Map(original.properties.map((item) => [item.id, JSON.stringify(item)]));
  for (const property of updated.properties) {
    const payload = JSON.stringify(property);
    if (originalProperties.get(property.id) !== payload) {
      await database.run(`
        INSERT INTO workspace_properties(id, payload, position)
        VALUES (?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM workspace_properties))
        ON CONFLICT(id) DO UPDATE SET payload = excluded.payload
      `, property.id, payload);
    }
  }

  for (const kind of collections) {
    const previous = new Map(original[kind].map((item) => [item.id, JSON.stringify(item)]));
    for (const record of updated[kind]) {
      const payload = JSON.stringify(record);
      if (previous.get(record.id) !== payload) {
        await database.run(`
          INSERT INTO workspace_records(kind, id, property_id, payload, position)
          VALUES (?, ?, ?, ?, (SELECT COALESCE(MAX(position), 0) + 1 FROM workspace_records WHERE kind = ?))
          ON CONFLICT(kind, id) DO UPDATE SET property_id = excluded.property_id, payload = excluded.payload
        `, kind, record.id, record.propertyId, payload, kind);
      }
      previous.delete(record.id);
    }
    for (const id of previous.keys()) await database.run("DELETE FROM workspace_records WHERE kind = ? AND id = ?", kind, id);
  }
}

async function initialize(database: Transaction) {
  const metadata = await readMetadata(database);
  if (!metadata.has(initializedKey)) {
    if (process.env.HOUSEMAINTENANCE_DEMO !== "0") await persist(database, emptyWorkspace(), demoWorkspace());
    await putMetadata(database, initializedKey, "1");
  }
  metadata.delete(schemaKey);
  metadata.delete(initializedKey);
  return metadata;
}

type WorkspaceVerification = (workspace: Workspace, metadata: ReadonlyMap<string, string>) => void;

export function readWorkspace(verify?: WorkspaceVerification): Promise<Workspace> {
  return withDatabaseTransaction(async (database) => {
    const metadata = await initialize(database);
    const workspace = await load(database);
    verify?.(workspace, metadata);
    workspace.forecast = projectWorkspace(workspace);
    return workspace;
  });
}

export function writeWorkspaceChange(
  change: (workspace: Workspace, database: Transaction) => void | Promise<void>,
  verify?: WorkspaceVerification,
): Promise<Workspace> {
  return withDatabaseTransaction(async (database) => {
    const metadata = await initialize(database);
    const original = await load(database);
    verify?.(original, metadata);
    const updated = structuredClone(original);
    await change(updated, database);
    await persist(database, original, updated);
    updated.forecast = projectWorkspace(updated);
    return updated;
  });
}

export function writeWorkspace(command: unknown, verify?: WorkspaceVerification): Promise<Workspace> {
  return writeWorkspaceChange((workspace) => applyWorkspaceCommand(workspace, command), verify);
}

export function withWorkspaceMetadata<T>(
  fn: (metadata: Map<string, string>) => T,
  changeRecords?: (workspace: Workspace) => void,
): Promise<T> {
  return withDatabaseTransaction(async (database) => {
    const previous = await initialize(database);
    const metadata = new Map(previous);
    const result = fn(metadata);
    if (changeRecords) {
      const original = await load(database);
      const updated = structuredClone(original);
      changeRecords(updated);
      await persist(database, original, updated);
    }
    if (metadata.has(schemaKey) || metadata.has(initializedKey)) throw new Error("Workspace database metadata key is reserved.");
    for (const [key, value] of metadata) {
      if (previous.get(key) !== value) await putMetadata(database, key, value);
    }
    for (const key of previous.keys()) {
      if (!metadata.has(key)) await database.run("DELETE FROM workspace_metadata WHERE key = ?", key);
    }
    return result;
  });
}
