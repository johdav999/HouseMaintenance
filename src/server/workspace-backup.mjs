import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, link, mkdir, open, readFile, readdir, stat, unlink } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { initializedKey, putMetadata, readMetadata, schemaKey, schemaVersion,
  withDatabaseTransaction, workspaceDatabaseConfig } from "./workspace-database.mjs";

const archiveFormat = "housemaintenance-workspace";
const archiveVersion = 1;
const excludedMetadata = new Set([schemaKey, initializedKey, "household:sessions", "household:attempts"]);

function canRestoreMetadata(key) {
  return typeof key === "string" && !excludedMetadata.has(key) && !key.startsWith("sensor_ingest_digest:");
}

function portableMetadata(key, value) {
  if (key !== "household:accounts") return value;
  const users = JSON.parse(value);
  if (!Array.isArray(users)) throw invalidArchive();
  // An old archive must not reconnect devices that the household later revoked.
  for (const user of users) delete user.deviceDigest;
  return JSON.stringify(users);
}
const rollingFilename = /^housemaintenance-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9-]{36}\.json$/;

/** @param {string} filename @param {import('./workspace-database.mjs').DatabaseConfig} config */
export async function backupWorkspace(filename, config = workspaceDatabaseConfig()) {
  if ("sqlitePath" in config && !(await stat(config.sqlitePath)).isFile()) throw new Error("The SQLite workspace file does not exist.");
  const archive = await withDatabaseTransaction(async (database) => {
    const metadata = await readMetadata(database);
    if (!metadata.has(initializedKey)) throw new Error("The source workspace has not been initialized.");
    const properties = await database.all("SELECT id, payload, position FROM workspace_properties ORDER BY position, id");
    const records = await database.all("SELECT kind, id, property_id, payload, position FROM workspace_records ORDER BY kind, position, id");
    const attachments = await database.all(`SELECT id, property_id, asset_id, type, name, mime_type, size, created_at, file
      FROM workspace_attachments ORDER BY id`);
    return {
      format: archiveFormat,
      version: archiveVersion,
      schemaVersion,
      createdAt: new Date().toISOString(),
      metadata: [...metadata].filter(([key]) => canRestoreMetadata(key))
        .map(([key, value]) => [key, portableMetadata(key, value)]),
      properties,
      records,
      attachments: attachments.map(({ file, ...metadata }) => {
        const bytes = Buffer.from(/** @type {Uint8Array} */ (file));
        return { ...metadata, file: bytes.toString("base64"), sha256: digest(bytes) };
      }),
    };
  }, config);
  await writeArchive(resolve(filename), JSON.stringify(archive));
}

/** @param {string} filename @param {string} contents */
async function writeArchive(filename, contents) {
  await mkdir(dirname(filename), { recursive: true, mode: 0o700 });
  const temporary = `${filename}.${randomUUID()}.tmp`;
  const handle = await open(temporary, "wx", 0o600);
  try {
    try {
      await handle.writeFile(contents, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    // Publish the completed file atomically without replacing an earlier backup.
    try {
      await link(temporary, filename);
    } catch (error) {
      if (!["EPERM", "EACCES", "ENOTSUP", "ENOSYS", "EXDEV"].includes(error.code)) throw error;
      await copyFile(temporary, filename, constants.COPYFILE_EXCL);
    }
  } finally {
    await unlink(temporary);
  }
}

/** @param {string} directory @param {number} keep @param {import('./workspace-database.mjs').DatabaseConfig} config */
export async function rotateWorkspaceBackups(directory, keep, config = workspaceDatabaseConfig()) {
  if (!Number.isSafeInteger(keep) || keep < 1) throw new Error("Backup retention must be a positive whole number.");
  const timestamp = new Date().toISOString().replaceAll(/[:.]/g, "-");
  const filename = resolve(directory, `housemaintenance-${timestamp}-${randomUUID()}.json`);
  await backupWorkspace(filename, config);
  const entries = await readdir(directory, { withFileTypes: true });
  const backups = entries.filter((entry) => entry.isFile() && rollingFilename.test(entry.name))
    .map((entry) => entry.name).sort().reverse();
  for (const expired of backups.slice(keep)) await unlink(join(directory, expired));
  return filename;
}

/** @param {string} filename @param {import('./workspace-database.mjs').DatabaseConfig} config */
export async function restoreWorkspace(filename, config = workspaceDatabaseConfig()) {
  const archive = validateArchive(await readFile(filename, "utf8"));
  await withDatabaseTransaction(async (database) => {
    const metadata = await readMetadata(database);
    const [existing] = await database.all(`SELECT 1 WHERE EXISTS (SELECT 1 FROM workspace_properties)
      OR EXISTS (SELECT 1 FROM workspace_records) OR EXISTS (SELECT 1 FROM workspace_attachments)`);
    if (existing || metadata.size !== 1 || !metadata.has(schemaKey)) {
      throw new Error("Restore requires a fresh workspace database. Choose a new SQLite path or an empty PostgreSQL database.");
    }
    for (const { id, payload, position } of archive.properties) {
      await database.run("INSERT INTO workspace_properties(id, payload, position) VALUES (?, ?, ?)", id, payload, position);
    }
    for (const { kind, id, property_id, payload, position } of archive.records) {
      await database.run("INSERT INTO workspace_records(kind, id, property_id, payload, position) VALUES (?, ?, ?, ?, ?)",
        kind, id, property_id, payload, position);
    }
    for (const { id, property_id, asset_id, type, name, mime_type, size, created_at, file } of archive.attachments) {
      const restored = await database.run(`
        INSERT INTO workspace_attachments(id, property_id, asset_id, type, name, mime_type, size, created_at, file)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM workspace_records WHERE kind = 'assets' AND id = ? AND property_id = ?)
      `, id, property_id, asset_id, type, name, mime_type, size, created_at, file, asset_id, property_id);
      if (!restored) throw invalidArchive();
    }
    for (const [key, value] of archive.metadata) {
      if (canRestoreMetadata(key)) await putMetadata(database, key, portableMetadata(key, value));
    }
    await putMetadata(database, initializedKey, "1");
  }, config);
  return {
    properties: archive.properties.length,
    records: archive.records.length,
    attachments: archive.attachments.length,
    bytes: archive.attachments.reduce((total, item) => total + item.size, 0),
  };
}

/** Exercise the real restore path without touching the configured workspace. @param {string} filename */
export function verifyWorkspaceBackup(filename) {
  return restoreWorkspace(filename, { sqlitePath: ":memory:" });
}

/** @param {Uint8Array} value */
function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function invalidArchive() {
  return new Error("Invalid or damaged HouseMaintenance backup.");
}

/** @param {string} contents */
function validateArchive(contents) {
  let archive;
  try {
    archive = JSON.parse(contents);
  } catch {
    throw invalidArchive();
  }
  if (archive?.format !== archiveFormat || archive.version !== archiveVersion || archive.schemaVersion !== schemaVersion) {
    throw new Error("Unsupported HouseMaintenance backup format or schema version.");
  }
  const { metadata, properties, records, attachments } = archive;
  if (![metadata, properties, records, attachments].every(Array.isArray) || !metadata.every((/** @type {unknown} */ entry) =>
    Array.isArray(entry) && entry.length === 2 && typeof entry[0] === "string" && typeof entry[1] === "string")) {
    throw invalidArchive();
  }
  if (new Map(metadata).size !== metadata.length) throw invalidArchive();
  for (const row of properties) validatePayload(row);
  for (const row of records) {
    if (typeof row?.kind !== "string" || typeof row.property_id !== "string") throw invalidArchive();
    validatePayload(row, row.property_id);
  }
  for (const row of attachments) {
    if (!row || ![row.id, row.property_id, row.asset_id, row.type, row.name, row.mime_type, row.created_at, row.file]
      .every((field) => typeof field === "string") || !Number.isInteger(row.size) || row.size < 1 || row.size > 8388608 ||
      row.file.length !== 4 * Math.ceil(row.size / 3)) throw invalidArchive();
    const bytes = Buffer.from(row.file, "base64");
    if (bytes.length !== row.size || digest(bytes) !== row.sha256) throw invalidArchive();
    row.file = bytes;
  }
  return { metadata, properties, records, attachments };
}

/** @param {{ id?: unknown, payload?: unknown, position?: number }} row @param {string} [propertyId] */
function validatePayload(row, propertyId) {
  if (typeof row?.id !== "string" || typeof row.payload !== "string" || !Number.isSafeInteger(row.position) ||
    /** @type {number} */ (row.position) < 1) throw invalidArchive();
  let payload;
  try {
    payload = JSON.parse(row.payload);
  } catch {
    throw invalidArchive();
  }
  if (payload?.id !== row.id || (propertyId !== undefined && payload.propertyId !== propertyId)) throw invalidArchive();
}
