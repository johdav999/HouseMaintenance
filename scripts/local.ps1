[CmdletBinding()]
param(
    [ValidateSet('check', 'dev', 'start', 'build', 'lint', 'test', 'smoke', 'test:browser', 'smoke:hosted', 'ci')]
    [string]$Action = 'dev',
    [string]$NodePath
)

$ErrorActionPreference = 'Stop'
$repository = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$candidates = if ($NodePath) {
    (Resolve-Path -LiteralPath $NodePath).Path
} else {
    Get-Command node.exe -All -CommandType Application -ErrorAction SilentlyContinue |
        Select-Object -ExpandProperty Source -Unique
}
$supported = foreach ($candidate in $candidates) {
    $version = [version]((& $candidate --version).TrimStart('v'))
    if ($version.Major -eq 24 -or ($version.Major -eq 22 -and $version.Minor -ge 15)) {
        [pscustomobject]@{ Path = $candidate; Version = $version }
    }
}
$runtime = $supported | Sort-Object Version -Descending | Select-Object -First 1
if (-not $runtime) { throw 'Install Node.js 24 or the latest Node.js 22 release, or pass -NodePath with its full path.' }

$node = $runtime.Path
$nodeDirectory = Split-Path -Parent $node
$npmDirectories = @($nodeDirectory) + @(Get-Command npm.cmd -All -CommandType Application -ErrorAction SilentlyContinue |
    ForEach-Object { Split-Path -Parent $_.Source })
$npmCli = $npmDirectories | ForEach-Object { Join-Path $_ 'node_modules\npm\bin\npm-cli.js' } |
    Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $npmCli) { throw 'Install npm with Node.js or make npm.cmd available on PATH.' }

Write-Output ("House Maintenance uses Node.js {0} from {1}" -f $runtime.Version, $node)
if ($Action -eq 'check') {
    Write-Output ("npm CLI: {0}" -f $npmCli)
    return
}

$previousPath = $env:PATH
Push-Location -LiteralPath $repository
try {
    $env:PATH = "$nodeDirectory;$previousPath"
    if ($Action -eq 'ci') {
        & $node $npmCli ci
    } else {
        if (-not (Test-Path -LiteralPath 'node_modules\next\dist\bin\next' -PathType Leaf)) {
            throw 'Run .\scripts\local.ps1 ci first to install the locked packages.'
        }
        & $node $npmCli run $Action
    }
    if ($LASTEXITCODE -ne 0) { throw "The $Action command failed with exit code $LASTEXITCODE." }
} finally {
    $env:PATH = $previousPath
    Pop-Location
}
