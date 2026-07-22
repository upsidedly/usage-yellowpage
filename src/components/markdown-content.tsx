"use client";

import type { ComponentPropsWithoutRef } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { HighlightedCode } from "./highlighted-code";

type MarkdownContentProps = {
  value: string;
};

export function normalizeUpstreamMarkup(value: string): string {
  return value
    .replace(/``([^`\n]+)``/g, "`$1`")
    .replace(/:[a-zA-Z_][\w-]*:`~?([^`]+)`/g, "`$1`")
    .replace(/\b[a-zA-Z_][\w-]*:`~?([^`]+)`/g, "`$1`")
    .replace(/^\.\.\s+(note|warning|important|tip)::\s*(.*)$/gim, (_match, kind, text) =>
      `> **${String(kind).replace(/^./, (letter) => letter.toUpperCase())}.** ${text}`,
    )
    .replace(/\[([#\d]+)\]_/g, "[$1]");
}

function SafeLink(props: ComponentPropsWithoutRef<"a">) {
  const external = typeof props.href === "string" && /^https?:\/\//.test(props.href);
  return <a {...props} rel={external ? "noreferrer" : undefined} target={external ? "_blank" : undefined} />;
}

export function MarkdownContent({ value }: MarkdownContentProps) {
  return (
    <div className="markdown-content">
      <Markdown
        components={{
          a: SafeLink,
          blockquote: ({ children }) => <blockquote>{children}</blockquote>,
          code: ({ className, children }) => {
            const code = String(children).replace(/\n$/, "");
            if (className?.startsWith("language-") || code.includes("\n")) {
              return <HighlightedCode code={code} />;
            }
            return <code>{children}</code>;
          },
          pre: ({ children }) => <>{children}</>,
        }}
        remarkPlugins={[remarkGfm]}
      >
        {normalizeUpstreamMarkup(value)}
      </Markdown>
    </div>
  );
}
