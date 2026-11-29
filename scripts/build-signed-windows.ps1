$ErrorActionPreference = 'Stop'

if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT) {
  throw 'Signed Windows bundles must be built on Windows.'
}

$thumbprint = ($env:EVENTOPS_CERT_THUMBPRINT -replace '\s', '').ToUpperInvariant()
if ($thumbprint -notmatch '^[A-F0-9]{40}$') {
  throw 'Set EVENTOPS_CERT_THUMBPRINT to the 40-character SHA-1 thumbprint of your trusted code-signing certificate.'
}

$timestampUrl = $env:EVENTOPS_TIMESTAMP_URL
$parsedTimestampUrl = $null
if (-not [Uri]::TryCreate($timestampUrl, [UriKind]::Absolute, [ref]$parsedTimestampUrl) -or $parsedTimestampUrl.Scheme -notin @('https', 'http')) {
  throw 'Set EVENTOPS_TIMESTAMP_URL to the RFC 3161 timestamp URL supplied by your code-signing provider.'
}

$certificate = @('Cert:\CurrentUser\My', 'Cert:\LocalMachine\My') |
  ForEach-Object { Get-ChildItem -Path $_ -ErrorAction SilentlyContinue } |
  Where-Object { $_.Thumbprint -eq $thumbprint } |
  Select-Object -First 1
if (-not $certificate) {
  throw 'The certificate was not found in the current-user or local-machine Personal certificate store. Follow your provider instructions to install/connect it first.'
}
if (-not $certificate.HasPrivateKey) {
  throw 'The signing certificate is present but its private key is unavailable to this Windows account.'
}

$signTool = Get-Command signtool.exe -ErrorAction SilentlyContinue
if (-not $signTool) {
  throw 'signtool.exe was not found. Install the Windows SDK signing tools and add SignTool to PATH.'
}

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$configPath = Join-Path $repoRoot ".tauri-signing.$PID.local.json"
$overlay = @{
  bundle = @{
    windows = @{
      certificateThumbprint = $thumbprint
      digestAlgorithm = 'sha256'
      timestampUrl = $timestampUrl
    }
  }
}

try {
  $json = $overlay | ConvertTo-Json -Depth 8
  [IO.File]::WriteAllText($configPath, $json, [Text.UTF8Encoding]::new($false))

  Push-Location $repoRoot
  try {
    & npm.cmd run tauri -- build --config $configPath --bundles msi,nsis
    if ($LASTEXITCODE -ne 0) {
      throw "Tauri signed build failed with exit code $LASTEXITCODE."
    }
  }
  finally {
    Pop-Location
  }

  $releaseDir = Join-Path $repoRoot 'src-tauri\target\release'
  $artifacts = @(
    (Join-Path $releaseDir 'eventops.exe'),
    (Get-ChildItem -Path (Join-Path $releaseDir 'bundle\msi') -Filter '*.msi' -File | Select-Object -ExpandProperty FullName),
    (Get-ChildItem -Path (Join-Path $releaseDir 'bundle\nsis') -Filter '*-setup.exe' -File | Select-Object -ExpandProperty FullName)
  ) | Where-Object { $_ -and (Test-Path -LiteralPath $_) }

  if ($artifacts.Count -lt 3) {
    throw 'Build completed but one or more expected signed artifacts (app executable, MSI, NSIS setup) are missing.'
  }

  foreach ($artifact in $artifacts) {
    Write-Host "Verifying Authenticode signature: $artifact"
    & $signTool.Source verify /pa /v $artifact
    if ($LASTEXITCODE -ne 0) {
      throw "SignTool verification failed for $artifact. Do not distribute this artifact."
    }
    $signature = Get-AuthenticodeSignature -LiteralPath $artifact
    if ($signature.Status -ne [Management.Automation.SignatureStatus]::Valid) {
      throw "Windows does not report a valid signature for $artifact ($($signature.Status)). Do not distribute this artifact."
    }
    Write-Host "Valid signer: $($signature.SignerCertificate.Subject)"
  }

  Write-Host 'Signed Windows app, MSI, and NSIS setup verified.'
}
finally {
  if (Test-Path -LiteralPath $configPath) {
    Remove-Item -LiteralPath $configPath -Force
  }
}
