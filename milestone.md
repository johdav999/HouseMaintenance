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
| 1. Repository and design | Versioned Next.js app, development entry points, CI, GitHub remote, local/cloud workflow, and web/iPhone design reference | Repository access and npm registry | Coordinator, Sol, Terra | Lint and build pass, health route responds, GitHub shows initial commit and CI, sync state verified where accessible | In progress |
| 2. Property and activity | Secure workspace, persistent property and equipment records, maintenance tasks, completion history, warranties, and expenses | Shared API contract and storage | Sol on server, coordinator on web | Add a property and equipment, generate maintenance, complete a task, record an expense, and find the records after restarting | In progress |
| 3. Capture and diagnosis | Reviewable extraction and property-aware troubleshooting with safety escalation | Asset data and API | Sol on server, coordinator on web, Terra on iPhone | Add evidence, confirm extracted details, and verify a hazardous symptom is escalated | Planned |
| 4. Costs, service, and prevention | Cost projection, service requests and quotes with approvals, weather/sensor observations and alerts | Core property records and command API | Sol on server, coordinator on web | Show forecast assumptions, exercise service approval transitions, and confirm a sample sensor observation raises a reasoned alert | Planned |
| 5. iPhone application | Native Today, Property, Tasks, and Costs screens with camera capture and a path to diagnosis | Shared API and design | Terra | Verify source and API contract. Install and exercise on the iPhone simulator when Xcode is available. | In progress |
| 6. Release verification | Integrated checks, documentation of provider setup, CI and GitHub verification | Prior milestones | Coordinator | Fresh dependency install, lint, production build, end-to-end checks, and recorded limits of external integrations | Planned |

## Integration order

The repository, runtime, and API contract are the critical path. Backend persistence and the web and iPhone views can proceed in parallel once the contract is agreed. The coordinator owns integration and CI. Sol owns the web server and anything that writes property data. Terra owns the iPhone client and its API mapping. Coordinate schema or operation changes before changing a dependent client.

Use one server-side workspace service behind `GET /api/workspace` and `POST /api/workspace`. The clients use the same domain records and commands. The server validates writes, computes derived data, and enforces access and approval requirements. See [the workspace API contract](docs/workspace-api.md).
