import { requirePlan } from "../../../../server/subscription";
import { applyDocumentReview, inspectDocument, searchDocuments } from "../../../../server/intelligence-documents";
import { intelligenceFailure, intelligenceInput, intelligenceResponse } from "../../../../server/intelligence-http";
import { authorizeWorkspace, resolveAccess, verifyWorkspaceWrite } from "../../../../server/workspace-auth";
import { readAttachment, readStoredAttachment } from "../../../../server/workspace-attachments";
import { applyWorkspaceCommand } from "../../../../server/workspace-commands";
import { readWorkspace, writeWorkspaceChange } from "../../../../server/workspace-store";
import { optionalText, requiredText, WorkspaceError } from "../../../../server/workspace-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denial = await authorizeWorkspace(request, "read");
  if (denial) return denial;
  try {
    const params = Object.fromEntries(new URL(request.url).searchParams);
    const propertyId = requiredText(params, "propertyId");
    const assetId = optionalText(params, "assetId");
    const id = optionalText(params, "id");
    const workspace = await readWorkspace((_, metadata) => { resolveAccess(request, metadata); });
    const property = workspace.properties.find((item) => item.id === propertyId);
    if (!property) throw new WorkspaceError("Property was not found.", 404);
    if (id) {
      if (!assetId) throw new WorkspaceError("Select the document’s equipment.");
      const attachment = await readAttachment({ propertyId, assetId }, id, metadata => { resolveAccess(request, metadata); });
      return intelligenceResponse(await inspectDocument(workspace, property, attachment, false));
    }
    const q = optionalText(params, "q", 160) ?? "";
    const type = optionalText(params, "type", 20);
    return intelligenceResponse(await searchDocuments(workspace, propertyId, q, assetId, type));
  } catch (error) {
    return intelligenceFailure(error);
  }
}

export async function POST(request: Request) {
  const denial = await authorizeWorkspace(request, "write");
  if (denial) return denial;
  try {
    const input = await intelligenceInput(request);
    const propertyId = requiredText(input, "propertyId");
    const assetId = requiredText(input, "assetId");
    const id = requiredText(input, "id");
    const action = requiredText(input, "action", 20);
    if (action !== "extract" && action !== "apply") throw new WorkspaceError("Choose extract or apply.");
    const verify = verifyWorkspaceWrite(request);
    if (action === "extract") {
      const workspace = await readWorkspace(verify);
      requirePlan(workspace.access?.plan, "plus");
      const document = await readAttachment({ propertyId, assetId }, id, metadata => { resolveAccess(request, metadata, "write"); });
      const property = workspace.properties.find((item) => item.id === propertyId);
      if (!property) throw new WorkspaceError("Property was not found.", 404);
      return intelligenceResponse(await inspectDocument(workspace, property, document, input.allowOnline === true));
    }
    const updated = await writeWorkspaceChange(async (workspace, database) => {
      requirePlan(workspace.access?.plan, "plus");
      const document = await readStoredAttachment(database, { propertyId, assetId }, id);
      applyDocumentReview(workspace, propertyId, document, input, applyWorkspaceCommand);
    }, verify);
    const application = updated.documentApplications.find((item) => item.propertyId === propertyId &&
      item.attachmentId === id && item.kind === input.kind);
    return intelligenceResponse({ application }, 201);
  } catch (error) {
    return intelligenceFailure(error);
  }
}
