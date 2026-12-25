import { authorizeWorkspace } from "../../../server/workspace-auth";
import { readWorkspace, writeWorkspace } from "../../../server/workspace-store";
import { WorkspaceError } from "../../../server/workspace-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const noCache = { "Cache-Control": "no-store" };
function workspaceHeaders() {
  return { ...noCache, "X-Workspace-Access": process.env.HOUSEMAINTENANCE_ACCESS_TOKEN ? "protected" : "local" };
}

function workspaceFailure(error: unknown) {
  if (error instanceof WorkspaceError) {
    return Response.json({ error: error.message }, { status: error.status, headers: noCache });
  }
  console.error("Workspace storage operation failed", error instanceof Error ? error.name : "UnknownError");
  return Response.json({ error: "Workspace storage is unavailable." }, { status: 500, headers: noCache });
}

export function GET(request: Request) {
  const denial = authorizeWorkspace(request);
  if (denial) return denial;
  try {
    return Response.json(readWorkspace(), { headers: workspaceHeaders() });
  } catch (error) {
    return workspaceFailure(error);
  }
}

async function parseCommand(request: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new WorkspaceError("Use application/json for workspace commands.", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new WorkspaceError("A JSON command is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > 32_768) {
        await reader.cancel();
        throw new WorkspaceError("Workspace commands are limited to 32 KiB.", 413);
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    throw new WorkspaceError("The request body must be valid JSON.");
  }
}

export async function POST(request: Request) {
  const denial = authorizeWorkspace(request);
  if (denial) return denial;
  try {
    return Response.json(writeWorkspace(await parseCommand(request)), { headers: workspaceHeaders() });
  } catch (error) {
    return workspaceFailure(error);
  }
}
