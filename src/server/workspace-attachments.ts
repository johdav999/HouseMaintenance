import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { connectWorkspaceDatabase } from "./workspace-store";
import { WorkspaceError } from "./workspace-validation";

export const attachmentMaxBytes = 8 * 1024 * 1024;
const workspaceQuota = 64 * 1024 * 1024;
const fileTypes = ["manual", "warranty", "invoice", "other"] as const;
type DocumentType = typeof fileTypes[number];

export interface Attachment {
  id: string;
  propertyId: string;
  assetId: string;
  type: DocumentType;
  name: string;
  mimeType: string;
  size: number;
  createdAt: string;
}

export interface AttachmentScope {
  propertyId: string;
  assetId: string;
}

const metadataColumns = "id, property_id AS propertyId, asset_id AS assetId, type, name, mime_type AS mimeType, size, created_at AS createdAt";

function transaction<T>(scope: AttachmentScope, write: boolean, action: (database: DatabaseSync) => T): T {
  const database = connectWorkspaceDatabase();
  try {
    database.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
    const asset = database.prepare("SELECT 1 FROM workspace_records WHERE kind = 'assets' AND id = ? AND property_id = ?")
      .get(scope.assetId, scope.propertyId);
    if (!asset) throw new WorkspaceError("Asset was not found for this property.", 404);
    const result = action(database);
    database.exec("COMMIT");
    return result;
  } finally {
    database.close();
  }
}

function fileFormat(bytes: Buffer) {
  if (bytes.subarray(0, 5).toString("ascii") === "%PDF-") return { mimeType: "application/pdf", extension: "pdf" };
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return { mimeType: "image/jpeg", extension: "jpg" };
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { mimeType: "image/png", extension: "png" };
  }
  if (bytes.subarray(0, 4).toString("ascii") === "RIFF" && bytes.subarray(8, 12).toString("ascii") === "WEBP") {
    return { mimeType: "image/webp", extension: "webp" };
  }
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (validPlainText(text)) return { mimeType: "text/plain", extension: "txt" };
  } catch { /* Invalid UTF-8 is unsupported. */ }
  throw new WorkspaceError("Choose a PDF, JPEG, PNG, WebP or UTF-8 plain-text document.", 415);
}

function validPlainText(text: string) {
  if (!text.trim()) return false;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 32 && character !== "\t" && character !== "\n" && character !== "\r") return false;
  }
  return true;
}

function safeName(original: string, extension: string) {
  const base = original.split(/[\\/]/).at(-1)?.normalize("NFC").replace(/\.[^.]*$/, "") ?? "";
  const cleaned = Array.from(base)
    .filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code >= 32 && code !== 127 && !(code >= 0x202a && code <= 0x202e) && !(code >= 0x2066 && code <= 0x2069);
    })
    .slice(0, 100).join("").replace(/[<>:"|?*]/g, "_").trim();
  return `${cleaned || "document"}.${extension}`;
}

export function listAttachments(scope: AttachmentScope): Attachment[] {
  return transaction(scope, false, (database) => database.prepare(`
    SELECT ${metadataColumns} FROM workspace_attachments WHERE property_id = ? AND asset_id = ?
    ORDER BY created_at DESC, id
  `).all(scope.propertyId, scope.assetId) as unknown as Attachment[]);
}

export function saveAttachment(scope: AttachmentScope, type: string, name: string, bytes: Buffer): Attachment {
  if (!fileTypes.includes(type as DocumentType)) throw new WorkspaceError("Choose a valid document type.");
  if (!bytes.length || bytes.length > attachmentMaxBytes) {
    throw new WorkspaceError("Choose a document between 1 byte and 8 MiB.", bytes.length ? 413 : 400);
  }
  const format = fileFormat(bytes);
  const attachment: Attachment = { ...scope, id: randomUUID(), type: type as DocumentType,
    name: safeName(name, format.extension), mimeType: format.mimeType, size: bytes.length, createdAt: new Date().toISOString() };
  return transaction(scope, true, (database) => {
    const usage = database.prepare("SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS items FROM workspace_attachments").get();
    if (Number(usage?.bytes) + bytes.length > workspaceQuota || Number(usage?.items) >= 500) {
      throw new WorkspaceError("The workspace has reached its attachment quota.", 413);
    }
    database.prepare(`
      INSERT INTO workspace_attachments(id, property_id, asset_id, type, name, mime_type, size, created_at, file)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(attachment.id, scope.propertyId, scope.assetId, attachment.type, attachment.name,
      attachment.mimeType, attachment.size, attachment.createdAt, bytes);
    return attachment;
  });
}

export function readAttachment(scope: AttachmentScope, id: string): Attachment & { file: Uint8Array } {
  return transaction(scope, false, (database) => {
    const record = database.prepare(`
      SELECT ${metadataColumns}, file FROM workspace_attachments WHERE property_id = ? AND asset_id = ? AND id = ?
    `).get(scope.propertyId, scope.assetId, id);
    if (!record) throw new WorkspaceError("Attachment was not found for this asset.", 404);
    return record as unknown as Attachment & { file: Uint8Array };
  });
}

export function removeAttachment(scope: AttachmentScope, id: string) {
  transaction(scope, true, (database) => {
    const removed = database.prepare("DELETE FROM workspace_attachments WHERE property_id = ? AND asset_id = ? AND id = ?")
      .run(scope.propertyId, scope.assetId, id);
    if (!removed.changes) throw new WorkspaceError("Attachment was not found for this asset.", 404);
  });
}
