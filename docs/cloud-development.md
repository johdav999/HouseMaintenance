# Local and Codex Cloud development

Use the [HouseMaintenance GitHub repository](https://github.com/johdav999/HouseMaintenance) as the shared source. Use the latest Node.js 22 release or Node.js 24.

From the repository root, install locked dependencies and run the checks.

```sh
npm ci
npm run lint
npm run build
npm run smoke
```

## Codex Cloud

1. Open [Codex Cloud](https://chatgpt.com/codex) and connect GitHub.
2. Select `johdav999/HouseMaintenance` and the `main` branch. If Codex asks for an environment, create one for this repository.
3. Set Node.js to the latest 22.x release in the environment. If the environment asks for a setup command, use `npm ci`.
4. Run the checks in cloud tasks. Open a GitHub pull request from the completed task, review its changes, and merge it into `main`.

Cloud refreshes the repository for new tasks. An existing task retains its own checkout and edits. The desktop app's Default environment can also infer the repository from the local project after GitHub is connected.

For a Cloud web preview, set a disposable workspace token in the environment and run `npm exec -- next dev --hostname 0.0.0.0` on port 3000. Use the authenticated preview link and test only with sample records. Git sync carries source code, while the SQLite database and secrets stay with each environment.

For the current interface, see the [official Cloud guide](https://learn.chatgpt.com/docs/environments/cloud-environments).

## Automatic Windows updates

From the repository root, run the installer in PowerShell.

```powershell
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File .\scripts\install-git-sync.ps1
```

The installer verifies the checkout and registers the **HouseMaintenance Git Sync** task for the current Windows user. It runs every five minutes and at sign-in while the machine is awake. It fast-forwards `main` when the worktree is clean and `main` tracks `origin/main`. The expected origin is `https://github.com/johdav999/HouseMaintenance.git`.

Commit local changes on a branch and push them explicitly, then use a pull request to merge them into `main`. Cloud changes reach the local checkout after their pull request lands on `main`. If local and remote `main` diverge, inspect them with `git status -sb` and resolve the divergence manually.

Start a check immediately or see the last run result.

```powershell
Start-ScheduledTask -TaskName 'HouseMaintenance Git Sync'
Get-ScheduledTaskInfo -TaskName 'HouseMaintenance Git Sync'
```

Disable future checks with `Disable-ScheduledTask -TaskName 'HouseMaintenance Git Sync'`. Use `Unregister-ScheduledTask -TaskName 'HouseMaintenance Git Sync' -Confirm:$false` to remove the task.
