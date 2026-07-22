"use client";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="detail-state">
      <p className="section-label">Application error</p>
      <h1>Usage Yellowpage could not start.</h1>
      <p>Reload the static shell. Your catalog files and URL state are unaffected.</p>
      <button className="secondary-button" onClick={reset} type="button">
        Try again
      </button>
    </main>
  );
}
