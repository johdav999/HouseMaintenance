# House Maintenance

House Maintenance helps one household keep track of its properties, equipment, maintenance, documents, appointments and costs. It runs on a local computer with SQLite or PostgreSQL. You can use the web app without a hosted account, cloud database or AI key.

## Run locally

Use the latest Node.js 22 release or Node.js 24. Install the locked dependencies from the repository root.

```sh
npm ci
```

A fresh database starts with a fictional property. To start empty, set `HOUSEMAINTENANCE_DEMO=0` in `.env.local` **before the first launch**. The default SQLite file is `.data/workspace.sqlite`. If this checkout is in OneDrive or another shared folder, set `HOUSEMAINTENANCE_DB_PATH` to an absolute path in a private, unsynced directory first. Use a separate private folder for backups too. For an existing installation, make an [offline pre-upgrade copy](docs/local-database.md) before starting this version.

```sh
npm run dev
```

Open [House Maintenance](http://127.0.0.1:3000). For a production build on the same computer, run `npm run build` then `npm start`. Both modes bind to loopback.

1. Explore the sample home or add your own property under **Property**.
2. Before sharing access, open **Household** and set up an owner. Save the password securely. There is no email recovery service.
3. Add people as editors or viewers. Every member can see all properties in this installation.
4. See [settings](.env.example), [access and devices](docs/household.md), and [local SQL, migration and backups](docs/local-database.md) for additional options.

### Windows with more than one Node.js version

The PowerShell launcher selects the newest supported Node.js on PATH for one command. It restores the original environment when that command finishes. Run `check` to see the selected runtime. Use `ci` on a fresh checkout, then `dev` to run the app.

```powershell
.\scripts\local.ps1 check
.\scripts\local.ps1 ci
.\scripts\local.ps1 dev
```

The same launcher accepts `lint`, `test`, `build`, `smoke`, `test:browser`, `smoke:hosted` and `start`. Pass `-NodePath` with the full location of a particular node.exe if needed.

## Homeowner workflows

| Area | What you can do |
| --- | --- |
| [Property health](docs/upkeep.md#property-health) | See which equipment needs review, why it is flagged and where to find it. |
| [Rooms and equipment](docs/upkeep.md) | Find rooms by floor, move equipment, record condition and check service history. |
| [Maintenance](docs/upkeep.md) | Review seasonal suggestions, assign, reschedule, snooze or complete tasks. Export a calendar with alarms. Enable browser reminders while the app is open. |
| [Documents](docs/intelligence.md) | Search archived text and PDF pages. Check extracted details before applying equipment changes, expenses or tasks. |
| [Assistant](docs/intelligence.md) | Ask follow-up questions about the selected home, check sources and review shared conversation history. |
| [Service](docs/service.md) | Maintain a contractor list, prepare a draft, compare quotes, approve terms, record a confirmed booking and reconcile the expense. |
| [Costs and financial planning](docs/finance.md) | Compare 5-, 10- and 20-year scenarios, plan reserves, set annual budgets, reconcile renovation costs, compare repair and replacement and download Excel and PDF reports. |
| [Prevention](docs/sensors.md) | Register sensors, preview readings, connect Home Assistant and turn an explained alert into a maintenance task. |
| [Household](docs/administration.md) | Manage access, review usage and activity, and optionally try Free, Plus and Pro with simulated payments. |

Local rules, document search and assistant responses work without external services. Optional weather checks use Open-Meteo. Optional model-assisted review, transcription, ranking and answers require configured provider credentials. You control contact with contractors, sending email and confirming appointments. GitHub sync covers source commits only. The app does not synchronize household databases across machines.

## Run the iPhone app

Generate the [SwiftUI project](ios/README.md) with Xcode on a Mac. Use its read-only demo or connect it to the same API over HTTPS. After setting up the household, create a personal device token in **Household**. The installation token stops working when an owner claims the workspace. The native client supports room inventory, tasks and reminders, evidence, document review, conversations, service, finance and sensor readings. Use the web app to administer members, test plans and device credentials.

## Verify changes

```sh
npm run lint
npm test
npm run build
npm run smoke
npm run test:browser
```

The browser suite needs a local Chrome or Edge installation. Set `BROWSER_EXECUTABLE` if necessary. The build includes TypeScript checks. Tests use synthetic data and mocked providers. Smoke starts the production app with a temporary SQLite database and checks authenticated workflows across restarts. See [PostgreSQL validation](docs/local-database.md#verify-the-database-workflow) for the opt-in PostgreSQL checks. [GitHub Actions](.github/workflows/ci.yml) runs the default suite for changes targeting `main`.

## Release options

Local use needs no cloud provider. The [deployment guide](docs/deployment.md) covers a loopback-only container rehearsal, hosted PostgreSQL checks, Kubernetes rendering and rollback. `npm run release:render` only prints a manifest with the specified options. Use one deployment and database per household. Keep credentials and housing records outside Git.

## Project documents

| Document | Contents |
| --- | --- |
| [Product concept](compcept.md) | Homeowner workflows and market positioning |
| [Architecture](architecture.md) | Local and private hosted installations, SQL and future multi-household design |
| [Interface design](design.md) | Web and iPhone layouts, tokens and visual reference |
| [Implementation plan](milestone.md) | Milestones, acceptance evidence and remaining validation |
| [Workspace API](docs/workspace-api.md) | Commands, authentication, calendar, documents and service contracts |
| [Local and Cloud development](docs/cloud-development.md) | GitHub sync, Cloud setup and Windows controls |
