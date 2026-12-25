import { randomUUID } from "node:crypto";
import type { HouseholdRole } from "../domain/household";
import { boundedBody } from "./workspace-attachment-http";
import {
  accountKey, accounts, attemptsKey, derivePassword, digest, issueSession, password, passwordMatches,
  randomToken, revokeSessions, sameSecret, sessions, sessionsKey, username, type Account,
} from "./household-credentials";
import {
  bearer, checkAccountTransport, checkOrigin, noCache, resolveAccess, sessionDigest, workspaceSessionCookie,
} from "./workspace-auth";
import { recordAccountActivity } from "./subscription";
import { withWorkspaceMetadata } from "./workspace-store";
import { object, requiredText, WorkspaceError } from "./workspace-validation";

export async function readCommand(request: Request, limit = 32_768) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") ?? "")) {
    throw new WorkspaceError("Use application/json for workspace commands.", 415);
  }
  const bytes = await boundedBody(request, limit);
  let input: unknown;
  try {
    input = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new WorkspaceError("The request body must be valid JSON.");
  }
  return object(input);
}

function sessionResponse(request: Request, token?: string) {
  return new Response(null, {
    status: 204, headers: { ...noCache, "Set-Cookie": workspaceSessionCookie(request, token) },
  });
}

export async function signOut(request: Request) {
  checkOrigin(request);
  const current = sessionDigest(request);
  if (current) await withWorkspaceMetadata(metadata => {
    metadata.set(sessionsKey, JSON.stringify(sessions(metadata).filter(item => item.digest !== current)));
  });
  return sessionResponse(request);
}

interface LoginAttempt { usernameDigest: string; at: number }

function recentAttempts(metadata: ReadonlyMap<string, string>): LoginAttempt[] {
  const values: LoginAttempt[] = JSON.parse(metadata.get(attemptsKey) ?? "[]");
  return values.filter(entry => entry.at > Date.now() - 5 * 60_000);
}

export async function signIn(request: Request) {
  checkOrigin(request);
  if (request.headers.has("authorization")) {
    const secret = process.env.HOUSEMAINTENANCE_ACCESS_TOKEN;
    if (!secret || !sameSecret(secret, bearer(request))) throw new WorkspaceError("Invalid workspace token.", 401);
    const token = await withWorkspaceMetadata(metadata => {
      if (accounts(metadata).length) throw new WorkspaceError("Sign in with your household account.", 401);
      return issueSession(metadata, "local", digest(secret));
    });
    return sessionResponse(request, token);
  }
  checkAccountTransport(request);
  const input = await readCommand(request, 4096);
  const login = username(input);
  const value = input.password;
  if (typeof value !== "string" || value.length > 256) throw new WorkspaceError("Invalid sign-in details.", 401);
  const usernameDigest = digest(login);
  // Reserve the attempt before the slow password check. Do not hold a SQL lock during hashing.
  const stored = await withWorkspaceMetadata(metadata => {
    const recent = recentAttempts(metadata);
    if (recent.length >= 40 || recent.filter(item => item.usernameDigest === usernameDigest).length >= 6) {
      throw new WorkspaceError("Too many sign-in attempts. Try again in five minutes.", 429);
    }
    metadata.set(attemptsKey, JSON.stringify([...recent, { usernameDigest, at: Date.now() }]));
    return accounts(metadata).find(user => user.username === login);
  });
  if (!await passwordMatches(value, stored?.password) || !stored) throw new WorkspaceError("Invalid sign-in details.", 401);
  const token = await withWorkspaceMetadata(metadata => {
    const current = accounts(metadata).find(user => user.id === stored.id);
    if (current?.password !== stored.password) throw new WorkspaceError("Sign in again.", 401);
    metadata.set(attemptsKey, JSON.stringify(recentAttempts(metadata).filter(row => row.usernameDigest !== usernameDigest)));
    return issueSession(metadata, current.id);
  });
  return sessionResponse(request, token);
}

function memberRole(input: Record<string, unknown>): Exclude<HouseholdRole, "owner"> {
  if (input.role !== "editor" && input.role !== "viewer") throw new WorkspaceError("Select editor or viewer.");
  return input.role;
}

function confirm(input: Record<string, unknown>) {
  if (input.confirmed !== true) throw new WorkspaceError("Explicit confirmation is required.");
}

export async function manageHousehold(request: Request) {
  checkAccountTransport(request);
  if (request.headers.has("authorization")) {
    throw new WorkspaceError("Use a browser session to manage household accounts.", 403);
  }
  const input = await readCommand(request, 4096);
  const action = requiredText(input, "action", 32);
  const own = ["changePassword", "issueDevice", "revokeDevice"].includes(action);
  const permission = own ? "read" : "owner";
  const before = await withWorkspaceMetadata(metadata => {
    const access = resolveAccess(request, metadata, permission);
    if (action === "claim" && access.mode === "account") throw new WorkspaceError("This household already has an owner.", 409);
    if (action !== "claim" && access.mode !== "account") throw new WorkspaceError("Create the owner account first.", 409);
    return { id: access.userId, password: accounts(metadata).find(user => user.id === access.userId)?.password };
  });
  if (action === "changePassword" || action === "issueDevice") {
    const current = password(input, "currentPassword");
    if (!await passwordMatches(current, before.password)) throw new WorkspaceError("Current password did not match.", 403);
  }
  const newPassword = ["claim", "addMember", "changePassword", "resetPassword"].includes(action)
    ? await derivePassword(password(input)) : undefined;

  const result = await withWorkspaceMetadata(metadata => {
    const access = resolveAccess(request, metadata, permission);
    const users = accounts(metadata);
    const me = users.find(user => user.id === access.userId);
    if (access.userId !== before.id || before.password !== me?.password) throw new WorkspaceError("Sign in again.", 401);
    let member = access.name;
    let session: string | undefined;
    let deviceToken: string | undefined;
    if (action === "claim" || action === "addMember") {
      if (action === "claim") confirm(input);
      if ((action === "claim") !== (users.length === 0)) throw new WorkspaceError("Household setup changed. Refresh and retry.", 409);
      const login = username(input);
      if (users.some(item => item.username === login)) throw new WorkspaceError("That username is already in use.", 409);
      if (users.length >= 50) throw new WorkspaceError("This household has reached the member limit.", 409);
      const user: Account = {
        id: randomUUID(), name: requiredText(input, "name", 64), username: login, password: newPassword!,
        role: action === "claim" ? "owner" : memberRole(input),
      };
      users.push(user);
      member = user.name;
      if (action === "claim") {
        metadata.delete(sessionsKey);
        metadata.delete(attemptsKey);
        session = issueSession(metadata, user.id);
      }
    } else if (own && me) {
      if (action === "changePassword") {
        me.password = newPassword!;
        revokeSessions(metadata, me.id);
        session = issueSession(metadata, me.id);
      }
      if (action === "issueDevice") deviceToken = randomToken();
      me.deviceDigest = deviceToken ? digest(deviceToken) : undefined;
    } else {
      const target = users.find(item => item.id === requiredText(input, "userId"));
      if (!target) throw new WorkspaceError("Member not found.", 404);
      member = target.name;
      if (target.role === "owner") throw new WorkspaceError("The owner cannot be removed or reassigned.", 409);
      confirm(input);
      switch (action) {
        case "setRole": target.role = memberRole(input); break;
        case "removeMember": users.splice(users.indexOf(target), 1); break;
        case "resetPassword": target.password = newPassword!; break;
        default: throw new WorkspaceError("Unknown household action.");
      }
      target.deviceDigest = undefined;
      revokeSessions(metadata, target.id);
      metadata.set(attemptsKey, JSON.stringify(recentAttempts(metadata).filter(row => row.usernameDigest !== digest(target.username))));
    }
    recordAccountActivity(metadata, action === "claim" ? member : access.name, action, member);
    metadata.set(accountKey, JSON.stringify(users));
    return { session, deviceToken };
  }, action === "removeMember" ? workspace => {
    for (const task of workspace.tasks) {
      if (task.status === "open" && task.assigneeId === requiredText(input, "userId")) delete task.assigneeId;
    }
  } : undefined);
  if (result.deviceToken) return Response.json({ deviceToken: result.deviceToken }, { headers: noCache });
  if (result.session) return sessionResponse(request, result.session);
  return new Response(null, { status: 204, headers: noCache });
}
