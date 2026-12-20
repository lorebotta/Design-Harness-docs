# Windows x64, PowerShell 7. Only the explicit -Download switch makes network requests.
[CmdletBinding()]
param([switch]$Download)
$ErrorActionPreference = 'Stop'
if (!$IsWindows -or [Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'La prova richiede Windows x64.'
}
$root = Join-Path $env:LOCALAPPDATA 'DesignHarness'
$manifest = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot '../workers/local/qwen3-vl.json') | ConvertFrom-Json -AsHashtable
$tools = Join-Path $root 'tools/llama-b13368'
$bin = Join-Path $tools 'cpu'
$models = Join-Path $root "models/Qwen3-VL-4B-Instruct-GGUF/$($manifest.revision)"
$baseUrl = 'https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF/resolve/' + $manifest.revision + '/'
$archive = 'llama-b13368-bin-win-cpu-x64.zip'
$archiveHash = '6ddc1b22f4d41c191097cb1474e6ccc64d76f006c2b178cb04c61e64cddc103f'
function Test-DesignDigest([string]$Path, [string]$Digest) {
    if ((Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash -ne $Digest) {
        throw "Impronta inattesa per $Path. Nessuna sostituzione."
    }
}
function Get-DesignResource([string]$Folder, [string]$Name, [string]$Url, [string]$Digest, [long]$Limit) {
    $target = Join-Path $Folder $Name
    if (!(Test-Path -LiteralPath $target)) {
        if (!$Download) { throw "File assente. $target" }
        [void][IO.Directory]::CreateDirectory($Folder)
        $part = $target + '.' + [Guid]::NewGuid().ToString('N') + '.part'
        & curl.exe -q -fsSL --proto '=https' --proto-redir '=https' --max-filesize $Limit --max-time 1800 -o $part ($Url + $Name)
        if ($LASTEXITCODE -ne 0) { throw "Download interrotto per $Name" }
        Test-DesignDigest $part $Digest
        [IO.File]::Move($part, $target)
    } else {
        Test-DesignDigest $target $Digest
    }
}
if ($Download) {
    Get-DesignResource $tools $archive 'https://github.com/ggml-org/llama.cpp/releases/download/b13368/' $archiveHash 27446602
    [void][IO.Directory]::CreateDirectory($bin)
    $zip = [IO.Compression.ZipFile]::OpenRead((Join-Path $tools $archive))
    try {
        foreach ($name in $manifest.runtime.Keys) {
            $path = Join-Path $bin $name
            if (!(Test-Path -LiteralPath $path)) {
                [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($name), $path)
            }
        }
    } finally { $zip.Dispose() }
}
if ((Get-ChildItem -LiteralPath $bin -Force).Count -ne $manifest.runtime.Count) { throw 'Inventario del programma inatteso.' }
foreach ($name in $manifest.runtime.Keys) {
    Test-DesignDigest (Join-Path $bin $name) $manifest.runtime[$name]
}
Get-DesignResource $models $manifest.model $baseUrl $manifest.weights_sha256 2497281664
Get-DesignResource $models $manifest.projector $baseUrl $manifest.projector_sha256 453974304
'Qwen3-VL e llama.cpp verificati. Nessun modello avviato.'
