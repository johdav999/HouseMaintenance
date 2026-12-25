import { schemaKey, schemaVersion, withDatabaseTransaction } from "../../../server/workspace-database.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let lastCheck = 0;
let active: Promise<boolean> | undefined;
let ready = false;

// Keep liveness independent of SQL, and coalesce concurrent readiness requests.
async function checkDatabase() {
  if (active) return active;
  if (Date.now() - lastCheck < 3000) return ready;
  active = withDatabaseTransaction(async database => {
    const [row] = await database.all("SELECT value FROM workspace_metadata WHERE key = ?", schemaKey);
    return row?.value === schemaVersion;
  }).catch(() => false);
  ready = await active;
  lastCheck = Date.now();
  active = undefined;
  return ready;
}

export async function GET() {
  const ok = await checkDatabase().catch(() => false);
  return Response.json({ status: ok ? "ready" : "unavailable" }, {
    status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" },
  });
}
