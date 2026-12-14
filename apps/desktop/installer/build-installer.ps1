# Build a single-file Windows installer from the packaged desktop app.
# Usage: powershell -NoProfile -ExecutionPolicy Bypass -File installer/build-installer.ps1
# Requires a prior `pnpm --filter @infinite-canvas/desktop build`.
param(
    [string]$AppDir = (Join-Path $PSScriptRoot "..\dist\InfiniteCanvas-win32-x64"),
    [string]$Output = ""
)

$ErrorActionPreference = "Stop"
$AppDir = [IO.Path]::GetFullPath($AppDir)
if (-not $Output) {
    $version = (Get-Content (Join-Path $PSScriptRoot "..\package.json") -Raw | ConvertFrom-Json).version
    $Output = Join-Path $PSScriptRoot "..\dist\InfiniteCanvas-Setup-$version.exe"
}
$Output = [IO.Path]::GetFullPath($Output)

if (-not (Test-Path (Join-Path $AppDir "InfiniteCanvas.exe"))) {
    throw "Packaged app not found at $AppDir. Run pnpm --filter @infinite-canvas/desktop build first."
}

$stub = Join-Path $PSScriptRoot "stub.cs"
if (-not (Test-Path $stub)) { throw "Missing $stub" }

$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) { $csc = "C:\Windows\Microsoft.NET\Framework\v4.0.30319\csc.exe" }
if (-not (Test-Path $csc)) { throw "csc.exe not found, .NET Framework 4 is required." }

$work = Join-Path ([IO.Path]::GetTempPath()) ("infinite-canvas-installer-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $work | Out-Null
$zip = Join-Path $work "payload.zip"
$stubExe = Join-Path $work "stub.exe"

try {
    Write-Host "Compressing $AppDir ..."
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::CreateFromDirectory($AppDir, $zip, [System.IO.Compression.CompressionLevel]::Fastest, $false)
    Write-Host ("Payload: {0:N1} MB" -f ((Get-Item $zip).Length / 1MB))

    & $csc /nologo /codepage:65001 /target:winexe /out:$stubExe `
        /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll $stub
    if ($LASTEXITCODE -ne 0) { throw "csc failed with exit code $LASTEXITCODE" }

    $stubBytes = [IO.File]::ReadAllBytes($stubExe)
    $payload = Get-Item $zip
    $offset = [int64]$stubBytes.Length

    if (Test-Path $Output) { Remove-Item $Output -Force }
    $target = [IO.File]::Create($Output)
    try {
        $target.Write($stubBytes, 0, $stubBytes.Length)
        $source = [IO.File]::OpenRead($zip)
        try { $source.CopyTo($target) } finally { $source.Close() }
        $target.Write([BitConverter]::GetBytes($offset), 0, 8)
        $target.Write([BitConverter]::GetBytes([int64]$payload.Length), 0, 8)
        $target.Write([Text.Encoding]::ASCII.GetBytes("ICPKG001"), 0, 8)
    }
    finally { $target.Close() }

    Write-Host ("Installer: {0} ({1:N1} MB)" -f $Output, ((Get-Item $Output).Length / 1MB))
}
finally {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
