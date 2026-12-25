import { boundedBody } from "./workspace-attachment-http";
import { object, WorkspaceError } from "./workspace-validation";

const noCache = { "Cache-Control": "no-store" };

export function intelligenceResponse(body: unknown, status = 200) {
  return Response.json(body, { status, headers: noCache });
}

export function intelligenceFailure(error: unknown) {
  if (error instanceof WorkspaceError) return intelligenceResponse({ error: error.message }, error.status);
  console.error("Intelligence operation failed", error instanceof Error ? error.name : "UnknownError");
  return intelligenceResponse({ error: "This operation is temporarily unavailable." }, 500);
}

export async function intelligenceInput(request: Request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new WorkspaceError("Use application/json for this operation.", 415);
  }
  const body = await boundedBody(request, 16_384);
  let decoded: unknown;
  try {
    decoded = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    throw new WorkspaceError("Send valid JSON.");
  }
  return object(decoded);
}
