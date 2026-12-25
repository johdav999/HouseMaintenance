import { sameWorkspaceOrigin, validWorkspaceToken, workspaceSessionCookie } from "../../../../server/workspace-auth";

export const runtime = "nodejs";

export function POST(request: Request) {
  if (!sameWorkspaceOrigin(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  const header = request.headers.get("authorization");
  const token = header?.startsWith("Bearer ") ? header.slice(7) : "";
  if (!validWorkspaceToken(token)) {
    return Response.json({ error: "Invalid workspace access token." }, { status: 401 });
  }
  return new Response(null, {
    status: 204,
    headers: { "Set-Cookie": workspaceSessionCookie(request, 60 * 60 * 8), "Cache-Control": "no-store" },
  });
}

export function DELETE(request: Request) {
  if (!sameWorkspaceOrigin(request)) {
    return Response.json({ error: "Request origin is not allowed." }, { status: 403 });
  }
  return new Response(null, {
    status: 204,
    headers: { "Set-Cookie": workspaceSessionCookie(request, 0), "Cache-Control": "no-store" },
  });
}
