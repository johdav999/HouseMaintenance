# Workspace API

Use `GET /api/workspace` to read the workspace and `POST /api/workspace` with a JSON command to apply a change. Both return the current workspace directly. Errors return `{ "error": "message" }`. When `HOUSEMAINTENANCE_ACCESS_TOKEN` is set, pass it in the `Authorization: Bearer …` header. The browser may instead use the same-origin workspace session.

The snapshot and command types are defined in [workspace.ts](../src/domain/workspace.ts). Commands are flat objects discriminated by `type`. A property ID is required for every command except `addProperty`. Existing record IDs must refer to the same property. Date-only values use `YYYY-MM-DD`. Sensor timestamps use ISO 8601 UTC. Amounts are nonnegative integers in the property's minor currency unit.

| Command | Required fields besides type and propertyId | Optional fields |
| --- | --- | --- |
| addProperty, updateProperty | name, location, timeZone, currency | |
| addAsset, updateAsset | name, category, location. Updates require assetId. | manufacturer, model, serialNumber, installedOn, warrantyExpiresOn, serviceIntervalMonths, serviceCostMinor, replacementCostMinor, lifespanYears |
| retireAsset | assetId | retiredOn |
| addTask | title, reason, dueOn | assetId, intervalMonths |
| completeTask | taskId | completedOn, notes |
| addExpense | description, amountMinor, date | assetId, category |
| removeExpense | expenseId | |
| addDiagnosis | symptoms | assetId |
| addRequest | description | assetId |
| authorizeRequest | requestId, approved=true | |
| addQuote | requestId, provider, scope, amountMinor, appointmentOn | |
| approveQuote | requestId, quoteId, approved=true | |
| completeRequest, cancelRequest | requestId | |
| addReading | sensor, metric, value, recordedAt | assetId |
| dismissAlert | alertId | |

Retiring equipment preserves service and cost history. Completing a recurring task starts the next cycle from the completion date. Dates use the property's time zone when omitted. Quotes are entered manually and require a separate approval. Request states and approvals are local records.

## Storage and access

The SQLite database defaults to `.data/workspace.sqlite` in the launch directory. Set `HOUSEMAINTENANCE_DB_PATH` to an absolute file path on persistent storage to override it. The database initializes with synthetic records. Set `HOUSEMAINTENANCE_DEMO=0` before first launch for an empty database. After initialization, this setting does not alter saved data.

For a consistent file backup, stop all app instances using the database before copying it. Keep the database and any adjacent SQLite WAL files together if present. To restore, stop the app and restore the backup into a clean database directory before restarting.

Tokenless operation is for a trusted loopback deployment. Bind the server to loopback or configure an access token before exposing it on a network. Use HTTPS for remote access. The token grants access to the entire single-owner workspace. Set a new token to invalidate existing sessions. Use `POST /api/workspace/session` with the Bearer token to create an eight-hour browser session and `DELETE /api/workspace/session` to clear it. Successful workspace responses report `X-Workspace-Access: protected` or `local`.

## Sensor units

`humidity` is relative humidity in percent, `temperature` is in degrees Celsius, `waterFlow` is in liters per minute, and `energy` is in kWh over the sensor's consistent measurement interval. Alerts use the recorded measurements and explain the observations that crossed a threshold.

## Evidence, documents, and weather

These endpoints use the same workspace credentials and property scoping.

| Endpoint | Contract |
| --- | --- |
| `POST /api/evidence` | Multipart `propertyId`, optional `assetId`, and `file`. Returns a proposal and any warnings. Save confirmed equipment fields with a separate workspace command. |
| `GET /api/attachments` | Query `propertyId` and `assetId` to list attachment metadata. |
| `POST /api/attachments` | Multipart `propertyId`, `assetId`, `type`, and `file`. Types are `manual`, `warranty`, `invoice`, and `other`. Files and metadata are stored in SQLite. |
| `GET /api/attachments/{id}` | Download the file with matching `propertyId` and `assetId` in the query. |
| `DELETE /api/attachments/{id}` | Remove the file using the same query parameters and JSON `{"confirmed":true}`. |
| `POST /api/weather` | JSON `propertyId` and `city`. Returns the forecast minimum for three local calendar days and freeze guidance where applicable. |
