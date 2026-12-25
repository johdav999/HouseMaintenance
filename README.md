# House Maintenance

House Maintenance helps homeowners keep an equipment inventory, plan upkeep, review problems, compare service quotes, and budget for repairs and replacements.

## Run the web app

Use the latest Node.js 22 release or Node.js 24. From the repository root, run:

```sh
npm ci
npm run dev
```

Open [House Maintenance](http://127.0.0.1:3000). A fresh database loads a fictional home. Set `HOUSEMAINTENANCE_DEMO=0` before the first launch to start with a blank workspace.

The Node.js server stores property records and equipment documents in `.data/workspace.sqlite` by default. See [.env.example](.env.example) for settings, and the [workspace API](docs/workspace-api.md) for access and backup instructions.

## Run the iPhone app

Generate and run the [SwiftUI project](ios/README.md) with Xcode on a Mac. Use its read-only demo or connect it to the same web server over HTTPS. Configure `HOUSEMAINTENANCE_ACCESS_TOKEN` on any server reachable beyond loopback. Keep the token in local configuration or the Cloud environment's secret settings.

## What you can do

- Add properties and equipment, review extracted details, and archive manuals, warranties, and invoices.
- Generate service dates from confirmed intervals, complete recurring tasks, and review service history.
- Record expenses and see maintenance and replacement estimates. Edit cost assumptions on equipment records.
- Describe a problem and get equipment-aware troubleshooting with safety escalation.
- Prepare service requests, open an email draft, record and approve quotes, and mark work complete after coordinating with the provider.
- Record sensor measurements, review trend alerts, and check a city for freezing temperatures.

Text evidence works locally. Photo, PDF, and voice extraction use the OpenAI API only when configured. Freeze forecasts query Open-Meteo when requested. Contractor emails and bookings are confirmed by the homeowner. The hosted, multi-household architecture is documented separately from this single-household installation.

## Verify changes

```sh
npm run lint
npm run build
npm run smoke
```

The production build includes TypeScript checks. The smoke check starts the built app with a temporary database and exercises the API across a restart. [GitHub Actions](.github/workflows/ci.yml) runs these checks on pushes and pull requests targeting `main`.

## Project documents

| Document | Contents |
| --- | --- |
| [Product concept](compcept.md) | Homeowner workflows and market positioning |
| [Architecture](architecture.md) | SQL-backed implementation and hosted architecture |
| [Interface design](design.md) | Web and iPhone layouts, tokens, and visual reference |
| [Implementation plan](milestone.md) | Milestones, acceptance evidence, and remaining validation |
| [Local and Cloud development](docs/cloud-development.md) | GitHub sync, Cloud setup, and Windows scheduling |
