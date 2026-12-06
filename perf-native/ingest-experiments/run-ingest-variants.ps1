param(
  [string[]]$Cases = @("sync_full", "sync_normal", "begin_immediate", "cache_20m", "temp_memory", "exclusive", "journal_wal", "multirow", "cached", "uncached", "persistent", "pregen")
)

$ErrorActionPreference = "Stop"
$Cases = @($Cases | ForEach-Object { $_ -split "," })
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$lock = Join-Path $root "benchmarks\cross-lang\run-timed.ps1"
$fixtures = Join-Path $root "benchmarks\cross-lang\fixtures"
$results = Join-Path $root "benchmarks\cross-lang\results\c\variants"
$node = Join-Path $root "perf-native\ingest-experiments\node-ingest.mjs"
$rust = Join-Path $root "benchmarks\cross-lang\bench-rust-c\target\release\bench-rust.exe"
New-Item -ItemType Directory -Path $results -Force | Out-Null

$variants = @{
  sync_full = @{ PERF_SYNC = "FULL" }
  sync_normal = @{ PERF_SYNC = "NORMAL" }
  begin_immediate = @{ PERF_BEGIN_MODE = "immediate" }
  cache_20m = @{ PERF_CACHE_SIZE = "-20000" }
  temp_memory = @{ PERF_TEMP_STORE = "MEMORY" }
  exclusive = @{ PERF_LOCKING_MODE = "EXCLUSIVE" }
  journal_wal = @{ PERF_JOURNAL_MODE = "WAL" }
  multirow = @{ PERF_INSERT_MODE = "multirow" }
  cached = @{}
  uncached = @{ PERF_PREPARE_MODE = "uncached" }
  persistent = @{ PERF_PREPARE_MODE = "persistent" }
  pregen = @{ PERF_PREGENERATE = "1" }
}

function Invoke-Case([string]$name, [string]$language, [hashtable]$settings) {
  $out = Join-Path $results "$name-$language.json"
  $prefix = @("`$env:PERF_RUNS='5'", "`$env:PERF_WARMUP='1'")
  foreach ($key in $settings.Keys) { $prefix += "`$env:$key='$($settings[$key])'" }
  if ($language -eq "node") {
    $cmd = ($prefix -join "; ") + "; node `"$node`" `"$(Join-Path $fixtures 'db\library.sqlite')`" `"$out`""
  } else {
    $cmd = ($prefix -join "; ") + "; & `"$rust`" ingest --fixtures `"$fixtures`" --out `"$out`" --runs 5 --warmup 1"
  }
  Write-Host "CASE $name / $language"
  & $lock -Command $cmd
  if ($LASTEXITCODE -ne 0) { throw "case failed: $name / $language (exit $LASTEXITCODE)" }
}

foreach ($name in $Cases) {
  if (-not $variants.ContainsKey($name)) { throw "unknown case: $name" }
  if ($name -ne "uncached" -and $name -ne "persistent" -and $name -ne "cached") { Invoke-Case $name "node" $variants[$name] }
  Invoke-Case $name "rust" $variants[$name]
}
