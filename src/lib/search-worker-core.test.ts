import { describe, expect, it, vi } from "vitest";
import type {
  ApiKind,
  ApiSearchResult,
  TaskContextFilters,
  TaskSearchResult,
  WorkerSearchRequest,
} from "./catalog";
import {
  mergeSearchResults,
  recoverWithFallback,
  resultsForSearchRequest,
  SearchRequestGate,
} from "./search-worker-core";

const emptyTaskFilters: TaskContextFilters = {
  inputs: [],
  outputs: [],
  devices: [],
};

function apiResult(name: string): ApiSearchResult {
  return {
    resultType: "api",
    id: `api:${name}`,
    name,
    qualifiedName: `package.${name}`,
    library: "package",
    kind: "function",
    summary: `${name} API`,
    deprecated: false,
    matchReason: "exact-name",
  };
}

function taskResult(name: string): TaskSearchResult {
  return {
    resultType: "task",
    id: `task:${name}`,
    name,
    qualifiedName: `task:${name}`,
    summary: `${name} task`,
    kind: "task",
    libraries: ["package"],
    inputTypes: ["table"],
    outputTypes: ["table"],
    devices: ["cpu"],
    matchReason: "task-title",
  };
}

function searchRequest(
  overrides: Partial<WorkerSearchRequest> = {},
): WorkerSearchRequest {
  return {
    type: "search",
    requestId: 1,
    query: "head",
    libraries: [],
    kinds: [],
    scope: "core",
    resultType: "all",
    taskFilters: emptyTaskFilters,
    limit: 100,
    ...overrides,
  };
}

describe("hybrid worker result assembly", () => {
  it("puts tasks first for action queries and APIs first for name lookups", () => {
    const api = apiResult("DataFrame");
    const task = taskResult("Create a dataframe");

    expect(
      mergeSearchResults("create a dataframe", "all", [api], [task]),
    ).toEqual([task, api]);
    expect(mergeSearchResults("DataFrame", "all", [api], [task])).toEqual([
      api,
      task,
    ]);
  });

  it("honors explicit API-only and task-only result filters", () => {
    const api = apiResult("head");
    const task = taskResult("Inspect first rows");

    expect(mergeSearchResults("head", "api", [api], [task])).toEqual([api]);
    expect(mergeSearchResults("head", "task", [api], [task])).toEqual([
      task,
    ]);
  });

  it("passes library and kind filters only to APIs and context filters to tasks", () => {
    const kinds: ApiKind[] = ["method"];
    const taskFilters: TaskContextFilters = {
      inputs: ["audio"],
      outputs: ["embedding"],
      devices: ["cpu"],
    };
    const searchApis = vi.fn(() => [apiResult("load")]);
    const searchTasks = vi.fn(() => [taskResult("Load audio")]);
    const message = searchRequest({
      query: "load audio",
      libraries: ["librosa"],
      kinds,
      taskFilters,
    });

    resultsForSearchRequest(message, { searchApis, searchTasks });

    expect(searchApis).toHaveBeenCalledWith("load audio", ["librosa"], kinds);
    expect(searchTasks).toHaveBeenCalledWith(
      "load audio",
      ["librosa"],
      taskFilters,
    );
  });

  it("does not invoke a filtered-out search provider", () => {
    const searchApis = vi.fn(() => [apiResult("head")]);
    const searchTasks = vi.fn(() => [taskResult("Inspect first rows")]);

    resultsForSearchRequest(searchRequest({ resultType: "api" }), {
      searchApis,
      searchTasks,
    });
    expect(searchApis).toHaveBeenCalledOnce();
    expect(searchTasks).not.toHaveBeenCalled();

    searchApis.mockClear();
    resultsForSearchRequest(searchRequest({ resultType: "task" }), {
      searchApis,
      searchTasks,
    });
    expect(searchApis).not.toHaveBeenCalled();
    expect(searchTasks).toHaveBeenCalledOnce();
  });

  it("keeps API results when task search fails recoverably", () => {
    const error = new Error("task index query failed");
    const reportTaskError = vi.fn();
    const api = apiResult("load");

    const results = resultsForSearchRequest(
      searchRequest({ query: "load audio" }),
      {
        searchApis: () => [api],
        searchTasks: () => {
          throw error;
        },
        reportTaskError,
      },
    );

    expect(results).toEqual([api]);
    expect(reportTaskError).toHaveBeenCalledWith(error);
  });
});

describe("search request cancellation gate", () => {
  it("rejects a stale async result after a newer search arrives", () => {
    const gate = new SearchRequestGate();
    gate.receive(10);
    gate.receive(11);

    expect(gate.isCurrent(10)).toBe(false);
    expect(gate.commit(10)).toBe(false);
    expect(gate.commit(11)).toBe(true);
    expect(gate.canLoadMore(10)).toBe(false);
    expect(gate.canLoadMore(11)).toBe(true);
  });

  it("keeps request IDs monotonic and clears committed state on reset", () => {
    const gate = new SearchRequestGate();
    gate.receive(8);
    gate.receive(7);
    expect(gate.isCurrent(7)).toBe(false);
    expect(gate.commit(8)).toBe(true);

    gate.reset();
    expect(gate.canLoadMore(8)).toBe(false);
    gate.receive(1);
    expect(gate.isCurrent(1)).toBe(true);
  });
});

describe("recoverable worker dependencies", () => {
  it("uses the core engine fallback and reports an extended-index failure", async () => {
    const error = new Error("extended index unavailable");
    const report = vi.fn();

    const result = await recoverWithFallback(
      async () => Promise.reject(error),
      "core-engine",
      report,
    );

    expect(result).toBe("core-engine");
    expect(report).toHaveBeenCalledWith(error);
  });

  it("continues without tasks after a recoverable task-asset failure", async () => {
    const error = new Error("task asset unavailable");
    const report = vi.fn();

    const result = await recoverWithFallback<object | null>(
      async () => Promise.reject(error),
      null,
      report,
    );

    expect(result).toBeNull();
    expect(report).toHaveBeenCalledWith(error);
  });

  it("does not report a successful dependency load", async () => {
    const report = vi.fn();
    const result = await recoverWithFallback(
      async () => "extended-engine",
      "core-engine",
      report,
    );

    expect(result).toBe("extended-engine");
    expect(report).not.toHaveBeenCalled();
  });
});
