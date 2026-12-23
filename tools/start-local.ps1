[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string] $RepositoryRoot,
    [string] $DataDirectory = (Join-Path $env:LOCALAPPDATA 'StackSentry'),
    [ValidateRange(1, 65535)]
    [int] $Port = 4318,
    [switch] $UseExistingBuild,
    [switch] $EnableAI
)

$ErrorActionPreference = 'Stop'
$source = Split-Path -Parent $PSScriptRoot
$previousSettings = @{}
$locationPushed = $false

function Invoke-Checked {
    param([string] $Program, [string[]] $Arguments, [string] $Failure)
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw $Failure }
}

try {
    if ($EnableAI) {
        if ($env:STACKSENTRY_AI_PROVIDER -notin @('ollama', 'llama.cpp', 'openai-compatible') -or
            !$env:STACKSENTRY_AI_ENDPOINT -or !$env:STACKSENTRY_AI_MODEL) {
            throw 'Set STACKSENTRY_AI_PROVIDER, STACKSENTRY_AI_ENDPOINT and STACKSENTRY_AI_MODEL before using -EnableAI.'
        }
        if ($env:STACKSENTRY_AI_PROVIDER -eq 'openai-compatible' -and
            ($env:STACKSENTRY_AI_EXTERNAL -ne '1' -or !$env:STACKSENTRY_AI_API_KEY)) {
            throw 'Hosted AI requires STACKSENTRY_AI_EXTERNAL=1 and a private STACKSENTRY_AI_API_KEY.'
        }
    }
    $node = (Get-Command node.exe -ErrorAction Stop).Source
    $pnpm = (Get-Command pnpm.cmd -ErrorAction Stop).Source
    $version = (& $node --version).TrimStart('v') -as [version]
    if ($LASTEXITCODE -ne 0 -or $version -lt [version]'22.16.0' -or $version -ge [version]'23.0.0') {
        throw 'Install Node.js 22.16.0 or a later Node.js 22 release.'
    }
    $root = Get-Item -LiteralPath $RepositoryRoot
    if ($root -isnot [IO.DirectoryInfo] -or $root.FullName.Contains(';')) {
        throw 'Choose one local repository directory without a semicolon in its path.'
    }
    $private = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($DataDirectory)
    if (($private.TrimEnd('\') + '\').StartsWith($root.FullName.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
        throw 'Choose a data directory outside the authorized repository.'
    }
    Push-Location -LiteralPath $source
    $locationPushed = $true
    $expectedPnpm = (Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json).packageManager -replace '^pnpm@', ''
    if ((& $pnpm --version) -ne $expectedPnpm -or $LASTEXITCODE -ne 0) {
        throw "Install the workspace pnpm version $expectedPnpm."
    }
    $tokenFile = Join-Path $private 'api.token'
    if (!(Test-Path -LiteralPath $tokenFile)) {
        Invoke-Checked $node @('tools/create-local-token.mjs', $tokenFile) 'Could not prepare the local token file.'
    }
    if (!$UseExistingBuild) {
        Invoke-Checked $pnpm @('install', '--frozen-lockfile') 'Dependency installation failed.'
        Invoke-Checked $pnpm @('build') 'The workspace build failed.'
    }
    foreach ($output in @('apps/server/dist/main.js', 'apps/dashboard/dist/index.html')) {
        if (!(Test-Path -LiteralPath $output -PathType Leaf)) {
            throw 'The server or dashboard build is missing. Start without -UseExistingBuild.'
        }
    }

    $settings = @{
        STACKSENTRY_ALLOWED_ROOTS = $root.FullName
        STACKSENTRY_TOKEN_FILE = $tokenFile
        STACKSENTRY_DATABASE = (Join-Path $private 'history.sqlite')
        STACKSENTRY_PORT = [string] $Port
    }
    if (!$EnableAI) { $settings.STACKSENTRY_AI_PROVIDER = $null }
    foreach ($key in $settings.Keys) {
        $previousSettings[$key] = [Environment]::GetEnvironmentVariable($key, 'Process')
        [Environment]::SetEnvironmentVariable($key, $settings[$key], 'Process')
    }
    Write-Host "Open http://127.0.0.1:$Port after StackSentry reports that it is listening."
    Write-Host "Open the private token file at $tokenFile and paste its contents into Local session token. Press Ctrl+C to stop."
    Invoke-Checked $pnpm @('start') 'StackSentry exited with an error. Verify the selected directory, token file and port.'
} catch {
    [Console]::Error.WriteLine("StackSentry startup failed. $($_.Exception.Message)")
    exit 1
} finally {
    foreach ($key in $previousSettings.Keys) {
        [Environment]::SetEnvironmentVariable($key, $previousSettings[$key], 'Process')
    }
    if ($locationPushed) { Pop-Location }
}
