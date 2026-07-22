import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { CatalogManifest, TaskSearchAsset } from "./catalog";
import { isTaskLikeQuery, TaskSearchEngine } from "./task-search";

let engine: TaskSearchEngine;

beforeAll(() => {
  const manifest = JSON.parse(
    readFileSync(path.join(process.cwd(), "public/catalog/manifest.json"), "utf8"),
  ) as CatalogManifest;
  const asset = JSON.parse(
    readFileSync(path.join(process.cwd(), "public", manifest.taskUrl), "utf8"),
  ) as TaskSearchAsset;
  engine = new TaskSearchEngine(asset);
});

describe("production task search", () => {
  it("ranks exact task titles and synonyms first", () => {
    expect(engine.search("create a dataframe", [], { inputs: [], outputs: [], devices: [] })[0]?.record.id)
      .toBe("task:create-dataframe");
    expect(engine.search("librosa load audio", [], { inputs: [], outputs: [], devices: [] })[0]?.record.id)
      .toBe("task:load-wav");
  });

  it("combines facets with AND and values within a facet with OR", () => {
    const results = engine.search("audio features", ["librosa"], {
      inputs: ["audio", "signal"],
      outputs: ["spectrogram"],
      devices: ["cpu"],
    });
    expect(results.map((result) => result.record.id)).toContain("task:compute-mel-spectrogram");
    expect(results.every((result) => result.record.outputTypes.includes("spectrogram"))).toBe(true);
  });

  it("distinguishes action queries from terminal API names", () => {
    expect(isTaskLikeQuery("load audio")).toBe(true);
    expect(isTaskLikeQuery("DataLoader")).toBe(false);
    expect(isTaskLikeQuery("head")).toBe(false);
  });
});
