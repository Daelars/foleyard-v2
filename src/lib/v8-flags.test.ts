import { afterEach, describe, expect, it } from "vitest";

import { V8_SIDEBAR_FLAG, isV8SidebarEnabled } from "./v8-flags";

// Area: V8 sidebar rollout (pieces 7 and 8). The flag is build-time and off
// unless a build opts in, so the shipped app keeps the icon rail.

describe("V8 sidebar flag", () => {
  afterEach(() => {
    delete process.env[V8_SIDEBAR_FLAG];
  });

  it("is off unless the build opts in", () => {
    expect(isV8SidebarEnabled()).toBe(false);

    process.env[V8_SIDEBAR_FLAG] = "1";
    expect(isV8SidebarEnabled()).toBe(true);
  });

  it("treats any other value as off", () => {
    process.env[V8_SIDEBAR_FLAG] = "true";
    expect(isV8SidebarEnabled()).toBe(false);
  });
});
