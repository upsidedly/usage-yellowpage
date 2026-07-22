import type { RefObject } from "react";
import type { TaskRecord } from "@/lib/catalog";
import { HighlightedCode } from "./highlighted-code";

type TaskDetailPanelProps = {
  task: TaskRecord;
  copiedKey: string | null;
  feedbackUrl: string | null;
  isSaved: boolean;
  onBack: () => void;
  onCopy: (value: string, key: string) => void;
  onCopyReport: () => void;
  onOpenApi: (name: string, id?: string) => void;
  onToggleSaved: () => void;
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

export function TaskDetailPanel({
  task,
  copiedKey,
  feedbackUrl,
  isSaved,
  onBack,
  onCopy,
  onCopyReport,
  onOpenApi,
  onToggleSaved,
  headingRef,
}: TaskDetailPanelProps) {
  const usage = [task.imports.trim(), task.code.trim()].filter(Boolean).join("\n\n");
  const packages = Object.entries(task.verification.packageVersions)
    .map(([name, version]) => `${name} ${version}`)
    .join(" · ");

  return (
    <article className="reference task-reference" aria-labelledby="task-reference-title">
      <button className="back-button" onClick={onBack} type="button">
        <span aria-hidden="true">←</span> Back
      </button>

      <header className="reference-header">
        <p className="reference-path">Task · {task.category}</p>
        <div className="reference-title-row">
          <div>
            <h2 id="task-reference-title" ref={headingRef} tabIndex={-1}>
              {task.title}
            </h2>
            <p className="reference-meta">
              Verified {displayDate(task.verification.verifiedAt)} · {task.verification.level.replace("-", " ")}
            </p>
          </div>
          <div className="reference-actions">
            <button className="copy-button" onClick={onToggleSaved} type="button">
              {isSaved ? "Remove saved" : "Save"}
            </button>
            <button
              className="copy-button"
              onClick={() => onCopy(window.location.href, `${task.id}:link`)}
              type="button"
            >
              {copiedKey === `${task.id}:link` ? "Link copied" : "Copy link"}
            </button>
          </div>
        </div>
        <p className="task-summary">{task.summary}</p>
      </header>

      <section className="reference-section">
        <div className="section-heading-row">
          <h3>Usage</h3>
          <div className="reference-actions">
            <button
              className="copy-button"
              onClick={() => onCopy(task.imports, `${task.id}:imports`)}
              type="button"
            >
              {copiedKey === `${task.id}:imports` ? "Copied" : "Copy imports"}
            </button>
            <button
              className="copy-button"
              onClick={() => onCopy(usage, `${task.id}:usage`)}
              type="button"
            >
              {copiedKey === `${task.id}:usage` ? "Copied" : "Copy usage"}
            </button>
          </div>
        </div>
        <HighlightedCode code={usage} />
      </section>

      <section className="reference-section">
        <h3>Context</h3>
        <dl className="task-context">
          <div><dt>Inputs</dt><dd>{task.inputTypes.join(", ") || "None"}</dd></div>
          <div><dt>Outputs</dt><dd>{task.outputTypes.join(", ") || "None"}</dd></div>
          <div><dt>Devices</dt><dd>{task.devices.join(", ") || "None"}</dd></div>
          <div><dt>Packages</dt><dd>{packages || task.libraries.join(", ")}</dd></div>
        </dl>
      </section>

      {task.constraints.length || task.notes.length ? (
        <section className="reference-section">
          <h3>Notes</h3>
          <ul className="task-notes">
            {[...task.constraints, ...task.notes].map((note) => <li key={note}>{note}</li>)}
          </ul>
        </section>
      ) : null}

      <section className="reference-section">
        <h3>APIs used</h3>
        <div className="api-links">
          {task.apiNames.map((name) => (
            <button
              key={name}
              onClick={() => onOpenApi(name, task.apiIds?.[name])}
              type="button"
            >
              <code>{name}</code>
            </button>
          ))}
        </div>
      </section>

      <section className="reference-section reference-feedback">
        <p>This recipe is maintained by this project and executed during catalog verification.</p>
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
