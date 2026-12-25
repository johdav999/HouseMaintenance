import { requiredText, WorkspaceError } from "./workspace-validation";

export const attachmentHeaders = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

export function attachmentScope(fields: URLSearchParams | FormData) {
  const values = { propertyId: fields.get("propertyId"), assetId: fields.get("assetId") };
  return { propertyId: requiredText(values, "propertyId"), assetId: requiredText(values, "assetId") };
}

export function attachmentFailure(error: unknown) {
  if (error instanceof WorkspaceError) {
    return Response.json({ error: error.message }, { status: error.status, headers: attachmentHeaders });
  }
  console.error("Attachment storage operation failed", error instanceof Error ? error.name : "UnknownError");
  return Response.json({ error: "Attachment storage is unavailable." }, { status: 500, headers: attachmentHeaders });
}

export async function boundedBody(request: Request, limit: number) {
  if (Number(request.headers.get("content-length")) > limit) {
    throw new WorkspaceError("Request exceeds the attachment upload limit.", 413);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new WorkspaceError("A request body is required.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new WorkspaceError("Request exceeds the attachment upload limit.", 413);
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}
