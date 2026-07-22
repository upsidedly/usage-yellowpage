# AI Usage Yellowpage

AI Usage Yellowpage is a static reference for version-pinned Python APIs and common implementation tasks. Search an approximate API name such as `head` or a task such as `load audio`, then inspect source-linked signatures, parameters, returns, notes, and examples. Verified task records include copyable imports and runnable usage.

**Live site:** [upsidedly.github.io/usage-yellowpage](https://upsidedly.github.io/usage-yellowpage/)

Search runs in a Web Worker after the static assets load. The application has no account system, database, analytics SDK, or runtime search service.

## Included data

The current catalog contains:

- 43,147 functions, classes, methods, and properties in the default Core APIs index;
- 70,241 canonical public objects in the complete index;
- 51 project-curated task recipes across the 17 pinned libraries;
- 64 on-demand detail shards;
- package versions and a catalog snapshot date in the generated manifest.

The application supports API, task, library, object-kind, input, output, and device filters. Query, filters, and the selected API or task are preserved in shareable URLs.

Saved references and the last 20 opened references are stored in the browser's local storage for that site. They are not uploaded or synchronized. Clearing site data removes them.

## Retrieval evidence

Two generated reports check the shipped indexes:

| Suite | Current cases | Acceptance rule |
| --- | ---: | --- |
| API search regression | 50 | Each declared API target must meet its case-specific maximum rank. |
| Task search regression | 51 | Each task is queried by its first curated synonym, or its title when no synonym exists, and must rank in the first three. |

These suites prevent known regressions. Their queries are authored by the project and are not representative user-study evidence. The task suite is derived from the task catalog itself. No developer evaluation sessions have been completed; [`catalog/user-evaluation.json`](catalog/user-evaluation.json) remains explicitly empty.

Together they run 101 retrieval cases against the production indexes.

See [the evaluation protocol](docs/research/user-evaluation-protocol.md) for the study that still needs to be run.

## Catalog inputs

The extractor uses one of two configured discovery paths for each library:

1. Version-checked Sphinx inventories provide documented public names and documentation URLs. The extractor then resolves those objects in the pinned runtime.
2. Packages without a suitable inventory are discovered from configured runtime namespaces through `__all__`, or non-underscore exported names when `__all__` is absent.

Runtime inspection supplies signatures, `typing.get_overloads` results, class members, aliases, and docstrings. Griffe parses the available runtime docstrings into structured sections. Missing signatures or documentation remain marked unavailable.

The current extractor does not parse type-stub files or package source files as separate catalog inputs.

## Task records

[`catalog/tasks.json`](catalog/tasks.json) contains the authored task records. Each record names its pinned packages and APIs, input/output/device facets, imports, code, constraints, provenance links, verification date, fixtures, and assertions.

The verifier:

- validates every API ID and package version against the generated catalog;
- compiles every import, snippet, and assertion;
- executes every recipe in a temporary directory;
- creates local CSV, image, audio, and loopback HTTP fixtures when required;
- blocks non-loopback DNS and network connections;
- fails when the result variable or any declared assertion is missing or false.

Full recipe execution runs in a separate `macos-15` ARM GitHub Actions job using the locked Python 3.12.11 environment. Linux CI does not resolve the Python extraction environment.

## Architecture

```mermaid
flowchart LR
  A["Official inventories or public runtime namespaces"] --> B["Locked Python extractor"]
  B --> C["Canonical API catalog"]
  T["Curated task records"] --> V["Offline and loopback verifier"]
  C --> I["Core and complete search assets"]
  C --> D["64 detail shards"]
  T --> J["Task search asset"]
  I --> W["Browser Web Worker"]
  J --> W
  D --> U["On-demand detail view"]
```

The app uses Next.js static export. The service worker precaches the app shell, manifest, Core API index, and task index; complete API data and detail shards are cached after use. Previously opened detail shards are available offline while their cache remains present.

The site advertises a static OpenSearch description at `/opensearch.xml`. Compatible browsers and search tools can use it to open `/?q=<terms>` directly.

An unpublished Visual Studio Code extension is included in [`extensions/vscode`](extensions/vscode). It opens the current selection or an entered query in a configured public or local Yellowpage deployment. Its package still uses a placeholder publisher and must not be presented as a Marketplace release.

## Run locally

Requirements: Bun 1.2.18+, Node.js 22.17+, and Python 3.

```bash
bun install --frozen-lockfile
bun run catalog:fetch
bun run dev
```

Open [http://localhost:3000](http://localhost:3000). This workspace may already contain generated catalog assets; a public clone needs `catalog:fetch` first.

## Verify the application

```bash
bun run check
bun run test:e2e
```

Run the task-specific gates directly when changing task records:

```bash
bun run tasks:validate
bun run tasks:benchmark
bun run tasks:check
```

`tasks:check` installs/imports the pinned Python packages and executes every recipe. The GitHub workflow runs that command on macOS ARM rather than in the Linux application job.

## Rebuild and release the catalog

Full extraction requires `uv` and Python 3.12.11. Direct and extraction dependencies are locked in `uv.lock`.

```bash
uv sync --frozen --python 3.12.11
bun run catalog:build
bun run catalog:check
bun run catalog:package
```

The generated corpus is packaged as a content-hashed GitHub Release asset instead of being committed to source history. The manual catalog workflow builds, verifies, benchmarks, packages, and publishes that immutable asset before opening a release-pointer pull request.

The scheduled package-update workflow refreshes one informational issue with available Bun and Python package versions. It does not edit dependencies, lockfiles, catalog data, or the deployed site.

## Freshness and version history

The manifest displays the source package versions and catalog snapshot date. `2026-07-15` is the first tracked snapshot, so the current changes asset is a baseline with no previous version to compare. Historical additions, removals, and changed-object totals cannot be claimed until a later accepted snapshot is compared with this one.

For a future accepted snapshot, compare the retained generated catalogs with:

```bash
bun scripts/diff_catalog.mjs previous-catalog.json current-catalog.json \
  --output changes.json \
  --previous-snapshot <previous-content-hash> \
  --current-snapshot <current-content-hash>
```

The comparison matches stable object IDs first, exact qualified names second, and only unambiguous canonical-name/alias crossings after that. It records package version changes plus added, removed, renamed, signature-changed, documentation-changed, deprecated, and undeprecated objects. It does not guess when alias evidence maps to more than one object.

## Feedback and real-user evidence

The application links to a structured GitHub search-feedback issue. Maintainers can validate exported query/expected-record data without adding it directly to a benchmark:

```bash
bun run feedback:validate -- path/to/feedback.json --check
bun scripts/import_feedback.mjs path/to/feedback.json --output path/to/candidates.json
```

The importer accepts canonical API qualified names and stable task IDs, rejects unknown catalog records, and writes a `review-required` candidate file. It cannot update the regression suites, task catalog, or real-user evidence store directly.

See [CONTRIBUTING.md](CONTRIBUTING.md), [third-party notices](THIRD_PARTY_NOTICES.md), [the local acceptance report](docs/verification/local-acceptance.md), and [the MIT license](LICENSE).

## Version note

The application pins Next.js 16.2.10, React 19.2.7, and MiniSearch 7.2.0. TypeScript is pinned to 6.0.3 because the parser shipped with the Next.js 16.2.10 lint stack supports TypeScript versions below 6.1; TypeScript 7.0.2 fails before linting authored code.
