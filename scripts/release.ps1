# Local Windows stable release. No git writes or GitHub upload.
param(
  [switch]$UseExistingBuild,
  [switch]$CheckVersion,
  [string]$KeyPath = "$env:LOCALAPPDATA/RovideBuild/release-keys/rovide-v1.key"
)
$ErrorActionPreference = 'Stop'
Push-Location "$PSScriptRoot/.."
$previousKey = $env:TAURI_SIGNING_PRIVATE_KEY
$previousDir = $env:ROVIDE_RELEASE_DIR
try {
  $version = (Get-Content package.json -Raw | ConvertFrom-Json).version
  $config = Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json
  if ($version -notmatch '^(0|[1-9]\d*)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$') { throw 'Expected stable x.y.z' }
  $code = 10000 * [int]$Matches[1] + 100 * [int]$Matches[2] + [int]$Matches[3]
  $android = Get-Content android/app/build.gradle -Raw
  $tag = "v$version"
  $notes = Get-Content "docs/releases/$tag.md" -Encoding UTF8 -Raw
  if ($version -ne $config.version -or
      "version = ""$version""" -notin (Get-Content src-tauri/Cargo.toml -TotalCount 4) -or
      !$android.Contains("versionName '$version'") -or $android -notmatch "versionCode\s+$code\b" -or
      ($env:GITHUB_REF_TYPE -eq 'tag' -and $env:GITHUB_REF_NAME -cne $tag)) { throw 'Version mismatch' }
  if ($CheckVersion) { Write-Output "$tag OK"; return }
  if (!$previousKey -and (Get-Content "$KeyPath.pub" -Raw).Trim() -cne $config.plugins.updater.pubkey) { throw 'Unexpected signing identity' }
  if (!$UseExistingBuild) {
    pnpm build
    if ($LASTEXITCODE) { throw 'Web build failed' }
    cargo build --locked --release --manifest-path src-tauri/Cargo.toml --features custom-protocol
    if ($LASTEXITCODE) { throw 'Rust build failed' }
  }
  if (!$previousKey) { $env:TAURI_SIGNING_PRIVATE_KEY = (Resolve-Path $KeyPath).Path }
  pnpm tauri bundle --bundles nsis
  if ($LASTEXITCODE) { throw 'Bundle failed' }
  Remove-Item Env:TAURI_SIGNING_PRIVATE_KEY -ErrorAction SilentlyContinue
  $dir = (New-Item -ItemType Directory -Force "artifacts/release/$tag").FullName
  $name = "Rovide-$version-windows-x86_64-setup.exe"
  $src = "src-tauri/target/release/bundle/nsis/Rovide_$($version)_x64-setup.exe"
  Copy-Item $src "$dir/$name"
  Copy-Item "$src.sig" "$dir/$name.sig"
  $utf8 = [System.Text.UTF8Encoding]::new($false)
  $manifest = @{
    version = $version
    notes = $notes.Trim()
    pub_date = [DateTime]::UtcNow.ToString('yyyy-MM-ddTHH:mm:ssZ')
    platforms = @{ 'windows-x86_64' = @{
      signature = (Get-Content "$dir/$name.sig" -Raw).Trim()
      url = "https://github.com/Baizx98/rovide/releases/download/$tag/$name"
    }}
  } | ConvertTo-Json -Depth 5
  [IO.File]::WriteAllText("$dir/latest.json", $manifest, $utf8)
  $hashes = foreach ($file in @($name,"$name.sig",'latest.json')) {
    (Get-FileHash "$dir/$file" -Algorithm SHA256).Hash.ToLowerInvariant() + "  $file"
  }
  [IO.File]::WriteAllLines("$dir/SHA256SUMS.txt", [string[]]$hashes, $utf8)
  $env:ROVIDE_RELEASE_DIR = $dir
  cargo test --locked --manifest-path src-tauri/Cargo.toml --test updater_loopback -- --ignored --nocapture
  if ($LASTEXITCODE) { throw 'Updater verification failed. Do not publish.' }
  Write-Output "Verified locally in $dir"
} finally {
  $env:TAURI_SIGNING_PRIVATE_KEY = $previousKey
  $env:ROVIDE_RELEASE_DIR = $previousDir
  Pop-Location
}
