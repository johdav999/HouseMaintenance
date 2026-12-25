import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { HouseholdMember } from "../domain/household";
import { requiredText, WorkspaceError } from "./workspace-validation";

export type Metadata = ReadonlyMap<string, string>;
export interface Account extends HouseholdMember {
  username: string;
  password: string;
  deviceDigest?: string;
}

export const accountKey = "household:accounts";
export const sessionsKey = "household:sessions";
export const attemptsKey = "household:attempts";
export const sessionSeconds = 8 * 60 * 60;

export function accounts(metadata: Metadata): Account[] {
  const value = metadata.get(accountKey);
  if (value === undefined) return [];
  const users: Account[] = JSON.parse(value);
  if (!Array.isArray(users) || users.filter(user => user.role === "owner").length !== 1) {
    throw new Error("Invalid household configuration");
  }
  return users;
}

export function username(input: Record<string, unknown>) {
  const value = requiredText(input, "username", 64).toLowerCase();
  if (!/^[a-z0-9][a-z0-9._@-]{2,63}$/.test(value)) {
    throw new WorkspaceError("Use 3–64 letters, digits or . _ @ - and start with a letter or digit.");
  }
  return value;
}

export function password(input: Record<string, unknown>, key = "password") {
  const value = input[key];
  if (typeof value !== "string" || value.length < 12 || value.length > 256 || !value.trim()) {
    throw new WorkspaceError("Choose a passphrase between 12 and 256 characters.");
  }
  return value;
}

export function randomToken() {
  return randomBytes(32).toString("base64url");
}

export function digest(value: string) {
  return createHash("sha256").update(value).digest("base64url");
}

export function sameSecret(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

// OWASP scrypt profile N=2^15, r=8, p=3. Keep the work factor versioned for upgrades.
export async function derivePassword(value: string, salt = randomBytes(16).toString("base64url")) {
  const key = await new Promise<Buffer>((resolve, reject) => {
    scrypt(value, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (error, derived) => {
      if (error) reject(error);
      else resolve(derived);
    });
  });
  return ["scrypt-v1", salt, key.toString("base64url")].join("$");
}

export async function passwordMatches(value: string, stored?: string) {
  const [version, salt] = stored?.split("$") ?? [];
  const candidate = await derivePassword(value, salt);
  return version === "scrypt-v1" && !!stored && sameSecret(stored, candidate);
}

interface Session { digest: string; userId: string; expires: number; tokenDigest?: string }

export function sessions(metadata: Metadata): Session[] {
  const rows: Session[] = JSON.parse(metadata.get(sessionsKey) ?? "[]");
  return rows.filter(row => row.expires > Date.now());
}

export function issueSession(metadata: Map<string, string>, userId: string, tokenDigest?: string) {
  const token = randomToken();
  const active = sessions(metadata);
  const own = active.filter(session => session.userId === userId).slice(-7);
  const others = active.filter(session => session.userId !== userId);
  metadata.set(sessionsKey, JSON.stringify([...others, ...own, {
    digest: digest(token), userId, tokenDigest, expires: Date.now() + sessionSeconds * 1000,
  }]));
  return token;
}

export function revokeSessions(metadata: Map<string, string>, id: string) {
  metadata.set(sessionsKey, JSON.stringify(sessions(metadata).filter(session => session.userId !== id)));
}
