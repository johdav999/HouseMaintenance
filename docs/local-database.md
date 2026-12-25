# Local database and backups

HouseMaintenance uses SQLite by default. It creates `.data/workspace.sqlite` under the project directory. Set `HOUSEMAINTENANCE_DB_PATH` in `.env.local` to use an absolute file path. On the first workspace request, the app initializes the selected database. Set `HOUSEMAINTENANCE_DEMO=0` before that request to begin with an empty workspace.

If the repository lives in OneDrive, Dropbox or another sync folder, give the database and backups their own private, unsynced locations. Windows users can run `Join-Path $env:LOCALAPPDATA 'HouseMaintenance\workspace.sqlite'` in PowerShell to find a suitable path. Copy the resulting absolute path into `.env.local`, using forward slashes. Moving the configured path selects a different database. Use the backup and restore steps below to move existing data.

The app upgrades existing SQLite databases in place. The first request that uses an older database adds explicit ordering to the existing records and retains properties, workspace records, attachment metadata and document bytes. To keep a copy that the older app can still open, make the offline SQLite copy described below before running the new app or its backup CLI.

## Use local PostgreSQL

Create an empty database with a PostgreSQL role that can create tables and indexes. For the included Docker Compose service, place a unique password in `HOUSEMAINTENANCE_POSTGRES_PASSWORD` in `.env.local`, then start the database from the project directory.

```sh
docker compose --env-file .env.local up -d --wait db
```

The Compose service listens on `127.0.0.1:5433` and keeps its files in the `housemaintenance-db` volume. Use `housemaintenance` for the database name and role. Leave the volume in place when stopping the service.

Set `HOUSEMAINTENANCE_DATABASE_URL` in `.env.local` to a PostgreSQL URL with the hostname, port, role, password and database. Percent-encode any reserved URL characters in the password. Remove `HOUSEMAINTENANCE_DB_PATH` from both the environment and local environment files when selecting PostgreSQL. Restart the app after switching settings.

## Back up and restore

From the project directory, create a backup with a new filename. The backup includes attachment bytes, account records and other persistent workspace metadata. After restoration users sign in again and create new device tokens and sensor keys. The archive excludes active sessions, device credentials, sensor token digests and failed sign-in counters. It preserves plans, account activity, registered sensors, finance projects and their expense links. Keep backups private because they contain household records, documents and password hashes.

```sh
npm run db:backup -- .data/backups/home-2026-12-25.json
npm run db:verify -- .data/backups/home-2026-12-25.json
```

`db:verify` restores the archive into a new in-memory SQLite database. It checks SQL constraints, attachment hashes and references, then reports only counts and attachment bytes. It ignores `.env` files and never opens the configured workspace. A verification run does not replace a full recovery rehearsal with the target engine.

To move between SQLite and PostgreSQL, create a backup with the source database settings first. Then stop the app, switch `.env.local` to a new SQLite path or an empty PostgreSQL database and restore before opening the app again. The same commands apply to recovering a local backup. The CLI uses the running shell's settings, then `.env.local`, then `.env`.

```sh
npm run db:restore -- .data/backups/home-2026-12-25.json
```

The restore validates the archive and checks attachment bytes before opening the destination. It applies the records in one transaction and refuses any initialized destination. Keep the source database until you have opened the restored workspace and checked its records and documents.

If the older app is still installed and you need a pre-upgrade SQLite copy, stop all app instances using that file before copying the database and any adjacent `-wal` and `-shm` files, then keep the copy separate from the live database.

## Schedule backups on Windows

Run the installer from a PowerShell prompt with the supported Node.js version on your path. It registers a daily task for your Windows account. The task runs while you are signed in, by default at 2 a.m. or at the next opportunity if the computer was asleep. It reads the database configuration from the project's local environment files. Use `-Directory` with an absolute path to send backups to a different directory and `-Keep` to change the number of copies.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\install-db-backup.ps1
Start-ScheduledTask -TaskName 'HouseMaintenance Database Backup'
Get-ScheduledTaskInfo -TaskName 'HouseMaintenance Database Backup'
```

The same rotation runs on demand or through an existing scheduler. It creates a new file under `.data/backups` and keeps the 14 newest backups created by rotation after each successful run. Use a separate rotation directory for each workspace database.

```sh
npm run db:backup -- --rotate .data/backups 14
```

## Verify the database workflow

Run `npm run db:test` to check SQLite v1 migration, record and attachment round-trips, rejection of unsafe restores, and rollback. To include a PostgreSQL round-trip in the same suite, set `HOUSEMAINTENANCE_TEST_POSTGRES_URL` in the shell to a separate disposable empty database. The suite leaves the restored test records there for inspection.

After a production build, run `npm run smoke -- --postgres` with `HOUSEMAINTENANCE_TEST_POSTGRES_URL` set to a **different disposable empty database**. The smoke check writes synthetic data, restarts the server twice and leaves the test records in that database. Never point either check at household data.
