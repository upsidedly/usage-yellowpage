# Contributing

AI Usage Yellowpage separates authored source from its generated catalog. The source repository stays small; a content-hashed GitHub Release supplies `public/catalog` and `public/sw.js` for normal development and CI.

## Application changes

Requirements: Bun 1.2.18+, Node.js 22.17+, and Python 3.

```bash
bun install --frozen-lockfile
bun run catalog:fetch
bun run check
bun run test:e2e
```

Preserve the square, no-shadow interface geometry. Verify keyboard use, 320 px reflow, 200% zoom, forced colors, reduced motion, light/dark themes, offline repeat access, and GitHub Pages base-path behavior when the affected surface depends on them.

Saved and recent references are local browser data. Changes to their schema need a versioned storage key, malformed/blocked-storage handling, and tests that do not depend on prior browser state. Do not add account or synchronization claims without implementing and verifying those systems.

## API search changes

Add or update cases in [`catalog/search-benchmark.json`](catalog/search-benchmark.json) when fixing a repeated API-search failure. Every case declares its acceptable canonical targets and maximum rank before the ranker runs.

Do not lower a target rank only to make a regression pass. Improve the ranker, correct an invalid expected target with an explanation, or keep the failure visible.

Run:

```bash
bun run search:benchmark
```

## Task recipe changes

Task source lives in [`catalog/tasks.json`](catalog/tasks.json). A task record must include:

- a stable `task:<slug>` ID, title, summary, category, and search terms;
- controlled input, output, and device facets;
- exact pinned package versions;
- canonical API names paired with generated catalog IDs;
- imports, runnable code, a result variable, constraints, and prerequisites;
- project-curated provenance with upstream source links;
- fixture IDs and executable assertions;
- an accurate verification level and date.

Use `offline-executed` unless the task intentionally uses the local loopback HTTP fixture. External network access is blocked during execution. A task that requires a live service cannot be marked verified by substituting an untested claim.

Run all three gates:

```bash
bun run tasks:validate
bun run tasks:benchmark
bun run tasks:check
```

`tasks:validate` checks schema, IDs, API links, pinned versions, facets, and Python syntax. `tasks:benchmark` searches the generated public task asset and requires every task to rank within the first three results for its first synonym or title. `tasks:check` executes every recipe and assertion in the locked Python environment with non-loopback network access blocked.

Full task execution runs in the macOS ARM CI job. Keep it out of the Linux application job; several pinned AI/scientific packages are resolved for the macOS 3.12.11 extraction environment.

## Search feedback candidates

Search feedback is evidence to review, not an automatic benchmark update. Export accepted issue data in this shape:

```json
{
  "schemaVersion": 1,
  "records": [
    {
      "query": "dataframe first rows",
      "intent": "Find the pandas methods that return the first rows.",
      "expectedRecords": ["pandas.DataFrame.head", "pandas.Series.head"],
      "submittedAt": "2026-07-15T12:00:00.000Z",
      "sourceUrl": "https://example.com/?q=dataframe+first+rows",
      "context": "No filters were active."
    }
  ]
}
```

Validate without writing:

```bash
bun run feedback:validate -- path/to/feedback.json --check
```

Create a separate candidate file for review:

```bash
bun scripts/import_feedback.mjs path/to/feedback.json --output path/to/candidates.json
```

The importer resolves canonical API qualified names and stable task IDs against the generated public assets. It rejects malformed, duplicate, and unknown records. It also refuses to write directly to the API benchmark, task catalog, or real-user evidence store.

Before accepting a candidate, reproduce the query on the current catalog, confirm the expected result against upstream documentation, decide the correct result type and maximum rank, and add the appropriate reviewed fixture manually. Keep the candidate's source and limitations in the review record.

## Real-user evaluation data

[`catalog/user-evaluation.json`](catalog/user-evaluation.json) is intentionally empty until sessions following [the evaluation protocol](docs/research/user-evaluation-protocol.md) are completed. Do not copy GitHub feedback into it: search feedback is not a moderated developer session.

Use anonymous project-assigned session IDs. Do not store names, email addresses, employers, recordings, credentials, or proprietary code. Record only the measures defined in the protocol and obtain consent for any additional data collection.

## Catalog extraction changes

Catalog extraction requires `uv` and Python 3.12.11.

```bash
uv sync --frozen --python 3.12.11
bun run catalog:build
bun run catalog:check
bun run catalog:package
```

The extractor currently discovers objects from version-checked Sphinx inventories or configured public runtime namespaces, then enriches resolvable objects through runtime inspection and runtime docstrings. It does not separately parse type-stub files or package source files. Keep documentation claims aligned with those implemented inputs.

Do not commit `public/catalog`, `public/sw.js`, `catalog/.build`, or `release`. The manual Build catalog release workflow creates a content-hashed Release asset and opens a pull request containing only the release pointer and notices.

## Freshness and dependency reports

Update the snapshot date only as part of an accepted catalog build. The current snapshot is the first tracked baseline, so it has no historical comparison. Do not report package or object changes until a later snapshot has been compared with an accepted prior artifact.

Retain the generated `catalog/.build/catalog.json` from each accepted catalog build outside Git history. When a second accepted snapshot exists, verify the comparison tool and generate its changes artifact with:

```bash
bun scripts/diff_catalog.selftest.mjs
bun scripts/diff_catalog.mjs previous-catalog.json current-catalog.json \
  --output changes.json \
  --previous-snapshot <previous-content-hash> \
  --current-snapshot <current-content-hash>
```

Review ambiguous additions and removals manually. The tool deliberately refuses to classify an alias-based rename unless the match is one-to-one in both directions.

The weekly package-update workflow reports available Bun and Python versions in one open issue. It must remain read-only with respect to manifests, lockfiles, releases, and deployments. Dependency upgrades require a normal reviewed change and the full verification path.

## Pull requests

Keep changes focused and include the relevant automated and rendered checks. Documentation excerpts must remain attributable to their upstream package. Project-curated task code and summaries must be labeled as such and must pass the task verifier.
