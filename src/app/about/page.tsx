import type { Metadata } from "next";
import Link from "next/link";
import { getProductEvidence } from "@/lib/product-evidence";
import { SOURCE_URL, withBasePath } from "@/lib/site";

export const metadata: Metadata = {
  title: "About",
  description:
    "Library coverage and package versions for AI Usage Yellowpage.",
  alternates: { canonical: "/about/" },
};

function formatCount(value: number): string {
  return new Intl.NumberFormat("en-US").format(value);
}

export default async function AboutPage() {
  const evidence = await getProductEvidence();
  const { manifest } = evidence;

  return (
    <div className="about-page">
      <header className="about-header">
        <Link className="about-brand" href="/">AI Usage Yellowpage</Link>
        <nav aria-label="About">
          <Link href="/">Search</Link>
          {SOURCE_URL ? <a href={SOURCE_URL}>Source</a> : null}
        </nav>
      </header>

      <main className="about-main">
        <h1>About</h1>
        <p>
          AI Usage Yellowpage searches versioned Python APIs and tested usage recipes.
        </p>
        <p>
          API entries include available signatures, documentation, examples, package versions,
          and upstream links.
        </p>

        <dl className="about-facts">
          <div><dt>Python</dt><dd>{manifest.pythonVersion}</dd></div>
          <div><dt>Libraries</dt><dd>{manifest.libraries.length}</dd></div>
          <div><dt>Core APIs</dt><dd>{formatCount(manifest.primarySymbolCount)}</dd></div>
          <div><dt>All objects</dt><dd>{formatCount(manifest.symbolCount)}</dd></div>
        </dl>

        <h2>Libraries</h2>
        <div className="about-table-wrap">
          <table>
            <thead>
              <tr><th>Library</th><th>Version</th><th>Objects</th></tr>
            </thead>
            <tbody>
              {evidence.coverage.map((row) => (
                <tr key={row.id}>
                  <th scope="row">{row.name}</th>
                  <td><code>{row.version}</code></td>
                  <td>{formatCount(row.canonical)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

      </main>

      <footer className="about-footer">
        <Link href="/">Search</Link>
        <a href={withBasePath(manifest.licensesUrl)}>Third-party notices</a>
      </footer>
    </div>
  );
}
