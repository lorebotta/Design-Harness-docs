# Windows development harness. No client is launched without an explicit case.
[CmdletBinding()]
param(
    [ValidateSet('Guard','Access','Vision','Studio','Reference','Build','Develop','Verify','Review')]
    [string]$Case = 'Guard'
)
$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Questa prova richiede PowerShell 7 su Windows.' }
$environment = @('DESIGN_HARNESS_CODEX_CLIENT','DESIGN_HARNESS_CODEX_TRIAL',
                 'DESIGN_HARNESS_HOME','DESIGN_HARNESS_RESOURCES','CARGO_TARGET_DIR')
$previous = @{}
foreach ($name in $environment) { $previous[$name] = [Environment]::GetEnvironmentVariable($name) }
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $base = Join-Path $env:LOCALAPPDATA 'DesignHarness'
    $env:DESIGN_HARNESS_RESOURCES = (Get-Location).Path
    if (-not $env:CARGO_TARGET_DIR) { $env:CARGO_TARGET_DIR = Join-Path $base 'harness-build' }
    $tests = @('test','--locked','--offline','--lib')
    if ($Case -in 'Guard','Access') {
        $tests += @('-p','design-harness-providers','--features','codex-trial')
    } else {
        $tests += @('-p','design-harness-runtime')
    }
    if ($Case -eq 'Guard') {
        $tests += 'client::windows::sol::tests'
    } else {
        if ($Case -eq 'Verify') {
            $env:DESIGN_HARNESS_CODEX_CLIENT = $null
            $env:DESIGN_HARNESS_CODEX_TRIAL = $null
        } else {
            $path = (Get-Command -Name 'codex.exe' -CommandType Application).Path
            $signature = Get-AuthenticodeSignature -FilePath $path
            if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike '*OpenAI OpCo*') {
                throw 'Firma del client Codex non confermata.'
            }
            $env:DESIGN_HARNESS_CODEX_CLIENT = $path
            $env:DESIGN_HARNESS_CODEX_TRIAL = 'gpt-6.2-sol:high'
        }
        $directory = Join-Path $base ('checks-pr1/sol-' + [guid]::NewGuid().ToString('N'))
        $env:DESIGN_HARNESS_HOME = Join-Path $directory 'synthetic-sol'
        if ($Case -notin 'Access','Vision') { Write-Output "Profilo della prova $env:DESIGN_HARNESS_HOME" }
        if ($Case -ne 'Access' -and
            -not (Test-Path -LiteralPath './workers/boards/node_modules/@napi-rs/canvas' -PathType Container)) {
            throw 'Preparare il compositore delle tavole prima di avviare questa prova.'
        }
        if ($Case -in 'Build','Develop','Verify','Review' -and (-not $env:DESIGN_HARNESS_CHROMIUM -or
            -not (Test-Path -LiteralPath $env:DESIGN_HARNESS_CHROMIUM -PathType Leaf) -or
            -not (Test-Path -LiteralPath './workers/browser/dist/worker.js' -PathType Leaf))) {
            throw 'Preparare Chromium e il worker del browser prima di avviare questa prova.'
        }
        $test = switch ($Case) {
            'Access' { 'client::windows::sol::tests::check_client' }
            'Vision' { 'studio::sol::vision' }
            'Studio' { 'studio::sol::studio_trial' }
            'Reference' { 'studio::sol::reference_trial' }
            'Build' { 'studio::sol::build_trial' }
            'Develop' { 'studio::sol::develop_trial' }
            'Verify' { 'studio::sol::verify_saved_trial' }
            'Review' { 'studio::sol::review_trial' }
        }
        $tests += @($test,'--','--exact','--ignored','--nocapture')
    }
    $passed = $false
    & cargo @tests | ForEach-Object {
        if ($_ -match '^test result: ok\. [1-9]\d* passed; 0 failed;') { $passed = $true }
        $_
    }
    if ($LASTEXITCODE -ne 0) { throw 'Prova incompleta. Nessun nuovo tentativo automatico.' }
    if (-not $passed) { throw 'Nessuna prova conclusa. Verificare configurazione e nome del test.' }
} finally {
    foreach ($name in $environment) { [Environment]::SetEnvironmentVariable($name, $previous[$name]) }
    Pop-Location
}
