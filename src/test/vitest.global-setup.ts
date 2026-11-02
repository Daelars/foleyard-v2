import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Tests must never touch the checkout's `foleyard.sqlite`. Before this run
// directory existed, a suite that imported the real v2 host persisted rows
// like `v2:enablement:discovery-probe` into the database the developer's app
// also opens. Each test file gets its own database inside this directory
// (`vitest.setup.ts` names the file); the directory is removed after the
// workers exit, when their SQLite handles are gone.
const RUN_DIR_ENV_KEY = "FOLEYARD_TEST_RUN_DIR";

export default function createTestRunDirectory() {
  const runDirectory = mkdtempSync(join(tmpdir(), "foleyard-vitest-"));
  process.env[RUN_DIR_ENV_KEY] = runDirectory;

  return () => {
    delete process.env[RUN_DIR_ENV_KEY];
    rmSync(runDirectory, { recursive: true, force: true });
  };
}
