/// <reference lib="webworker" />

import type {
  SearchResultItem,
  SearchScope,
  TaskSearchAsset,
  WorkerErrorResponse,
  WorkerRequest,
  WorkerResponse,
  WorkerSearchRequest,
} from "../lib/catalog";
import {
  CatalogSearchEngine,
  type SearchAsset,
} from "../lib/search-engine";
import {
  recoverWithFallback,
  resultsForSearchRequest,
  SearchRequestGate,
} from "../lib/search-worker-core";
import { TaskSearchEngine } from "../lib/task-search";

const worker = self as DedicatedWorkerGlobalScope;
let coreEngine: CatalogSearchEngine | null = null;
let extendedEngine: CatalogSearchEngine | null = null;
let extendedEnginePromise: Promise<CatalogSearchEngine> | null = null;
let taskEngine: TaskSearchEngine | null = null;
let extendedSearchUrl = "";
let lastResults: SearchResultItem[] = [];
const requestGate = new SearchRequestGate();

function post(message: WorkerResponse) {
  worker.postMessage(message);
}

function postError(
  requestId: number,
  operation: WorkerErrorResponse["operation"],
  source: WorkerErrorResponse["source"],
  recoverable: boolean,
  error: unknown,
) {
  post({
    type: "error",
    requestId,
    operation,
    source,
    recoverable,
    message: error instanceof Error ? error.message : "Search worker failed.",
  });
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { cache: "force-cache" });
  if (!response.ok) {
    throw new Error(`Search asset request failed with ${response.status}`);
  }
  return response.json() as Promise<T>;
}

async function loadEngine(searchUrl: string): Promise<CatalogSearchEngine> {
  return new CatalogSearchEngine(await fetchJson<SearchAsset>(searchUrl));
}

async function engineForScope(scope: SearchScope): Promise<CatalogSearchEngine> {
  if (!coreEngine) throw new Error("The search index is not ready yet.");
  if (scope === "core") return coreEngine;
  if (extendedEngine) return extendedEngine;
  if (!extendedEnginePromise) {
    extendedEnginePromise = loadEngine(extendedSearchUrl).catch((error) => {
      extendedEnginePromise = null;
      throw error;
    });
  }
  extendedEngine = await extendedEnginePromise;
  return extendedEngine;
}

function searchResultsFor(
  engine: CatalogSearchEngine,
  message: WorkerSearchRequest,
): SearchResultItem[] {
  const currentTaskEngine = taskEngine;
  return resultsForSearchRequest(message, {
    searchApis: (query, libraries, kinds) =>
      engine
        .search(query, libraries, kinds)
        .map((record) => ({ ...record, resultType: "api" as const })),
    searchTasks: currentTaskEngine
      ? (query, libraries, filters) =>
          currentTaskEngine
            .search(query, libraries, filters)
            .map(({ record }) => record)
      : undefined,
    reportTaskError: (error) =>
      postError(message.requestId, "search", "tasks", true, error),
  });
}

worker.addEventListener("message", async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  const started = performance.now();

  if (message.type === "initialize") {
    try {
      extendedSearchUrl = message.extendedSearchUrl;
      extendedEngine = null;
      extendedEnginePromise = null;
      taskEngine = null;
      lastResults = [];
      requestGate.reset();
      coreEngine = await loadEngine(message.searchUrl);
    } catch (error) {
      postError(message.requestId, "initialize", "core", false, error);
      return;
    }

    taskEngine = await recoverWithFallback(
      async () => new TaskSearchEngine(
        await fetchJson<TaskSearchAsset>(message.taskUrl),
      ),
      null,
      (error) => postError(message.requestId, "initialize", "tasks", true, error),
    );

    post({
      type: "ready",
      requestId: message.requestId,
      symbolCount: coreEngine.symbolCount,
      taskCount: taskEngine?.taskCount ?? 0,
      elapsedMs: performance.now() - started,
    });
    return;
  }

  if (message.type === "status") {
    post({
      type: "status",
      requestId: message.requestId,
      ready: coreEngine !== null,
      symbolCount: coreEngine?.symbolCount ?? 0,
      taskCount: taskEngine?.taskCount ?? 0,
    });
    return;
  }

  if (message.type === "search") {
    requestGate.receive(message.requestId);
    const fallbackEngine = coreEngine;
    if (!fallbackEngine) {
      postError(
        message.requestId,
        "search",
        "core",
        true,
        new Error("The search index is not ready yet."),
      );
      return;
    }
    const engine = await recoverWithFallback(
      () => engineForScope(message.scope),
      fallbackEngine,
      (error) => postError(message.requestId, "search", "extended", true, error),
    );

    if (!requestGate.isCurrent(message.requestId)) return;
    try {
      const nextResults = searchResultsFor(engine, message);
      if (!requestGate.commit(message.requestId)) return;
      lastResults = nextResults;
      post({
        type: "results",
        requestId: message.requestId,
        searchId: message.requestId,
        query: message.query,
        total: lastResults.length,
        items: lastResults.slice(0, message.limit),
        elapsedMs: performance.now() - started,
      });
    } catch (error) {
      postError(message.requestId, "search", "worker", true, error);
    }
    return;
  }

  if (message.type === "loadMore") {
    if (!requestGate.canLoadMore(message.searchId)) return;
    try {
      post({
        type: "more",
        requestId: message.requestId,
        searchId: message.searchId,
        total: lastResults.length,
        items: lastResults.slice(message.offset, message.offset + message.limit),
        elapsedMs: performance.now() - started,
      });
    } catch (error) {
      postError(message.requestId, "loadMore", "worker", true, error);
    }
  }
});

export {};
