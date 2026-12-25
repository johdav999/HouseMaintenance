# Release and private deployment

One installation serves **one household**. Separate households require separate deployments, secrets and databases. The app runs locally without a hosted account. The hosted option below uses an existing Kubernetes cluster, a private HTTPS ingress and PostgreSQL. Rendering or validating files does not create resources. Keep production DNS, payments, provider credentials and public distribution out of a rehearsal.

## 1. Verify the release

Use Node.js 24 or the latest Node.js 22 release. Start in a clean checkout and keep credentials out of build arguments.

```sh
npm ci
npm run lint
npm test
npm run build
npm run smoke
npm run test:browser
docker compose -f compose.app.yaml config --quiet
```

The browser suite uses an installed Chrome or Edge. Supply `BROWSER_EXECUTABLE` for another Chromium path. The default paths cover Windows Edge, macOS Chrome and Linux Google Chrome. The suite starts the production build on a temporary loopback port with synthetic household data. It substitutes a notification object, blocks external page requests and deletes its temporary database when finished. To save review screenshots, set `HOUSEMAINTENANCE_BROWSER_SHOTS` to an output directory.

Run the [migration suite](local-database.md#verify-the-database-workflow) on a dedicated empty PostgreSQL database. Use another **disposable empty** database for the HTTP suite. The tests intentionally leave records there. Never point either suite at a household database.

| Command | What it exercises |
| --- | --- |
| `npm run smoke` | Local container preflight, temporary SQLite, production routes, two restarts, backup recovery and a failed SQL readiness check |
| `npm run smoke -- --postgres` | Production routes with a separate empty PostgreSQL database in `HOUSEMAINTENANCE_TEST_POSTGRES_URL`, including two simultaneous app instances |
| `npm run smoke:hosted` | The same PostgreSQL test with verified SQL TLS, hosted preflight, an HTTPS origin and secure browser cookies. Traffic between the test driver and app stays on loopback. |

Both PostgreSQL runs submit the same renovation concurrently through separate app instances. They check that the owner session works on both instances, the renovation is recorded once and revoking a sensor credential on one instance takes effect on the other.

For the hosted rehearsal supply a TLS-enabled database URL ending in `?sslmode=verify-full`. If needed, point `NODE_EXTRA_CA_CERTS` to the database CA certificate **before launching Node**. Run the [native simulator tests](../ios/README.md) on macOS separately.

## 2. Try the container locally

The existing `compose.yaml` runs only a development PostgreSQL database. `compose.app.yaml` uses the full app image and a separate SQLite volume, with only host loopback published. This rehearsal starts empty. It does not import the desktop workspace.

```sh
npm run release:bootstrap
docker compose -f compose.app.yaml up --build --wait
```

The first command creates a random token in `.data/deploy/bootstrap` without printing or overwriting it. Use a private, unsynced checkout for this command. On Linux, ensure the container’s UID 1000 can read the mounted secret without granting public access. Open [the local app](http://127.0.0.1:3000), use the token and create the owner account. A claimed household ignores the bootstrap token. Keep the token file for future container starts. For Docker Desktop, first start the Linux container engine.

Stop with `docker compose -f compose.app.yaml down`. Keep the named volume. To build just the image, use `docker build -t house-maintenance:review .`. The two-stage [Dockerfile](../Dockerfile) installs locked packages and runs Node as the unprivileged user. The build context excludes credentials, workspaces, backups and local build output. The runtime keeps the PDF worker and database CLI.

## 3. Prepare one hosted environment

Choose the cluster, managed PostgreSQL instance and region with the property owner. Configure private SQL networking, a dedicated database and a role with schema creation and migration permissions for that database. Enable managed backups, point-in-time recovery and encrypted storage. The current app keeps documents in SQL, so database recovery also recovers the attachments. It does not require public object storage.

The hosted container runs [preflight](../deploy/config.mjs) before it listens. To check a proposed configuration without connecting to a provider, inject these variables into the shell and run `npm run release:check`. The command does not read local environment files or print secrets.

| Variable | Required value |
| --- | --- |
| `HOUSEMAINTENANCE_PROFILE` | `hosted` |
| `HOUSEMAINTENANCE_DEMO` | `0` |
| `HOUSEMAINTENANCE_PUBLIC_ORIGIN` | Exact HTTPS origin such as `https://house.example.com` without a path, credentials or trailing slash |
| `HOUSEMAINTENANCE_DATABASE_URL_FILE` | Absolute private file with one PostgreSQL URL. Include a username, encoded password, host, database and only `?sslmode=verify-full`. Leave `HOUSEMAINTENANCE_DB_PATH` unset. |
| `HOUSEMAINTENANCE_ACCESS_TOKEN_FILE` | Absolute private file containing a fresh random 32-byte base64url bootstrap token |
| `NODE_EXTRA_CA_CERTS` | Optional mounted private CA bundle used by Node to validate the SQL certificate |
| `OPENAI_API_KEY_FILE` | Optional private provider secret. Leave provider credentials and model names unset for a local-only rehearsal. |

For secrets, set either the file variable or the corresponding value variable without `_FILE`. The launcher rejects conflicting values. These settings follow the [node-postgres TLS configuration](https://node-postgres.com/features/ssl). Use the same image digest for every replica. Keep the ingress controller responsible for HTTPS enforcement, request limits, rate limits and forwarding the correct origin. Allow the 8 MiB document limit plus multipart overhead. See [Next.js self-hosting guidance](https://nextjs.org/docs/app/guides/self-hosting).

### Infrastructure inputs

Use a dedicated namespace, a registry image already accessible to the cluster, an internal ingress class and a network policy implementation. Set up [Kubernetes Secrets](https://kubernetes.io/docs/concepts/configuration/secret/) through the environment’s private secret manager. Avoid committing Secret manifests, encoded credentials or generated household backups.

| Secret name | Keys |
| --- | --- |
| `house-maintenance-runtime` | `database-url` and `bootstrap`. Add `database-ca` and pass `--ca` to the renderer if the database requires a custom CA. |
| `house-maintenance-tls` | A TLS certificate and private key for the exact hostname, managed by the cluster operator |

Render a deployment with a published, immutable image reference. Replace the illustrative digest and labels for your environment. The `--gateway` parameter is the namespace running the ingress controller.

```sh
node deploy/render.mjs --namespace=sample-house --host=house.example.com --ingress=private --gateway=edge --image=registry.example.com/home/house@sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa > house-release.json
```

The [renderer](../deploy/render.mjs) outputs a Kubernetes List containing a network policy, two-replica deployment, disruption budget, ClusterIP service and [TLS ingress](https://kubernetes.io/docs/concepts/services-networking/ingress/). Traffic to port 3000 comes from the gateway namespace. The pod runs with a read-only root filesystem, a writable temporary cache, no mounted service account token and no Linux capabilities. All durable records use shared PostgreSQL. Review the class and controller configuration to keep access private.

## 4. Launch and verify after approval

1. Confirm the selected cluster context and private namespace. Confirm a recent backup, a verified restore, an available rollback image, owner access and a maintenance window.
2. Validate with `kubectl apply --dry-run=server -f house-release.json`. This contacts the selected environment. Review the output and `kubectl diff -f house-release.json` before applying any changes.
3. For an approved release, apply the reviewed file with `kubectl apply -f house-release.json`. Inspect `kubectl -n sample-house rollout status deployment/house-maintenance --timeout=5m`. Update the namespace in commands to match the release.
4. Check `GET /api/health` for process liveness and `GET /api/ready` for SQL availability and schema compatibility. Both responses omit credentials and household data. A failed SQL check returns HTTP 503. See [Kubernetes probe semantics](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/).
5. Before exposing the app to intended members, verify the certificate, HTTP rejection or redirect, rejected unauthenticated workspace access, successful owner sign-in and rejected viewer writes. Test a document round-trip, calendar export and sensor revocation in staging. Keep ingress restricted after onboarding.
6. Monitor error rates, failed readiness, SQL pool usage, storage, backup age and application latency. Do not collect Authorization or Cookie headers, document content, questions or database URLs in logs. Restart the deployment after rotating mounted credentials because the process reads them at startup.

## Recovery

Create a portable backup with the [database CLI](local-database.md) and check it with `npm run db:verify -- /private/backup.json`. In the hosted image use `node --import ./deploy/preflight.mjs scripts/workspace-db.mjs backup /private/backup.json` in a controlled maintenance container with a private writable backup mount. Copy it to protected durable storage. The normal application pods have no backup mount.

For an application-only regression with compatible schema, use `kubectl -n sample-house rollout undo deployment/house-maintenance` and recheck readiness and owner access. [Deployment revision history](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/) is limited to three prior replicasets in this template. For an incompatible database change, pause writers, recover to a fresh database and validate it before changing the secret and restarting the known-good image. Retain the original until the owner verifies the result. A portable restore discards sessions, device digests and sensor keys. Issue new keys only after checking access. A managed database snapshot can include old credentials, so explicitly review and revoke them after restoring.

Live payments, public onboarding, external communications, an App Store release and multi-household tenancy require separate work and explicit launch decisions.
