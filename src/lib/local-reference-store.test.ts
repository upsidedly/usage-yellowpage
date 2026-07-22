import { describe, expect, it } from "vitest";
import {
  containsReference,
  parseStoredReferences,
  toggleSavedReference,
  upsertRecentReference,
  type StoredReference,
} from "./local-reference-store";

const item: StoredReference = {
  resultType: "api",
  id: "abc",
  label: "head",
  context: "pandas.DataFrame.head",
  catalogHash: "catalog",
  openedAt: "2026-07-15T00:00:00.000Z",
};

describe("local reference storage", () => {
  it("ignores malformed storage", () => {
    expect(parseStoredReferences("not-json")).toEqual([]);
    expect(parseStoredReferences(JSON.stringify([{ id: 1 }]))).toEqual([]);
  });

  it("moves reopened references to the front without duplicating them", () => {
    const later = { ...item, openedAt: "2026-07-15T01:00:00.000Z" };
    expect(upsertRecentReference([item], later)).toEqual([later]);
  });

  it("saves and removes a reference independently", () => {
    const saved = toggleSavedReference([], item);
    expect(containsReference(saved, "api", "abc")).toBe(true);
    expect(toggleSavedReference(saved, item)).toEqual([]);
  });
});
