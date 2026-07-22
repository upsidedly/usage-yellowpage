import { describe, expect, it } from "vitest";
import type { ApiKind, SearchRecord } from "./catalog";
import {
  boundedDamerauLevenshtein,
  compareRankedRecords,
  compactSearchText,
  fuzzyNameScore,
  isWithinOneEdit,
  normalizeSearchText,
  structuralScore,
} from "./search-core";

function record(
  qualifiedName: string,
  kind: ApiKind,
  summary = "",
): SearchRecord {
  return {
    id: qualifiedName,
    name: qualifiedName.split(".").at(-1) ?? qualifiedName,
    qualifiedName,
    library: qualifiedName.split(".")[0],
    kind,
    summary,
    deprecated: false,
  };
}

describe("search normalization", () => {
  it("treats punctuation and CamelCase as search boundaries", () => {
    expect(normalizeSearchText("torch.utils.data.DataLoader")).toBe(
      "torch utils data data loader",
    );
    expect(compactSearchText("AST-feature_extractor")).toBe("astfeatureextractor");
  });

  it("treats a single adjacent transposition as one edit", () => {
    expect(boundedDamerauLevenshtein("head", "heda", 2)).toBe(1);
    expect(isWithinOneEdit("head", "heda")).toBe(true);
    expect(isWithinOneEdit("head", "help")).toBe(false);
    expect(fuzzyNameScore(record("pandas.DataFrame.head", "method"), "heda")).toBeGreaterThan(
      fuzzyNameScore(record("example.getA", "method"), "heda"),
    );
  });
});

describe("structural ranking", () => {
  it("puts exact head methods above prefix and summary-only matches", () => {
    const candidates = [
      record("pandas.DataFrame.head", "method", "Return the first n rows."),
      record("pandas.Series.head", "method", "Return the first n rows."),
      record("example.headroom", "function", "Calculate headroom."),
      record("example.topic", "function", "A summary mentioning head."),
    ].map((item) => ({ record: item, score: structuralScore(item, "head") }));

    const ranked = candidates.sort(compareRankedRecords);
    expect(ranked.slice(0, 2).map(({ record: item }) => item.qualifiedName)).toEqual([
      "pandas.Series.head",
      "pandas.DataFrame.head",
    ]);
    expect(ranked[1].score).toBeGreaterThan(ranked[2].score);
  });

  it("prioritizes an exact qualified name over a substring", () => {
    const exact = record("pandas.DataFrame.head", "method");
    const substring = record("vendor.pandas.DataFrame.head.helper", "function");
    expect(structuralScore(exact, "pandas.DataFrame.head")).toBeGreaterThan(
      structuralScore(substring, "pandas.DataFrame.head"),
    );
  });

  it("uses kind boosts only as a textual-relevance tiebreaker", () => {
    const callable = record("example.render", "function");
    const attribute = record("example.render", "attribute");
    expect(structuralScore(callable, "render")).toBeGreaterThan(
      structuralScore(attribute, "render"),
    );
  });
});
