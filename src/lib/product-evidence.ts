import { readFile } from "node:fs/promises";
import path from "node:path";
import type { CatalogManifest } from "./catalog";

type CoverageRow = {
  aliases: number;
  canonical: number;
  discovered: number;
  unresolved: number;
};

type BenchmarkReport = {
  catalogHash: string;
  scope: string;
  environment: {
    runtime: string;
    platform: string;
    timing: string;
  };
  definition: string;
  summary: {
    caseCount: number;
    passedCases: number;
    mrr: number;
    hitAt1: number;
    hitAt3: number;
    p95SearchMs: number;
  };
};

export type ProductEvidence = {
  manifest: CatalogManifest;
  benchmark: BenchmarkReport;
  totalAliases: number;
  totalDiscovered: number;
  totalUnresolved: number;
  coverage: Array<CoverageRow & {
    id: string;
    name: string;
    version: string;
    unresolvedRate: number;
  }>;
};

async function readJson<T>(name: string): Promise<T> {
  return JSON.parse(
    await readFile(path.join(process.cwd(), "public", "catalog", name), "utf8"),
  ) as T;
}

export async function getProductEvidence(): Promise<ProductEvidence> {
  const [manifest, coverage, benchmark] = await Promise.all([
    readJson<CatalogManifest>("manifest.json"),
    readJson<Record<string, CoverageRow>>("coverage.json"),
    readJson<BenchmarkReport>("benchmark.json"),
  ]);
  const libraryById = new Map(manifest.libraries.map((library) => [library.id, library]));
  const rows = Object.entries(coverage).map(([id, row]) => ({
    ...row,
    id,
    name: libraryById.get(id)?.name ?? id,
    version: libraryById.get(id)?.version ?? "",
    unresolvedRate: row.canonical === 0 ? 0 : row.unresolved / row.canonical,
  }));

  return {
    manifest,
    benchmark,
    totalAliases: rows.reduce((sum, row) => sum + row.aliases, 0),
    totalDiscovered: rows.reduce((sum, row) => sum + row.discovered, 0),
    totalUnresolved: rows.reduce((sum, row) => sum + row.unresolved, 0),
    coverage: rows.sort((left, right) => right.canonical - left.canonical),
  };
}
