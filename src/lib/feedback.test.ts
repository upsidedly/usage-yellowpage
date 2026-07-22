import { describe, expect, it } from "vitest";
import { buildFeedbackUrl, feedbackDraft } from "./feedback";

const feedback = {
  kind: "missing" as const,
  query: "load an mp3",
  filters: "libraries=librosa",
  catalogHash: "abc123",
  pageUrl: "https://example.test/?q=load+an+mp3",
  topResults: [],
};

describe("search feedback", () => {
  it("creates a reproducible draft", () => {
    const draft = feedbackDraft(feedback);
    expect(draft).toContain("Query: load an mp3");
    expect(draft).toContain("Catalog: abc123");
  });

  it("builds links only for GitHub repositories", () => {
    const url = buildFeedbackUrl("https://github.com/example/yellowpage", feedback);
    expect(url).toContain("github.com/example/yellowpage/issues/new");
    const parameters = new URL(url ?? "https://example.test").searchParams;
    expect(parameters.get("template")).toBe("search-feedback.yml");
    expect(parameters.get("query")).toBe("load an mp3");
    expect(parameters.get("body")).toContain("Catalog: abc123");
    expect(buildFeedbackUrl("https://example.com/repo", feedback)).toBeNull();
  });
});
