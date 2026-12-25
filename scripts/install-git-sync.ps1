[CmdletBinding(SupportsShouldProcess)]
param()

$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$git = (Get-Command git.exe -CommandType Application | Select-Object -First 1).Source
$origin = 'https://github.com/johdav999/HouseMaintenance.git'
$taskName = 'HouseMaintenance Git Sync'
$cache = Join-Path $env:LOCALAPPDATA 'HouseMaintenance\GitSync'
$workerPath = Join-Path $cache 'Sync.ps1'

$worker = {
    param([string]$Repository, [string]$Git, [string]$ExpectedOrigin, [switch]$VerifyOnly)

    $ErrorActionPreference = 'Stop'
    $env:GIT_TERMINAL_PROMPT = '0'
    $env:GCM_INTERACTIVE = 'never'

    function Invoke-RepositoryGit {
        $result = & $Git -C $Repository -c core.hooksPath=NUL @args
        if ($LASTEXITCODE -ne 0) {
            throw "Git command failed ($LASTEXITCODE): $args"
        }
        $result
    }

    $top = Invoke-RepositoryGit rev-parse --show-toplevel
    if ([IO.Path]::GetFullPath($top) -ne [IO.Path]::GetFullPath($Repository)) {
        throw 'The target directory is not the Git worktree root.'
    }

    $configuredOrigin = Invoke-RepositoryGit remote get-url origin
    if ($configuredOrigin -cne $ExpectedOrigin) {
        throw "Unexpected origin: $configuredOrigin"
    }

    if ($VerifyOnly) { return }

    if ((Invoke-RepositoryGit branch --show-current) -cne 'main') { return }
    if ((Invoke-RepositoryGit rev-parse --symbolic-full-name '@{upstream}') -cne 'refs/remotes/origin/main') {
        throw 'Local main must track origin/main.'
    }

    $operationMarkers = 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer', 'BISECT_START'
    foreach ($marker in $operationMarkers) {
        $markerPath = Invoke-RepositoryGit rev-parse --path-format=absolute --git-path $marker
        if (Test-Path -LiteralPath $markerPath) { return }
    }

    if (Invoke-RepositoryGit status --porcelain --untracked-files=normal) { return }

    Invoke-RepositoryGit fetch --refmap= --no-tags --no-recurse-submodules origin 'refs/heads/main:refs/remotes/origin/main'
    $counts = (Invoke-RepositoryGit rev-list --left-right --count 'HEAD...refs/remotes/origin/main') -split '\s+'
    if ($counts[1] -eq '0') { return }
    if ($counts[0] -ne '0') { throw 'Local main and origin/main have diverged. Resolve manually.' }

    if ((Invoke-RepositoryGit branch --show-current) -cne 'main') { return }
    if (Invoke-RepositoryGit status --porcelain --untracked-files=normal) { return }

    Invoke-RepositoryGit merge --ff-only --no-autostash refs/remotes/origin/main
}

& $worker -Repository $repository -Git $git -ExpectedOrigin $origin -VerifyOnly

if ($PSCmdlet.ShouldProcess($taskName, 'Install five-minute Git sync task')) {
    New-Item -ItemType Directory -Force -Path $cache | Out-Null
    $worker.ToString() | Set-Content -LiteralPath $workerPath -Encoding UTF8

    $powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $command = '-NoLogo -NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy RemoteSigned -File "{0}" -Repository "{1}" -Git "{2}" -ExpectedOrigin "{3}"' -f $workerPath, $repository, $git, $origin
    $action = New-ScheduledTaskAction -Execute $powershell -Argument $command -WorkingDirectory $cache

    $start = (Get-Date).AddMinutes(1)
    $repeat = New-ScheduledTaskTrigger -Once -At $start -RepetitionInterval (New-TimeSpan -Minutes 5)
    $logon = New-ScheduledTaskTrigger -AtLogOn -User ([Security.Principal.WindowsIdentity]::GetCurrent().Name)
    $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries

    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $repeat,$logon -Principal $principal -Settings $settings -Description 'Fast-forward clean local main from the HouseMaintenance GitHub repository.' -Force
}
