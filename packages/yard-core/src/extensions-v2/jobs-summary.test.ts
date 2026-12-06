import { describe, expect, it } from "vitest";

import {
  handleV2HttpJobSummary,
  isV2ExtensionJobRunning,
  V2JobManager,
} from "./index";

// Area: shelf badge source. Jobs-by-extension rolls the bounded job
// history up per extension so a shelf can show a running pip and count
// without listing every record.

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

const tick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function submit(manager: V2JobManager, extensionId: string, commandId: string, run: () => Promise<void>) {
  return manager.submit({
    extensionId,
    commandId,
    invocationId: `${extensionId}:${commandId}`,
    run: async () => {
      await run();
      return {};
    },
  }).record;
}

describe("jobs by extension", () => {
  it("counts live work and reports the newest record per extension", async () => {
    const manager = new V2JobManager({ maxConcurrent: 1 });
    const first = deferred();
    const second = deferred();

    submit(manager, "alpha-v2", "alpha-v2.run", () => first.promise);
    submit(manager, "alpha-v2", "alpha-v2.other", () => second.promise);
    await tick();

    let summaries = manager.listJobsByExtension();
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      extensionId: "alpha-v2",
      running: 1,
      queued: 1,
      latestState: "queued",
    });
    expect(isV2ExtensionJobRunning(summaries[0])).toBe(true);

    first.resolve();
    await tick();
    await tick();

    summaries = manager.listJobsByExtension();
    expect(summaries[0]).toMatchObject({
      extensionId: "alpha-v2",
      running: 1,
      queued: 0,
      latestState: "running",
    });

    second.resolve();
    await tick();
    await tick();

    summaries = manager.listJobsByExtension();
    expect(summaries[0]).toMatchObject({
      extensionId: "alpha-v2",
      running: 0,
      queued: 0,
      latestState: "succeeded",
    });
    expect(isV2ExtensionJobRunning(summaries[0])).toBe(false);
    expect(summaries[0]!.latestJobId).toBeTruthy();
  });

  it("separates extensions and sorts deterministically", async () => {
    const manager = new V2JobManager({ maxConcurrent: 2 });
    const pending = deferred();
    submit(manager, "zeta-v2", "zeta-v2.run", () => pending.promise);
    submit(manager, "alpha-v2", "alpha-v2.run", () => pending.promise);
    await tick();

    const summaries = manager.listJobsByExtension();
    expect(summaries.map((summary) => summary.extensionId)).toEqual([
      "alpha-v2",
      "zeta-v2",
    ]);
    expect(summaries.every((summary) => summary.running === 1)).toBe(true);

    pending.resolve();
    await tick();
    await tick();
  });

  it("serializes through the HTTP summary envelope", () => {
    const manager = new V2JobManager();
    const response = handleV2HttpJobSummary(manager);
    expect(response.status).toBe(200);
    expect(response.body).toEqual({ ok: true, extensions: [] });

    const withoutRollup = {
      getJob: () => null,
      listJobs: () => ({ jobs: [], nextCursor: null }),
      requestCancel: () => null,
    };
    expect(handleV2HttpJobSummary(withoutRollup).body).toEqual({
      ok: true,
      extensions: [],
    });
  });
});
