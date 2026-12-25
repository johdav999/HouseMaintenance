import type { HouseholdAccess } from "../../../domain/household";
import type { Workspace } from "../../../domain/workspace";
import { readCommand } from "../../../server/household";
import { accessFailure, checkOrigin, noCache, resolveAccess, verifyWorkspaceWrite, workspaceAccess } from "../../../server/workspace-auth";
import { readWorkspace, writeWorkspace } from "../../../server/workspace-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function snapshot(workspace: Workspace, access: HouseholdAccess) {
  const headers = { ...noCache, "X-Workspace-Access": access.mode === "local" ? "local" : "protected" };
  return Response.json({ ...workspace, access }, { headers });
}

export async function GET(request: Request) {
  try {
    checkOrigin(request);
    const workspace = await readWorkspace((current, metadata) => {
      current.access = resolveAccess(request, metadata);
    });
    return snapshot(workspace, workspace.access!);
  } catch (error) {
    return accessFailure(error);
  }
}

export async function POST(request: Request) {
  try {
    const access = await workspaceAccess(request, "write");
    const command = await readCommand(request);
    const workspace = await writeWorkspace(command, verifyWorkspaceWrite(request, command));
    return snapshot(workspace, workspace.access ?? access);
  } catch (error) {
    return accessFailure(error);
  }
}
