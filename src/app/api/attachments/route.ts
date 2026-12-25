import { attachmentFailure, attachmentHeaders, attachmentScope, boundedBody } from "../../../server/workspace-attachment-http";
import { attachmentMaxBytes, listAttachments, saveAttachment } from "../../../server/workspace-attachments";
import { authorizeWorkspace, resolveAccess } from "../../../server/workspace-auth";
import { requiredText, WorkspaceError } from "../../../server/workspace-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denial = await authorizeWorkspace(request);
  if (denial) return denial;
  try {
    const scope = attachmentScope(new URL(request.url).searchParams);
    return Response.json({ attachments: await listAttachments(scope) }, { headers: attachmentHeaders });
  } catch (error) {
    return attachmentFailure(error);
  }
}

export async function POST(request: Request) {
  const denial = await authorizeWorkspace(request, "write");
  if (denial) return denial;
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!/^multipart\/form-data\s*;/i.test(contentType)) {
      throw new WorkspaceError("Use multipart/form-data for attachments.", 415);
    }
    const body = await boundedBody(request, attachmentMaxBytes + 65_536);
    let form: FormData;
    try {
      form = await new Response(body, { headers: { "content-type": contentType } }).formData();
    } catch {
      throw new WorkspaceError("The multipart upload could not be read.");
    }
    const scope = attachmentScope(form);
    const type = requiredText({ type: form.get("type") }, "type", 20);
    const file = form.get("file");
    if (!(file instanceof File) || form.getAll("file").length !== 1) {
      throw new WorkspaceError("Choose exactly one file to attach.");
    }
    const attachment = await saveAttachment(scope, type, file.name, Buffer.from(await file.arrayBuffer()),
      metadata => resolveAccess(request, metadata, "write"));
    return Response.json({ attachment }, { status: 201, headers: attachmentHeaders });
  } catch (error) {
    return attachmentFailure(error);
  }
}
