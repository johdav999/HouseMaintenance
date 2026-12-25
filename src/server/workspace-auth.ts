import { sensorTokenPrefix } from "../domain/sensors";
import { ownerCommands, type HouseholdAccess } from "../domain/household";
import type { Workspace } from "../domain/workspace";
import { accounts, digest, sameSecret, sessions, sessionSeconds, type Metadata } from "./household-credentials";
import { checkPlanCommand, subscriptionSummary } from "./subscription";
import { withWorkspaceMetadata } from "./workspace-store";
import { object, requiredText, WorkspaceError } from "./workspace-validation";

const cookieName = "housemaintenance_session";
export const noCache = { "Cache-Control": "no-store" };

function workspaceOrigin(request: Request): URL | undefined {
  const configured = process.env.HOUSEMAINTENANCE_PUBLIC_ORIGIN;
  try {
    if (configured) {
      const url = new URL(configured);
      if (url.protocol === "https:" && (configured === url.origin || configured === `${url.origin}/`)) return url;
      return undefined;
    }

    const url = new URL(request.url);
    const host = request.headers.get("host");
    if (!host) return url;
    if (!/^(?:\[[a-f\d:.]+\]|[a-z\d.-]+)(?::\d{1,5})?$/i.test(host)) return undefined;
    return new URL(`${url.protocol}//${host}`);
  } catch {
    return undefined;
  }
}

export function sameWorkspaceOrigin(request: Request): boolean {
  const expected = workspaceOrigin(request);
  const origin = request.headers.get("origin");
  return expected !== undefined && (origin === null || origin === expected.origin);
}

export function checkOrigin(request: Request) {
  if (!sameWorkspaceOrigin(request)) throw new WorkspaceError("Request origin is not allowed.", 403);
}

export function isLoopback(request: Request) {
  const host = workspaceOrigin(request)?.hostname;
  return !!host && ["localhost", "127.0.0.1", "[::1]"].includes(host);
}

export function checkAccountTransport(request: Request) {
  checkOrigin(request);
  if (!isLoopback(request) && workspaceOrigin(request)?.protocol !== "https:") {
    throw new WorkspaceError("Household accounts require HTTPS outside this computer.", 403);
  }
}

export function bearer(request: Request) {
  const header = request.headers.get("authorization");
  return header?.match(/^Bearer\s+(.+)$/i)?.[1] ?? "";
}

export function sessionDigest(request: Request) {
  const cookie = request.headers.get("cookie")?.split(";").map(item => item.trim())
    .find(item => item.startsWith(cookieName + "="));
  return cookie ? digest(cookie.slice(cookieName.length + 1)) : undefined;
}

export function workspaceSessionCookie(request: Request, token = "") {
  const secure = workspaceOrigin(request)?.protocol === "https:" ? "; Secure" : "";
  return `${cookieName}=${token}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${token ? sessionSeconds : 0}${secure}`;
}

export class SignInRequired extends WorkspaceError {
  constructor(readonly method: "account" | "token") {
    super(method === "token" ? "Workspace access token required." : "Sign in to your household.", 401);
  }
}

type Permission = "read" | "write" | "owner";

export function resolveAccess(request: Request, metadata: Metadata, permission: Permission = "read"): HouseholdAccess {
  checkOrigin(request);
  const users = accounts(metadata);
  const auth = bearer(request);
  if (auth.startsWith(sensorTokenPrefix)) throw new WorkspaceError("Sensor keys allow ingestion only.", 403);
  const sessionId = sessionDigest(request);
  const session = !request.headers.has("authorization") && sessionId
    ? sessions(metadata).find(item => item.digest === sessionId) : undefined;
  if (!users.length) {
    const secret = process.env.HOUSEMAINTENANCE_ACCESS_TOKEN;
    if (secret) {
      if (!sameSecret(secret, auth) && session?.tokenDigest !== digest(secret)) throw new SignInRequired("token");
    } else if (!isLoopback(request)) {
      throw new WorkspaceError("Set up the household locally before sharing the workspace.", 503);
    }
    return { mode: secret ? "token" : "local", userId: "local", name: "Local owner", role: "owner", members: [] };
  }
  checkAccountTransport(request);
  const device = auth ? digest(auth) : undefined;
  const user = users.find(item => device ? item.deviceDigest === device : item.id === session?.userId);
  if (!user) throw new SignInRequired("account");
  if (permission === "owner" && user.role !== "owner") throw new WorkspaceError("Only the household owner can do this.", 403);
  if (permission === "write" && user.role === "viewer") throw new WorkspaceError("This account has read-only access.", 403);
  return {
    mode: "account", plan: subscriptionSummary(metadata).accessPlan, userId: user.id, name: user.name, role: user.role, deviceEnabled: !!user.deviceDigest,
    members: users.map(({ id, name, role, username }) => ({
      id, name, role, username: user.role === "owner" || id === user.id ? username : undefined,
    })),
  };
}

export function accessFailure(error: unknown) {
  if (error instanceof WorkspaceError) {
    const headers = new Headers(noCache);
    if (error instanceof SignInRequired) headers.set("X-Sign-In", error.method);
    return Response.json({ error: error.message }, { status: error.status, headers });
  }
  console.error("Household operation failed", error instanceof Error ? error.name : "UnknownError");
  return Response.json({ error: "The household workspace is unavailable." }, { status: 500, headers: noCache });
}

export async function workspaceAccess(request: Request, permission: Permission = "read") {
  checkOrigin(request);
  return withWorkspaceMetadata(metadata => resolveAccess(request, metadata, permission));
}

export async function authorizeWorkspace(request: Request, permission: Permission = "read"): Promise<Response | null> {
  try {
    await workspaceAccess(request, permission);
    return null;
  } catch (error) {
    return accessFailure(error);
  }
}

export function verifyWorkspaceWrite(request: Request, command?: unknown) {
  const type = command === undefined ? undefined : requiredText(object(command), "type", 30);
  const permission = type && ownerCommands.has(type) ? "owner" : "write";
  return (workspace: Workspace, metadata: Metadata) => {
    workspace.access = resolveAccess(request, metadata, permission);
    if (type) checkPlanCommand(workspace.access.plan, type, workspace.properties.length);
  };
}
