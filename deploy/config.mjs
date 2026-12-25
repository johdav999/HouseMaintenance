import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { isIP } from "node:net";

export function validHostname(host) {
  return typeof host === "string" && host.length <= 253 && host.includes(".") && !isIP(host) &&
    !host.endsWith(".localhost") && host.split(".").every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
}

function originIsValid(text) {
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.origin === text && validHostname(url.hostname);
  } catch {
    return false;
  }
}

function verifiedPostgres(text) {
  try {
    const url = new URL(text);
    // Keep driver-specific URL switches from changing the host or TLS policy.
    return ["postgres:", "postgresql:"].includes(url.protocol) && !!url.username && !!url.password &&
      !!url.hostname && /^\/[^/]+$/.test(url.pathname) && !url.hash &&
      url.search === "?sslmode=verify-full" && !/[\r\n\s]/.test(text);
  } catch {
    return false;
  }
}

export function readSecrets(env) {
  const values = { ...env };
  for (const key of ["HOUSEMAINTENANCE_DATABASE_URL", "HOUSEMAINTENANCE_ACCESS_TOKEN", "OPENAI_API_KEY"]) {
    const path = env[key + "_FILE"];
    if (!path) continue;
    if (env[key]) throw new Error("Provide either " + key + " or its file, never both.");
    if (!isAbsolute(path)) throw new Error("Use an absolute path for " + key + "_FILE.");
    try {
      const secret = readFileSync(path, "utf8").replace(/\r?\n$/, "");
      if (!secret || secret.length > 8192 || /[\r\n\0]/.test(secret)) throw new Error();
      values[key] = secret;
      delete values[key + "_FILE"];
    } catch {
      throw new Error("Cannot read a single nonempty line from " + key + "_FILE.");
    }
  }
  return values;
}

export function deploymentConfig(env) {
  const values = readSecrets(env);
  const local = values.HOUSEMAINTENANCE_PROFILE === "local-container";
  if (!local && values.HOUSEMAINTENANCE_PROFILE !== "hosted") {
    throw new Error("Set HOUSEMAINTENANCE_PROFILE to hosted or local-container.");
  }
  if (values.HOUSEMAINTENANCE_DEMO !== "0") throw new Error("Disable demo data with HOUSEMAINTENANCE_DEMO=0.");
  const accessToken = values.HOUSEMAINTENANCE_ACCESS_TOKEN || "";
  if (!/^[\w-]{43,256}$/.test(accessToken) || accessToken.startsWith("hm_sensor_") || new Set(accessToken).size < 12) {
    throw new Error("Set HOUSEMAINTENANCE_ACCESS_TOKEN to a fresh random 32-byte base64url bootstrap secret.");
  }
  if (values.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new Error("TLS verification must be enabled.");
  if (local) {
    if (values.HOUSEMAINTENANCE_PUBLIC_ORIGIN || values.HOUSEMAINTENANCE_DATABASE_URL ||
      !isAbsolute(values.HOUSEMAINTENANCE_DB_PATH || "")) {
      throw new Error("Local containers require an absolute SQLite path and no hosted origin or database URL.");
    }
  } else {
    if (!originIsValid(values.HOUSEMAINTENANCE_PUBLIC_ORIGIN)) {
      throw new Error("Set HOUSEMAINTENANCE_PUBLIC_ORIGIN to an HTTPS domain without a path or trailing slash.");
    }
    if (values.HOUSEMAINTENANCE_DB_PATH || !verifiedPostgres(values.HOUSEMAINTENANCE_DATABASE_URL)) {
      throw new Error("Hosted mode needs a PostgreSQL URL with a database, credentials and only ?sslmode=verify-full.");
    }
  }
  return values;
}
