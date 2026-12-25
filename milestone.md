# House Maintenance Implementation Plan

[Product concept](compcept.md) · [Architecture](architecture.md) · [Web and iPhone design](design.md)

## Delivery assumptions

- Deliver a working homeowner application through the web and an iPhone client. The Windows host can build and exercise the web and shared API. An iPhone simulator or device build requires macOS and Xcode.
- Start with a single household installation, configurable access, and persistent local data. Keep API and storage boundaries explicit so a hosted release can add managed identity, multiple households, PostgreSQL, and private object storage.
- The app should work without extra hardware or external provider credentials. Use the owner's confirmed data for schedules, costs, and approvals. Live AI, notifications, provider communications, and hardware connections depend on available configuration. Show the user whether an operation was completed, prepared for review, or requires an integration.
- Use GitHub `main` for shared approved history. Local and cloud edits travel as Git commits, with cloud tasks using separate workspaces.

## Milestones

| Milestone | Working outcome | Depends on | Owner | Acceptance evidence | Status |
| --- | --- | --- | --- | --- | --- |
| 1. Repository and design | Versioned Next.js app, CI, GitHub remote, local/Cloud workflow, and web/iPhone design reference | Repository access and npm registry | Coordinator, Sol, Terra | Published to GitHub main. Installed the Windows task and passed fast-forward pull, push, and ignored-file tests in independent Git fixtures. Cloud environment setup requires account sign-in. | Delivered with Cloud account setup pending |
| 2. Property and activity | Protected workspace, SQLite property and equipment records, maintenance, history, warranties, and expenses | Shared API and SQL store | Sol on server, coordinator on web | Direct checks passed for persistent records across database reopen, property scoping, history, due dates, expenses, and command rollback. | Delivered |
| 3. Capture and diagnosis | Reviewable photo, file, and voice extraction, equipment document archive, and property-aware troubleshooting | Asset data and API | Sol on server, coordinator on web, Terra on iPhone | Direct checks passed for upload, scoped archive, exact file download, confirmed deletion, and hazard escalation. AI extraction/transcription passed with mocked provider responses. | Delivered with live-provider verification pending |
| 4. Costs, service, and prevention | Cost forecasts, quote requests and approvals, sensor alerts, and city forecasts | Core property records and command API | Sol on server, coordinator on web | Verified approvals, five-year projections, and a sensor alert with sample readings. Verified city forecast with mocked responses. | Delivered for one household |
| 5. iPhone application | SwiftUI Today, Property, Tasks, and Costs with photo review and a path to diagnosis | Shared API and design | Terra | Source and shared API contract reviewed. Xcode and physical device checks require access to macOS or GitHub macOS runners. | Implemented, native build pending |
| 6. Release verification | Integrated checks, documentation of provider setup, CI and GitHub verification | Prior milestones | Coordinator | ESLint, TypeScript, the production build, and the HTTP smoke test passed on Windows with Node.js 24 and lockfile-verified dependencies. The smoke test exercises browser origin handling and confirmed SQLite and document persistence after restart. A browser save added sample equipment and displayed it in the inventory. GitHub blocked both runner jobs before startup because the account is locked for billing. | Web verified locally, GitHub CI blocked |

## Integration order

The repository, runtime, and API contract are the critical path. Backend persistence and the web and iPhone views can proceed in parallel once the contract is agreed. The coordinator owns integration and CI. Sol owns the web server and anything that writes property data. Terra owns the iPhone client and its API mapping. Coordinate schema or operation changes before changing a dependent client.

Use one server-side workspace service behind `GET /api/workspace` and `POST /api/workspace`. The clients use the same domain records and commands. The server validates writes, computes derived data, and enforces access and approval requirements. See [the workspace API contract](docs/workspace-api.md).

## Hosted follow-up

A hosted product release needs identity and household isolation, durable reminders, live contractor coordination, provider credentials and delivery agreements, sensor ingestion integrations, and an iPhone release build. The current service records approvals and provides a homeowner-controlled email draft and completion workflow. The [architecture](architecture.md) describes the managed services needed for deployment.
