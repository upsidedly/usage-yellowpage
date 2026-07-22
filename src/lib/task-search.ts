import MiniSearch, { type SearchResult } from "minisearch";
import type {
  TaskContextFilters,
  TaskMatchReason,
  TaskRecord,
  TaskSearchAsset,
  TaskSearchResult,
} from "./catalog";
import { normalizeSearchText } from "./search-core";

export type RankedTaskResult = {
  record: TaskSearchResult;
  score: number;
};

const TASK_VERBS = new Set([
  "add",
  "aggregate",
  "calculate",
  "classify",
  "combine",
  "convert",
  "create",
  "decode",
  "display",
  "download",
  "encode",
  "evaluate",
  "filter",
  "find",
  "group",
  "load",
  "merge",
  "normalize",
  "open",
  "parse",
  "plot",
  "predict",
  "prepare",
  "read",
  "replace",
  "resample",
  "reshape",
  "resize",
  "save",
  "scale",
  "sort",
  "split",
  "stack",
  "tokenize",
  "train",
  "transform",
  "write",
]);

const taskIndexOptions = {
  fields: ["title", "synonymText", "summary", "contextText", "apiText"],
  storeFields: [] as string[],
};

function fieldsForResult(result: SearchResult): Set<string> {
  return new Set(Object.values(result.match).flat());
}

function matchReason(result: SearchResult): TaskMatchReason {
  const fields = fieldsForResult(result);
  if (fields.has("title")) return "task-title";
  if (fields.has("synonymText")) return "task-synonym";
  return "task-summary";
}

function passesFilters(task: TaskRecord, filters: TaskContextFilters): boolean {
  return (
    (filters.inputs.length === 0 || filters.inputs.some((value) => task.inputTypes.includes(value))) &&
    (filters.outputs.length === 0 || filters.outputs.some((value) => task.outputTypes.includes(value))) &&
    (filters.devices.length === 0 || filters.devices.some((value) => task.devices.includes(value)))
  );
}

function toSearchResult(task: TaskRecord, reason: TaskMatchReason): TaskSearchResult {
  return {
    resultType: "task",
    id: task.id,
    name: task.title,
    qualifiedName: `task:${task.id}`,
    summary: task.summary,
    kind: "task",
    libraries: task.libraries,
    inputTypes: task.inputTypes,
    outputTypes: task.outputTypes,
    devices: task.devices,
    matchReason: reason,
  };
}

export function isTaskLikeQuery(query: string): boolean {
  const terms = normalizeSearchText(query).split(" ").filter(Boolean);
  return terms.length > 1 && terms.some((term) => TASK_VERBS.has(term));
}

export class TaskSearchEngine {
  readonly taskCount: number;

  private readonly miniSearch: MiniSearch;
  private readonly tasks: TaskRecord[];

  constructor(asset: TaskSearchAsset) {
    this.miniSearch = MiniSearch.loadJSON(JSON.stringify(asset.index), taskIndexOptions);
    this.tasks = asset.tasks;
    this.taskCount = asset.tasks.length;
  }

  search(query: string, libraries: string[], filters: TaskContextFilters): RankedTaskResult[] {
    const normalizedQuery = normalizeSearchText(query);
    if (!normalizedQuery) return [];
    const libraryFilter = new Set(libraries);
    const scored = new Map<string, RankedTaskResult>();

    const add = (task: TaskRecord, score: number, reason: TaskMatchReason) => {
      if (libraryFilter.size > 0 && !task.libraries.some((item) => libraryFilter.has(item))) return;
      if (!passesFilters(task, filters)) return;
      const existing = scored.get(task.id);
      if (existing && existing.score >= score) return;
      scored.set(task.id, { record: toSearchResult(task, reason), score });
    };

    for (const task of this.tasks) {
      if (normalizeSearchText(task.title) === normalizedQuery) {
        add(task, 100_000, "task-title");
      }
      if (task.synonyms.some((synonym) => normalizeSearchText(synonym) === normalizedQuery)) {
        add(task, 96_000, "task-synonym");
      }
    }

    for (const result of this.miniSearch.search(query, {
      boost: { title: 12, synonymText: 10, apiText: 5, contextText: 3, summary: 2 },
      prefix: true,
      fuzzy: normalizedQuery.length > 4 ? 0.18 : false,
      combineWith: "AND",
    })) {
      const task = this.tasks[Number(result.id)];
      if (!task) continue;
      add(task, 50_000 + result.score * 1_000, matchReason(result));
    }

    return [...scored.values()].sort(
      (left, right) =>
        right.score - left.score || left.record.name.localeCompare(right.record.name),
    );
  }
}
