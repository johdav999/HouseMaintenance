# Workspace API

The [workspace types](../src/domain/workspace.ts) describe the installation snapshot. A successful `GET /api/workspace` reads it. `POST /api/workspace` takes one JSON command and returns the committed snapshot. Errors use `{"error":"message"}`. Clients should wait for success before showing a completed change. Concurrent actions against a stale service state can return 409.

## Access and storage

- Before owner setup, localhost can access a workspace with no installation token configured. If configured, supply the installation token as a Bearer credential or exchange it for a browser session.
- After setup, use an individual browser session or a personal device token as `Authorization: Bearer …`. The household password is only used with the session and account endpoints. See [household actions and permissions](household.md) for role restrictions, setup and revocation.
- A successful workspace response includes `access` with the signed-in user and visible membership. `X-Workspace-Access` reports `protected` or `local`. On 401, read `X-Sign-In` to choose the account or token form. A 403 indicates an origin, transport or permission failure.
- Each installation uses [SQLite or PostgreSQL](local-database.md). Application records and attachment bytes use the same database. All accounts share the household's properties. Credentials and private session records never appear in the public workspace.

## Commands

Each command includes `type` and, except for `addProperty`, `propertyId`. Referenced IDs must belong to that property. Dates use `YYYY-MM-DD` in the property time zone. Sensor timestamps use ISO 8601 UTC. Cost commands use nonnegative integers in the property's minor currency unit. Confirmations are JSON booleans. See [upkeep](../src/domain/upkeep.ts), [service](../src/domain/service.ts) and [intelligence](../src/domain/intelligence.ts) for field types.

| Command | Required fields besides type and propertyId | Optional fields |
| --- | --- | --- |
| addProperty, updateProperty | name, location, timeZone, currency | |
| addAsset, updateAsset | name, category, location. Updates require assetId. | manufacturer, model, serialNumber, installedOn, warrantyExpiresOn, serviceIntervalMonths, serviceCostMinor, replacementCostMinor, lifespanYears, roomId, condition |
| retireAsset | assetId | retiredOn |
| addRoom, updateRoom | name, floor. Updates require roomId. | |
| removeRoom | roomId | |
| placeAsset | assetId | roomId, condition |
| addTask | title, reason, dueOn | assetId, intervalMonths |
| updateTaskPlan | taskId | dueOn, appointmentOn, snoozedUntil, assigneeId |
| approveSuggestion, dismissSuggestion | key from the current planning response | |
| completeTask | taskId | completedOn, notes |
| addExpense | description, amountMinor, date | assetId, category |
| removeExpense | expenseId | |
| addDiagnosis | symptoms | assetId |
| deleteConversation | conversationId, confirmed=true | |
| addReading | sensor, metric, value, recordedAt | assetId |
| dismissAlert | alertId | |

Omitted fields in `updateTaskPlan` and `placeAsset` retain their current values. Use an empty string to clear a room, assignment, appointment or snooze date. Completing a recurring task records history and schedules the next cycle from the completion date. Removing a room leaves equipment unassigned. Retiring equipment preserves service and cost history.

### Contractor and booking commands

| Command | Required fields besides type and propertyId | Optional fields |
| --- | --- | --- |
| addContractor, updateContractor | name, trade. Updates require contractorId. | email, phone, notes, rating from 1 to 5 |
| archiveContractor | contractorId, confirmed=true | |
| addRequest | description | assetId, taskId |
| authorizeRequest | requestId, approved=true | |
| recordContact | requestId, contractorId, confirmed=true | |
| addQuote | requestId, provider, scope, amountMinor, appointmentOn | contractorId to use its saved name, time as local HH:mm |
| approveQuote | requestId, quoteId, approved=true | |
| reopenRequest | requestId, reason, confirmed=true | |
| confirmBooking | requestId, quoteId, reference, confirmed=true | |
| completeRequest | requestId | completedOn, notes, either amountMinor or expenseId |
| cancelRequest | requestId | |

The owner authorizes contact, approves a specific offer, then records confirmation from the provider. Changed terms invalidate confirmation and require a new approval. Complete linked tasks through their booked request or cancel the request first. See the [service workflow](service.md) for cost reconciliation. No command sends mail, contacts a provider or processes payment.

## Planning and evidence endpoints

These endpoints use the same access credentials. For GET, fields are query parameters. For POST, send JSON unless a multipart upload is specified.

| Endpoint | Contract |
| --- | --- |
| `GET /api/planning` | `propertyId` returns the pending local suggestions with stable keys, reasons and proposed dates. |
| `POST /api/planning` | `propertyId`, `city`, optional `ai: true`. Returns a weather summary, freeze risk, priority keys and warnings. This never approves a task. |
| `POST /api/weather` | `propertyId`, `city`. Returns a three-day forecast minimum and any freeze guidance. |
| `POST /api/evidence` | Multipart `propertyId`, optional `assetId`, and `file`. Returns a proposal and warnings. Save confirmed equipment fields with a separate command. |
| `GET /api/attachments` | `propertyId` and `assetId` list attachment metadata. |
| `POST /api/attachments` | Multipart `propertyId`, `assetId`, `type` and `file`. Types are manual, warranty, invoice and other. Identical bytes on the same equipment reuse the existing attachment. |
| `GET /api/attachments/{id}` | Download the file with matching `propertyId` and `assetId`. |
| `DELETE /api/attachments/{id}` | Owner only. Same query parameters and JSON `{"confirmed":true}`. |
| `GET /api/intelligence/documents` | `propertyId`, optional `q`, `type` and `assetId` for search. Supply both `id` and `assetId` for one document review. |
| `POST /api/intelligence/documents` | `propertyId`, `assetId`, `id`, `action`. Use `extract` and optional `allowOnline: true` to request extraction. Use `apply` with `kind`, reviewed `fields` and `confirmed: true` to save. |
| `GET /api/intelligence/assistant` | Returns whether an optional model is configured. |
| `POST /api/intelligence/assistant` | Send `propertyId`, `question`, a unique UUID as `turnId` and optional `conversationId`. Reuse the turn ID when retrying the same question. Optional `online` and `shareExcerpts` apply to this turn only. Returns the saved conversation. |

Document review fields use strings, including decimal expense amounts in major currency units. They are validated and converted to minor units on application. See [document and assistant limits](intelligence.md).

## Planning, sensors and administration

| Endpoint | Contract |
| --- | --- |
| `GET /api/finance` | Select a property, horizon and scenario. Returns JSON or a downloadable Excel or PDF report. See [settings, project and budget commands](finance.md). |
| `POST /api/sensors/import` | Validate a batch without saving. Commit reviewed rows using `importSensorReadings`. |
| `GET /api/sensors/token`, `POST /api/sensors/token` | Owner-only status and key management. Issued keys cannot read workspace data. |
| `POST /api/sensors/ingest` | Write readings under one enabled sensor credential. See [sensor commands and units](sensors.md). |
| `GET /api/administration`, `POST /api/administration` | Owner browser session only. [Test subscriptions, usage and activity](administration.md). |
| `GET /api/health`, `GET /api/ready` | Process liveness and database readiness for [private deployment](deployment.md). |

Use `planAlert` with `propertyId` and `alertId` to create a review task for an open alert. The server verifies scope and links the task using `alertId`. A repeated command returns the existing task, including after completion. The separate `dismissAlert` command acknowledges the alert.

## Sensor units

`humidity` is relative humidity in percent, `temperature` is degrees Celsius, `waterFlow` is liters per minute, and `energy` is kWh over the sensor's measurement interval. Alerts explain the observations that crossed a threshold.
