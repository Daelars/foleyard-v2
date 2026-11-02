// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  LIBRARY_LOAD_ERROR,
  useLibraryFiles,
  type LibraryFilesInput,
} from "@/app/library/use-library-files";
import { deferred } from "@/test/fixtures";
import type { FileRecord } from "@/app/library/types";

// Area: the V8 library's load lifecycle. The route mounts before
// `/api/settings` supplies the roots, so the same flat query used to be
// fetched twice; a failed page used to read as an empty library and stacked a
// toast per attempt.

type JsonResponse = { ok: boolean; json: () => Promise<unknown> };
const okJson = (data: unknown): JsonResponse => ({
  ok: true,
  json: async () => data,
});
const errJson = (data: unknown): JsonResponse => ({
  ok: false,
  json: async () => data,
});

const toastError = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({
  toast: {
    error: toastError,
    dismiss: vi.fn(),
    success: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
  },
}));

function file(id: string): FileRecord {
  return {
    id,
    filename: `${id}.wav`,
    path: `/lib/${id}.wav`,
    directory: null,
    format: "wav",
    duration: null,
    fileSize: null,
    isFavorite: false,
    tags: [],
  };
}

function baseInput(overrides: Partial<LibraryFilesInput> = {}): LibraryFilesInput {
  return {
    libraryRoots: [],
    view: "all",
    search: "",
    collectionId: null,
    tagId: null,
    tagOrigin: null,
    directory: null,
    browseFolders: false,
    getTags: () => [],
    getSelectedFile: () => null,
    syncSelectedFile: () => {},
    onFilesRemoved: () => {},
    onShelfItemsLoaded: () => {},
    ...overrides,
  };
}

function stubFetch() {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const gets: Array<ReturnType<typeof deferred<JsonResponse>>> = [];
  const impl = (url: string, init?: RequestInit): Promise<JsonResponse> => {
    calls.push({ url, init });
    if (url.startsWith("/api/directories")) {
      return Promise.resolve(okJson({ directories: [] }));
    }
    const next = gets.shift();
    if (!next) {
      return Promise.resolve(okJson({ files: [], hasMore: false, favoritesTotal: 0 }));
    }
    return next.promise;
  };
  vi.stubGlobal("fetch", impl);
  return { calls, gets };
}

afterEach(() => {
  vi.unstubAllGlobals();
  toastError.mockClear();
});

describe("library files load", () => {
  it("loads the first page once when the roots arrive after mount", async () => {
    const fetch = stubFetch();
    const { result, rerender } = renderHook(
      ({ input }) => useLibraryFiles(input),
      { initialProps: { input: baseInput() } },
    );

    const page = deferred<JsonResponse>();
    fetch.gets.push(page);
    let loading: Promise<void> | undefined;
    act(() => {
      loading = result.current.loadFiles();
    });

    // `/api/settings` answers: the roots change, but flat All files does not
    // key on them, so the second ask is the same query.
    rerender({ input: baseInput({ libraryRoots: ["/lib"] }) });
    await act(async () => {
      await result.current.loadFiles();
    });

    expect(
      fetch.calls.filter((call) => call.url.startsWith("/api/files")),
      "one first page, not two",
    ).toHaveLength(1);

    page.resolve(
      okJson({ files: [file("a")], total: 15877, hasMore: false, favoritesTotal: 0 }),
    );
    await act(async () => {
      await loading;
    });
    expect(result.current.files.map((entry) => entry.id)).toEqual(["a"]);
    expect(result.current.totalFiles).toBe(15877);
    expect(result.current.filesError).toBeNull();
  });

  it("turns a failed first page into an error state and clears it on retry", async () => {
    const fetch = stubFetch();
    const { result } = renderHook(({ input }) => useLibraryFiles(input), {
      initialProps: { input: baseInput({ libraryRoots: ["/lib"] }) },
    });

    const failure = deferred<JsonResponse>();
    fetch.gets.push(failure);
    let loading: Promise<void> | undefined;
    act(() => {
      loading = result.current.loadFiles();
    });
    failure.resolve(errJson({ error: "library locked" }));
    await act(async () => {
      await loading;
    });

    expect(result.current.filesError).toBe(LIBRARY_LOAD_ERROR);
    expect(result.current.files).toEqual([]);
    expect(toastError).toHaveBeenCalledWith("Failed to load library", {
      id: "library-files-error",
    });

    const retry = deferred<JsonResponse>();
    fetch.gets.push(retry);
    let retrying: Promise<void> | undefined;
    act(() => {
      retrying = result.current.loadFiles(true);
    });
    retry.resolve(
      okJson({ files: [file("a")], total: 1, hasMore: false, favoritesTotal: 0 }),
    );
    await act(async () => {
      await retrying;
    });

    expect(result.current.filesError).toBeNull();
    expect(result.current.files.map((entry) => entry.id)).toEqual(["a"]);
    expect(
      fetch.calls.filter((call) => call.url.startsWith("/api/files")),
      "Retry reaches the server even though the query did not change",
    ).toHaveLength(2);
  });

  it("keeps one toast slot for repeated failures", async () => {
    const fetch = stubFetch();
    const { result } = renderHook(({ input }) => useLibraryFiles(input), {
      initialProps: { input: baseInput({ libraryRoots: ["/lib"] }) },
    });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      const failure = deferred<JsonResponse>();
      fetch.gets.push(failure);
      let loading: Promise<void> | undefined;
      act(() => {
        loading = result.current.loadFiles(true);
      });
      failure.resolve(errJson({ error: "library locked" }));
      await act(async () => {
        await loading;
      });
    }

    expect(toastError).toHaveBeenCalledTimes(2);
    const ids = toastError.mock.calls.map(([, options]) => options?.id);
    expect(new Set(ids).size, "the same slot replaces, never stacks").toBe(1);
  });
});
