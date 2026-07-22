import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { CatalogManifest } from "./catalog";
import { CatalogSearchEngine, type SearchAsset } from "./search-engine";

let engine: CatalogSearchEngine;

beforeAll(() => {
  const manifest = JSON.parse(
    readFileSync(path.join(process.cwd(), "public/catalog/manifest.json"), "utf8"),
  ) as CatalogManifest;
  const asset = JSON.parse(
    readFileSync(path.join(process.cwd(), "public", manifest.searchUrl), "utf8"),
  ) as SearchAsset;
  engine = new CatalogSearchEngine(asset);
});

describe("production search engine", () => {
  it("keeps exact pandas head methods in the first ten results", () => {
    const paths = engine.search("head", [], []).slice(0, 10).map((result) => result.qualifiedName);
    expect(paths).toContain("pandas.DataFrame.head");
    expect(paths).toContain("pandas.Series.head");
  });

  it("uses upstream summary relevance for task-language queries", () => {
    const results = engine.search("load audio", [], []);
    expect(results[0]?.qualifiedName).toBe("librosa.load");
    expect(results[0]?.matchReason).toBe("summary");
  });

  it("surfaces a general image API among generated processor methods", () => {
    const paths = engine.search("resize image", [], []).slice(0, 5).map((result) => result.qualifiedName);
    expect(paths).toContain("PIL.Image.Image.resize");
  });

  it("preserves typo recovery", () => {
    const paths = engine.search("dataloder", [], []).slice(0, 3).map((result) => result.qualifiedName);
    expect(paths).toContain("torch.utils.data.DataLoader");
  });
});
