import { afterEach, describe, expect, it, vi } from "vitest";

import { buildEffectiveV2Catalog, ExtensionV2Registry, type ExtensionV2Definition } from "@yard-core";

import { fetchV2ShelfPage, invokeV2ShelfVerb, resolveV2ShelvesForUi } from "./shelves";

// Area: shelf client contract. The renderer reads a page through the
// execute route, validates it against the declared verbs, and sends row
// verb input as the command input — never as a parallel action channel.

const LIST = "client-ext.list";
const ACCEPT = "client-ext.accept";

const definition: ExtensionV2Definition = {
  id: "client-ext",
  name: "Client Ext",
  version: "1.0.0",
  apiVersion: 2,
  description: "Shelf client fixture.",
  permissions: ["library:read"],
  commands: [
    { id: LIST, title: "List", description: "List rows.", scope: "global" },
    {
      id: ACCEPT,
      title: "Accept",
      description: "Accept a row.",
      scope: "global",
      input: {
        kind: "object",
        properties: { word: { kind: "string", minLength: 1 } },
        required: ["word"],
      },
    },
  ],
  contributions: [
    {
      id: "client-ext.shelf",
      type: "shelf",
      commandId: LIST,
      title: "Queue",
      shelf: { verbs: [{ commandId: ACCEPT, label: "Accept", icon: "check" }] },
    },
  ],
};

function shelf() {
  const registry = new ExtensionV2Registry();
  registry.register(definition);
  const catalog = buildEffectiveV2Catalog(registry, () => ["library:read"]);
  const shelves = resolveV2ShelvesForUi(catalog, {
    enabled: new Set([definition.id]),
    capabilities: {},
  });
  expect(shelves).toHaveLength(1);
  return shelves[0]!;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("shelf client", () => {
  it("reads and validates a page through the execute route", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        ok: true,
        outcome: {
          kind: "immediate",
          value: { items: [{ id: "a", label: "alpha" }], total: 2 },
        },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await fetchV2ShelfPage(shelf());
    expect(result).toMatchObject({ ok: true, page: { total: 2 } });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/extensions-v2/execute");
    expect(JSON.parse(String(init.body))).toEqual({
      extensionId: "client-ext",
      commandId: LIST,
      selection: { fileIds: [] },
      input: {},
    });
  });

  it("rejects a page whose verb is not declared", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          ok: true,
          outcome: {
            kind: "immediate",
            value: {
              items: [
                { id: "a", label: "alpha", verbs: [{ commandId: "client-ext.other" }] },
              ],
            },
          },
        }),
      ),
    );
    const result = await fetchV2ShelfPage(shelf());
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toMatch(/does not declare/);
  });

  it("surfaces the host failure message", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          { ok: false, error: { code: "permission-denied", message: "grant it" } },
          403,
        ),
      ),
    );
    const result = await fetchV2ShelfPage(shelf());
    expect(result).toEqual({ ok: false, message: "grant it" });
  });

  it("sends the row input as the command input", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ ok: true, outcome: { kind: "immediate", value: { accepted: true } } }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await invokeV2ShelfVerb(shelf(), {
      commandId: ACCEPT,
      input: { word: "sunset" },
    });
    expect(result).toMatchObject({ ok: true });
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    );
    expect(body.commandId).toBe(ACCEPT);
    expect(body.input).toEqual({ word: "sunset" });
  });

  it("refuses a verb the shelf does not declare without calling fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const result = await invokeV2ShelfVerb(shelf(), { commandId: "client-ext.other" });
    expect(result.ok).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
