# House Maintenance Implementation Plan

[Product concept](compcept.md) · [Architecture](architecture.md) · [Web and iPhone design](design.md)

The latest work is in [milestones 8–20](#milestones-8-through-20). See [observed results](#observed-results-for-this-release) for the tested environments and remaining rollout steps.

## Delivery assumptions

- Deliver a working homeowner application through the web and an iPhone client. The Windows host can build and exercise the web and shared API. An iPhone simulator or device build requires macOS and Xcode.
- Start with a single household installation, configurable access, and persistent local data. Keep API and storage boundaries explicit so a hosted release can add managed identity, multiple households, and private object storage. Local PostgreSQL support arrived in milestone 8.
- The app should work without extra hardware or external provider credentials. Use the owner's confirmed data for schedules, costs, and approvals. Live AI, notifications, provider communications, and hardware connections depend on available configuration. Show the user whether an operation was completed, prepared for review, or requires an integration.
- Use GitHub `main` for shared approved history. Local and cloud edits travel as Git commits, with cloud tasks using separate workspaces.

## First release · Milestones 1–6

The evidence below describes the first local release. The second release extends its original SQLite, access and service contracts.

| Milestone | Working outcome | Depends on | Owner | Acceptance evidence | Status |
| --- | --- | --- | --- | --- | --- |
| 1. Repository and design | Versioned Next.js app, CI, GitHub remote, local/Cloud workflow, and web/iPhone design reference | Repository access and npm registry | Coordinator, Sol, Terra | Published to GitHub main. Installed the Windows task and passed fast-forward pull, push, and ignored-file tests in independent Git fixtures. Cloud environment setup requires account sign-in. | Delivered with Cloud account setup pending |
| 2. Property and activity | Protected workspace, SQLite property and equipment records, maintenance, history, warranties, and expenses | Shared API and SQL store | Sol on server, coordinator on web | Direct checks passed for persistent records across database reopen, property scoping, history, due dates, expenses, and command rollback. | Delivered |
| 3. Capture and diagnosis | Reviewable photo, file, and voice extraction, equipment document archive, and property-aware troubleshooting | Asset data and API | Sol on server, coordinator on web, Terra on iPhone | Direct checks passed for upload, scoped archive, exact file download, confirmed deletion, and hazard escalation. AI extraction/transcription passed with mocked provider responses. | Delivered with live-provider verification pending |
| 4. Costs, service, and prevention | Cost forecasts, quote requests and approvals, sensor alerts, and city forecasts | Core property records and command API | Sol on server, coordinator on web | Verified approvals, five-year projections, and a sensor alert with sample readings. Verified city forecast with mocked responses. | Delivered for one household |
| 5. iPhone application | SwiftUI Today, Property, Tasks, and Costs with photo review and a path to diagnosis | Shared API and design | Terra | Source and shared API contract reviewed. Xcode and physical device checks require access to macOS or GitHub macOS runners. | Implemented, native build pending |
| 6. Release verification | Integrated checks, documentation of provider setup, CI and GitHub verification | Prior milestones | Coordinator | ESLint, TypeScript, the production build, and the HTTP smoke test passed on Windows with Node.js 24 and lockfile-verified dependencies. The smoke test exercises browser origin handling and confirmed SQLite and document persistence after restart. A browser save added sample equipment and displayed it in the inventory. GitHub blocked both runner jobs before startup because the account is locked for billing. | Web verified locally, GitHub CI blocked |

## First release integration order

The repository, runtime, and API contract are the critical path. Backend persistence and the web and iPhone views can proceed in parallel once the contract is agreed. The coordinator owns integration and CI. Sol owns the web server and anything that writes property data. Terra owns the iPhone client and its API mapping. Coordinate schema or operation changes before changing a dependent client.

Use one server-side workspace service behind `GET /api/workspace` and `POST /api/workspace`. The clients use the same domain records and commands. The server validates writes, computes derived data, and enforces access and approval requirements. See [the workspace API contract](docs/workspace-api.md).

## Local release · Milestones 7–14

The second release runs on a household computer. One installation represents one household and can contain several properties. Each member can see the same properties. Owner, editor and viewer permissions apply throughout the installation. Existing data must survive upgrading. Use SQLite by default and offer PostgreSQL on the local network or in Docker. No hosted deployment, subscription, live contractor contact or production notification service is required. The web app is the delivery surface. Preserve existing client contracts for SwiftUI. Full native parity remains milestone 17.

| Milestone | Working outcome | Dependencies and owner | Observed acceptance evidence | Status |
| --- | --- | --- | --- | --- |
| 7. Household access | Claim an existing workspace, sign in, share, change roles and revoke access | SQL metadata contract · coordinator | Tested owner setup, sign-in limits, password reset, two-tab sign-out, permission denials, revoked tokens and automatic unassignment on removal. | Delivered locally |
| 8. Local SQL | Upgrade existing SQLite data, switch to local PostgreSQL, back up and restore | Local drivers and database · Sol | Upgraded legacy SQLite, restored into PostgreSQL 17 and returned to SQLite. Compared record order and file bytes. Tested rollback, rotation and refusal to overwrite. | Delivered locally |
| 9. Calendar and reminders | Review due work, assign, reschedule, snooze, receive local notifications and export calendars | Tasks and members · Terra | Exercised assignment, snooze, resumption, recurrence and browser reminder deduplication. Checked iCalendar alarms, UTF-8 folding and local time changes. | Delivered locally |
| 10. Maintenance planning | Review equipment, season and weather suggestions with evidence and optional AI | Inventory and calendar · Terra | Checked seasonal rules, 90-day exclusions, repeated decisions, conflicting approvals, freeze priorities, invalid provider selections and offline behavior. | Delivered locally |
| 11. House inventory | Explore rooms by floor and link equipment and condition | Assets and scoped records · Terra | Browser tests created and searched a room and moved equipment. API tests covered duplicates, condition, scope and unchanged service schedules. | Delivered locally |
| 12. Document intelligence | Find and review archived evidence and apply extracted records deliberately | Async SQL files and equipment · Sol | Exercised text and PDF search, page citations, invoice confirmation and correction, duplicate detection, unreadable files and bounded processing. | Delivered locally |
| 13. Home assistant | Ask follow-ups with references to records and manuals | Document retrieval and diagnosis · Sol | Verified grounded follow-ups, conversation persistence, property isolation, emergency escalation, document consent and provider fallback. | Delivered locally |
| 14. Contractor booking | Manage contractors, compare offers, approve and record booking, close work with cost and service history | Access, tasks and quotes · coordinator | Verified authorization, changed terms, confirmation and completion. A linked invoice was counted once. Recurring work produced a history entry and a new deadline. | Delivered locally |

### Critical path and integration

The coordinator integrated the shared workspace, authorized transactions, navigation, household access and service workflows. Sol owned SQL migration and backup, and the document and assistant workstream. Terra owned the maintenance, room and calendar workstream and SwiftUI compatibility. These proceeded in parallel after agreeing on scoped records and commands. The first integration check claimed an existing household, read its SQL records and exercised a role-protected change. The final workflow combined a document expense, task, booking and service history.

### Reproduce the local checks

1. Use the latest Node.js 22 release or Node.js 24 and run `npm ci`.
2. Run `npm run lint`, `npm test`, `npm run build` and `npm run smoke`. The production smoke test uses synthetic data and restarts the server twice.
3. For the [PostgreSQL checks](docs/local-database.md#verify-the-database-workflow), use separate empty databases for the migration and HTTP suites.
4. In a disposable browser workspace, create an owner and viewer. Move equipment, edit a plan, approve a suggestion and import an invoice. Ask a follow-up, book a visit and link that invoice at completion. Verify the viewer cannot make changes.

The release passed lint, unit checks, the production build and the complete HTTP smoke workflow on both SQLite and PostgreSQL 17 with Node.js 24 on Windows. The separate database suite passed all three tests with a disposable PostgreSQL server. Edge exercised desktop and phone layouts at 320, 390, 768, 1280 and 1440 pixels. See the [release screenshots](design.md#local-release-screenshots).

The browser test substituted a notification object. Provider requests used local fixtures. No live messages, bookings or online provider calls were made. The optional backup installer was checked in preview mode only. The PostgreSQL server ran locally without Docker. The Compose recipe and native iPhone build remain unverified on this Windows host.

## Milestones 8 through 20

Start from the verified 7–14 release. Preserve local operation, SQL portability and the household's existing records. Plan administration uses simulated payments in SEK. A private deployment of one household can use managed PostgreSQL. Publishing the service, charging real customers, sending external notifications and submitting a signed iPhone build need a separate rollout decision.

| Milestone | Outcome | Depends on | Owner | Planned acceptance |
| --- | --- | --- | --- | --- |
| 8 | Migrations and recovery carry new financial records, sensor settings and private administration state | 7, SQL adapters | Coordinator | Reopen and restore SQLite and PostgreSQL. Portable restores omit household sessions and device and sensor keys. |
| 9–11 | Calendar, maintenance plans and room workflows remain usable with new property features | 8 | Coordinator | Run recurrence, calendar, seasonal planning, room and access tests. |
| 12–14 | Documents, grounded chat and contractor completion still share one expense history | 8–11 | Coordinator | Import a reviewed bill, book and finish a repair, then verify its cost is counted once. |
| 15 | Financial planning with 5, 10 and 20 year scenarios, budgets, projects, savings and reports | 8, 14 | Sol 6.2 · finance | Check arithmetic, project reconciliation, roles, property isolation, PDF and Excel downloads. |
| 16 | Home Assistant ingestion, manual imports, trend history and explained alerts | 7–8 | Sol 6.2 · sensors | Exercise opt-in, scoped write-only tokens, revocation, unit checks, history and alerting. |
| 17 | Native iPhone workflows use the same property data and authorized commands | 8–16 | Terra 6.1 · iOS | Check native models and fixtures, compile and exercise on a simulator where Xcode is available. |
| 18 | Owner administration, test subscriptions and payment history | 7–8 | Coordinator | Test approval, simulated failure, retry, plan changes and cancellation, and deny non-owners. |
| 19 | Repeatable production verification | 8–18 | Coordinator | Clean lint, unit, build, HTTP, persistence and responsive browser checks. Report platform gaps individually. |
| 20 | Deployable service, configuration checks and rollback instructions | 8, 18–19 | Coordinator | Validate production configuration, isolated health check, deployment artifacts and recovery without provisioning paid resources. |

### Integration order

The coordinator owns shared types, record defaults, backup filters, authorization and command dispatch. Finance and sensors each own their feature modules and tests. Both share API contracts directly with the native client. Implement these streams and owner administration in parallel, then test them together on fresh and upgraded installations. Release checks precede any rollout. Keep sensor credentials and household sessions out of exports.

### Observed results for this release

The reference environment is Windows with Node.js 24.24.0, Edge, temporary SQLite files and disposable PostgreSQL 17.12 servers. All records and account credentials in the tests are synthetic. One installation serves one household.

| Milestone | What was verified | Status |
| --- | --- | --- |
| 8 | Upgraded SQLite v1, moved data to PostgreSQL and back, and verified the portable archive in memory. A populated restore preserved attachments, plan history, the linked service invoice and the renovation. Active household sessions and sensor and device keys were excluded. | Verified locally |
| 9 | Exercised 0, 1, 3 and 7 day reminders, property time zones, recurrence, snoozing, assignment and calendar export with a booked visit. Browser tests substituted the notification interface. | Verified locally |
| 10 | Seasonal suggestions, weather context and opt-in online ranking passed with provider fixtures. An alert produces one review task across retries. Completing the task leaves the alert open for a separate decision. | Verified with fixtures |
| 11 | [Property health](docs/upkeep.md#property-health) combines linked alerts, due work and recorded condition. The room tests cover property isolation, unassessed and retired equipment, filtering, placement and navigation to a specific item. | Verified locally |
| 12 | Reviewed and applied a text invoice. Re-uploaded a generated PDF, checked the embedded preview and extracted text, then downloaded an identical copy. Tested search, duplicate handling and persistence on restart. | Verified locally |
| 13 | Questions about property health, sensors and financial scenarios use local records. The tests cover follow-up context, sources, hazard routing, consent and provider fallback. | Verified with fixtures |
| 14 | Recorded a quote, approval, confirmation and completion. Linked the reviewed expense instead of creating another. Downloaded the invoice and a service record showing the price difference. | Verified locally, no external booking |
| 15 | [Costs](docs/finance.md) supports three horizons, configurable inflation and reserves, repair comparisons, budgets and projects. Independent checks reconciled all 20 annual balances in the Excel workbook with the six-page sample PDF. The project credited the linked invoice once. A second tab could see its unsaved amount and reload a newer reserve before saving. | Verified locally |
| 16 | [Sensor monitoring](docs/sensors.md) accepts manual files and opt-in device reports. Tested permissions, property isolation, dry runs, duplicates, delayed readings, threshold values, a linked review and credential revocation. | Verified with synthetic reports, no live Home Assistant hardware |
| 17 | [Native workflows](ios/README.md) include calendars, visits, reminders, equipment, document review, conversations, requests, budgets, renovation costs, alerts and reading imports. Parsed 15 Swift files, the XcodeGen configuration and eight JSON fixtures. Added XCTest coverage and a macOS simulator job. | Implemented, Xcode build, simulator and device validation pending |
| 18 | [Owner administration](docs/administration.md) includes usage, activity and Free, Plus and Pro test plans. Tested declined and approved attempts, cancellation, resumption, renewal, access restrictions, stale requests and returning to local access. | Verified in simulation, no live billing |
| 19 | [Production checks](docs/deployment.md#1-verify-the-release) include lint, tests, build, HTTP, recovery and browser tests. Edge exercised 320, 390, 768, 1280 and 1440 pixel widths, two-tab sign-out and viewer restrictions. A failed SQL connection made readiness return 503 while liveness stayed healthy. | Local release checks passed. Hosted CI and native tests pending |
| 20 | Validated both Compose files and five rendered objects against the Kubernetes 1.37 schemas. The hosted profile ran on loopback with a simulated HTTPS origin, secure cookies and verified PostgreSQL TLS. Two app processes shared an owner session, saved a concurrent retry once and honored the same sensor revocation. | Deployment package tested locally. Container runtime and live rollout pending |

### Remaining release decisions

- Use macOS with Xcode to run the [iPhone tests](ios/README.md), review physical device layouts, verify Keychain storage and notifications, and arrange signing. The responsive Edge screenshots show the website.
- The local Docker engine required an organization sign-in. The local container image build and startup check remain unverified. Run the image check in a permitted environment before deployment.
- Keep the service local until a household owner selects and approves hosting. The [deployment guide](docs/deployment.md) lists the required private ingress, registry, managed database, credentials, backups and rollback steps. No cluster resources were created. Live provider and hardware testing, external messaging, paid subscriptions and App Store distribution remain separate launch work.
