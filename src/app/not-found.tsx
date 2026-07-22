import Link from "next/link";

export default function NotFound() {
  return (
    <main className="detail-state">
      <p className="section-label">Not found</p>
      <h1>This route is not part of the catalog.</h1>
      <p>Usage Yellowpage keeps every search and reference on its single search route.</p>
      <Link className="secondary-button" href="/">
        Return to search
      </Link>
    </main>
  );
}
