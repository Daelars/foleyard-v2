param([string[]]$Modes = @("memory", "indexed", "file", "indexed_file"))
$ErrorActionPreference = "Stop"
$Modes = @($Modes | ForEach-Object { $_ -split "," })
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$lock = Join-Path $root "benchmarks\cross-lang\run-timed.ps1"
$results = Join-Path $root "benchmarks\cross-lang\results\c\micro"
$node = Join-Path $root "perf-native\ingest-experiments\node-binding-micro.mjs"
$rust = Join-Path $root "benchmarks\cross-lang\bench-rust-c\target\release\binding_micro.exe"
New-Item -ItemType Directory -Path $results -Force | Out-Null
foreach ($mode in $Modes) {
  foreach ($language in @("node", "rust")) {
    $out = Join-Path $results "$language-$mode.json"
    if ($language -eq "node") {
      $cmd = "node `"$node`" `"$mode`" `"$out`""
    } else {
      $cmd = "& `"$rust`" `"$mode`" `"$out`""
    }
    Write-Host "MICRO $language / $mode"
    & $lock -Command $cmd
    if ($LASTEXITCODE -ne 0) { throw "microbenchmark failed: $language / $mode (exit $LASTEXITCODE)" }
  }
}
