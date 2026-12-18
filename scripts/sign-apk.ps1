$ErrorActionPreference = 'Stop'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$dir = (Resolve-Path "artifacts/release/v$version").Path
$apk = "Rovide-$version-android.apk"
$signer = Get-ChildItem "$env:ANDROID_HOME/build-tools/*/apksigner.bat" | Sort-Object FullName -Descending | Select-Object -First 1
if (!$signer -or !$env:ANDROID_KEYSTORE_PASSWORD -or !$env:ANDROID_KEYSTORE_BASE64) { throw 'Missing Android signing configuration' }
$key = Join-Path $env:RUNNER_TEMP ([guid]::NewGuid().ToString()+'.p12')
try {
  [IO.File]::WriteAllBytes($key,[Convert]::FromBase64String($env:ANDROID_KEYSTORE_BASE64))
  Remove-Item Env:ANDROID_KEYSTORE_BASE64
  & $signer.FullName sign --ks $key --ks-key-alias rovide --ks-pass env:ANDROID_KEYSTORE_PASSWORD --v4-signing-enabled false --out "$dir/$apk" artifacts/app-release-unsigned.apk
  if ($LASTEXITCODE) { throw 'Android signing failed' }
} finally {
  Remove-Item -LiteralPath $key -Force -ErrorAction SilentlyContinue
  Remove-Item Env:ANDROID_KEYSTORE_PASSWORD -ErrorAction SilentlyContinue
}
& $signer.FullName verify --verbose --print-certs "$dir/$apk"
if ($LASTEXITCODE) { throw 'Invalid Android signature' }
$hash = (Get-FileHash "$dir/$apk").Hash.ToLowerInvariant()
Add-Content -Encoding utf8 "$dir/SHA256SUMS.txt" "$hash  $apk"
