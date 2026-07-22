import type { RefObject } from "react";
import type { ApiObject, DocumentationSection, TaskRecord } from "@/lib/catalog";
import { HighlightedCode } from "./highlighted-code";
import { MarkdownContent } from "./markdown-content";

type ApiDetailPanelProps = {
  detail: ApiObject | null;
  status: "idle" | "loading" | "ready" | "error";
  libraryName: string;
  isOnline: boolean;
  relatedTask: TaskRecord | null;
  snapshotDate: string;
  isSaved: boolean;
  feedbackUrl: string | null;
  onBack: () => void;
  onCopy: (value: string, key: string) => void;
  copiedKey: string | null;
  onRetry: () => void;
  onToggleSaved: () => void;
  onOpenTask: (id: string) => void;
  onCopyReport: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
};

function displayDate(value: string): string {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.valueOf())
    ? value
    : new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      }).format(date);
}

function DetailSection({
  section,
  detailId,
  copiedKey,
  onCopy,
}: {
  section: DocumentationSection;
  detailId: string;
  copiedKey: string | null;
  onCopy: (value: string, key: string) => void;
}) {
  const isExample = section.kind === "examples";
  const copyKey = `${detailId}:section:${section.kind}:${section.title}`;
  return (
    <section className="reference-section">
      <div className="section-heading-row">
        <h3>{section.title}</h3>
        {section.body && isExample ? (
          <button className="copy-button" onClick={() => onCopy(section.body, copyKey)} type="button">
            {copiedKey === copyKey ? "Copied" : "Copy example"}
          </button>
        ) : null}
      </div>
      {section.items.length > 0 ? (
        <dl className="reference-items">
          {section.items.map((item, index) => (
            <div className="reference-item" key={`${item.name}-${item.annotation}-${index}`}>
              <dt>
                <HighlightedCode code={item.name || item.annotation || "Value"} compact />
                {item.name && item.annotation ? <code>{item.annotation}</code> : null}
                {item.default ? <span>Default: <code>{item.default}</code></span> : null}
              </dt>
              {item.description ? <dd><MarkdownContent value={item.description} /></dd> : null}
            </div>
          ))}
        </dl>
      ) : null}
      {section.body && isExample ? <HighlightedCode code={section.body} /> : null}
      {section.body && !isExample ? <MarkdownContent value={section.body} /> : null}
    </section>
  );
}

export function ApiDetailPanel({
  detail,
  status,
  libraryName,
  isOnline,
  relatedTask,
  snapshotDate,
  isSaved,
  feedbackUrl,
  onBack,
  onCopy,
  copiedKey,
  onRetry,
  onToggleSaved,
  onOpenTask,
  onCopyReport,
  headingRef,
}: ApiDetailPanelProps) {
  if (status === "loading") {
    return (
      <div className="detail-state" aria-live="polite">
        <span className="loading-line loading-line-short" />
        <span className="loading-line" />
        <span className="loading-line" />
        <p>Loading reference…</p>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="detail-state" role="alert">
        <h2 tabIndex={-1} ref={headingRef}>
          {isOnline ? "Reference unavailable" : "Reference unavailable offline"}
        </h2>
        <p>
          {isOnline
            ? "The reference could not be loaded. Search and filters are unchanged."
            : "This detail has not been cached on this device. Search and filters are unchanged."}
        </p>
        <button className="secondary-button" onClick={isOnline ? onRetry : onBack} type="button">
          {isOnline ? "Try again" : "Back"}
        </button>
      </div>
    );
  }

  if (!detail) {
    return (
      <div className="detail-state detail-state-empty">
        <p className="section-label">Reference</p>
        <h2>Select an API</h2>
        <p>Signatures, parameters, examples, and upstream documentation appear here.</p>
      </div>
    );
  }

  const usage = relatedTask
    ? [relatedTask.imports.trim(), relatedTask.code.trim()].filter(Boolean).join("\n\n")
    : "";

  return (
    <article className="reference" aria-labelledby="reference-title">
      <button className="back-button" onClick={onBack} type="button">
        <span aria-hidden="true">←</span> Back
      </button>

      <header className="reference-header">
        <p className="reference-path">{detail.qualifiedName.split(".").join(" › ")}</p>
        <div className="reference-title-row">
          <div>
            <h2 id="reference-title" ref={headingRef} tabIndex={-1}>{detail.name}</h2>
            <p className="reference-meta">
              {libraryName} {detail.version} · {detail.kind}
              {detail.deprecated ? " · Deprecated" : ""}
              {snapshotDate ? ` · Catalog ${displayDate(snapshotDate)}` : ""}
            </p>
          </div>
          <div className="reference-actions">
            <button className="copy-button" onClick={onToggleSaved} type="button">
              {isSaved ? "Remove saved" : "Save"}
            </button>
            <button
              className="copy-button"
              onClick={() => onCopy(window.location.href, `${detail.id}:link`)}
              type="button"
            >
              {copiedKey === `${detail.id}:link` ? "Link copied" : "Copy link"}
            </button>
            <a className="docs-link" href={detail.docsUrl} rel="noreferrer" target="_blank">
              Upstream docs
            </a>
          </div>
        </div>
        <div className="canonical-name">
          <code>{detail.qualifiedName}</code>
          <button
            aria-label={`Copy ${detail.qualifiedName}`}
            className="copy-button"
            onClick={() => onCopy(detail.qualifiedName, `${detail.id}:canonical`)}
            type="button"
          >
            {copiedKey === `${detail.id}:canonical` ? "Copied" : "Copy"}
          </button>
        </div>
      </header>

      {relatedTask ? (
        <section className="reference-section">
          <div className="section-heading-row">
            <h3>Verified usage</h3>
            <div className="reference-actions">
              <button className="copy-button" onClick={() => onOpenTask(relatedTask.id)} type="button">
                Open task
              </button>
              <button
                className="copy-button"
                onClick={() => onCopy(usage, `${detail.id}:usage`)}
                type="button"
              >
                {copiedKey === `${detail.id}:usage` ? "Copied" : "Copy usage"}
              </button>
            </div>
          </div>
          <HighlightedCode code={usage} />
        </section>
      ) : null}

      {detail.signatures.length > 0 ? (
        <section className="reference-section">
          <h3>{detail.signatures.length > 1 ? "Signatures and overloads" : "Signature"}</h3>
          <div className="signature-list">
            {detail.signatures.map((signature, index) => {
              const key = `${detail.id}:signature:${index}`;
              return (
                <div className="signature" key={signature}>
                  <HighlightedCode code={signature} />
                  <button
                    aria-label={`Copy signature ${signature}`}
                    className="copy-button"
                    onClick={() => onCopy(signature, key)}
                    type="button"
                  >
                    {copiedKey === key ? "Copied" : "Copy"}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {detail.description ? (
        <section className="reference-section">
          <h3>Description</h3>
          <MarkdownContent value={detail.description} />
        </section>
      ) : null}

      {detail.sections.map((section, index) => (
        <DetailSection
          copiedKey={copiedKey}
          detailId={detail.id}
          key={`${section.kind}-${section.title}-${index}`}
          onCopy={onCopy}
          section={section}
        />
      ))}

      {detail.aliases.length > 0 ? (
        <section className="reference-section">
          <h3>Aliases</h3>
          <ul className="alias-list">
            {detail.aliases.map((alias) => <li key={alias}><code>{alias}</code></li>)}
          </ul>
        </section>
      ) : null}

      {detail.unavailable.length > 0 ? (
        <section className="availability-note" aria-labelledby="availability-title">
          <h3 id="availability-title">Upstream omissions</h3>
          <ul>{detail.unavailable.map((message) => <li key={message}>{message}</li>)}</ul>
        </section>
      ) : null}

      <section className="reference-section reference-feedback">
        {feedbackUrl ? (
          <a href={feedbackUrl} rel="noreferrer" target="_blank">Report a problem</a>
        ) : (
          <button className="copy-button" onClick={onCopyReport} type="button">
            Copy problem report
          </button>
        )}
      </section>
    </article>
  );
}
