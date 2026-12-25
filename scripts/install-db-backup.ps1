[CmdletBinding(SupportsShouldProcess)]
param(
    [string]$NodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source,
    [string]$Directory,
    [ValidateRange(1, 365)] [int]$Keep = 14,
    [datetime]$At = [datetime]::Today.AddHours(2)
)

$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$node = (Resolve-Path -LiteralPath $NodePath).Path
$nodeVersion = [version]((& $node --version).TrimStart('v'))
if (($nodeVersion.Major -ne 22 -or $nodeVersion.Minor -lt 13) -and $nodeVersion.Major -ne 24) {
    throw 'Set -NodePath to the latest Node.js 22 release or Node.js 24.'
}
if (-not $Directory) { $Directory = Join-Path $repository '.data\backups' }
if (-not [IO.Path]::IsPathRooted($Directory)) { throw 'Use an absolute backup directory path.' }
$backupDirectory = [IO.Path]::GetFullPath($Directory)
$worker = Join-Path $PSScriptRoot 'workspace-db.mjs'
$taskName = 'HouseMaintenance Database Backup'

if ($PSCmdlet.ShouldProcess($taskName, 'Schedule daily workspace database backups')) {
    # Double trailing backslashes before the Windows argument's closing quote.
    $quotedDirectory = $backupDirectory -replace '(\\+)$', '$1$1'
    $arguments = '"{0}" backup --rotate "{1}" {2}' -f $worker, $quotedDirectory, $Keep
    $action = New-ScheduledTaskAction -Execute $node -Argument $arguments -WorkingDirectory $repository
    $trigger = New-ScheduledTaskTrigger -Daily -At $At
    $principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Description 'Keep daily portable backups of the local HouseMaintenance workspace.' -Force
}
