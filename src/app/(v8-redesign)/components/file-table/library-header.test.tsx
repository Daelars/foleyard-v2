// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { V3LibraryHeader } from "./library-header";

// Area: V8 library column. The prototype's single header bar replaces the
// old page header: scope title and real count, the scoped search, the folder
// toggle and the 44/60 density switch.

function renderHeader(
  overrides: Partial<React.ComponentProps<typeof V3LibraryHeader>> = {},
) {
  const onQuery = vi.fn();
  return {
    onQuery,
    ...render(
      <V3LibraryHeader
        title="All files"
        count={3}
        query=""
        onSearchCommit={onQuery}
        density="comfortable"
        onDensity={() => {}}
        {...overrides}
      />,
    ),
  };
}

describe("V3LibraryHeader", () => {
  it("shows the scope title and the real file count", () => {
    renderHeader();
    expect(screen.getByRole("heading", { name: "All files" })).toBeTruthy();
    expect(screen.getByText("3")).toBeTruthy();
  });

  it("agrees with a single file", () => {
    renderHeader({ count: 1 });
    expect(screen.getByText("1")).toBeTruthy();
  });

  it("omits the count when the population is unknown", () => {
    const { container } = renderHeader({ count: null });
    expect(container.querySelector(".v8lh-count")).toBeNull();
    expect(screen.getByRole("heading", { name: "All files" })).toBeTruthy();
  });

  it("scopes the search field", () => {
    renderHeader();
    const input = screen.getByLabelText("Search sounds");
    expect((input as HTMLInputElement).placeholder).toBe("Search this scope");
  });

  it("toggles folder browsing from the header", () => {
    const onToggle = vi.fn();
    const { rerender } = renderHeader({ browse: { on: false, onToggle } });
    const toggle = screen.getByRole("button", { name: "Browse folders" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <V3LibraryHeader
        title="All files"
        count={3}
        query=""
        onSearchCommit={() => {}}
        density="comfortable"
        onDensity={() => {}}
        browse={{ on: true, onToggle }}
      />,
    );
    expect(
      screen.getByRole("button", { name: "Show all files" }).getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
  });

  it("hides the folder toggle outside the All files view", () => {
    renderHeader();
    expect(screen.queryByRole("button", { name: "Browse folders" })).toBeNull();
  });

  it("switches row density", () => {
    const onDensity = vi.fn();
    renderHeader({ density: "comfortable", onDensity });
    const compact = screen.getByRole("radio", { name: "Compact" });
    const comfortable = screen.getByRole("radio", { name: "Comfortable" });
    expect(compact.getAttribute("aria-checked")).toBe("false");
    expect(comfortable.getAttribute("aria-checked")).toBe("true");

    fireEvent.click(compact);
    expect(onDensity).toHaveBeenCalledWith("dense");
    fireEvent.click(comfortable);
    expect(onDensity).toHaveBeenCalledWith("comfortable");
  });

  it("labels the density segments for screen readers, not by their height", () => {
    renderHeader();
    expect(screen.queryByRole("button", { name: "44" })).toBeNull();
    expect(screen.queryByRole("button", { name: "60" })).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Row density" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Compact" }).textContent).toBe(
      "Compact",
    );
    expect(
      screen.getByRole("radio", { name: "Comfortable" }).textContent,
    ).toBe("Comfortable");
  });
});
