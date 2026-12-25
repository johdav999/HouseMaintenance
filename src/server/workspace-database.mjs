import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const schemaVersion = "2";
export const schemaKey = "schema-version";
export const initializedKey = "workspace-initialized";

/** @typedef {{ sqlitePath: string } | { postgresUrl: string }} DatabaseConfig */
/** @typedef {string | number | Uint8Array | null} SqlValue */
/** @typedef {Record<string, unknown>} Row */
/** @typedef {{ all: (sql: string, ...values: SqlValue[]) => Promise<Row[]>, run: (sql: string, ...values: SqlValue[]) => Promise<number>, exec: (sql: string) => Promise<void> }} Transaction */

/** @returns {DatabaseConfig} */
export function workspaceDatabaseConfig() {
  const { HOUSEMAINTENANCE_DB_PATH: sqlitePath, HOUSEMAINTENANCE_DATABASE_URL: postgresUrl } = process.env;
  if (sqlitePath && postgresUrl) {
    throw new Error("Configure either HOUSEMAINTENANCE_DB_PATH or HOUSEMAINTENANCE_DATABASE_URL.");
  }
  if (postgresUrl) {
    if (!/^postgres(?:ql)?:\/\//i.test(postgresUrl)) throw new Error("Use a PostgreSQL connection URL.");
    return { postgresUrl };
  }
  if (sqlitePath && !isAbsolute(sqlitePath)) throw new Error("HOUSEMAINTENANCE_DB_PATH must be absolute.");
  return { sqlitePath: sqlitePath || resolve(".data", "workspace.sqlite") };
}

/**
 * A SQLite transaction awaits the same calls as PostgreSQL. Serialize the
 * synchronous SQLite lock acquisition so it cannot block its own process.
 * @type {typeof globalThis & { houseMaintenanceSqliteQueue?: Promise<void>, houseMaintenancePostgresPools?: Map<string, import("pg").Pool> }}
 */
const databaseRuntime = globalThis;

/** @template T @param {() => Promise<T>} work */
function enqueueSqlite(work) {
  const result = (databaseRuntime.houseMaintenanceSqliteQueue ?? Promise.resolve()).then(work);
  databaseRuntime.houseMaintenanceSqliteQueue = result.then(() => undefined, () => undefined);
  return result;
}

/**
 * @template T
 * @param {(database: Transaction) => T | Promise<T>} action
 * @param {DatabaseConfig} config
 * @returns {Promise<T>}
 */
export function withDatabaseTransaction(action, config = workspaceDatabaseConfig()) {
  if ("postgresUrl" in config) return postgresTransaction(config.postgresUrl, action);
  return enqueueSqlite(() => sqliteTransaction(config.sqlitePath, action));
}

/** @template T @param {string} path @param {(database: Transaction) => T | Promise<T>} action */
async function sqliteTransaction(path, action) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const connection = new DatabaseSync(path);
  /** @type {Transaction} */
  const database = {
    all: async (sql, ...values) => connection.prepare(sql).all(...values),
    run: async (sql, ...values) => Number(connection.prepare(sql).run(...values).changes),
    exec: async (sql) => connection.exec(sql),
  };
  try {
    connection.exec("PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; BEGIN IMMEDIATE;");
    const result = await migrateAndRun(database, "sqlite", action);
    await database.exec("COMMIT");
    return result;
  } finally {
    connection.close();
  }
}

// Each request may authorize a user, load documents and change records. Reuse
// local connections across these transactions, including across Next route chunks.
/** @param {string} postgresUrl */
async function borrowPostgresConnection(postgresUrl) {
  const { Pool } = await import("pg");
  const pools = databaseRuntime.houseMaintenancePostgresPools ??= new Map();
  let pool = pools.get(postgresUrl);
  if (!pool) {
    pool = new Pool({ connectionString: postgresUrl, connectionTimeoutMillis: 10_000,
      max: 4, idleTimeoutMillis: 20_000, allowExitOnIdle: true });
    pool.on("error", () => console.error("An idle PostgreSQL connection was dropped."));
    pools.set(postgresUrl, pool);
  }
  try {
    return await pool.connect();
  } catch (error) {
    throw new Error("Unable to connect to the configured PostgreSQL database.", { cause: error });
  }
}

/** @template T @param {string} postgresUrl @param {(database: Transaction) => T | Promise<T>} action */
async function postgresTransaction(postgresUrl, action) {
  const connection = await borrowPostgresConnection(postgresUrl);
  /** @type {Transaction} */
  const database = {
    all: async (sql, ...values) => (await connection.query(postgresPlaceholders(sql), values)).rows,
    run: async (sql, ...values) => (await connection.query(postgresPlaceholders(sql), values)).rowCount ?? 0,
    exec: async (sql) => { await connection.query(sql); },
  };
  let discard = false;
  try {
    // All app transactions and restores take this lock in the connected database.
    await database.exec("BEGIN; SET LOCAL lock_timeout = '10s'; SELECT pg_advisory_xact_lock(884582, 1);");
    const result = await migrateAndRun(database, "postgres", action);
    await database.exec("COMMIT");
    return result;
  } catch (error) {
    try { await database.exec("ROLLBACK"); } catch { discard = true; }
    throw error;
  } finally {
    connection.release(discard);
  }
}

/** @param {string} sql */
function postgresPlaceholders(sql) {
  let index = 0;
  return sql.replace(/\?/g, () => `$${++index}`);
}

/** @template T @param {Transaction} database @param {"sqlite" | "postgres"} engine @param {(database: Transaction) => T | Promise<T>} action */
async function migrateAndRun(database, engine, action) {
  const strict = engine === "sqlite" ? " STRICT" : "";
  await database.exec(`CREATE TABLE IF NOT EXISTS workspace_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL)${strict}`);
  const [version] = await database.all("SELECT value FROM workspace_metadata WHERE key = ?", schemaKey);
  if (version?.value === schemaVersion) return action(database);
  if (version && (version.value !== "1" || engine !== "sqlite")) {
    throw new Error("Unsupported workspace database schema version.");
  }

  const binary = engine === "sqlite" ? "BLOB" : "BYTEA";
  const jsonCheck = engine === "sqlite" ? "json_valid(payload)" : "payload::json IS NOT NULL";
  await database.exec(`
    CREATE TABLE IF NOT EXISTS workspace_properties (
      id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK (${jsonCheck}), position INTEGER NOT NULL
    )${strict};
    CREATE TABLE IF NOT EXISTS workspace_records (
      kind TEXT NOT NULL,
      id TEXT NOT NULL,
      property_id TEXT NOT NULL REFERENCES workspace_properties(id),
      payload TEXT NOT NULL CHECK (${jsonCheck}),
      position INTEGER NOT NULL,
      PRIMARY KEY(kind, id)
    )${strict};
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
      file ${binary} NOT NULL CHECK (length(file) = size)
    )${strict};
    CREATE INDEX IF NOT EXISTS workspace_attachments_scope ON workspace_attachments(property_id, asset_id);
  `);
  if (engine === "sqlite") {
    // The v1 schema could exist before its first workspace read or seed.
    for (const table of ["workspace_properties", "workspace_records"]) {
      const columns = await database.all(`PRAGMA table_info(${table})`);
      if (columns.some(({ name }) => name === "position")) continue;
      await database.exec(`ALTER TABLE ${table} ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
        UPDATE ${table} SET position = rowid;`);
    }
  }
  await database.exec("CREATE INDEX IF NOT EXISTS workspace_records_order ON workspace_records(kind, position)");
  if (version?.value === "1") await putMetadata(database, initializedKey, "1");
  await putMetadata(database, schemaKey, schemaVersion);
  return action(database);
}

/** @param {Transaction} database @returns {Promise<Map<string, string>>} */
export async function readMetadata(database) {
  const rows = await database.all("SELECT key, value FROM workspace_metadata ORDER BY key");
  return new Map(rows.map(({ key, value }) => [String(key), String(value)]));
}

/** @param {Transaction} database @param {string} key @param {string} value */
export function putMetadata(database, key, value) {
  return database.run("INSERT INTO workspace_metadata(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
}
