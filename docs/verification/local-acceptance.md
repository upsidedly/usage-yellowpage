# Local acceptance — 2026-07-15

## Verdict

**ACCEPT** for the local product and release candidate. Two consecutive full acceptance runs completed without failures after the final source change.

Repository publication, GitHub Pages deployment, and Visual Studio Marketplace publication were not performed. They require repository identity, credentials, and publisher ownership outside this workspace.

## Product evidence

- 43,147 Core APIs; 70,241 canonical public objects across 17 pinned libraries.
- 51 project-curated recipes executed in the locked Python environment with external network access blocked.
- API search regression: 50/50 accepted cases; MRR 0.9467; hit at rank 1 92%; hit within the first three 96%; warm p95 12.0 ms.
- Task search regression: 51/51 accepted cases; MRR 0.9902; hit at rank 1 98.04%; hit within the first three 100%; warm p95 0.425 ms.
- Core search index: 2.63 MiB gzip; complete index: 3.74 MiB gzip; task index: 18.74 KiB gzip.
- 64 detail shards; largest shard: 374.59 KiB gzip.
- Deterministic release archive: 26.71 MiB, SHA-256 `f3850a4be32b97a869f8f8be24fbb88774ffa76c61d9e6d3d1ff0d920775f74e`.

## Automated matrix

Each clean run included:

- ESLint, TypeScript, Vitest, static-export build, extension verification, catalog integrity, catalog-diff, API-ranking, task-validation, task-ranking, and full recipe-execution gates.
- 29 Vitest assertions and 12 catalog integrity tests.
- The deterministic catalog-diff fixture, including rename, signature, documentation, deprecation, addition, removal, ambiguity, and input-order checks.
- All 51 Python recipes compiled and executed against their declared fixtures and assertions.
- 21 Playwright executions from 18 authored flows: the full Chromium suite, the main reference flow in Firefox, and main reference plus mobile-detail flows in WebKit.
- Known-name and task search, typo recovery, qualified names, filters, progressive loading, URL restoration, stale-query protection, saved/recent references, task-to-API navigation, copy actions, Markdown, Shiki, offline recovery, metadata, OpenSearch, PWA assets, and service-worker caching.
- Automated Axe checks with no serious or critical violations.
- 320, 390, 768, 1280, and 1600 px layouts; system light/dark themes; forced colors; reduced motion; 200% zoom; and 44 px interactive-target checks.

## Rendered inspection

The home, API detail, task detail, empty, filtered, error, offline, About, light, dark, desktop, tablet, and mobile states were inspected from the built static export. The final system is flat and square: authored source contains no rounded corners, shadows, or gradients.

The Intentional detectors were run with and without project configuration. Their authored-code signals were reviewed as intentional behavior:

- `<mark>` denotes the matching substring requested by the product and uses the selection color.
- Monospace is limited to code, API names, counts, and keyboard keys.
- The selected-result border is a list-selection indicator, not a card treatment.
- Version numbers in the About table caused a numbered-section heuristic and are factual package versions.

## Local lab performance

The Chromium test installs observers before navigation and labels its output as a local lab proxy. Across the stability run, LCP was 28–88 ms, CLS was 0.0019, and the `head` search produced no main-thread long task. The production API ranker separately met its 50 ms warm-search budget with a 12.0 ms p95.

The test gates LCP at 2.5 seconds, CLS at 0.1, and search-related main-thread tasks at 50 ms. These are local measurements, not field Core Web Vitals. INP and 75th-percentile field performance remain unmeasured until a deployed site receives representative visits.

## Open evidence gaps

- The regression suites are project-authored evidence, not representative developer research.
- The prepared evaluation protocol has not been run; `catalog/user-evaluation.json` contains no participant sessions.
- Screen-reader operation and physical-device testing were not performed. Keyboard paths, native semantics, automated accessibility checks, emulated touch, zoom, reflow, forced colors, and reduced motion were exercised.
- Versions are pinned snapshots and require a catalog release to refresh.
- Some dynamic upstream packages remain incomplete. Missing upstream detail is disclosed in the reference instead of being filled with generated content.
- `2026-07-15` is the first tracked snapshot. The changes asset remains a baseline until a later accepted catalog is compared with it.
