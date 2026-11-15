# Build only. Never starts the native startup helper.
$ErrorActionPreference = 'Stop'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$source = Join-Path $PSScriptRoot '../payload/native-startup.cs'
$output = Join-Path $PSScriptRoot '../payload/native-startup.exe'
if (-not (Test-Path -LiteralPath $compiler -PathType Leaf)) { throw "Missing .NET Framework compiler: $compiler" }
if (-not (Test-Path -LiteralPath $source -PathType Leaf)) { throw "Missing native startup source: $source" }
& $compiler /nologo /target:winexe /optimize+ /platform:x64 /reference:System.Drawing.dll "/out:$output" $source
if ($LASTEXITCODE -ne 0) { throw "Native helper compilation failed with exit code $LASTEXITCODE" }
Get-FileHash -LiteralPath $output -Algorithm SHA256 | Select-Object Path, Hash
