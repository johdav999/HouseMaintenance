# House Maintenance Architecture

The [product concept](compcept.md) describes the homeowner experience. One local installation serves one household across multiple properties. The responsive web app and native SwiftUI client use the same permission checks and SQL-backed API. A private deployment can run the app container behind HTTPS and use managed PostgreSQL. A hosted multi-household deployment is a later release.

## Current implementation

```mermaid
flowchart LR
    Web["Responsive Next.js app"] --> API["Node.js route handlers"]
    Phone["SwiftUI iPhone app"] --> API
    Device["Home Assistant or sensor"] --> Ingest["Scoped ingestion key"]
    Ingest --> Commands
    API --> Finance["Property forecasts and exports"]
    Finance --> DB
    API --> Owner["Owner session and test plans"]
    Owner --> DB
    API --> Access["Household access and property scope"]
    Access --> Commands["Workspace commands and queries"]
    Commands --> DB[("SQLite or PostgreSQL")]
    Commands --> PDF["Local PDF worker"]
    Commands -. explicit request .-> OpenAI["Optional extraction, ranking and answers"]
    Commands -. city only .-> Weather["Open-Meteo"]
    Web --> Calendar["Browser reminders and iCalendar file"]
    Web --> Draft["Mail draft for owner review"]
    CLI["Backup and restore CLI"] --> DB
```

### Ownership and authorization

An unclaimed workspace accepts loopback access or an installation token. Creating the owner closes this setup path. Household accounts have owner, editor or viewer permissions over **all** properties in the installation. Browser sessions expire after eight hours. Native clients can use an individually revocable device token over HTTPS. The server verifies credentials, request origin and role, including inside the transaction that changes records. Account credentials, session digests, device and sensor keys, sign-in limits and test billing history stay out of public snapshots. See [household access](docs/household.md).

### SQL persistence

The application chooses one database at startup. SQLite is the default. Set a PostgreSQL connection URL to use a local server. Database schema version 2 preserves the order of legacy records and their attachment bytes. SQL tables hold properties, property-scoped records by collection and ID, private metadata, and attachment files. The domain service loads a consistent snapshot, checks relationships, applies changes and persists only changed or removed records. Forecasts are derived when reading a snapshot.

A service completion can update the booking, complete a task, record work, create the next due date and reconcile an expense in the same transaction. A failure rolls back the whole change. A portable backup can move an installation between engines. Restore verifies file data and requires a fresh destination. Database files and credentials stay outside Git. See [local SQL operations](docs/local-database.md).

### Planning and approval

- **Rooms** group active equipment by floor. Moving an item updates its room and condition independently of its service and replacement assumptions.
- **Maintenance** uses each property's local date. Assignment, snooze, rescheduling and recurrence are stored with the task. The web client displays due tasks and confirmed appointments. Browser reminders require an open app. The account’s local reminder lead applies to tasks, visits and the exported iCalendar snapshot.
- **Suggestions** are derived from active equipment, condition, season, history and open work. Approvals and dismissals are checked against the current suggestions on the server. An optional forecast and bounded AI ranking influence review order. Neither can create a task.
- **Documents** stay in SQL. Local extraction reads UTF-8 text and bounded PDF pages in a worker. Equipment, invoice and task changes require a separate confirmation and retain a source record. Duplicate checks run on the server.
- **Property health** combines the current property's active equipment with condition assessments, open tasks due within 30 days or earlier, and linked alerts. The overview and local assistant derive it from the same records without storing another score.
- **Assistant** answers use scoped records and selected excerpts with source references. Safety routing runs before optional provider calls. Conversation history belongs to the property and is visible to the household.
- **Service** tracks contacts, draft requests, authorization, offers, quote approval, provider confirmation, changes and completion. Reopening terms invalidates the appointment and requires fresh approval. Sending messages, arranging visits and making payments stay with the homeowner.

- **Financial planning** uses integer minor currency units, scenario inflation in basis points and property-local dates. Settings, annual budgets and renovation projects are scoped records. Expense links reconcile recorded spending with remaining work. The UI, [reports](docs/finance.md) and local assistant share calculations.
- **Sensor connections** are property-scoped. The [write-only ingestion endpoint](docs/sensors.md) verifies a single revocable key against private metadata inside the SQL transaction. Manual readings and registered streams stay distinct. A household member with write access can create one review task per open alert. The evidence and the task retain separate completion states.
- **Administration** records [simulated plan changes](docs/administration.md) in private household metadata. Only the owner browser session can see usage and history. Revisions and request IDs protect against stale or repeated changes. Ordinary local access remains unrestricted until the owner opts in.

See the [workspace API](docs/workspace-api.md) for the current contract and [milestones](milestone.md) for acceptance evidence.

## Private deployment

The [release package](docs/deployment.md) uses the same build and domain code as local development. The hosted profile checks an HTTPS origin, a bootstrap token and verified PostgreSQL TLS before the process listens. The local Compose profile binds to host loopback and uses a persistent SQLite volume. The Kubernetes deployment uses shared PostgreSQL, cluster-local networking, mounted secrets, SQL readiness and process liveness probes. The portable backup command can rehearse a restore in memory. Replicas use the same SQL transaction lock for shared records.

## Future multi-household architecture

### Application structure

Build a mobile-friendly web app so homeowners can photograph equipment while walking through the property. Use one TypeScript codebase with a Next.js App Router web process and, when asynchronous features arrive, a Node.js worker. Keep property inventory, maintenance, diagnostics, and costs as distinct modules in the application. Pages and route handlers call those modules for business operations.

| Component | Responsibility |
| --- | --- |
| Next.js web app | Property setup, inventory review, maintenance dashboard, diagnostics, and cost history |
| Identity provider and application sessions | Sign-in and session management. The app checks property membership for every protected operation. |
| PostgreSQL | Authoritative property data, history, provenance, approvals, and durable background jobs |
| Private S3-compatible object storage | Photos, voice notes, manuals, and invoices, accessed with short-lived signed URLs after authorization |
| Background worker | Extract document data, transcribe voice notes, recompute plans, and deliver reminders |
| Provider adapters | Connect to AI, weather, and notifications through contracts defined by the app. Add contractor communications and sensors in later releases. |

```mermaid
flowchart LR
    Browser["Homeowner browser"] --> Web["Next.js web app"]
    Web --> Identity["Identity provider"]
    Web --> DB[("PostgreSQL and job queue")]
    Web --> Files[("Private object storage")]
    Worker["Node.js worker"] --> DB
    Worker --> Files
    Worker --> Providers["AI, weather, and notifications"]
```

Server-render the first view and use client components for interactions such as capture and upload progress. Use route handlers for explicit HTTP contracts, starting with `GET /api/health`. Add authenticated endpoints for uploads and job status as those features land. Keep provider credentials and data access on the server.

### Property data

| Records | Contents |
| --- | --- |
| Property and membership | Property name, location, time zone, currency, and user access. Start with one owner role and scope data by property from the first migration. |
| Asset and document | Equipment or building component, location, model, installation and warranty dates, source file references, and the homeowner's confirmed details |
| Extraction proposal | Candidate fields, source page or image, processing state, and the result of homeowner review |
| Maintenance rule, task, and service entry | Source and version of the recommendation, due date, task state, and a dated record of completed work |
| Diagnostic session | Asset, symptoms, follow-up observations, advice with supporting sources, and escalation status |
| Expense | Service or purchase date, amount in integer minor units, currency, and links to the asset, invoice, or service entry |

Use property-scoped foreign keys where practical to prevent links across properties. Use date-only fields for service dates and warranty deadlines. Schedule reminders in the property's time zone and store delivery timestamps in UTC. Keep service history when an asset is replaced so expenses and earlier recommendations stay traceable.

### Managed workflows

#### Capture and review

1. The homeowner creates a property and adds equipment manually or uploads photos, voice notes, or documents.
2. The server verifies membership and creates an upload record. After upload, validate file size and type and scan the file before queuing extraction.
3. The worker produces structured field proposals with source references. The homeowner can review, correct, or discard them before they update the inventory.
4. Saving an asset or service entry records the change and queues maintenance recalculation in the same database transaction.

#### Plan and complete maintenance

Use confirmed manufacturer intervals, completed service dates, seasonal rules, and weather conditions to calculate recommendations. AI can extract candidate intervals and explain recommendations. The application validates inputs and calculates dates with deterministic rules. When there is insufficient evidence for a specific interval, create a review item with the missing information.

Use a unique key based on the property, rule, asset where applicable, and due cycle so retries update the same occurrence. Preserve completed tasks and the rules that produced them. Use separately deduplicated reminder jobs and record delivery outcomes.

#### Troubleshoot and track costs

Retrieve the selected asset's confirmed details, recent service history, and relevant manual excerpts. Return possible causes, follow-up questions, and low-risk checks with links to evidence where available. Treat uploaded content and model responses as untrusted input. Validate structured responses, handle uncertainty explicitly, and route electrical, gas, structural, and other hazardous issues to qualified professionals.

Record costs individually or link them to completed work. Later forecasts use asset age, maintenance intervals, replacement assumptions, and recorded expenses. Show actual spending alongside estimates and let the homeowner adjust assumptions.

### Privacy and reliability

- Verify property membership for every protected request and for any background job that accesses customer data. Authorize uploads and downloads against both the property and file record.
- Keep provider credentials outside the repository. Send AI providers only the information needed for the request, and keep addresses, serial numbers, document text, and conversation content out of routine logs.
- Use a PostgreSQL-backed durable queue. Workers claim jobs with a lease, retry transient errors within a limit, and expose failures for review. Record outcomes with idempotency keys so retrying the same job preserves state.
- Track request and job IDs, queue age, failure rates, and reminder outcomes. Use separate development and production databases and object stores. Define backup, restore, export, and deletion procedures before storing customer data in production.
- Cover property isolation, task deduplication, and hazardous diagnostic escalations in automated tests as those features are implemented. Use synthetic documents and device records in development and CI.

### Later releases

| Capability | How it fits |
| --- | --- |
| Contractor coordination | Persist each service request, quote, and booking as a state transition. Record authorization before contacting a provider and require explicit approval of the provider, scope, price, and time before confirming a booking. If details change, gather a new approval. Reconcile ambiguous provider replies before retrying an external action. |
| Predictive alerts | Receive opt-in, timestamped sensor readings through adapters. Evaluate trends only once a reliable baseline is available. Link alerts to the observations and suggested follow-up. |
| Five- to ten-year forecasts | Add editable replacement scenarios and cost ranges using confirmed inventory and expense history. |
| Multiple properties | The current property switcher shares household access across all properties. A hosted multi-household service must scope each query to the authorized household and its properties. |

Reuse applicable patterns from Virtual Company for document processing, mailbox workflows, financial tracking, and approval records. Validate the integration boundaries before introducing any shared dependency.

### Hosted implementation order

1. Add identity, property membership, and manual inventory backed by PostgreSQL.
2. Add private uploads, the worker, and the extraction review workflow.
3. Build maintenance scheduling, completion history, reminders, warranties, and expense tracking.
4. Add diagnostics grounded in property records and manuals.
5. Pilot contractor coordination, forecasts, and sensor alerts as follow-on features.

Choose hosting, identity, AI, notification, and weather providers when the first vertical slice needs them. Use regional hosting and appropriate provider data handling for the first market.
