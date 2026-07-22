"use client";

import {
  Fragment,
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import type {
  ApiKind,
  ApiObject,
  CatalogManifest,
  MatchReason,
  ResultTypeFilter,
  SearchResultItem,
  SearchScope,
  TaskContextFilters,
  TaskDevice,
  TaskRecord,
  TaskSearchAsset,
  WorkerRequest,
  WorkerResponse,
} from "@/lib/catalog";
import { buildFeedbackUrl, feedbackDraft, type SearchFeedback } from "@/lib/feedback";
import {
  containsReference,
  readStoredReferences,
  RECENT_REFERENCES_KEY,
  SAVED_REFERENCES_KEY,
  toggleSavedReference,
  upsertRecentReference,
  writeStoredReferences,
  type StoredReference,
} from "@/lib/local-reference-store";
import { ApiDetailPanel } from "./api-detail-panel";
import { TaskDetailPanel } from "./task-detail-panel";

const RESULT_BATCH_SIZE = 100;
const EXAMPLE_QUERIES = ["head", "load audio", "tokenize text", "DataLoader"];
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
const SOURCE_URL = process.env.NEXT_PUBLIC_SOURCE_URL ?? "";
const SEARCH_ROOT = `${BASE_PATH}/`;
const CORE_KINDS = new Set<ApiKind>(["function", "class", "method", "property"]);
const TASK_DEVICES: TaskDevice[] = ["cpu", "cuda", "mps"];
const EMPTY_TASK_FILTERS: TaskContextFilters = { inputs: [], outputs: [], devices: [] };
const KIND_ORDER: ApiKind[] = [
  "function",
  "class",
  "method",
  "property",
  "module",
  "constant",
  "attribute",
  "enum-member",
];

const KIND_LABELS: Record<ApiKind, string> = {
  function: "Functions",
  class: "Classes",
  method: "Methods",
  property: "Properties",
  module: "Modules",
  constant: "Constants",
  attribute: "Attributes",
  "enum-member": "Enum members",
};

const MATCH_LABELS: Partial<Record<MatchReason, string>> = {
  alias: "Matched alias",
  parameter: "Matched parameter",
  summary: "Matched description",
  "intent-alias": "Matched task term",
  "fuzzy-name": "Fuzzy name match",
  "qualified-name": "Matched full path",
};

type CatalogStatus = "loading" | "indexing" | "ready" | "error";

type UrlState = {
  query: string;
  libraries: string[];
  kinds: ApiKind[];
  scope: SearchScope;
  resultType: ResultTypeFilter;
  taskFilters: TaskContextFilters;
  symbol: string | null;
  task: string | null;
};

function assetPath(path: string): string {
  return `${BASE_PATH}${path}`;
}

function commaList(parameters: URLSearchParams, key: string): string[] {
  return (parameters.get(key) ?? "").split(",").filter(Boolean);
}

function readUrlState(): UrlState {
  const parameters = new URLSearchParams(window.location.search);
  const kinds = commaList(parameters, "kinds")
    .filter((value): value is ApiKind => KIND_ORDER.includes(value as ApiKind));
  const devices = commaList(parameters, "devices")
    .filter((value): value is TaskDevice => TASK_DEVICES.includes(value as TaskDevice));
  const taskFilters = {
    inputs: commaList(parameters, "inputs"),
    outputs: commaList(parameters, "outputs"),
    devices,
  };
  const explicitType = parameters.get("type");
  const resultType: ResultTypeFilter =
    explicitType === "api" || explicitType === "task"
      ? explicitType
      : kinds.length
        ? "api"
        : taskFilters.inputs.length || taskFilters.outputs.length || devices.length
          ? "task"
          : "all";
  const task = parameters.get("task");
  return {
    query: parameters.get("q") ?? "",
    libraries: commaList(parameters, "libraries"),
    kinds,
    scope:
      parameters.get("scope") === "all" || kinds.some((kind) => !CORE_KINDS.has(kind))
        ? "all"
        : "core",
    resultType,
    taskFilters,
    symbol: task ? null : parameters.get("symbol"),
    task,
  };
}

function writeUrlState(state: UrlState, mode: "push" | "replace") {
  const parameters = new URLSearchParams();
  if (state.query.trim()) parameters.set("q", state.query);
  if (state.libraries.length) parameters.set("libraries", [...state.libraries].sort().join(","));
  if (state.resultType !== "all") parameters.set("type", state.resultType);
  if (state.resultType === "api") {
    if (state.kinds.length) parameters.set("kinds", [...state.kinds].sort().join(","));
    if (state.scope === "all") parameters.set("scope", "all");
  }
  if (state.resultType === "task") {
    if (state.taskFilters.inputs.length) {
      parameters.set("inputs", [...state.taskFilters.inputs].sort().join(","));
    }
    if (state.taskFilters.outputs.length) {
      parameters.set("outputs", [...state.taskFilters.outputs].sort().join(","));
    }
    if (state.taskFilters.devices.length) {
      parameters.set("devices", [...state.taskFilters.devices].sort().join(","));
    }
  }
  if (state.task) parameters.set("task", state.task);
  else if (state.symbol) parameters.set("symbol", state.symbol);
  const query = parameters.toString();
  const url = query ? `${SEARCH_ROOT}?${query}` : SEARCH_ROOT;
  const historyState = state.symbol || state.task ? { usageSelection: true } : {};
  window.history[mode === "push" ? "pushState" : "replaceState"](historyState, "", url);
}

function subscribeToConnectivity(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

function readConnectivity() {
  return window.navigator.onLine;
}

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

function plainSummary(value: string): string {
  return value
    .replace(/``([^`\n]+)``/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/:[a-zA-Z_][\w-]*:`~?([^`]+)`/g, "$1");
}

async function writeClipboard(value: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
    return;
  } catch {
    const previousFocus = document.activeElement;
    const textarea = document.createElement("textarea");
    textarea.value = value;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.inset = "-9999px auto auto -9999px";
    document.body.append(textarea);
    textarea.select();
    const copied = document.execCommand("copy");
    textarea.remove();
    if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    if (!copied) throw new Error("Clipboard access was denied.");
  }
}

function Highlight({ text, query }: { text: string; query: string }) {
  const needle = query.trim().toLocaleLowerCase("en");
  const haystack = text.toLocaleLowerCase("en");
  const index = needle ? haystack.indexOf(needle) : -1;
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + needle.length)}</mark>
      {text.slice(index + needle.length)}
    </>
  );
}

function ReferenceHistory({
  title,
  items,
  onOpen,
  onClear,
}: {
  title: string;
  items: StoredReference[];
  onOpen: (item: StoredReference) => void;
  onClear?: () => void;
}) {
  if (!items.length) return null;
  return (
    <section className="reference-history" aria-label={title}>
      <div className="reference-history-heading">
        <h3>{title}</h3>
        {onClear ? <button onClick={onClear} type="button">Clear</button> : null}
      </div>
      <ul>
        {items.slice(0, 6).map((item) => (
          <li key={`${item.resultType}:${item.id}`}>
            <button onClick={() => onOpen(item)} type="button">
              <span>{item.label}</span>
              <small>{item.resultType === "task" ? "Task" : item.context}</small>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function toggleValue<T extends string>(items: T[], value: T): T[] {
  return items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
}

export function SearchWorkspace() {
  const [manifest, setManifest] = useState<CatalogManifest | null>(null);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [catalogStatus, setCatalogStatus] = useState<CatalogStatus>("loading");
  const [catalogError, setCatalogError] = useState("");
  const [searchWarning, setSearchWarning] = useState("");
  const online = useSyncExternalStore(subscribeToConnectivity, readConnectivity, () => true);

  const [query, setQuery] = useState("");
  const [selectedLibraries, setSelectedLibraries] = useState<string[]>([]);
  const [selectedKinds, setSelectedKinds] = useState<ApiKind[]>([]);
  const [selectedScope, setSelectedScope] = useState<SearchScope>("core");
  const [selectedResultType, setSelectedResultType] = useState<ResultTypeFilter>("all");
  const [taskFilters, setTaskFilters] = useState<TaskContextFilters>(EMPTY_TASK_FILTERS);
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [selectedTask, setSelectedTask] = useState<string | null>(null);

  const [results, setResults] = useState<SearchResultItem[]>([]);
  const [totalResults, setTotalResults] = useState(0);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchTime, setSearchTime] = useState<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const [detail, setDetail] = useState<ApiObject | null>(null);
  const [detailStatus, setDetailStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [detailRetry, setDetailRetry] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState("");
  const [recent, setRecent] = useState<StoredReference[]>([]);
  const [saved, setSaved] = useState<StoredReference[]>([]);
  const [pageUrl, setPageUrl] = useState("");

  const workerRef = useRef<Worker | null>(null);
  const requestSequence = useRef(0);
  const activeSearchId = useRef(0);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const resultButtonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const resultsScrollRef = useRef<HTMLDivElement>(null);
  const savedScrollPosition = useRef(0);
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const shouldFocusDetail = useRef(false);
  const shouldRestoreResultFocus = useRef(false);
  const loadingMoreRef = useRef(false);
  const shardCache = useRef(new Map<number, Record<string, ApiObject>>());
  const copyTimer = useRef<number | null>(null);

  const libraryById = useMemo(
    () => new Map(manifest?.libraries.map((library) => [library.id, library]) ?? []),
    [manifest],
  );
  const taskById = useMemo(() => new Map(tasks.map((task) => [task.id, task])), [tasks]);
  const selectedTaskRecord = selectedTask ? taskById.get(selectedTask) ?? null : null;
  const relatedTask = useMemo(() => {
    if (!detail) return null;
    return tasks.find((task) =>
      task.apiNames.includes(detail.qualifiedName) ||
      detail.aliases.some((alias) => task.apiNames.includes(alias)),
    ) ?? null;
  }, [detail, tasks]);
  const taskFacetOptions = useMemo(() => ({
    inputs: [...new Set(tasks.flatMap((task) => task.inputTypes))].sort(),
    outputs: [...new Set(tasks.flatMap((task) => task.outputTypes))].sort(),
    devices: TASK_DEVICES.filter((device) => tasks.some((task) => task.devices.includes(device))),
  }), [tasks]);
  const selectedAny = Boolean(selectedSymbol || selectedTask);

  const currentUrlState: UrlState = {
    query,
    libraries: selectedLibraries,
    kinds: selectedKinds,
    scope: selectedScope,
    resultType: selectedResultType,
    taskFilters,
    symbol: selectedSymbol,
    task: selectedTask,
  };

  const applyUrlState = useCallback(() => {
    const state = readUrlState();
    setQuery(state.query);
    setSelectedLibraries(state.libraries);
    setSelectedKinds(state.kinds);
    setSelectedScope(state.scope);
    setSelectedResultType(state.resultType);
    setTaskFilters(state.taskFilters);
    setSelectedSymbol(state.symbol);
    setSelectedTask(state.task);
    if (!state.query.trim()) {
      setResults([]);
      setTotalResults(0);
      setSearchTime(null);
      setSearching(false);
    }
    if (!state.symbol) {
      setDetail(null);
      setDetailStatus("idle");
    }
  }, []);

  useEffect(() => {
    const frame = window.requestAnimationFrame(applyUrlState);
    const handlePopState = () => applyUrlState();
    window.addEventListener("popstate", handlePopState);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("popstate", handlePopState);
    };
  }, [applyUrlState]);

  useEffect(() => {
    const refresh = () => {
      setRecent(readStoredReferences(window.localStorage, RECENT_REFERENCES_KEY));
      setSaved(readStoredReferences(window.localStorage, SAVED_REFERENCES_KEY));
    };
    refresh();
    const handleStorage = (event: StorageEvent) => {
      if (event.key === RECENT_REFERENCES_KEY || event.key === SAVED_REFERENCES_KEY) refresh();
    };
    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const worker = new Worker(new URL("../workers/search.worker.ts", import.meta.url), {
      type: "module",
      name: "usage-yellowpage-search",
    });
    workerRef.current = worker;

    worker.addEventListener("message", (event: MessageEvent<WorkerResponse>) => {
      if (cancelled) return;
      const message = event.data;
      if (message.type === "ready") {
        setCatalogStatus("ready");
        return;
      }
      if (message.type === "results") {
        if (message.searchId !== activeSearchId.current) return;
        setResults(message.items);
        setTotalResults(message.total);
        setSearchTime(message.elapsedMs);
        setSearching(false);
        loadingMoreRef.current = false;
        setLoadingMore(false);
        setActiveIndex(0);
        return;
      }
      if (message.type === "more") {
        if (message.searchId !== activeSearchId.current) return;
        setResults((current) => [...current, ...message.items]);
        setSearchTime(message.elapsedMs);
        loadingMoreRef.current = false;
        setLoadingMore(false);
        return;
      }
      if (message.type === "error") {
        if (message.requestId < activeSearchId.current) return;
        setSearching(false);
        loadingMoreRef.current = false;
        setLoadingMore(false);
        if (message.recoverable) setSearchWarning(message.message);
        else {
          setCatalogStatus("error");
          setCatalogError(message.message);
        }
      }
    });

    async function initialize() {
      try {
        const response = await fetch(assetPath("/catalog/manifest.json"), { cache: "no-cache" });
        if (!response.ok) throw new Error(`Catalog manifest request failed with ${response.status}`);
        const nextManifest = (await response.json()) as CatalogManifest;
        if (cancelled) return;
        setManifest(nextManifest);
        setCatalogStatus("indexing");

        void fetch(assetPath(nextManifest.taskUrl), { cache: "force-cache" })
          .then((taskResponse) => {
            if (!taskResponse.ok) throw new Error(`Task catalog request failed with ${taskResponse.status}`);
            return taskResponse.json() as Promise<TaskSearchAsset>;
          })
          .then((asset) => { if (!cancelled) setTasks(asset.tasks); })
          .catch((error: unknown) => {
            if (!cancelled) setSearchWarning(error instanceof Error ? error.message : "Task catalog unavailable.");
          });

        const requestId = ++requestSequence.current;
        const message: WorkerRequest = {
          type: "initialize",
          requestId,
          searchUrl: assetPath(nextManifest.searchUrl),
          extendedSearchUrl: assetPath(nextManifest.extendedSearchUrl),
          taskUrl: assetPath(nextManifest.taskUrl),
        };
        worker.postMessage(message);
      } catch (error) {
        if (cancelled) return;
        setCatalogStatus("error");
        setCatalogError(error instanceof Error ? error.message : "Catalog initialization failed.");
      }
    }

    void initialize();
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      void navigator.serviceWorker.register(assetPath("/sw.js"), { scope: SEARCH_ROOT }).catch(() => {});
    }
    return () => {
      cancelled = true;
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (catalogStatus !== "ready" || !workerRef.current || !query.trim()) return;
    const timer = window.setTimeout(() => {
      setSearching(true);
      setSearchWarning("");
      const requestId = ++requestSequence.current;
      activeSearchId.current = requestId;
      const message: WorkerRequest = {
        type: "search",
        requestId,
        query,
        libraries: selectedLibraries,
        kinds: selectedResultType === "api" ? selectedKinds : [],
        scope: selectedResultType === "api" ? selectedScope : "core",
        resultType: selectedResultType,
        taskFilters: selectedResultType === "task" ? taskFilters : EMPTY_TASK_FILTERS,
        limit: RESULT_BATCH_SIZE,
      };
      workerRef.current?.postMessage(message);
    }, 30);
    return () => window.clearTimeout(timer);
  }, [catalogStatus, query, selectedKinds, selectedLibraries, selectedResultType, selectedScope, taskFilters]);

  useEffect(() => {
    if (!selectedSymbol || !manifest) return;
    const controller = new AbortController();
    const shardNumber = Number.parseInt(selectedSymbol.slice(0, 2), 16) % manifest.detailShards.length;
    const cachedShard = shardCache.current.get(shardNumber);
    if (cachedShard) {
      const cachedDetail = cachedShard[selectedSymbol];
      setDetail(cachedDetail ?? null);
      setDetailStatus(cachedDetail ? "ready" : "error");
      return () => controller.abort();
    }
    setDetailStatus("loading");
    setDetail(null);
    void fetch(assetPath(manifest.detailShards[shardNumber]), {
      cache: "force-cache",
      signal: controller.signal,
    })
      .then((response) => {
        if (!response.ok) throw new Error(`Detail request failed with ${response.status}`);
        return response.json() as Promise<Record<string, ApiObject>>;
      })
      .then((shard) => {
        shardCache.current.set(shardNumber, shard);
        const nextDetail = shard[selectedSymbol];
        setDetail(nextDetail ?? null);
        setDetailStatus(nextDetail ? "ready" : "error");
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setDetailStatus("error");
      });
    return () => controller.abort();
  }, [detailRetry, manifest, selectedSymbol]);

  useEffect(() => {
    if (!selectedAny || (selectedSymbol && !["ready", "error"].includes(detailStatus))) return;
    if (!shouldFocusDetail.current) return;
    detailHeadingRef.current?.focus({ preventScroll: true });
    shouldFocusDetail.current = false;
  }, [detailStatus, selectedAny, selectedSymbol, selectedTaskRecord]);

  useEffect(() => {
    if (selectedAny || !shouldRestoreResultFocus.current) return;
    shouldRestoreResultFocus.current = false;
    const frame = window.requestAnimationFrame(() => {
      if (resultsScrollRef.current) resultsScrollRef.current.scrollTop = savedScrollPosition.current;
      resultButtonRefs.current[activeIndex]?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeIndex, selectedAny]);

  const recordRecent = useCallback((item: StoredReference) => {
    setRecent((current) => {
      const next = upsertRecentReference(current, item);
      writeStoredReferences(window.localStorage, RECENT_REFERENCES_KEY, next);
      return next;
    });
  }, []);

  useEffect(() => {
    if (!manifest || detailStatus !== "ready" || !detail) return;
    const timer = window.setTimeout(() => {
      recordRecent({
        resultType: "api",
        id: detail.id,
        label: detail.name,
        context: detail.qualifiedName,
        catalogHash: manifest.contentHash,
        openedAt: new Date().toISOString(),
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [detail, detailStatus, manifest, recordRecent]);

  useEffect(() => {
    if (!manifest || !selectedTaskRecord) return;
    const timer = window.setTimeout(() => {
      recordRecent({
        resultType: "task",
        id: selectedTaskRecord.id,
        label: selectedTaskRecord.title,
        context: selectedTaskRecord.libraries.join(", "),
        catalogHash: manifest.contentHash,
        openedAt: new Date().toISOString(),
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [manifest, recordRecent, selectedTaskRecord]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => setPageUrl(window.location.href));
    return () => window.cancelAnimationFrame(frame);
  }, [query, selectedKinds, selectedLibraries, selectedResultType, selectedScope, selectedSymbol, selectedTask, taskFilters]);

  useEffect(() => () => {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
  }, []);

  const writeState = (overrides: Partial<UrlState>, mode: "push" | "replace") => {
    writeUrlState({ ...currentUrlState, ...overrides }, mode);
  };

  const clearSelection = () => {
    setSelectedSymbol(null);
    setSelectedTask(null);
    setDetail(null);
    setDetailStatus("idle");
  };

  const updateQuery = (value: string) => {
    loadingMoreRef.current = false;
    setLoadingMore(false);
    setQuery(value);
    clearSelection();
    if (!value.trim()) {
      setResults([]);
      setTotalResults(0);
      setSearchTime(null);
      setSearching(false);
    }
    writeState({ query: value, symbol: null, task: null }, "replace");
  };

  const updateResultType = (resultType: ResultTypeFilter) => {
    clearSelection();
    setSelectedResultType(resultType);
    const kinds = resultType === "api" ? selectedKinds : [];
    const nextTaskFilters = resultType === "task" ? taskFilters : EMPTY_TASK_FILTERS;
    setSelectedKinds(kinds);
    setTaskFilters(nextTaskFilters);
    writeState({ resultType, kinds, taskFilters: nextTaskFilters, symbol: null, task: null }, "replace");
  };

  const updateLibraries = (libraries: string[]) => {
    setSelectedLibraries(libraries);
    clearSelection();
    writeState({ libraries, symbol: null, task: null }, "replace");
  };

  const updateScope = (scope: SearchScope) => {
    const kinds = scope === "core" ? selectedKinds.filter((kind) => CORE_KINDS.has(kind)) : selectedKinds;
    setSelectedScope(scope);
    setSelectedKinds(kinds);
    clearSelection();
    writeState({ resultType: "api", scope, kinds, symbol: null, task: null }, "replace");
  };

  const toggleKind = (kind: ApiKind) => {
    const kinds = toggleValue(selectedKinds, kind);
    setSelectedKinds(kinds);
    setSelectedResultType("api");
    clearSelection();
    writeState({ resultType: "api", kinds, symbol: null, task: null }, "replace");
  };

  const updateTaskFacet = (facet: keyof TaskContextFilters, value: string) => {
    const next = {
      ...taskFilters,
      [facet]: toggleValue(taskFilters[facet] as string[], value),
    } as TaskContextFilters;
    setTaskFilters(next);
    setSelectedResultType("task");
    clearSelection();
    writeState({ resultType: "task", taskFilters: next, symbol: null, task: null }, "replace");
  };

  const clearFilters = () => {
    setSelectedLibraries([]);
    setSelectedKinds([]);
    setTaskFilters(EMPTY_TASK_FILTERS);
    setSelectedResultType("all");
    clearSelection();
    writeState({ resultType: "all", libraries: [], kinds: [], taskFilters: EMPTY_TASK_FILTERS, symbol: null, task: null }, "replace");
  };

  const selectResult = (record: SearchResultItem, focusDetail = false) => {
    savedScrollPosition.current = resultsScrollRef.current?.scrollTop ?? 0;
    shouldFocusDetail.current = focusDetail || window.matchMedia("(max-width: 799px)").matches;
    if (record.resultType === "api") {
      setSelectedTask(null);
      setSelectedSymbol(record.id);
      setDetail(null);
      setDetailStatus("loading");
      writeState({ symbol: record.id, task: null }, "push");
    } else {
      setSelectedSymbol(null);
      setSelectedTask(record.id);
      setDetail(null);
      setDetailStatus("idle");
      writeState({ symbol: null, task: record.id }, "push");
    }
  };

  const openTask = (id: string) => {
    shouldFocusDetail.current = true;
    setSelectedSymbol(null);
    setSelectedTask(id);
    setDetail(null);
    setDetailStatus("idle");
    writeState({ symbol: null, task: id }, "push");
  };

  const openApi = (name: string, id?: string) => {
    if (!id) {
      setSelectedResultType("api");
      setSelectedKinds([]);
      setQuery(name);
      clearSelection();
      writeState({ query: name, resultType: "api", kinds: [], symbol: null, task: null }, "push");
      return;
    }
    shouldFocusDetail.current = true;
    setSelectedTask(null);
    setSelectedSymbol(id);
    setDetail(null);
    setDetailStatus("loading");
    writeState({ symbol: id, task: null }, "push");
  };

  const openStored = (item: StoredReference) => {
    shouldFocusDetail.current = true;
    if (item.resultType === "api") {
      setSelectedTask(null);
      setSelectedSymbol(item.id);
      setDetail(null);
      setDetailStatus("loading");
      writeState({ symbol: item.id, task: null }, "push");
    } else {
      setSelectedSymbol(null);
      setSelectedTask(item.id);
      setDetail(null);
      setDetailStatus("idle");
      writeState({ symbol: null, task: item.id }, "push");
    }
  };

  const returnToResults = useCallback(() => {
    shouldRestoreResultFocus.current = true;
    if (window.history.state?.usageSelection) window.history.back();
    else {
      setSelectedSymbol(null);
      setSelectedTask(null);
      setDetail(null);
      setDetailStatus("idle");
      const state = readUrlState();
      writeUrlState({ ...state, symbol: null, task: null }, "replace");
    }
  }, []);

  useEffect(() => {
    const handleGlobalKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing = target?.tagName === "INPUT" || target?.tagName === "TEXTAREA" || target?.isContentEditable;
      if (event.key === "/" && !isEditing && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault();
        searchInputRef.current?.focus();
      }
      if (event.key === "Escape" && selectedAny && !isEditing) {
        event.preventDefault();
        returnToResults();
      }
    };
    window.addEventListener("keydown", handleGlobalKey, { capture: true });
    return () => window.removeEventListener("keydown", handleGlobalKey, { capture: true });
  }, [returnToResults, selectedAny]);

  const focusResult = (index: number) => {
    if (!results.length) return;
    const nextIndex = (index + results.length) % results.length;
    setActiveIndex(nextIndex);
    resultButtonRefs.current[nextIndex]?.focus();
  };

  const handleSearchKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" && results.length) {
      event.preventDefault();
      focusResult(0);
    } else if (event.key === "ArrowUp" && results.length) {
      event.preventDefault();
      focusResult(results.length - 1);
    } else if (event.key === "Enter" && results[activeIndex]) {
      event.preventDefault();
      selectResult(results[activeIndex], true);
    } else if (event.key === "Escape") {
      if (selectedAny) returnToResults();
      else if (query) updateQuery("");
    }
  };

  const handleResultKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusResult(index + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusResult(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      focusResult(0);
    } else if (event.key === "End") {
      event.preventDefault();
      focusResult(results.length - 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      searchInputRef.current?.focus();
    }
  };

  const loadMore = () => {
    if (!workerRef.current || loadingMoreRef.current || results.length >= totalResults) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const requestId = ++requestSequence.current;
    const message: WorkerRequest = {
      type: "loadMore",
      requestId,
      searchId: activeSearchId.current,
      offset: results.length,
      limit: RESULT_BATCH_SIZE,
    };
    workerRef.current.postMessage(message);
  };

  const copyValue = async (value: string, key: string) => {
    try {
      await writeClipboard(value);
      setCopiedKey(key);
      setCopyMessage("Copied to clipboard.");
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => {
        setCopiedKey(null);
        setCopyMessage("");
      }, 1400);
    } catch {
      setCopyMessage("Copy failed. Select the text and copy it manually.");
    }
  };

  const currentStoredReference = (): StoredReference | null => {
    if (!manifest) return null;
    if (detailStatus === "ready" && detail) {
      return {
        resultType: "api",
        id: detail.id,
        label: detail.name,
        context: detail.qualifiedName,
        catalogHash: manifest.contentHash,
        openedAt: new Date().toISOString(),
      };
    }
    if (selectedTaskRecord) {
      return {
        resultType: "task",
        id: selectedTaskRecord.id,
        label: selectedTaskRecord.title,
        context: selectedTaskRecord.libraries.join(", "),
        catalogHash: manifest.contentHash,
        openedAt: new Date().toISOString(),
      };
    }
    return null;
  };

  const toggleCurrentSaved = () => {
    const item = currentStoredReference();
    if (!item) return;
    setSaved((current) => {
      const next = toggleSavedReference(current, item);
      writeStoredReferences(window.localStorage, SAVED_REFERENCES_KEY, next);
      return next;
    });
  };

  const filterSummary = [
    selectedResultType !== "all" ? `type=${selectedResultType}` : "",
    selectedLibraries.length ? `libraries=${selectedLibraries.join(",")}` : "",
    selectedKinds.length ? `kinds=${selectedKinds.join(",")}` : "",
    taskFilters.inputs.length ? `inputs=${taskFilters.inputs.join(",")}` : "",
    taskFilters.outputs.length ? `outputs=${taskFilters.outputs.join(",")}` : "",
    taskFilters.devices.length ? `devices=${taskFilters.devices.join(",")}` : "",
  ].filter(Boolean).join("; ");

  const makeFeedback = (
    kind: SearchFeedback["kind"],
    selectedId?: string,
    selectedLabel?: string,
  ): SearchFeedback => ({
    kind,
    query,
    filters: filterSummary,
    selectedId,
    selectedLabel,
    catalogHash: manifest?.contentHash ?? "unavailable",
    pageUrl,
    topResults: results,
  });
  const missingFeedback = makeFeedback("missing");
  const apiFeedback = detail ? makeFeedback("result", detail.id, detail.qualifiedName) : null;
  const taskFeedback = selectedTaskRecord
    ? makeFeedback("result", selectedTaskRecord.id, selectedTaskRecord.title)
    : null;

  const activeFilterCount = selectedLibraries.length + selectedKinds.length +
    taskFilters.inputs.length + taskFilters.outputs.length + taskFilters.devices.length +
    (selectedResultType === "all" ? 0 : 1);
  const searchStatusText = !query.trim()
    ? "Type an API name or task."
    : searching
      ? "Searching…"
      : `${formatCount(totalResults)} ${totalResults === 1 ? "result" : "results"}${
          searchTime === null ? "" : ` in ${Math.max(1, Math.round(searchTime))} ms`
        }`;
  const statusLabel = !online
    ? "Offline cache"
    : catalogStatus === "ready"
      ? "Index ready"
      : catalogStatus === "indexing"
        ? "Preparing index"
        : catalogStatus === "error"
          ? "Index unavailable"
          : "Loading catalog";

  return (
    <div className="app-shell">
      <a className="skip-link" href="#search-input">Skip to search</a>
      <header className="app-header">
        <div className="product-identity">
          <Link href="/">
            <h1>AI Usage Yellowpage</h1>
            <p>Versioned Python APIs and executed usage recipes.</p>
          </Link>
        </div>
        <div className="header-actions">
          <nav aria-label="Product"><Link href="/about/">About</Link></nav>
          <div className="catalog-summary" aria-label="Catalog status">
            <span className="catalog-status">{statusLabel}</span>
            <span>{manifest ? formatCount(manifest.symbolCount) : "—"} APIs</span>
            {manifest?.taskCount ? <span>· {formatCount(manifest.taskCount)} tasks</span> : null}
          </div>
        </div>
      </header>

      <main className="app-main">
        <section className="search-region" aria-labelledby="search-label" role="search">
          <label className="search-label" id="search-label" htmlFor="search-input">
            Search Python APIs and tasks
          </label>
          <div className="search-control">
            <input
              aria-describedby="search-help search-visual-status"
              autoComplete="off"
              id="search-input"
              onChange={(event) => updateQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Try head, load audio, DataLoader…"
              ref={searchInputRef}
              spellCheck={false}
              type="search"
              value={query}
            />
            {query ? (
              <button
                aria-label="Clear search"
                className="search-clear"
                onClick={() => { updateQuery(""); searchInputRef.current?.focus(); }}
                type="button"
              >Clear</button>
            ) : <kbd aria-label="Keyboard shortcut: slash">/</kbd>}
          </div>
          <div className="search-support">
            <p id="search-help">Search API names and descriptions, or describe a task for copyable usage.</p>
            <p id="search-visual-status">{searchStatusText}</p>
          </div>
          <p className="sr-only" aria-live="polite" aria-atomic="true">{searchStatusText}</p>
        </section>

        {catalogStatus === "error" ? (
          <section className="catalog-error" role="alert">
            <div>
              <h2>Search index could not be loaded</h2>
              <p>{catalogError || "The catalog is unavailable."} The current URL is unchanged.</p>
            </div>
            <button className="secondary-button" onClick={() => window.location.reload()} type="button">Retry</button>
          </section>
        ) : null}
        {searchWarning && catalogStatus === "ready" ? (
          <p className="search-warning" role="status">Some catalog data could not be loaded. Available results still work.</p>
        ) : null}

        <div className="workspace" data-detail-open={selectedAny ? "true" : "false"}>
          <aside aria-describedby="result-navigation-help" aria-label="Search results" className="results-panel">
            <p className="sr-only" id="result-navigation-help">
              Use the Up and Down Arrow keys to move through results and Enter to open one.
            </p>
            <details className="filters">
              <summary>
                <span>Filters</span>
                <span className="filter-count">{activeFilterCount ? `${activeFilterCount} active` : "All results"}</span>
              </summary>
              <div className="filter-content">
                <fieldset className="scope-filter">
                  <legend>Result type</legend>
                  <div className="filter-options result-type-options">
                    {(["all", "api", "task"] as ResultTypeFilter[]).map((type) => (
                      <label key={type}>
                        <input
                          checked={selectedResultType === type}
                          name="result-type"
                          onChange={() => updateResultType(type)}
                          type="radio"
                        />
                        <span>{type === "all" ? "APIs and tasks" : type === "api" ? "APIs" : "Tasks"}</span>
                        <span>{type === "task" ? formatCount(manifest?.taskCount ?? 0) : ""}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                <fieldset>
                  <legend>Libraries</legend>
                  <div className="filter-options filter-options-libraries">
                    {manifest?.libraries.map((library) => (
                      <label key={library.id}>
                        <input
                          checked={selectedLibraries.includes(library.id)}
                          onChange={() => updateLibraries(toggleValue(selectedLibraries, library.id))}
                          type="checkbox"
                        />
                        <span>{library.name}</span>
                        <span>{formatCount(library.symbolCount)}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>

                {selectedResultType === "api" ? (
                  <Fragment>
                    <fieldset className="scope-filter">
                      <legend>Search depth</legend>
                      <div className="filter-options scope-options">
                        <label>
                          <input checked={selectedScope === "core"} name="search-scope" onChange={() => updateScope("core")} type="radio" />
                          <span>Core APIs <small>Functions, classes, methods, properties</small></span>
                          <span>{formatCount(manifest?.primarySymbolCount ?? 0)}</span>
                        </label>
                        <label>
                          <input checked={selectedScope === "all"} name="search-scope" onChange={() => updateScope("all")} type="radio" />
                          <span>Every object <small>Add modules, constants, and attributes</small></span>
                          <span>{formatCount(manifest?.symbolCount ?? 0)}</span>
                        </label>
                      </div>
                    </fieldset>
                    <fieldset>
                      <legend>Object kinds</legend>
                      <div className="filter-options">
                        {KIND_ORDER.filter((kind) => manifest?.kinds[kind] && (selectedScope === "all" || CORE_KINDS.has(kind))).map((kind) => (
                          <label key={kind}>
                            <input checked={selectedKinds.includes(kind)} onChange={() => toggleKind(kind)} type="checkbox" />
                            <span>{KIND_LABELS[kind]}</span>
                            <span>{formatCount(manifest?.kinds[kind] ?? 0)}</span>
                          </label>
                        ))}
                      </div>
                    </fieldset>
                  </Fragment>
                ) : null}

                {selectedResultType === "task" ? (
                  <Fragment>
                    {(["inputs", "outputs", "devices"] as const).map((facet) => (
                      <fieldset key={facet}>
                        <legend>{facet === "inputs" ? "Input" : facet === "outputs" ? "Output" : "Device"}</legend>
                        <div className="filter-options">
                          {taskFacetOptions[facet].map((value) => (
                            <label key={value}>
                              <input
                                checked={(taskFilters[facet] as string[]).includes(value)}
                                onChange={() => updateTaskFacet(facet, value)}
                                type="checkbox"
                              />
                              <span>{value}</span><span />
                            </label>
                          ))}
                        </div>
                      </fieldset>
                    ))}
                  </Fragment>
                ) : null}

                {activeFilterCount ? (
                  <button className="clear-filters" onClick={clearFilters} type="button">Clear filters</button>
                ) : null}
              </div>
            </details>

            <div aria-busy={searching || loadingMore} className="results-scroll" ref={resultsScrollRef}>
              {!query.trim() ? (
                <div className="results-empty results-empty-home">
                  <ReferenceHistory title="Saved" items={saved} onOpen={openStored} />
                  <ReferenceHistory
                    title="Recent"
                    items={recent}
                    onClear={() => {
                      setRecent([]);
                      writeStoredReferences(window.localStorage, RECENT_REFERENCES_KEY, []);
                    }}
                    onOpen={openStored}
                  />
                  <div>
                    <p className="section-label">Try a search</p>
                    <p>Use an API name or describe a Python task.</p>
                    <div className="example-queries" aria-label="Example searches">
                      {EXAMPLE_QUERIES.map((example) => (
                        <button key={example} onClick={() => updateQuery(example)} type="button">{example}</button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}

              {query.trim() && searching && results.length === 0 ? (
                <div className="results-loading" aria-hidden="true">
                  {Array.from({ length: 5 }, (_, index) => (
                    <div className="result-skeleton" key={index}><span /><span /></div>
                  ))}
                </div>
              ) : null}

              {query.trim() && !searching && totalResults === 0 && catalogStatus === "ready" ? (
                <div className="results-empty">
                  <p className="section-label">No matches</p>
                  <p>Try fewer words, check the spelling, or clear filters.</p>
                  {activeFilterCount ? <button className="secondary-button" onClick={clearFilters} type="button">Clear filters</button> : null}
                  {buildFeedbackUrl(SOURCE_URL, missingFeedback) ? (
                    <a href={buildFeedbackUrl(SOURCE_URL, missingFeedback) ?? ""} rel="noreferrer" target="_blank">Report missing result</a>
                  ) : (
                    <button className="secondary-button" onClick={() => copyValue(feedbackDraft(missingFeedback), "missing-report")} type="button">
                      {copiedKey === "missing-report" ? "Report copied" : "Copy missing-result report"}
                    </button>
                  )}
                </div>
              ) : null}

              {results.length > 0 ? (
                <Fragment>
                  <ul className="result-list">
                    {results.map((record, index) => {
                      const apiLibrary = record.resultType === "api" ? libraryById.get(record.library) : null;
                      const isSelected = record.resultType === "api"
                        ? selectedSymbol === record.id
                        : selectedTask === record.id;
                      return (
                        <li key={`${record.resultType}:${record.id}`}>
                          <button
                            aria-current={isSelected ? "true" : undefined}
                            className={`${index === activeIndex ? "result result-active" : "result"}${record.resultType === "task" ? " result-task" : ""}`}
                            onClick={(event) => selectResult(record, event.detail === 0)}
                            onFocus={() => setActiveIndex(index)}
                            onKeyDown={(event) => handleResultKeyDown(event, index)}
                            ref={(element) => { resultButtonRefs.current[index] = element; }}
                            tabIndex={index === activeIndex ? 0 : -1}
                            type="button"
                          >
                            <span className="result-topline">
                              <strong><Highlight text={record.name} query={query} /></strong>
                              <span className="result-library">
                                {record.resultType === "api"
                                  ? `${apiLibrary?.name ?? record.library} ${apiLibrary?.version ?? ""} · ${record.kind}${record.deprecated ? " · Deprecated" : ""}`
                                  : `Task · ${record.libraries.join(", ")}`}
                              </span>
                            </span>
                            {record.resultType === "api" ? (
                              <code className="result-path">{record.qualifiedName}</code>
                            ) : (
                              <span className="result-path">{record.inputTypes.join(", ") || "input"} → {record.outputTypes.join(", ") || "output"}</span>
                            )}
                            {record.resultType === "api" && record.matchReason && MATCH_LABELS[record.matchReason] ? (
                              <span className="result-match">{MATCH_LABELS[record.matchReason]}</span>
                            ) : record.resultType === "task" ? <span className="result-match">Verified task</span> : null}
                            <span className="result-summary">{plainSummary(record.summary)}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {results.length < totalResults ? (
                    <button aria-busy={loadingMore} className="load-more" disabled={loadingMore} onClick={loadMore} type="button">
                      {loadingMore ? "Loading…" : "Load 100 more"}
                      <span>{formatCount(results.length)} of {formatCount(totalResults)}</span>
                    </button>
                  ) : null}
                </Fragment>
              ) : null}
            </div>
          </aside>

          <section className="detail-panel" aria-label="Reference">
            {!selectedAny && !query.trim() ? (
              <div className="detail-welcome">
                <h2>Find the Python API or task you need.</h2>
                <p>
                  Search {manifest ? `${formatCount(manifest.primarySymbolCount)} versioned core APIs` : "versioned APIs"}
                  {manifest?.taskCount ? ` and ${formatCount(manifest.taskCount)} executed recipes` : ""}.
                </p>
                <p>API details come from upstream documentation. Task recipes are executed during catalog checks.</p>
                <p className="keyboard-note"><kbd>/</kbd> focuses search</p>
              </div>
            ) : selectedTask ? (
              selectedTaskRecord ? (
                <TaskDetailPanel
                  copiedKey={copiedKey}
                  feedbackUrl={taskFeedback ? buildFeedbackUrl(SOURCE_URL, taskFeedback) : null}
                  headingRef={detailHeadingRef}
                  isSaved={containsReference(saved, "task", selectedTaskRecord.id)}
                  onBack={returnToResults}
                  onCopy={copyValue}
                  onCopyReport={() => taskFeedback && copyValue(feedbackDraft(taskFeedback), `${selectedTaskRecord.id}:report`)}
                  onOpenApi={openApi}
                  onToggleSaved={toggleCurrentSaved}
                  task={selectedTaskRecord}
                />
              ) : (
                <div className="detail-state"><h2 ref={detailHeadingRef} tabIndex={-1}>Task unavailable</h2><p>The task catalog could not be loaded.</p></div>
              )
            ) : (
              <ApiDetailPanel
                copiedKey={copiedKey}
                detail={detail}
                feedbackUrl={apiFeedback ? buildFeedbackUrl(SOURCE_URL, apiFeedback) : null}
                headingRef={detailHeadingRef}
                isOnline={online}
                isSaved={Boolean(detail && containsReference(saved, "api", detail.id))}
                libraryName={detail ? (libraryById.get(detail.library)?.name ?? detail.libraryName) : ""}
                onBack={returnToResults}
                onCopy={copyValue}
                onCopyReport={() => apiFeedback && copyValue(feedbackDraft(apiFeedback), `${detail?.id}:report`)}
                onOpenTask={openTask}
                onRetry={() => setDetailRetry((value) => value + 1)}
                onToggleSaved={toggleCurrentSaved}
                relatedTask={relatedTask}
                snapshotDate={manifest?.snapshotDate ?? ""}
                status={detailStatus}
              />
            )}
          </section>
        </div>
      </main>

      <footer className="app-footer">
        <span>Official API documentation and project-verified task recipes.</span>
        <span className="footer-links">
          <Link href="/about/">Libraries and versions</Link>
          <a href={assetPath(manifest?.licensesUrl ?? "/catalog/THIRD_PARTY_NOTICES.txt")}>Third-party notices</a>
        </span>
      </footer>

      <p className="sr-only" aria-live="polite" aria-atomic="true">{copyMessage}</p>
    </div>
  );
}
