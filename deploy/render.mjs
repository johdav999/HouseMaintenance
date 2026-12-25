import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { validHostname } from "./config.mjs";

const name = "house-maintenance";
const labels = { "app.kubernetes.io/name": name };
const field = { type: "string" };
const isLabel = value => typeof value === "string" && /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(value);

export function renderDeployment({ host, image, namespace, ingress, gateway, ca }) {
  if (!validHostname(host)) throw new Error("Specify a DNS name using --host.");
  if (!isLabel(namespace) || !isLabel(ingress) || !isLabel(gateway)) {
    throw new Error("Provide --namespace, --ingress and --gateway as DNS labels for the app, ingress class and gateway namespace.");
  }
  if (typeof image !== "string" || !/^[a-z0-9.-]+(?::\d+)?\/(?:[a-z0-9]+(?:[._-][a-z0-9]+)*\/)*[a-z0-9]+(?:[._-][a-z0-9]+)*@sha256:[a-f0-9]{64}$/.test(image)) {
    throw new Error("Use a registry path pinned by immutable digest with --image.");
  }
  const metadata = { name, namespace, labels };
  const secretItems = [{ key: "database-url", path: "database-url" }, { key: "bootstrap", path: "bootstrap" }];
  const root = "/run/secrets/house";
  const env = [
    { name: "HOUSEMAINTENANCE_PROFILE", value: "hosted" },
    { name: "HOUSEMAINTENANCE_DEMO", value: "0" },
    { name: "HOUSEMAINTENANCE_PUBLIC_ORIGIN", value: "https://" + host },
    { name: "HOUSEMAINTENANCE_ACCESS_TOKEN_FILE", value: root + "/bootstrap" },
    { name: "HOUSEMAINTENANCE_DATABASE_URL_FILE", value: root + "/database-url" },
  ];
  if (ca) {
    secretItems.push({ key: "database-ca", path: "database-ca.pem" });
    env.push({ name: "NODE_EXTRA_CA_CERTS", value: root + "/database-ca.pem" });
  }
  const probe = (path, periodSeconds, failureThreshold, timeoutSeconds) => ({
    httpGet: { path, port: "http" }, periodSeconds, failureThreshold, timeoutSeconds,
  });
  const pod = {
    automountServiceAccountToken: false,
    terminationGracePeriodSeconds: 45,
    securityContext: {
      runAsNonRoot: true, runAsUser: 1000, runAsGroup: 1000, fsGroup: 1000,
      seccompProfile: { type: "RuntimeDefault" },
    },
    containers: [{
      name, image, env, imagePullPolicy: "IfNotPresent", ports: [{ containerPort: 3000, name: "http" }],
      securityContext: { allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: { drop: ["ALL"] } },
      resources: { requests: { cpu: "250m", memory: "512Mi" }, limits: { cpu: "2", memory: "1536Mi" } },
      startupProbe: probe("/api/health", 3, 30, 2),
      livenessProbe: probe("/api/health", 15, 4, 3),
      readinessProbe: probe("/api/ready", 10, 3, 6),
      volumeMounts: [
        { name: "settings", mountPath: root, readOnly: true },
        { name: "tmp", mountPath: "/tmp" },
        { name: "cache", mountPath: "/app/.next/cache" },
      ],
    }],
    volumes: [
      { name: "settings", secret: { secretName: "house-maintenance-runtime", items: secretItems, defaultMode: 0o440 } },
      { name: "tmp", emptyDir: { sizeLimit: "200Mi" } },
      { name: "cache", emptyDir: { sizeLimit: "200Mi" } },
    ],
  };
  return {
    apiVersion: "v1", kind: "List",
    items: [
      {
        apiVersion: "networking.k8s.io/v1", kind: "NetworkPolicy", metadata,
        spec: {
          podSelector: { matchLabels: labels }, policyTypes: ["Ingress"],
          ingress: [{ from: [{ namespaceSelector: { matchLabels: { "kubernetes.io/metadata.name": gateway } } }],
            ports: [{ protocol: "TCP", port: 3000 }] }],
        },
      },
      {
        apiVersion: "apps/v1", kind: "Deployment", metadata,
        spec: {
          replicas: 2, minReadySeconds: 10, progressDeadlineSeconds: 300, revisionHistoryLimit: 3,
          strategy: { type: "RollingUpdate", rollingUpdate: { maxUnavailable: 0, maxSurge: 1 } },
          selector: { matchLabels: labels }, template: { metadata: { labels }, spec: pod },
        },
      },
      {
        apiVersion: "policy/v1", kind: "PodDisruptionBudget", metadata,
        spec: { minAvailable: 1, selector: { matchLabels: labels } },
      },
      {
        apiVersion: "v1", kind: "Service", metadata,
        spec: { type: "ClusterIP", selector: labels, ports: [{ name: "http", port: 80, targetPort: "http" }] },
      },
      {
        apiVersion: "networking.k8s.io/v1", kind: "Ingress", metadata,
        spec: {
          ingressClassName: ingress,
          tls: [{ hosts: [host], secretName: "house-maintenance-tls" }],
          rules: [{ host, http: { paths: [
            { path: "/", pathType: "Prefix", backend: { service: { name, port: { name: "http" } } } },
          ] } }],
        },
      },
    ],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const { values } = parseArgs({
      options: { host: field, image: field, namespace: field, ingress: field, gateway: field, ca: { type: "boolean" } },
    });
    console.log(JSON.stringify(renderDeployment(values), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
