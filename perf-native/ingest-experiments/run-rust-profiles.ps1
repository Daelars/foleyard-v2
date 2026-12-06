$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$manifest = Join-Path $root "benchmarks\cross-lang\bench-rust-c\Cargo.toml"
$lock = Join-Path $root "benchmarks\cross-lang\run-timed.ps1"
$fixtures = Join-Path $root "benchmarks\cross-lang\fixtures"
$results = Join-Path $root "benchmarks\cross-lang\results\c\profiles"
$rust = Join-Path $root "benchmarks\cross-lang\bench-rust-c\target\release\bench-rust.exe"
New-Item -ItemType Directory -Path $results -Force | Out-Null
$original = [IO.File]::ReadAllText($manifest)
$utf8NoBom = [Text.UTF8Encoding]::new($false)

function Build-And-Measure([string]$label) {
  Write-Host "BUILD PROFILE $label"
  cargo build --release --manifest-path $manifest
  if ($LASTEXITCODE -ne 0) { throw "cargo build failed for $label" }
  $out = Join-Path $results "$label.json"
  $cmd = "& `"$rust`" ingest --fixtures `"$fixtures`" --out `"$out`" --runs 5 --warmup 1"
  Write-Host "TIMED PROFILE $label"
  & $lock -Command $cmd
  if ($LASTEXITCODE -ne 0) { throw "timed run failed for $label" }
}

try {
  $fat = $original.Replace('lto = "thin"', 'lto = "fat"')
  [IO.File]::WriteAllText($manifest, $fat, $utf8NoBom)
  Build-And-Measure "lto-fat"

  $abort = $original.Replace('codegen-units = 1', "codegen-units = 1`npanic = `"abort`"")
  [IO.File]::WriteAllText($manifest, $abort, $utf8NoBom)
  Build-And-Measure "panic-abort"
} finally {
  [IO.File]::WriteAllText($manifest, $original, $utf8NoBom)
  cargo build --release --manifest-path $manifest
  if ($LASTEXITCODE -ne 0) { throw "failed to restore baseline release profile" }
}
