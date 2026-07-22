import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import type { CatalogManifest } from "../src/lib/catalog";
import {
  CatalogSearchEngine,
  type SearchAsset,
} from "../src/lib/search-engine";

type BenchmarkCase = {
  query: string;
  intent: string;
  targets: string[];
  maxRank: number;
};

type BenchmarkDefinition = {
  schemaVersion: number;
  description: string;
  cases: BenchmarkCase[];
};

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicCatalog = path.join(root, "public", "catalog");
const manifest = JSON.parse(
  await readFile(path.join(publicCatalog, "manifest.json"), "utf8"),
) as CatalogManifest;
const definition = JSON.parse(
  await readFile(path.join(root, "catalog", "search-benchmark.json"), "utf8"),
) as BenchmarkDefinition;
const asset = JSON.parse(
  await readFile(path.join(root, "public", manifest.searchUrl), "utf8"),
) as SearchAsset;
const engine = new CatalogSearchEngine(asset);

// Warm the engine before recording per-query work. Construction and JSON parsing are reported
// separately by the browser worker and are intentionally excluded from warm search timing.
engine.search("head", [], []);

const cases = definition.cases.map((benchmarkCase) => {
  const started = performance.now();
  const results = engine.search(benchmarkCase.query, [], []);
  const elapsedMs = performance.now() - started;
  const rankIndex = results.findIndex((result) =>
    benchmarkCase.targets.includes(result.qualifiedName),
  );
  const rank = rankIndex < 0 ? null : rankIndex + 1;
  return {
    ...benchmarkCase,
    rank,
    passed: rank !== null && rank <= benchmarkCase.maxRank,
    elapsedMs: Number(elapsedMs.toFixed(3)),
    topResult: results[0]?.qualifiedName ?? null,
    topFive: results.slice(0, 5).map((result) => result.qualifiedName),
  };
});

const reciprocalRanks = cases.map(({ rank }) => (rank ? 1 / rank : 0));
const sortedTimings = cases.map(({ elapsedMs }) => elapsedMs).sort((a, b) => a - b);
const percentile = (values: number[], fraction: number) =>
  values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)] ?? 0;
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  catalogHash: manifest.contentHash,
  scope: "core",
  environment: {
    runtime: `Bun ${(process.versions as NodeJS.ProcessVersions & { bun?: string }).bun ?? "unknown"}`,
    platform: `${process.platform} ${process.arch}`,
    timing: "warm in-process lab measurement; excludes asset download, JSON parse, and index construction",
  },
  definition: definition.description,
  summary: {
    caseCount: cases.length,
    passedCases: cases.filter(({ passed }) => passed).length,
    mrr: Number(
      (reciprocalRanks.reduce((sum, value) => sum + value, 0) / cases.length).toFixed(4),
    ),
    hitAt1: Number((cases.filter(({ rank }) => rank === 1).length / cases.length).toFixed(4)),
    hitAt3: Number(
      (cases.filter(({ rank }) => rank !== null && rank <= 3).length / cases.length).toFixed(4),
    ),
    p95SearchMs: Number(percentile(sortedTimings, 0.95).toFixed(3)),
  },
  cases,
};

if (!process.argv.includes("--check")) {
  await writeFile(
    path.join(publicCatalog, "benchmark.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
}

const failures = cases.filter(({ passed }) => !passed);
console.log(
  `Search benchmark: ${report.summary.passedCases}/${report.summary.caseCount} passed · MRR ${report.summary.mrr.toFixed(3)} · Hit@3 ${(report.summary.hitAt3 * 100).toFixed(1)}% · p95 ${report.summary.p95SearchMs.toFixed(1)} ms`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(
      `FAIL ${failure.query}: expected ${failure.targets.join(" or ")} by rank ${failure.maxRank}; actual ${failure.rank ?? "not found"}`,
    );
  }
  process.exitCode = 1;
}
