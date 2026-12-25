import { attachmentFailure, attachmentHeaders, attachmentScope, boundedBody } from "../../../../server/workspace-attachment-http";
import { readAttachment, removeAttachment } from "../../../../server/workspace-attachments";
import { authorizeWorkspace, resolveAccess } from "../../../../server/workspace-auth";
import { requiredText, WorkspaceError } from "../../../../server/workspace-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

async function target(request: Request, context: RouteContext) {
  return {
    id: requiredText(await context.params, "id"),
    scope: attachmentScope(new URL(request.url).searchParams),
  };
}

export async function GET(request: Request, context: RouteContext) {
  const denial = await authorizeWorkspace(request);
  if (denial) return denial;
  try {
    const { id, scope } = await target(request, context);
    const attachment = await readAttachment(scope, id, metadata => { resolveAccess(request, metadata); });
    const encoded = encodeURIComponent(attachment.name).replace(/['()*]/g, (character) =>
      "%" + character.charCodeAt(0).toString(16).toUpperCase());
    return new Response(new Uint8Array(attachment.file), {
      headers: {
        ...attachmentHeaders,
        "Content-Type": attachment.mimeType,
        "Content-Length": String(attachment.size),
        "Content-Disposition": `attachment; filename="document"; filename*=UTF-8''${encoded}`,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cross-Origin-Resource-Policy": "same-origin",
      },
    });
  } catch (error) {
    return attachmentFailure(error);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const denial = await authorizeWorkspace(request, "owner");
  if (denial) return denial;
  try {
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
      throw new WorkspaceError("Use application/json to confirm deletion.", 415);
    }
    const body = await boundedBody(request, 1024);
    let confirmed = false;
    try {
      confirmed = JSON.parse(new TextDecoder().decode(body))?.confirmed === true;
    } catch { /* Missing or invalid confirmation is rejected below. */ }
    if (!confirmed) throw new WorkspaceError("Confirm deletion before removing the attachment.");
    const { id, scope } = await target(request, context);
    await removeAttachment(scope, id, metadata => resolveAccess(request, metadata, "owner"));
    return new Response(null, { status: 204, headers: attachmentHeaders });
  } catch (error) {
    return attachmentFailure(error);
  }
}
