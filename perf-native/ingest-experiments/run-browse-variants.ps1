param([string[]]$Variants = @("baseline", "cache_20m", "mmap_256m"))
$ErrorActionPreference = "Stop"
$Variants = @($Variants | ForEach-Object { $_ -split "," })
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$lock = Join-Path $root "benchmarks\cross-lang\run-timed.ps1"
$fixtures = Join-Path $root "benchmarks\cross-lang\fixtures"
$results = Join-Path $root "benchmarks\cross-lang\results\c\browse"
$node = Join-Path $root "perf-native\ingest-experiments\node-browse.mjs"
$rust = Join-Path $root "benchmarks\cross-lang\bench-rust-c\target\release\bench-rust.exe"
New-Item -ItemType Directory -Path $results -Force | Out-Null
$settings = @{
  baseline = @{}
  cache_20m = @{ PERF_CACHE_SIZE = "-20000" }
  mmap_256m = @{ PERF_MMAP_SIZE = "268435456" }
}
foreach ($variant in $Variants) {
  if (-not $settings.ContainsKey($variant)) { throw "unknown variant: $variant" }
  foreach ($language in @("node", "rust")) {
    $out = Join-Path $results "$variant-$language.json"
    $prefix = @("`$env:PERF_RUNS='5'", "`$env:PERF_WARMUP='1'")
    foreach ($key in $settings[$variant].Keys) { $prefix += "`$env:$key='$($settings[$variant][$key])'" }
    if ($language -eq "node") {
      $cmd = ($prefix -join "; ") + "; node `"$node`" `"$(Join-Path $fixtures 'db\library.sqlite')`" `"$out`""
    } else {
      $cmd = ($prefix -join "; ") + "; & `"$rust`" browse --fixtures `"$fixtures`" --out `"$out`" --runs 5 --warmup 1"
    }
    Write-Host "BROWSE $variant / $language"
    & $lock -Command $cmd
    if ($LASTEXITCODE -ne 0) { throw "browse failed: $variant / $language (exit $LASTEXITCODE)" }
  }
}
