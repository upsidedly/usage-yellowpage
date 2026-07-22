"use client";

import { useEffect, useState } from "react";
import type { HighlighterCore } from "shiki/core";

type HighlightedCodeProps = {
  code: string;
  compact?: boolean;
};

let highlighterPromise: Promise<HighlighterCore> | null = null;
const highlightedCache = new Map<string, string>();

async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = Promise.all([
      import("shiki/core"),
      import("shiki/engine/javascript"),
      import("@shikijs/langs/python"),
      import("@shikijs/themes/github-light"),
      import("@shikijs/themes/github-dark"),
    ]).then(([core, engine, python, light, dark]) =>
      core.createHighlighterCore({
        engine: engine.createJavaScriptRegexEngine(),
        langs: [python.default],
        themes: [light.default, dark.default],
      }),
    );
  }
  return highlighterPromise;
}

export function HighlightedCode({ code, compact = false }: HighlightedCodeProps) {
  const cacheKey = `python:${code}`;
  const [highlighted, setHighlighted] = useState(() => ({
    key: cacheKey,
    html: highlightedCache.get(cacheKey) ?? "",
  }));
  const html =
    highlighted.key === cacheKey ? highlighted.html : (highlightedCache.get(cacheKey) ?? "");

  useEffect(() => {
    let active = true;
    const cached = highlightedCache.get(cacheKey);
    const nextHtml = cached
      ? Promise.resolve(cached)
      : getHighlighter().then((highlighter) =>
          highlighter.codeToHtml(code, {
            lang: "python",
            themes: { light: "github-light", dark: "github-dark" },
          }),
        );

    void nextHtml
      .then((value) => {
        highlightedCache.set(cacheKey, value);
        if (active) setHighlighted({ key: cacheKey, html: value });
      })
      .catch(() => {
        // The readable code fallback remains available if highlighting cannot load.
      });

    return () => {
      active = false;
    };
  }, [cacheKey, code]);

  if (!html) {
    return (
      <pre className={compact ? "code-block code-block-compact" : "code-block"} tabIndex={0}>
        <code>{code}</code>
      </pre>
    );
  }

  return (
    <div
      className={compact ? "highlighted-code highlighted-code-compact" : "highlighted-code"}
      // Shiki constructs this HTML from escaped text tokens; upstream HTML is never parsed.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
