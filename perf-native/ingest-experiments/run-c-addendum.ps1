$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$lock = Join-Path $root "benchmarks\cross-lang\run-timed.ps1"
$results = Join-Path $root "benchmarks\cross-lang\results\c-addendum"
$nodeScript = Join-Path $root "perf-native\ingest-experiments\node-binding-micro.mjs"
$hashScript = Join-Path $root "perf-native\ingest-experiments\hash-sqlite-micro.mjs"
$rust350 = Join-Path $root "perf-native\ingest-experiments\bench-rust-c-sqlite350\target\release"
$rust351 = Join-Path $root "perf-native\ingest-experiments\bench-rust-c-sqlite351\target\release"
$cExperiments = Join-Path $root "perf-native\ingest-experiments"
$fixtures = Join-Path $root "benchmarks\cross-lang\fixtures"
New-Item -ItemType Directory -Path $results -Force | Out-Null
Set-Location $root

function Invoke-LockedRun([string]$name, [string]$command) {
  Write-Host "TIMED $name"
  & $lock -Command $command
  if ($LASTEXITCODE -ne 0) { throw "timed run failed: $name (exit $LASTEXITCODE)" }
}

$nodeOut = Join-Path $results "node-sqlite-3512.json"
Invoke-LockedRun "node:sqlite 3.51.2 indexed-file micro" "node `"$nodeScript`" indexed_file `"$nodeOut`""

$rust350Out = Join-Path $results "rusqlite-3502-indexed-file.json"
Invoke-LockedRun "rusqlite SQLite 3.50.2 indexed-file micro" "& `"$rust350\binding_micro.exe`" indexed_file `"$rust350Out`""

$betterOut = Join-Path $results "better-sqlite3-3530.json"
Invoke-LockedRun "better-sqlite3 3.53.0 indexed-file micro" "node `"$nodeScript`" indexed_file better-sqlite3 `"$betterOut`""

$rust351Out = Join-Path $results "rusqlite-3512-indexed-file.json"
Invoke-LockedRun "rusqlite SQLite 3.51.2 indexed-file micro" "& `"$rust351\binding_micro.exe`" indexed_file `"$rust351Out`""

$c350Out = Join-Path $results "c-clang-3502.json"
$c350Db = Join-Path $results "c-clang-3502.sqlite"
Invoke-LockedRun "Clang C SQLite 3.50.2 indexed-file micro" "& `"$cExperiments\sqlite-indexed-file-350.exe`" `"$c350Out`" `"$c350Db`""
& node $hashScript $c350Out $c350Db
if ($LASTEXITCODE -ne 0) { throw "C 3.50.2 hash/pragmas failed (exit $LASTEXITCODE)" }

$c351Out = Join-Path $results "c-clang-3512.json"
$c351Db = Join-Path $results "c-clang-3512.sqlite"
Invoke-LockedRun "Clang C SQLite 3.51.2 indexed-file micro" "& `"$cExperiments\sqlite-indexed-file-351.exe`" `"$c351Out`" `"$c351Db`""
& node $hashScript $c351Out $c351Db
if ($LASTEXITCODE -ne 0) { throw "C 3.51.2 hash/pragmas failed (exit $LASTEXITCODE)" }

$fullDir = Join-Path $results "full-ingest"
New-Item -ItemType Directory -Path $fullDir -Force | Out-Null
$fullOut = Join-Path $fullDir "rusqlite-3512.json"
Invoke-LockedRun "rusqlite SQLite 3.51.2 full ingest 1+5" "& `"$rust351\bench-rust.exe`" ingest --fixtures `"$fixtures`" --out `"$fullOut`" --runs 5 --warmup 1"

$expectedMicroHash = "sha256:65d2baf9eec1cdff049eeb7ee23402cef72cbc85d3c6da5b773da4a5cd09e6e6"
$microFiles = @($nodeOut, $rust350Out, $betterOut, $rust351Out, $c350Out, $c351Out)
foreach ($file in $microFiles) {
  $report = Get-Content -LiteralPath $file -Raw | ConvertFrom-Json
  if ($report.warmup -ne 1 -or $report.runs.Count -ne 5) { throw "bad sample counts in $file" }
  if ($report.outputHash -ne $expectedMicroHash -or $report.count -ne 100000) { throw "micro outputHash/count mismatch in $file" }
}
$full = Get-Content -LiteralPath $fullOut -Raw | ConvertFrom-Json
if ($full.warmup -ne 1 -or $full.runs.Count -ne 5) { throw "bad full ingest sample counts in $fullOut" }
if ($full.outputHash -ne "sha256:1d7482e3f9668cd23bfedb284e6dbbbbdfd213ce82b694a281f04644296be680") { throw "full ingest outputHash mismatch: $($full.outputHash)" }
Write-Host "PARITY passed: six micro reports and patched full ingest 1+5"
