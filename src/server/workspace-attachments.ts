import { randomUUID } from "node:crypto";
import { readMetadata, withDatabaseTransaction } from "./workspace-database.mjs";
import type { Transaction } from "./workspace-database.mjs";
import { WorkspaceError } from "./workspace-validation";

export const attachmentMaxBytes = 8 * 1024 * 1024;
export const workspaceDocumentLimit = 500;
export const workspaceQuota = 64 * 1024 * 1024;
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

const metadataColumns = `id, property_id AS "propertyId", asset_id AS "assetId", type, name,
  mime_type AS "mimeType", size, created_at AS "createdAt"`;
type AttachmentVerification = (metadata: ReadonlyMap<string, string>) => void;

function transaction<T>(scope: AttachmentScope, action: (database: Transaction) => Promise<T>, verify?: AttachmentVerification): Promise<T> {
  return withDatabaseTransaction(async (database) => {
    if (verify) verify(await readMetadata(database));
    const [asset] = await database.all("SELECT 1 FROM workspace_records WHERE kind = 'assets' AND id = ? AND property_id = ?",
      scope.assetId, scope.propertyId);
    if (!asset) throw new WorkspaceError("Asset was not found for this property.", 404);
    return action(database);
  });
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

export function listAttachments(scope: AttachmentScope): Promise<Attachment[]> {
  return transaction(scope, async (database) => await database.all(`
    SELECT ${metadataColumns} FROM workspace_attachments WHERE property_id = ? AND asset_id = ?
    ORDER BY created_at DESC, id
  `, scope.propertyId, scope.assetId) as unknown as Attachment[]);
}

export function listPropertyAttachments(propertyId: string): Promise<Attachment[]> {
  return withDatabaseTransaction(async (database) => {
    const [property] = await database.all("SELECT 1 FROM workspace_properties WHERE id = ?", propertyId);
    if (!property) throw new WorkspaceError("Property was not found.", 404);
    return await database.all(`SELECT ${metadataColumns} FROM workspace_attachments WHERE property_id = ?
      ORDER BY created_at DESC, id`, propertyId) as unknown as Attachment[];
  });
}

export async function saveAttachment(scope: AttachmentScope, type: string, name: string, bytes: Buffer,
  verify?: AttachmentVerification): Promise<Attachment & { duplicate: boolean }> {
  if (!fileTypes.includes(type as DocumentType)) throw new WorkspaceError("Choose a valid document type.");
  if (!bytes.length || bytes.length > attachmentMaxBytes) {
    throw new WorkspaceError("Choose a document between 1 byte and 8 MiB.", bytes.length ? 413 : 400);
  }
  const format = fileFormat(bytes);
  const attachment: Attachment = { ...scope, id: randomUUID(), type: type as DocumentType,
    name: safeName(name, format.extension), mimeType: format.mimeType, size: bytes.length, createdAt: new Date().toISOString() };
  return transaction(scope, async (database) => {
    const [existing] = await database.all(`SELECT ${metadataColumns} FROM workspace_attachments
      WHERE property_id = ? AND asset_id = ? AND size = ? AND file = ? ORDER BY created_at, id LIMIT 1`,
    scope.propertyId, scope.assetId, bytes.length, bytes);
    if (existing) return { ...existing as unknown as Attachment, duplicate: true };
    const [usage] = await database.all("SELECT COALESCE(SUM(size), 0) AS bytes, COUNT(*) AS items FROM workspace_attachments");
    if (Number(usage?.bytes) + bytes.length > workspaceQuota || Number(usage?.items) >= workspaceDocumentLimit) {
      throw new WorkspaceError("The workspace has reached its attachment quota.", 413);
    }
    await database.run(`
      INSERT INTO workspace_attachments(id, property_id, asset_id, type, name, mime_type, size, created_at, file)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, attachment.id, scope.propertyId, scope.assetId, attachment.type, attachment.name,
      attachment.mimeType, attachment.size, attachment.createdAt, bytes);
    return { ...attachment, duplicate: false };
  }, verify);
}

export async function readStoredAttachment(database: Transaction, scope: AttachmentScope, id: string) {
  const [record] = await database.all(`
    SELECT ${metadataColumns}, file FROM workspace_attachments WHERE property_id = ? AND asset_id = ? AND id = ?
  `, scope.propertyId, scope.assetId, id);
  if (!record) throw new WorkspaceError("Attachment was not found for this asset.", 404);
  return record as unknown as Attachment & { file: Uint8Array };
}

export function readAttachment(scope: AttachmentScope, id: string, verify?: AttachmentVerification): Promise<Attachment & { file: Uint8Array }> {
  return transaction(scope, database => readStoredAttachment(database, scope, id), verify);
}

export function removeAttachment(scope: AttachmentScope, id: string, verify?: AttachmentVerification): Promise<void> {
  return transaction(scope, async (database) => {
    const removed = await database.run("DELETE FROM workspace_attachments WHERE property_id = ? AND asset_id = ? AND id = ?",
      scope.propertyId, scope.assetId, id);
    if (!removed) throw new WorkspaceError("Attachment was not found for this asset.", 404);
  }, verify);
}
