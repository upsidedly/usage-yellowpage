import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MarkdownContent, normalizeUpstreamMarkup } from "./markdown-content";

describe("upstream documentation markup", () => {
  it("normalizes reStructuredText literals, roles, notes, and references", () => {
    expect(
      normalizeUpstreamMarkup(
        "Use ``df[:n]`` with :class:`~pandas.DataFrame` and class:`~tokenizers.Tokenizer`.\n\n.. note:: Keeps the index.\n\nSee [#]_",
      ),
    ).toBe(
      "Use `df[:n]` with `pandas.DataFrame` and `tokenizers.Tokenizer`.\n\n> **Note.** Keeps the index.\n\nSee [#]",
    );
  });

  it("renders inline code, links, lists, and blockquotes semantically", () => {
    const html = renderToStaticMarkup(
      <MarkdownContent
        value={"Use ``df[:n]``.\n\n> Keep the index.\n\n- First\n- Second\n\n[Docs](https://example.com)"}
      />,
    );

    expect(html).toContain("<code>df[:n]</code>");
    expect(html).toContain("<blockquote>");
    expect(html).toContain("<ul>");
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("``");
  });
});
