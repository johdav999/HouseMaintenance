# House Maintenance Architecture

The [product concept](compcept.md) describes the homeowner experience. The current implementation is a single-household installation with a Next.js web app, a SwiftUI iPhone client, and a shared workspace API. Its SQL database is SQLite. The table and deployment notes under **Hosted architecture** describe the path to a managed, multi-household service.

## Current implementation

```mermaid
flowchart LR
    Web["Next.js browser client"] --> API["Workspace API"]
    Phone["SwiftUI iPhone client"] --> API
    API --> SQLite[("SQLite database")]
    API --> OpenAI["Optional evidence extraction"]
    API --> Weather["On-demand city forecast"]
```

Both clients use the same validated commands and property-scoped records. The Node.js server owns writes in SQLite, where transactions preserve related maintenance, cost, and approval changes. The database holds equipment, service history, expenses, sensor readings, alerts, and archived equipment documents. Browser users can sign in with a configured installation token and a signed HttpOnly session. Native clients use the same token as a Bearer credential. Use a secure HTTPS endpoint for an iPhone or remote preview.

The maintenance and troubleshooting rules use the recorded equipment and homeowner observations. Forecasts are calculated from the inventory and expense history. OpenAI extraction is optional and its proposed details are reviewed before saving. Weather is checked on demand using the city the homeowner supplies. Service approvals are recorded locally and the homeowner confirms with the provider. Sensor readings can be entered through a client or the authorized workspace API.

See the [workspace API](docs/workspace-api.md) for the current contract and the [implementation plan](milestone.md) for acceptance evidence.

## Hosted architecture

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
| Multiple properties | Use the existing membership model to scope access. Add property switching and subscription entitlements when needed. |

Reuse applicable patterns from Virtual Company for document processing, mailbox workflows, financial tracking, and approval records. Validate the integration boundaries before introducing any shared dependency.

### Hosted implementation order

1. Add identity, property membership, and manual inventory backed by PostgreSQL.
2. Add private uploads, the worker, and the extraction review workflow.
3. Build maintenance scheduling, completion history, reminders, warranties, and expense tracking.
4. Add diagnostics grounded in property records and manuals.
5. Pilot contractor coordination, forecasts, and sensor alerts as follow-on features.

Choose hosting, identity, AI, notification, and weather providers when the first vertical slice needs them. Use regional hosting and appropriate provider data handling for the first market.
