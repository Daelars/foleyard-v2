#!/usr/bin/env node
// Builds the native discovery sidecar and stages it for electron-builder.
//
//   cargo build --release --locked --manifest-path native/foleyard-discover/Cargo.toml
//   native/foleyard-discover/target/release/foleyard-discover.exe
//     -> native/bin/win32-x64/foleyard-discover.exe
//
// Environment:
//   FOLEYARD_BUILD_ID     build id embedded by the crate (default: git short SHA)
//   FOLEYARD_SKIP_NATIVE  "1" (or "true") stages an empty output dir and exits 0
//   CARGO                 cargo executable to invoke (default: cargo)
//
// Windows x64 is the only shipping target. On other platforms, and when
// skipped, an empty native/bin/win32-x64 directory is created so packaging
// still succeeds; a stale exe from a previous build is removed so it cannot be
// shipped by accident. Build output is gitignored: never commit target/ or
// native/bin/.

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const manifestPath = path.join(
  root,
  "native",
  "foleyard-discover",
  "Cargo.toml",
);
const sourceExe = path.join(
  root,
  "native",
  "foleyard-discover",
  "target",
  "release",
  "foleyard-discover.exe",
);
const outputDir = path.join(root, "native", "bin", "win32-x64");
const stagedExe = path.join(outputDir, "foleyard-discover.exe");

function log(message) {
  console.log(`[native-discover] ${message}`);
}

function stageEmptyDir(reason) {
  fs.mkdirSync(outputDir, { recursive: true });
  // Do not let a previous build's exe ship when this build is skipped.
  fs.rmSync(stagedExe, { force: true });
  log(`${reason} - staged empty native/bin/win32-x64 (Node walker fallback).`);
}

function resolveBuildId() {
  const override = (process.env.FOLEYARD_BUILD_ID ?? "").trim();
  if (override) return override;
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "unknown";
  }
}

const skipNative = ["1", "true"].includes(
  (process.env.FOLEYARD_SKIP_NATIVE ?? "").trim().toLowerCase(),
);

if (skipNative) {
  stageEmptyDir("FOLEYARD_SKIP_NATIVE is set");
  process.exit(0);
}

if (process.platform !== "win32" || process.arch !== "x64") {
  stageEmptyDir(
    `native discovery is built only for win32-x64 (host: ${process.platform}-${process.arch})`,
  );
  process.exit(0);
}

if (!fs.existsSync(manifestPath)) {
  console.error(
    `[native-discover] Missing native crate manifest: ${manifestPath}`,
  );
  console.error(
    "[native-discover] This checkout does not contain native/foleyard-discover. Set FOLEYARD_SKIP_NATIVE=1 to package the Node walker fallback only.",
  );
  process.exit(1);
}

const cargo = process.env.CARGO || "cargo";
try {
  execFileSync(cargo, ["--version"], {
    cwd: root,
    stdio: ["ignore", "pipe", "ignore"],
  });
} catch {
  console.error(
    `[native-discover] '${cargo}' was not found or is not runnable. Install Rust 1.95.0 from https://rustup.rs, or set FOLEYARD_SKIP_NATIVE=1 to package the Node walker fallback only.`,
  );
  process.exit(1);
}

const buildId = resolveBuildId();
log(`building native/foleyard-discover (release, locked, buildId ${buildId})`);

try {
  execFileSync(
    cargo,
    [
      "build",
      "--release",
      "--locked",
      "--manifest-path",
      manifestPath,
    ],
    {
      cwd: root,
      stdio: "inherit",
      env: { ...process.env, FOLEYARD_BUILD_ID: buildId },
    },
  );
} catch {
  console.error(
    "[native-discover] cargo build failed; see the cargo output above. Set FOLEYARD_SKIP_NATIVE=1 to package the Node walker fallback only.",
  );
  process.exit(1);
}

if (!fs.existsSync(sourceExe)) {
  console.error(
    `[native-discover] cargo build succeeded but the expected binary is missing: ${sourceExe}`,
  );
  process.exit(1);
}

fs.mkdirSync(outputDir, { recursive: true });
fs.copyFileSync(sourceExe, stagedExe);
log(`staged ${path.relative(root, stagedExe)} (buildId ${buildId})`);
