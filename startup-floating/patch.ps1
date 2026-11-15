[CmdletBinding()]
param(
  [ValidateSet('Install','Restore')][string]$Action = 'Install',
  [Parameter(Mandatory=$true)][string]$Target,
  [string]$Backup
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false, $true)
function Hash([string]$Path) { (Get-FileHash -LiteralPath $Path -Algorithm SHA256).Hash.ToLowerInvariant() }
function AssertPlain([string]$Path) {
  $item = Get-Item -LiteralPath $Path -Force
  while ($null -ne $item) {
    if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) { throw "Symbolic links / junctions are not supported: $($item.FullName)" }
    if ($item -is [IO.DirectoryInfo]) { $item = $item.Parent } else { $item = $item.Directory }
  }
}
function CleanupTemporary([string]$Path, [string]$Destination) {
  # Cleanup must never turn a committed replacement into a reported failure.
  try {
    $full = [IO.Path]::GetFullPath($Path)
    $expected = [IO.Path]::GetFullPath($Destination)
    if ([IO.Path]::GetDirectoryName($full) -cne [IO.Path]::GetDirectoryName($expected) -or
        [IO.Path]::GetFileName($full) -cnotmatch ('^' + [regex]::Escape([IO.Path]::GetFileName($expected)) + '\.rpen-[0-9a-f]{32}\.(tmp|previous)$')) { return }
    if (Test-Path -LiteralPath $full) { AssertPlain $full; Remove-Item -LiteralPath $full -Force -ErrorAction Stop }
  } catch { try { Write-Warning "Temporary file retained: $Path ($($_.Exception.Message))" -WarningAction Continue } catch {} }
}
function AtomicWrite([string]$Path, [byte[]]$Bytes, [switch]$Create) {
  $temporary = "$Path.rpen-$([guid]::NewGuid().ToString('N')).tmp"
  $previous = "$Path.rpen-$([guid]::NewGuid().ToString('N')).previous"
  try {
    $stream = New-Object IO.FileStream($temporary, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $stream.Write($Bytes, 0, $Bytes.Length); $stream.Flush($true) } finally { $stream.Dispose() }
    if ($Create) { [IO.File]::Move($temporary, $Path) }
    else { AssertPlain $Path; [IO.File]::Replace($temporary, $Path, $previous) }
  } finally { CleanupTemporary $temporary $Path; CleanupTemporary $previous $Path }
}
function WriteState([string]$Path, $State, [switch]$Create) {
  AtomicWrite $Path ($utf8.GetBytes(($State | ConvertTo-Json -Depth 10))) -Create:$Create
}
function BytesHash([byte[]]$Bytes) {
  $sha = [Security.Cryptography.SHA256]::Create()
  try { ([BitConverter]::ToString($sha.ComputeHash($Bytes))).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
}
function AssertFields($Value, [string[]]$Fields) {
  if ($null -eq $Value -or $Value -isnot [pscustomobject]) { throw 'Invalid manifest object.' }
  $actual = @($Value.PSObject.Properties.Name)
  if ($actual.Count -ne $Fields.Count -or @($actual | Where-Object { $_ -cnotin $Fields }).Count) { throw 'Invalid manifest fields.' }
}
function AssertHash($Value) { if ($Value -isnot [string] -or $Value -cnotmatch '^[0-9a-f]{64}$') { throw 'Invalid manifest SHA256.' } }
function AssertManifest($Value) {
  AssertFields $Value @('schema','patchId','version','identity','files')
  if ($Value.schema -isnot [int] -or $Value.schema -ne 1 -or $Value.patchId -isnot [string] -or $Value.patchId -cne 'rpen-startup-floating-0.14.1-v3.1' -or $Value.version -isnot [string] -or $Value.version -cne '0.14.1') { throw 'Unsupported manifest identity.' }
  if ($Value.identity -isnot [array] -or $Value.identity.Count -ne 2 -or $Value.files -isnot [array] -or $Value.files.Count -ne 2) { throw 'Invalid manifest file counts.' }
  $identities = @('package.json','index.html')
  $files = @('desktop/main.cjs','src/ui/app.mjs')
  for ($i=0; $i -lt 2; $i++) {
    $identity = $Value.identity[$i]
    AssertFields $identity @('path','sha256')
    if ($identity.path -isnot [string] -or $identity.path -cne $identities[$i]) { throw 'Invalid manifest identity path.' }
    AssertHash $identity.sha256
    $file = $Value.files[$i]
    AssertFields $file @('path','operations','originalSha256','patchedSha256')
    if ($file.path -isnot [string] -or $file.path -cne $files[$i]) { throw 'Invalid manifest target path.' }
    AssertHash $file.originalSha256; AssertHash $file.patchedSha256
    $count = if ($i -eq 0) { 3 } else { 1 }
    if ($file.operations -isnot [array] -or $file.operations.Count -ne $count) { throw 'Invalid manifest operation count.' }
    foreach ($operation in $file.operations) {
      AssertFields $operation @('old','new')
      foreach ($field in @('old','new')) {
        if ($operation.$field -isnot [string] -or $operation.$field.Length -lt 1 -or $operation.$field.Length -gt 262144 -or $operation.$field.Contains([char]0)) { throw 'Invalid manifest operation text.' }
      }
    }
  }
}
function AssertStopped([string]$Root) {
  # A failed process query is an error, never an assumption that the editor is closed.
  $prefix = $Root.TrimEnd('\') + '\'
  foreach ($process in @(Get-CimInstance Win32_Process -ErrorAction Stop)) {
    if ($process.ExecutablePath -and $process.ExecutablePath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) {
      throw "Close the editor and all processes launched from this folder first (PID $($process.ProcessId)). No process was closed."
    }
    if ($process.Name -eq 'RePhiEdit-Next.exe' -and -not $process.ExecutablePath) { throw 'Cannot verify a running RePhiEdit-Next.exe path. Close it first.' }
  }
}
try {
  $root = (Resolve-Path -LiteralPath $Target).ProviderPath.TrimEnd('\')
  if (-not (Test-Path -LiteralPath $root -PathType Container)) { throw 'Target must be the program folder containing RePhiEdit-Next.exe.' }
  AssertPlain $root
  $app = Join-Path $root 'resources\app'
  $exe = Join-Path $root 'RePhiEdit-Next.exe'
  if (-not (Test-Path -LiteralPath $exe -PathType Leaf)) { throw 'Target must contain RePhiEdit-Next.exe.' }
  AssertPlain $exe
  $manifest = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'payload\patch.json'), $utf8) | ConvertFrom-Json
  AssertManifest $manifest
  $packagePath = Join-Path $app 'package.json'
  AssertPlain $packagePath
  $package = [IO.File]::ReadAllText($packagePath, $utf8) | ConvertFrom-Json
  if ($package.name -ne 'rpe-next' -or $package.version -ne '0.14.1' -or $package.main -ne 'desktop/main.cjs') { throw 'This patch supports official rpe-next 0.14.1 only.' }
  foreach ($identity in $manifest.identity) {
    $path = Join-Path $app $identity.path
    AssertPlain $path
    if ((Hash $path) -ne $identity.sha256) { throw "Official host identity mismatch: $($identity.path). Nothing was changed." }
  }
  AssertStopped $root
  $backupRoot = Join-Path (Split-Path -Parent $root) '.rpen-startup-floating-backups'
  if ($Action -eq 'Install') {
    $plans = @()
    foreach ($file in $manifest.files) {
      $path = Join-Path $app $file.path
      AssertPlain $path
      if ((Hash $path) -ne $file.originalSha256) { throw "Original SHA256 mismatch: $($file.path). Already patched, modified, or unsupported host. Nothing was changed." }
      $text = [IO.File]::ReadAllText($path, $utf8)
      foreach ($operation in $file.operations) {
        if ([regex]::Matches($text, [regex]::Escape($operation.old)).Count -ne 1) { throw "Replacement must match exactly once: $($file.path)" }
        $text = $text.Replace($operation.old, $operation.new)
      }
      $bytes = $utf8.GetBytes($text)
      $sha = [Security.Cryptography.SHA256]::Create()
      try { $patchedHash = ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-', '').ToLowerInvariant() } finally { $sha.Dispose() }
      if ($patchedHash -ne $file.patchedSha256) { throw "Payload integrity mismatch: $($file.path)" }
      $plans += [pscustomobject]@{path=$path;relative=$file.path;bytes=$bytes;original=$file.originalSha256;patched=$file.patchedSha256}
    }
    # Backups stay beside the application, never in userData, chart libraries, or models.
    if (Test-Path -LiteralPath $backupRoot) { AssertPlain $backupRoot }
    $backupDir = Join-Path $backupRoot ((Get-Date -Format 'yyyyMMdd-HHmmss-fff') + '-' + [guid]::NewGuid().ToString('N'))
    New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
    $stateFiles = @()
    for ($i=0; $i -lt $plans.Count; $i++) {
      $plan = $plans[$i]
      $backupName = "original-$i.bin"
      $backupPath = Join-Path $backupDir $backupName
      [IO.File]::Copy($plan.path, $backupPath, $false)
      if ((Hash $backupPath) -ne $plan.original) { throw 'Backup verification failed. Host is unchanged.' }
      $stateFiles += [pscustomobject]@{path=$plan.relative;backup=$backupName;originalSha256=$plan.original;patchedSha256=$plan.patched}
    }
    $state = [pscustomobject]@{schema=1;patchId=$manifest.patchId;target=$root;status='prepared';files=$stateFiles}
    $statePath = Join-Path $backupDir 'state.json'
    WriteState $statePath $state -Create
    $changed = @()
    try {
      # Recheck after backup creation to detect concurrent file changes.
      AssertStopped $root
      foreach ($plan in $plans) { if ((Hash $plan.path) -ne $plan.original) { throw 'Host changed during preparation.' } }
      foreach ($plan in $plans) {
        AssertPlain $plan.path
        if ((Hash $plan.path) -ne $plan.original) { throw 'Host changed before install write.' }
        AtomicWrite $plan.path $plan.bytes
        $changed += $plan
        if ((Hash $plan.path) -ne $plan.patched) { throw 'Installed file verification failed.' }
      }
      foreach ($plan in $plans) { if ((Hash $plan.path) -ne $plan.patched) { throw 'Final installed file verification failed.' } }
      $state.status = 'installed'
      WriteState $statePath $state
    } catch {
      $failure = $_
      foreach ($plan in $changed) {
        $entry = $stateFiles | Where-Object { $_.path -eq $plan.relative }
        AtomicWrite $plan.path ([IO.File]::ReadAllBytes((Join-Path $backupDir $entry.backup)))
        if ((Hash $plan.path) -ne $plan.original) { throw "ROLLBACK FAILED. Keep this backup: $backupDir" }
      }
      $state.status = 'rolled-back'
      WriteState $statePath $state
      throw $failure
    }
    Write-Output "Installed RPEN++ floating startup patch for 0.14.1. Backup: $backupDir"
    Write-Output 'Start RePhiEdit-Next.exe normally. Restore using this exact backup folder.'
  } else {
    if (-not $Backup) { throw 'Restore requires -Backup with the exact backup folder printed during installation.' }
    $backupDir = (Resolve-Path -LiteralPath $Backup).ProviderPath.TrimEnd('\')
    AssertPlain $backupDir
    $state = [IO.File]::ReadAllText((Join-Path $backupDir 'state.json'), $utf8) | ConvertFrom-Json
    if ($state.schema -ne 1 -or $state.patchId -ne $manifest.patchId -or $state.target -ne $root) { throw 'Backup belongs to another target or patch.' }
    if ($state.status -notin @('installed','prepared','restoring')) { throw 'Backup is already restored / rolled back, or has an unknown state.' }
    if ($state.files.Count -ne $manifest.files.Count) { throw 'Backup file list mismatch.' }
    $plans = @()
    foreach ($file in $manifest.files) {
      $entry = @($state.files | Where-Object { $_.path -eq $file.path })
      if ($entry.Count -ne 1) { throw 'Backup file entry mismatch.' }
      $entry = $entry[0]
      if ($entry.originalSha256 -ne $file.originalSha256 -or $entry.patchedSha256 -ne $file.patchedSha256 -or $entry.backup -notmatch '^original-[01]\.bin$') { throw 'Backup metadata mismatch.' }
      $path = Join-Path $app $file.path
      $original = Join-Path $backupDir $entry.backup
      AssertPlain $path; AssertPlain $original
      if ((Hash $original) -ne $file.originalSha256) { throw "Backup SHA256 mismatch: $($file.path). Nothing was restored." }
      $current = Hash $path
      if ($current -ne $file.patchedSha256 -and -not ($state.status -in @('prepared','restoring') -and $current -eq $file.originalSha256)) { throw "Current file differs from this patch: $($file.path). Refusing to overwrite a later update or another modification." }
      $bytes = [IO.File]::ReadAllBytes($original)
      $currentBytes = [IO.File]::ReadAllBytes($path)
      if ((BytesHash $bytes) -ne $file.originalSha256 -or (BytesHash $currentBytes) -ne $current) { throw 'Files changed while staging restore.' }
      $plans += [pscustomobject]@{path=$path;backup=$original;bytes=$bytes;original=$file.originalSha256;current=$currentBytes;currentHash=$current}
    }
    $statePath = Join-Path $backupDir 'state.json'
    $previousStatus = $state.status
    $state.status = 'restoring'
    WriteState $statePath $state
    $changed = @()
    try {
      AssertStopped $root
      foreach ($plan in $plans) {
        AssertPlain $plan.path; AssertPlain $plan.backup
        if ((Hash $plan.path) -ne $plan.currentHash -or (Hash $plan.backup) -ne $plan.original -or (BytesHash $plan.bytes) -ne $plan.original) { throw 'Host or backup changed during restore preparation.' }
      }
      foreach ($plan in $plans) {
        AssertPlain $plan.path; AssertPlain $plan.backup
        if ((Hash $plan.path) -ne $plan.currentHash -or (Hash $plan.backup) -ne $plan.original) { throw 'Host or backup changed before restore write.' }
        AtomicWrite $plan.path $plan.bytes
        $changed += $plan
        if ((Hash $plan.path) -ne $plan.original) { throw 'Restored file verification failed.' }
      }
      foreach ($plan in $plans) { if ((Hash $plan.path) -ne $plan.original) { throw 'Final restored file verification failed.' } }
      $state.status = 'restored'
      WriteState $statePath $state
    } catch {
      $failure = $_
      foreach ($plan in $changed) {
        AtomicWrite $plan.path $plan.current
        if ((Hash $plan.path) -ne $plan.currentHash) { throw "RESTORE ROLLBACK FAILED. Keep this backup: $backupDir" }
      }
      $state.status = $previousStatus
      WriteState $statePath $state
      throw $failure
    }
    Write-Output 'Restored both original files byte-for-byte. Backup retained.'
  }
} catch { Write-Error $_; exit 1 }
