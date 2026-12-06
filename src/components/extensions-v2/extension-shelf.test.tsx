// @vitest-environment jsdom
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  buildEffectiveV2Catalog,
  ExtensionV2Registry,
  toCatalogEntry,
  type ExtensionV2Definition,
  type V2ShelfPage,
} from "@yard-core";

import type { V2ShelfController } from "@/lib/extensions-v2/shelves";
import { resolveV2ShelvesForUi } from "@/lib/extensions-v2/shelves";
import { ExtensionShelfView } from "./extension-shelf";

// Area: V8 shelf renderer harness. A fixture shelf exercises rows,
// status, detail expansion, the three-row cap, inline confirmation for
// destructive verbs, and the tail verb without any network.

const LIST = "shelf-demo.list";
const ACCEPT = "shelf-demo.accept";
const REMOVE = "shelf-demo.remove";
const CLEAR = "shelf-demo.clear";

const definition: ExtensionV2Definition = {
  id: "shelf-demo",
  name: "Shelf Demo",
  version: "1.0.0",
  apiVersion: 2,
  description: "Shelf renderer fixture.",
  permissions: ["library:read"],
  commands: [
    { id: LIST, title: "List", description: "List rows.", scope: "global" },
    { id: ACCEPT, title: "Accept", description: "Accept a row.", scope: "global" },
    {
      id: REMOVE,
      title: "Remove",
      description: "Remove a row.",
      scope: "global",
      destructive: true,
    },
    { id: CLEAR, title: "Clear", description: "Clear rows.", scope: "global" },
  ],
  contributions: [
    {
      id: "shelf-demo.shelf",
      type: "shelf",
      commandId: LIST,
      title: "Candidates",
      shelf: {
        visibleRows: 3,
        emptyText: "Nothing queued",
        verbs: [
          { commandId: ACCEPT, label: "Accept", icon: "check" },
          { commandId: REMOVE, label: "Remove", icon: "trash", destructive: true },
        ],
        tail: { commandId: CLEAR, label: "Clear shelf", destructive: true },
      },
    },
  ],
};

function catalog() {
  const registry = new ExtensionV2Registry();
  registry.register(definition);
  return buildEffectiveV2Catalog(registry, () => ["library:read"]);
}

function shelf() {
  const resolved = resolveV2ShelvesForUi(
    catalog(),
    { enabled: new Set([definition.id]), capabilities: {} },
  );
  expect(resolved).toHaveLength(1);
  return resolved[0]!;
}

function page(count = 5): V2ShelfPage {
  return {
    total: count,
    items: Array.from({ length: count }, (_, index) => ({
      id: `row-${index}`,
      label: `candidate ${index}`,
      status: { tone: index === 0 ? ("warn" as const) : ("muted" as const), label: `state ${index}` },
      lines: [
        { id: "from", label: "From", value: "filename token" },
        { id: "seen", label: "Seen", value: `${index + 1} times` },
      ],
      verbs: [
        { commandId: ACCEPT, input: { word: `candidate ${index}` } },
        { commandId: REMOVE, input: { word: `candidate ${index}` } },
      ],
    })),
  };
}

function controller(overrides?: Partial<V2ShelfController>): V2ShelfController {
  return {
    page: page(),
    count: 5,
    loading: false,
    error: null,
    jobs: { summary: null, running: false },
    refresh: vi.fn(async () => {}),
    invokeVerb: vi.fn(async () => ({ ok: true as const, value: null })),
    invokeTail: vi.fn(async () => ({ ok: true as const, value: null })),
    ...overrides,
  };
}

describe("ExtensionShelfView", () => {
  it("renders at most the declared rows, the badge count, and the catch-up control", () => {
    const view = controller();
    render(<ExtensionShelfView shelf={shelf()} controller={view} />);

    expect(screen.getByRole("region", { name: "Candidates shelf" })).toBeTruthy();
    expect(screen.getByText("Candidates")).toBeTruthy();
    expect(screen.getByText("5")).toBeTruthy();
    expect(screen.getAllByText(/^candidate \d$/)).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Show 2 more" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear shelf" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Show 2 more" }));
    expect(screen.getAllByText(/^candidate \d$/)).toHaveLength(5);
    expect(screen.getByRole("button", { name: "Clear shelf" })).toBeTruthy();
  });

  it("expands a row into its detail lines", () => {
    render(<ExtensionShelfView shelf={shelf()} controller={controller()} />);
    expect(screen.queryByText("filename token")).toBeNull();
    fireEvent.click(screen.getByText("candidate 0"));
    expect(screen.getByText("filename token")).toBeTruthy();
    expect(screen.getByText("1 times")).toBeTruthy();
  });

  it("runs a non-destructive verb immediately with the declared input", () => {
    const view = controller();
    render(<ExtensionShelfView shelf={shelf()} controller={view} />);
    fireEvent.click(screen.getByRole("button", { name: "Accept candidate 0" }));
    expect(view.invokeVerb).toHaveBeenCalledWith({
      commandId: ACCEPT,
      input: { word: "candidate 0" },
    });
  });

  it("asks inline before a destructive verb runs", () => {
    const view = controller();
    render(<ExtensionShelfView shelf={shelf()} controller={view} />);
    fireEvent.click(screen.getByRole("button", { name: "Remove candidate 0" }));
    expect(view.invokeVerb).not.toHaveBeenCalled();
    const group = screen.getByRole("group", { name: "Remove" });
    fireEvent.click(within(group).getByRole("button", { name: "Confirm remove" }));
    expect(view.invokeVerb).toHaveBeenCalledWith({
      commandId: REMOVE,
      input: { word: "candidate 0" },
    });
  });

  it("renders the V8 row grammar: an 18px glyph tile and a toned status word", () => {
    const { container } = render(
      <ExtensionShelfView shelf={shelf()} controller={controller()} />,
    );
    const rows = container.querySelectorAll(".v8sh-row");
    expect(rows).toHaveLength(3);
    expect(container.querySelectorAll(".v8sh-glyph")).toHaveLength(3);
    const status = container.querySelector(".v8sh-status");
    expect(status?.getAttribute("data-tone")).toBe("warn");
    expect(status?.textContent).toBe("state 0");
  });

  it("keeps a destructive tail off an empty shelf but renders the empty text", () => {
    const empty = controller({ page: { items: [], total: 0 }, count: 0 });
    render(<ExtensionShelfView shelf={shelf()} controller={empty} />);
    expect(screen.getByText("Nothing queued")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear shelf" })).toBeNull();
  });

  it("renders the running pip when the jobs rollup says work is live", () => {
    render(
      <ExtensionShelfView
        shelf={shelf()}
        controller={controller()}
        running
      />,
    );
    expect(screen.getByRole("img", { name: "Running" })).toBeTruthy();
  });

  it("shows the empty text and surfaces a read error", () => {
    const empty = controller({ page: { items: [], total: 0 }, count: 0 });
    const { rerender } = render(
      <ExtensionShelfView shelf={shelf()} controller={empty} />,
    );
    expect(screen.getByText("Nothing queued")).toBeTruthy();

    rerender(
      <ExtensionShelfView
        shelf={shelf()}
        controller={controller({ page: { items: [], total: 0 }, error: "permission denied" })}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("permission denied");
  });

  it("keeps the registered definition valid for catalog projection", () => {
    const entry = toCatalogEntry(definition);
    expect(entry.contributions[0]?.shelf?.verbs).toHaveLength(2);
  });
});
