import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Point `getDatabasePath()` at a throwaway file before any test imports the
// lazy `db`/`sqlite` proxies. One file per test file keeps persisted v2 rows
// (`v2:enablement:*`, `v2:approvals`) from leaking between test files; the
// run directory comes from `vitest.global-setup.ts`, which also removes it.
const runDirectory =
  process.env.FOLEYARD_TEST_RUN_DIR ?? mkdtempSync(join(tmpdir(), "foleyard-vitest-"));

const databaseDirectory = join(runDirectory, `db-${process.pid}-${randomUUID().slice(0, 8)}`);
mkdirSync(databaseDirectory, { recursive: true });

process.env.FOLEYARD_DATABASE_PATH = join(databaseDirectory, "foleyard.sqlite");
