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

// jsdom has no layout observers. The dotlight kit measures its canvases with
// ResizeObserver/IntersectionObserver, so a component test that mounts a kit
// control would otherwise fail before the experiment starts. The stubs do
// nothing, which is exactly what an unlaid-out jsdom document can support.
if (typeof globalThis.window !== "undefined") {
  class ObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return [];
    }
  }

  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver =
      ObserverStub as unknown as typeof ResizeObserver;
  }
  if (typeof globalThis.IntersectionObserver === "undefined") {
    globalThis.IntersectionObserver =
      ObserverStub as unknown as typeof IntersectionObserver;
  }

  if (typeof globalThis.window.matchMedia !== "function") {
    globalThis.window.matchMedia = (query: string) =>
      ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }) as MediaQueryList;
  }
}
