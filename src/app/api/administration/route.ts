import type { Administration } from "../../../domain/administration";
import { readCommand } from "../../../server/household";
import { accounts } from "../../../server/household-credentials";
import { accountActivity, changeSubscription, subscriptionKey, subscriptionSummary } from "../../../server/subscription";
import { workspaceDocumentLimit, workspaceQuota } from "../../../server/workspace-attachments";
import { accessFailure, checkAccountTransport, noCache, resolveAccess } from "../../../server/workspace-auth";
import { putMetadata, readMetadata, withDatabaseTransaction } from "../../../server/workspace-database.mjs";
import { WorkspaceError } from "../../../server/workspace-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function administration(request: Request, change: boolean) {
  try {
    checkAccountTransport(request);
    if (request.headers.has("authorization")) throw new WorkspaceError("Use the owner's browser session.", 403);
    const input = change ? await readCommand(request, 2048) : undefined;
    const result = await withDatabaseTransaction(async database => {
      const metadata = await readMetadata(database);
      const access = resolveAccess(request, metadata, "owner");
      if (access.mode !== "account") throw new WorkspaceError("Create the owner account first.", 409);
      const updated = input && changeSubscription(metadata, input, access.name);
      if (updated?.serialized) await putMetadata(database, subscriptionKey, updated.serialized);
      const [row] = await database.all(`
        SELECT
          (SELECT COUNT(*) FROM workspace_properties) AS homes,
          (SELECT COUNT(*) FROM workspace_records WHERE kind = 'assets') AS equipment,
          (SELECT COUNT(*) FROM workspace_records WHERE kind = 'sensorConnections') AS sensors,
          COUNT(*) AS documents, COALESCE(SUM(size), 0) AS bytes
        FROM workspace_attachments
      `);
      const members = accounts(metadata);
      return {
        subscription: updated?.subscription ?? subscriptionSummary(metadata),
        activity: accountActivity(metadata),
        usage: {
          members: members.length, devices: members.filter(user => user.deviceDigest).length,
          properties: Number(row.homes), equipment: Number(row.equipment), sensors: Number(row.sensors),
          documents: Number(row.documents), bytes: Number(row.bytes), maxBytes: workspaceQuota,
          maxDocuments: workspaceDocumentLimit,
        },
      } satisfies Administration;
    });
    return Response.json(result, { headers: noCache });
  } catch (error) {
    return accessFailure(error);
  }
}

export function GET(request: Request) {
  return administration(request, false);
}

export function POST(request: Request) {
  return administration(request, true);
}
