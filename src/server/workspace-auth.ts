import { createHmac, timingSafeEqual } from "node:crypto";

const cookieName = "housemaintenance_session";

export function validWorkspaceToken(candidate: string): boolean {
  const configured = process.env.HOUSEMAINTENANCE_ACCESS_TOKEN;
  if (!configured) return false;
  return safeMatch(configured, candidate);
}

function safeMatch(expectedText: string, suppliedText: string) {
  const expected = Buffer.from(expectedText);
  const supplied = Buffer.from(suppliedText);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function sessionSignature(secret: string, expiration: string) {
  return createHmac("sha256", secret).update("housemaintenance-session:" + expiration).digest("base64url");
}

function validSession(candidate: string) {
  const secret = process.env.HOUSEMAINTENANCE_ACCESS_TOKEN;
  const [expiration, signature, trailing] = candidate.split(".");
  if (!secret || !signature || trailing !== undefined || !/^\d{10}$/.test(expiration) || Number(expiration) <= Date.now() / 1000) {
    return false;
  }
  return safeMatch(sessionSignature(secret, expiration), signature);
}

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

export function authorizeWorkspace(request: Request): Response | null {
  if (!sameWorkspaceOrigin(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  if (!process.env.HOUSEMAINTENANCE_ACCESS_TOKEN) {
    const hostname = workspaceOrigin(request)?.hostname;
    if (hostname && ["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return null;
    return Response.json({ error: "Configure a workspace access token for this host." }, { status: 503 });
  }

  const authorization = request.headers.get("authorization");
  if (authorization?.startsWith("Bearer ") && validWorkspaceToken(authorization.slice(7))) {
    return null;
  }

  const session = request.headers.get("cookie")?.split(";")
    .map((item) => item.trim())
    .find((item) => item.startsWith(cookieName + "="));
  if (session) {
    try {
      if (validSession(decodeURIComponent(session.slice(cookieName.length + 1)))) return null;
    } catch { /* Treat malformed cookies as unauthenticated. */ }
  }

  return Response.json({ error: "Workspace access token required." }, { status: 401 });
}

export function workspaceSessionCookie(request: Request, maxAge: number): string {
  const secure = workspaceOrigin(request)?.protocol === "https:" ? "; Secure" : "";
  const secret = process.env.HOUSEMAINTENANCE_ACCESS_TOKEN;
  const expiration = String(Math.floor(Date.now() / 1000) + maxAge);
  const session = secret && maxAge > 0 ? expiration + "." + sessionSignature(secret, expiration) : "";
  return `${cookieName}=${session}; Path=/api; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
