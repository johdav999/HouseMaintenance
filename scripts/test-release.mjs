import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { deploymentConfig } from "../deploy/config.mjs";
import { renderDeployment } from "../deploy/render.mjs";

const storage = await mkdtemp(join(tmpdir(), "house-release-"));
try {
  const token = randomBytes(32).toString("base64url");
  const url = "postgresql://test:generated%3Fpassword@database.example.com/house?sslmode=verify-full";
  const host = "house.example.com";
  const hosted = {
    HOUSEMAINTENANCE_PROFILE: "hosted", HOUSEMAINTENANCE_DEMO: "0",
    HOUSEMAINTENANCE_PUBLIC_ORIGIN: "https://" + host,
    HOUSEMAINTENANCE_DATABASE_URL: url, HOUSEMAINTENANCE_ACCESS_TOKEN: token,
  };
  assert.deepEqual(deploymentConfig(hosted), hosted);
  for (const [key, values] of Object.entries({
    HOUSEMAINTENANCE_PROFILE: [undefined, "public", "local-container"],
    HOUSEMAINTENANCE_DEMO: [undefined, "", "1"],
    HOUSEMAINTENANCE_PUBLIC_ORIGIN: ["http://house.example.com", "https://127.0.0.1", "https://localhost",
      "https://user:pass@house.example.com", "https://house.example.com/path", "https://house.example.com/"],
    HOUSEMAINTENANCE_DATABASE_URL: ["", "file:///test", url.split("?")[0], url + "&ssl=false", url + "&host=another",
      url.replace("verify-full", "no-verify"), url.replace("test:generated%3Fpassword@", "")],
    HOUSEMAINTENANCE_DB_PATH: [join(storage, "sqlite")],
    HOUSEMAINTENANCE_ACCESS_TOKEN: [undefined, "short", "a".repeat(48), "hm_sensor_" + token],
    NODE_TLS_REJECT_UNAUTHORIZED: ["0"],
  })) {
    for (const value of values) assert.throws(() => deploymentConfig({ ...hosted, [key]: value }), Error, key);
  }
  const tokenPath = join(storage, "token");
  const dbPath = join(storage, "connection");
  await writeFile(tokenPath, token + "\r\n", { mode: 0o600 });
  await writeFile(dbPath, url + "\n", { mode: 0o600 });
  const fromFiles = {
    ...hosted, HOUSEMAINTENANCE_DATABASE_URL: "", HOUSEMAINTENANCE_ACCESS_TOKEN: "",
    HOUSEMAINTENANCE_DATABASE_URL_FILE: dbPath, HOUSEMAINTENANCE_ACCESS_TOKEN_FILE: tokenPath,
  };
  assert.deepEqual(deploymentConfig(fromFiles), hosted);
  assert.throws(() => deploymentConfig({ ...hosted, HOUSEMAINTENANCE_DATABASE_URL_FILE: dbPath }), /either/);
  assert.throws(() => deploymentConfig({ ...fromFiles, HOUSEMAINTENANCE_ACCESS_TOKEN_FILE: "bad" }), /absolute/);
  const local = {
    HOUSEMAINTENANCE_PROFILE: "local-container", HOUSEMAINTENANCE_DEMO: "0",
    HOUSEMAINTENANCE_ACCESS_TOKEN: token, HOUSEMAINTENANCE_DB_PATH: join(storage, "workspace.sqlite"),
  };
  assert.deepEqual(deploymentConfig(local), local);
  assert.throws(() => deploymentConfig({ ...local, HOUSEMAINTENANCE_DB_PATH: "relative.sqlite" }));
  const probe = env => spawnSync(process.execPath, ["deploy/preflight.mjs"], {
    encoding: "utf8", env: { ...env, ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}) },
    timeout: 30000,
  });
  const success = probe(fromFiles);
  assert.equal(success.status, 0, success.stderr);
  await writeFile(tokenPath, token + "\n" + token);
  const invalid = probe(fromFiles);
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /HOUSEMAINTENANCE_ACCESS_TOKEN_FILE/);
  for (const secret of [token, "generated%3Fpassword", url, tokenPath, dbPath]) {
    assert.ok(!(success.stdout + success.stderr + invalid.stdout + invalid.stderr).includes(secret));
  }

  const options = { host, image: "registry.example.com/home/house@sha256:" + "a".repeat(64),
    namespace: "private-house", ingress: "internal", gateway: "gateway-system", ca: true };
  for (const key of ["host", "namespace", "ingress", "gateway", "image"]) {
    assert.throws(() => renderDeployment({ ...options, [key]: "bad value" }));
  }
  assert.throws(() => renderDeployment({ ...options, image: "house:latest" }));
  const list = renderDeployment(options);
  assert.equal(list.items.length, 5);
  assert.ok(list.items.every(entry => entry.metadata.namespace === options.namespace));
  const spec = kind => list.items.find(item => item.kind === kind).spec;
  const pod = spec("Deployment").template.spec;
  assert.equal(pod.automountServiceAccountToken, false);
  assert.equal(pod.securityContext.runAsNonRoot, true);
  assert.equal(pod.containers[0].securityContext.readOnlyRootFilesystem, true);
  assert.equal(pod.containers[0].image, options.image);
  assert.equal(pod.containers[0].readinessProbe.httpGet.path, "/api/ready");
  assert.equal(pod.containers[0].livenessProbe.httpGet.path, "/api/health");
  assert.ok(pod.volumes[0].secret.items.some(item => item.key === "database-ca"));
  assert.deepEqual(spec("Service").selector, spec("Deployment").template.metadata.labels);
  assert.deepEqual(spec("NetworkPolicy").podSelector, spec("Deployment").selector);
  assert.equal(spec("Ingress").tls[0].hosts[0], host);
  assert.equal(spec("Ingress").rules[0].http.paths[0].backend.service.name, "house-maintenance");
  assert.ok(!JSON.stringify(list).includes(token));
  const dockerfile = await readFile("Dockerfile", "utf8");
  for (const item of ["npm ci", "npm run build", "USER node", "deploy/preflight.mjs", "intelligence-pdf-worker.mjs"]) {
    assert.ok(dockerfile.includes(item));
  }
  const ignore = await readFile(".dockerignore", "utf8");
  assert.ok(ignore.startsWith("**") && !ignore.includes("!.data") && !ignore.includes("!.env"));
  console.log("Release checks passed for startup, secret files, TLS settings, redaction and Kubernetes resources.");
} finally {
  await rm(storage, { recursive: true, force: true });
}
