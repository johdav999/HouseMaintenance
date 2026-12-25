import { evidenceFormat, extractEvidence, matchesEvidenceFormat } from "../../../integrations/evidence";
import { requirePlan } from "../../../server/subscription";
import { accessFailure, authorizeWorkspace, verifyWorkspaceWrite } from "../../../server/workspace-auth";
import { readWorkspace } from "../../../server/workspace-store";

export const runtime = "nodejs";

const maxFileSize = 8 * 1024 * 1024;
const maxBodySize = maxFileSize + 64 * 1024;

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function POST(request: Request) {
  const denial = await authorizeWorkspace(request, "write");
  if (denial) return denial;

  const contentType = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\b/i.test(contentType) || !request.body) {
    return failure("Send a multipart request containing the evidence file.", 415);
  }
  if (Number(request.headers.get("content-length")) > maxBodySize) {
    return failure("The evidence file must be 8 MB or smaller.", 413);
  }

  let form: FormData;
  try {
    const reader = request.body.getReader();
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBodySize) {
        void reader.cancel().catch(() => undefined);
        return failure("The evidence file must be 8 MB or smaller.", 413);
      }
      chunks.push(new Uint8Array(value));
    }
    form = await new Response(new Blob(chunks), { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return failure("The evidence upload could not be read.", 400);
  }

  const file = form.get("file");
  const propertyId = form.get("propertyId");
  const assetId = form.get("assetId");
  if (!(file instanceof File) || !file.size || typeof propertyId !== "string" ||
      !propertyId.trim() || (assetId !== null && typeof assetId !== "string")) {
    return failure("Select a property and a non-empty evidence file.", 400);
  }
  if (file.size > maxFileSize) return failure("The evidence file must be 8 MB or smaller.", 413);

  const format = evidenceFormat(file.name);
  if (!format) {
    return failure("Choose a text note (TXT or MD), JPG, PNG, WebP, PDF, M4A, MP3, WAV, Ogg, or WebM file.", 415);
  }
  if (!(await matchesEvidenceFormat(file, format))) {
    return failure("The uploaded file does not match its filename extension.", 415);
  }

  let workspace;
  try {
    workspace = await readWorkspace(verifyWorkspaceWrite(request));
    requirePlan(workspace.access?.plan, "plus");
  } catch (error) {
    return accessFailure(error);
  }
  if (!workspace.properties.some((property) => property.id === propertyId)) {
    return failure("The selected property was not found.", 404);
  }
  if (assetId && !workspace.assets.some((asset) => asset.id === assetId && asset.propertyId === propertyId)) {
    return failure("The selected asset was not found on this property.", 404);
  }
  return Response.json(await extractEvidence(file, format), { headers: { "Cache-Control": "no-store" } });
}
