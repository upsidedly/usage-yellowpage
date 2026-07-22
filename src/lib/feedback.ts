import type { SearchResultItem } from "./catalog";

export type SearchFeedback = {
  kind: "missing" | "result";
  query: string;
  filters: string;
  selectedId?: string;
  selectedLabel?: string;
  catalogHash: string;
  pageUrl: string;
  topResults: SearchResultItem[];
};

function githubIssuesUrl(sourceUrl: string): URL | null {
  if (!sourceUrl.trim()) return null;
  try {
    const source = new URL(sourceUrl);
    if (source.hostname !== "github.com") return null;
    const parts = source.pathname.replace(/\.git$/, "").split("/").filter(Boolean);
    if (parts.length < 2) return null;
    return new URL(`https://github.com/${parts[0]}/${parts[1]}/issues/new`);
  } catch {
    return null;
  }
}

export function feedbackDraft(feedback: SearchFeedback): string {
  const topResults = feedback.topResults.slice(0, 5).map((result, index) => {
    const label = result.resultType === "api" ? result.qualifiedName : result.name;
    return `${index + 1}. ${result.resultType}:${result.id} — ${label}`;
  });
  return [
    `Query: ${feedback.query || "(empty)"}`,
    `Filters: ${feedback.filters || "none"}`,
    feedback.selectedId
      ? `Selected: ${feedback.selectedId} — ${feedback.selectedLabel ?? ""}`
      : "Selected: none",
    `Catalog: ${feedback.catalogHash}`,
    `Page: ${feedback.pageUrl}`,
    "",
    "Top results:",
    ...(topResults.length ? topResults : ["(none)"]),
    "",
    "Expected result or correction:",
    "",
  ].join("\n");
}

export function buildFeedbackUrl(
  sourceUrl: string,
  feedback: SearchFeedback,
): string | null {
  const url = githubIssuesUrl(sourceUrl);
  if (!url) return null;
  const draft = feedbackDraft(feedback);
  url.searchParams.set("template", "search-feedback.yml");
  url.searchParams.set(
    "title",
    feedback.kind === "missing"
      ? `Missing result: ${feedback.query || "search"}`
      : `Reference problem: ${feedback.selectedLabel ?? feedback.query}`,
  );
  url.searchParams.set("query", feedback.query || "(empty query)");
  url.searchParams.set("url", feedback.pageUrl);
  url.searchParams.set(
    "actual",
    feedback.selectedId
      ? `Selected ${feedback.selectedId}: ${feedback.selectedLabel ?? ""}`
      : feedback.topResults.length
        ? feedback.topResults.slice(0, 5).map((result) =>
            `${result.resultType}:${result.id} — ${result.resultType === "api" ? result.qualifiedName : result.name}`,
          ).join("\n")
        : "No results were returned.",
  );
  url.searchParams.set(
    "context",
    `Filters: ${feedback.filters || "none"}\nCatalog: ${feedback.catalogHash}`,
  );
  url.searchParams.set("body", draft);
  return url.toString();
}
