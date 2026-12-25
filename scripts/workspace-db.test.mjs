import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { backupWorkspace, restoreWorkspace, rotateWorkspaceBackups, verifyWorkspaceBackup } from "../src/server/workspace-backup.mjs";
import { initializedKey, readMetadata, schemaKey, schemaVersion, withDatabaseTransaction } from "../src/server/workspace-database.mjs";

const document = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x00, 0xff, 0xfe, 0x0d, 0x0a]);
const accounts = '[{"id":"test-owner","role":"owner"}]';
const deviceAccounts = '[{"id":"test-owner","role":"owner","deviceDigest":"test-device-to-omit"}]';

function legacyWorkspace(path) {
  const database = new DatabaseSync(path);
  try {
    database.exec(`
      CREATE TABLE workspace_metadata (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
      CREATE TABLE workspace_properties (id TEXT PRIMARY KEY, payload TEXT NOT NULL CHECK (json_valid(payload))) STRICT;
      CREATE TABLE workspace_records (
        kind TEXT NOT NULL, id TEXT NOT NULL, property_id TEXT NOT NULL REFERENCES workspace_properties(id),
        payload TEXT NOT NULL CHECK (json_valid(payload)), PRIMARY KEY(kind, id)
      ) STRICT;
      CREATE TABLE workspace_attachments (
        id TEXT PRIMARY KEY, property_id TEXT NOT NULL REFERENCES workspace_properties(id), asset_id TEXT NOT NULL,
        type TEXT NOT NULL CHECK (type IN ('manual', 'warranty', 'invoice', 'other')), name TEXT NOT NULL,
        mime_type TEXT NOT NULL, size INTEGER NOT NULL CHECK (size > 0 AND size <= 8388608),
        created_at TEXT NOT NULL, file BLOB NOT NULL CHECK (length(file) = size)
      ) STRICT;
      INSERT INTO workspace_metadata(key, value) VALUES ('schema-version', '1'),
        ('sensor_ingest_digest:test-sensor', 'test-sensor-to-omit'), ('household:subscription', '{"revision":4}'),
        ('household:sessions', 'test-session-to-omit'), ('household:attempts', 'test-attempt-to-omit'), ('test:other', 'preserve');
      INSERT INTO workspace_properties(id, payload) VALUES
        ('z-home', '{"id":"z-home","name":"Ångström"}'), ('a-home', '{"id":"a-home","name":"Other"}');
      INSERT INTO workspace_records(kind, id, property_id, payload) VALUES
        ('assets', 'z-asset', 'z-home', '{"id":"z-asset","propertyId":"z-home"}'),
        ('assets', 'a-asset', 'z-home', '{"id":"a-asset","propertyId":"z-home"}');
    `);
    database.prepare("INSERT INTO workspace_metadata(key, value) VALUES ('household:accounts', ?)").run(deviceAccounts);
    database.prepare(`INSERT INTO workspace_attachments(id, property_id, asset_id, type, name, mime_type, size, created_at, file)
      VALUES ('legacy-pdf', 'z-home', 'z-asset', 'manual', 'Mätare.pdf', 'application/pdf', ?, '2026-01-01T00:00:00.000Z', ?)`)
      .run(document.length, document);
  } finally {
    database.close();
  }
}

async function assertWorkspace(config, restored) {
  await withDatabaseTransaction(async (database) => {
    const metadata = await readMetadata(database);
    assert.equal(metadata.get(schemaKey), schemaVersion);
    assert.equal(metadata.get(initializedKey), "1");
    assert.equal(metadata.get("household:accounts"), restored ? accounts : deviceAccounts);
    assert.equal(metadata.get("test:other"), "preserve");
    assert.equal(metadata.has("household:sessions"), !restored);
    assert.equal(metadata.has("sensor_ingest_digest:test-sensor"), !restored);
    assert.equal(metadata.get("household:subscription"), '{"revision":4}');
    assert.equal(metadata.has("household:attempts"), !restored);
    const properties = await database.all("SELECT id, payload FROM workspace_properties ORDER BY position, id");
    assert.deepEqual(properties.map(({ id }) => id), ["z-home", "a-home"]);
    assert.equal(JSON.parse(properties[0].payload).name, "Ångström");
    const records = await database.all("SELECT id FROM workspace_records WHERE kind = ? ORDER BY position, id", "assets");
    assert.deepEqual(records.map(({ id }) => id), ["z-asset", "a-asset"]);
    const [attachment] = await database.all("SELECT * FROM workspace_attachments WHERE id = ?", "legacy-pdf");
    assert.equal(attachment.property_id, "z-home");
    assert.equal(attachment.asset_id, "z-asset");
    assert.equal(attachment.mime_type, "application/pdf");
    assert.equal(attachment.name, "Mätare.pdf");
    assert.equal(attachment.type, "manual");
    assert.equal(attachment.created_at, "2026-01-01T00:00:00.000Z");
    assert.equal(attachment.size, document.length);
    assert.deepEqual(Buffer.from(attachment.file), document);
  }, config);
}

test("migrates a SQLite v1 workspace and round-trips its ordered records, metadata, and attachment bytes", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "housemaintenance-db-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const sqlite = { sqlitePath: join(directory, "v1.sqlite") };
  const freshSqlite = { sqlitePath: join(directory, "new.sqlite") };
  const archive = join(directory, "workspace.json");
  legacyWorkspace(sqlite.sqlitePath);
  await assertWorkspace(sqlite, false);

  await backupWorkspace(archive, sqlite);
  const contents = await readFile(archive, "utf8");
  assert.deepEqual(await verifyWorkspaceBackup(archive), {
    properties: 2, records: 2, attachments: 1, bytes: document.length,
  });
  assert.doesNotMatch(contents, /test-session-to-omit|test-attempt-to-omit|test-device-to-omit|test-sensor-to-omit|sensor_ingest_digest/);
  await assert.rejects(backupWorkspace(archive, sqlite), { code: "EEXIST" });
  assert.equal(await readFile(archive, "utf8"), contents);
  await assert.rejects(restoreWorkspace(archive, sqlite), /fresh workspace database/);
  await assertWorkspace(sqlite, false);

  const damaged = join(directory, "damaged.json");
  const altered = JSON.parse(contents);
  altered.attachments[0].sha256 = "corrupt";
  await writeFile(damaged, JSON.stringify(altered));
  await assert.rejects(verifyWorkspaceBackup(damaged), /damaged HouseMaintenance backup/);
  await assert.rejects(restoreWorkspace(damaged, freshSqlite), /damaged HouseMaintenance backup/);

  const brokenReferences = join(directory, "broken-references.json");
  const broken = JSON.parse(contents);
  broken.records[0].property_id = "missing-property";
  broken.records[0].payload = JSON.stringify({ id: broken.records[0].id, propertyId: "missing-property" });
  await writeFile(brokenReferences, JSON.stringify(broken));
  await assert.rejects(verifyWorkspaceBackup(brokenReferences), /FOREIGN KEY/);
  await assert.rejects(restoreWorkspace(brokenReferences, freshSqlite), /FOREIGN KEY/);
  const olderExport = join(directory, "previous-export.json");
  const previous = JSON.parse(contents);
  previous.metadata.push(["sensor_ingest_digest:test-sensor", "revoked-key"]);
  await writeFile(olderExport, JSON.stringify(previous));
  await restoreWorkspace(olderExport, freshSqlite);
  await assertWorkspace(freshSqlite, true);
  await assert.rejects(restoreWorkspace(archive, freshSqlite), /fresh workspace database/);

  await rotateWorkspaceBackups(directory, 2, freshSqlite);
  await rotateWorkspaceBackups(directory, 2, freshSqlite);
  await rotateWorkspaceBackups(directory, 2, freshSqlite);
  assert.equal((await readdir(directory)).filter((name) => name.startsWith("housemaintenance-")).length, 2);
  assert.equal(await readFile(archive, "utf8"), contents);

  const postgresUrl = process.env.HOUSEMAINTENANCE_TEST_POSTGRES_URL;
  await t.test("imports SQLite into PostgreSQL and restores a PostgreSQL backup to SQLite", { skip: !postgresUrl }, async () => {
    const postgres = { postgresUrl };
    const secondArchive = join(directory, "postgres.json");
    const roundTripSqlite = { sqlitePath: join(directory, "round-trip.sqlite") };
    await assert.rejects(restoreWorkspace(brokenReferences, postgres), /foreign key/i);
    await restoreWorkspace(archive, postgres);
    await assertWorkspace(postgres, true);
    await backupWorkspace(secondArchive, postgres);
    const postgresArchive = JSON.parse(await readFile(secondArchive, "utf8"));
    const sqliteArchive = JSON.parse(contents);
    assert.deepEqual(postgresArchive.properties, sqliteArchive.properties);
    assert.deepEqual(postgresArchive.records, sqliteArchive.records);
    assert.deepEqual(postgresArchive.attachments, sqliteArchive.attachments);
    assert.deepEqual(postgresArchive.metadata, sqliteArchive.metadata);
    await restoreWorkspace(secondArchive, roundTripSqlite);
    await assertWorkspace(roundTripSqlite, true);
    await assert.rejects(restoreWorkspace(secondArchive, postgres), /fresh workspace database/);
  });
});

test("serializes concurrent SQLite writes and releases the lock on failure", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "housemaintenance-db-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const config = { sqlitePath: join(directory, "concurrent.sqlite") };
  const increment = () => withDatabaseTransaction(async (database) => {
    const [counter] = await database.all("SELECT value FROM workspace_metadata WHERE key = 'count'");
    const count = Number(counter?.value ?? 0) + 1;
    await database.run("INSERT INTO workspace_metadata(key, value) VALUES ('count', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", String(count));
    return count;
  }, config);
  const failed = withDatabaseTransaction(async (database) => {
    await database.run("INSERT INTO workspace_metadata(key, value) VALUES ('count', '100')");
    throw new Error("Rollback test");
  }, config);
  const results = Promise.all([increment(), increment(), increment()]);
  await assert.rejects(failed, /Rollback test/);
  assert.deepEqual(await results, [1, 2, 3]);
});
