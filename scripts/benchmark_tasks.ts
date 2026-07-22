import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import type {
  CatalogManifest,
  TaskContextFilters,
  TaskSearchAsset,
} from "../src/lib/catalog";
import { TaskSearchEngine } from "../src/lib/task-search";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDirectory = path.join(root, "public");
const publicCatalog = path.join(publicDirectory, "catalog");
const manifest = JSON.parse(
  await readFile(path.join(publicCatalog, "manifest.json"), "utf8"),
) as CatalogManifest;
const taskAsset = JSON.parse(
  await readFile(path.join(publicDirectory, manifest.taskUrl), "utf8"),
) as TaskSearchAsset;

if (taskAsset.tasks.length < 50) {
  throw new Error(
    `The public task asset must contain at least 50 tasks; received ${taskAsset.tasks.length}.`,
  );
}
if (taskAsset.tasks.length !== manifest.taskCount) {
  throw new Error(
    `Manifest declares ${manifest.taskCount} tasks, but the public task asset contains ${taskAsset.tasks.length}.`,
  );
}

const ids = new Set(taskAsset.tasks.map((task) => task.id));
if (ids.size !== taskAsset.tasks.length) {
  throw new Error("The public task asset contains duplicate task IDs.");
}
for (const task of taskAsset.tasks) {
  if (!task.id?.startsWith("task:") || !task.title?.trim() || !Array.isArray(task.synonyms)) {
    throw new Error(`The public task asset contains a malformed task: ${task.id ?? "missing ID"}.`);
  }
}

const engine = new TaskSearchEngine(taskAsset);
const emptyFilters: TaskContextFilters = {
  inputs: [],
  outputs: [],
  devices: [],
};

// Exclude index construction from the per-query timings, as the browser benchmark does.
engine.search("create dataframe", [], emptyFilters);

const cases = taskAsset.tasks.map((task) => {
  const firstSynonym = task.synonyms.find((synonym) => synonym.trim().length > 0);
  const query = firstSynonym ?? task.title;
  const querySource = firstSynonym ? "first-synonym" : "title";
  const started = performance.now();
  const results = engine.search(query, [], emptyFilters);
  const elapsedMs = performance.now() - started;
  const rankIndex = results.findIndex((result) => result.record.id === task.id);
  const rank = rankIndex < 0 ? null : rankIndex + 1;

  return {
    taskId: task.id,
    title: task.title,
    query,
    querySource,
    expectedMaxRank: 3,
    rank,
    passed: rank !== null && rank <= 3,
    elapsedMs: Number(elapsedMs.toFixed(3)),
    topThree: results.slice(0, 3).map((result) => result.record.id),
  };
});

const reciprocalRanks = cases.map(({ rank }) => (rank ? 1 / rank : 0));
const sortedTimings = cases
  .map(({ elapsedMs }) => elapsedMs)
  .sort((left, right) => left - right);
const percentile = (values: number[], fraction: number) =>
  values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)] ?? 0;
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  catalogHash: manifest.contentHash,
  taskAssetUrl: manifest.taskUrl,
  environment: {
    runtime: `Bun ${(process.versions as NodeJS.ProcessVersions & { bun?: string }).bun ?? "unknown"}`,
    platform: `${process.platform} ${process.arch}`,
    timing: "warm in-process lab measurement; excludes asset download, JSON parse, and index construction",
  },
  definition:
    "Every public task is queried by its first curated synonym, falling back to its title. Its own record must appear in the first three results.",
  summary: {
    taskCount: taskAsset.tasks.length,
    caseCount: cases.length,
    passedCases: cases.filter(({ passed }) => passed).length,
    mrr: Number(
      (
        reciprocalRanks.reduce((sum, value) => sum + value, 0) /
        Math.max(1, cases.length)
      ).toFixed(4),
    ),
    hitAt1: Number(
      (cases.filter(({ rank }) => rank === 1).length / Math.max(1, cases.length)).toFixed(4),
    ),
    hitAt3: Number(
      (
        cases.filter(({ rank }) => rank !== null && rank <= 3).length /
        Math.max(1, cases.length)
      ).toFixed(4),
    ),
    p95SearchMs: Number(percentile(sortedTimings, 0.95).toFixed(3)),
  },
  cases,
};

if (!process.argv.includes("--check")) {
  await writeFile(
    path.join(publicCatalog, "task-benchmark.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
}

const failures = cases.filter(({ passed }) => !passed);
console.log(
  `Task benchmark: ${report.summary.passedCases}/${report.summary.caseCount} passed · ` +
    `Hit@1 ${(report.summary.hitAt1 * 100).toFixed(1)}% · ` +
    `Hit@3 ${(report.summary.hitAt3 * 100).toFixed(1)}% · ` +
    `p95 ${report.summary.p95SearchMs.toFixed(1)} ms`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(
      `FAIL ${failure.query}: expected ${failure.taskId} by rank 3; actual ${failure.rank ?? "not found"}`,
    );
  }
  process.exitCode = 1;
}
