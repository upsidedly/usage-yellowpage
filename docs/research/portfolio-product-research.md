# Portfolio-product research

Research date: 2026-07-15

## Decision summary

AI Usage Yellowpage should not present corpus size as its main value. Instant, offline, keyboard-first documentation search is established category behavior. The portfolio-worthy product claim is narrower and testable:

> Move from an approximate Python AI API name or task to a version-pinned, source-linked usage reference in one local search, with coverage gaps disclosed instead of hidden.

The release therefore needs four kinds of evidence: retrieval regression suites, generated corpus/coverage facts, executable task verification, and an inspectable build/release pipeline. Human usefulness remains unproven until representative developers complete the published evaluation protocol; the product must say so rather than imply a user study occurred.

## Category and differentiation

DevDocs already combines many documentation sets with instant search, offline support, keyboard navigation, and a normalized reading surface. Its own vision explicitly prioritizes fast load, result quality, caching, keyboard use, and indexing only the minimum useful API/reference content. Those capabilities are table stakes, not a unique product story. Source: [DevDocs project and vision](https://github.com/freeCodeCamp/devdocs).

Yellowpage's defensible distinction is the combination of:

- exact, displayed package versions across one coherent Python AI/data workflow;
- object-level coverage down through methods, properties, overloads, aliases, and parameters;
- task-language search as well as known-name search;
- project-curated recipes whose exact imports, code, and assertions run in the locked environment;
- upstream provenance and explicit unresolved-field reporting;
- a deterministic, reproducible extraction and evaluation pipeline.

The default search should follow DevDocs' useful-minimum principle. Functions, classes, methods, and properties form the default **Core APIs** index. Modules, constants, attributes, and enum members remain available through an explicitly selected **Every object** scope. This reduces cold-start cost and ranking noise without making the larger corpus inaccessible.

## Search-quality method

MiniSearch is appropriate for the product because it is designed for browser-local, as-you-type full-text search and supports exact, prefix, fuzzy, boosted-field, filtered, and serialized-index operation. Its result contract includes the matched terms, matched fields, and score, so the interface can truthfully explain why a record appeared. Sources: [MiniSearch overview](https://lucaong.github.io/minisearch/), [search options](https://lucaong.github.io/minisearch/types/MiniSearch.SearchOptions.html), and [search-result contract](https://lucaong.github.io/minisearch/types/MiniSearch.SearchResult.html).

The API regression benchmark contains known-item, qualified-name, typo, and task-language queries. Each query names one or more acceptable canonical targets before the ranker runs. A separate task benchmark queries every public task by its first curated synonym, falling back to its title, and requires the task to appear in the first three results. The reports include:

- mean reciprocal rank (MRR), which rewards the rank of the first relevant result;
- hit rate at 1 and 3, matching the product's compact result list;
- per-query first-relevant rank and warm worker search time.

NIST's TREC question-answering evaluation defines an individual reciprocal-rank score as the reciprocal of the first correct result's rank, or zero when no correct result is returned. This makes MRR a good fit for the product's “find one useful API quickly” task. Source: [NIST TREC QA evaluation data](https://trec.nist.gov/data/qa.html).

Both suites are project-authored regression evidence, not observed user behavior. The task queries are derived from the task records themselves. These checks prevent known failures and confirm self-retrieval, but cannot establish that either query distribution represents Python developers.

## Ranking implications

- Preserve the current structural order: exact terminal name, exact qualified name, terminal prefix, terminal substring, qualified-name substring, fuzzy name, parameter, then summary.
- Use MiniSearch's actual summary relevance score. Assigning every description match the same score discards the ranking signal and caused `load audio` to put generic Transformers methods ahead of `librosa.load`.
- Add a mild repeat-library penalty only for multi-term concept queries without a strong name match. This surfaces a general Pillow resize method among dozens of similarly documented Transformers processors while leaving known-item ordering unchanged.
- Return a `matchReason` derived from structural matching or MiniSearch's matched fields. Show it only when it adds information, such as “Matched description” or “Matched parameter.”
- Run all parsing and retrieval inside the existing Web Worker. MiniSearch explicitly identifies browser-local memory search as a way to remove request latency from reactive search.

## Offline and performance implications

Service workers can precache an application shell and respond with cached resources, but they also add startup work and cached data can become stale or be evicted. The small Core APIs index should be precached; the Every object index and detail shards should be cached only after request. Sources: [MDN Service Worker API](https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API) and [MDN PWA caching guide](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching).

Performance claims in public repository or release material must distinguish measured lab data from field data. Core Web Vitals are field metrics evaluated at the 75th percentile; a local Playwright or Lighthouse run is not equivalent. The accepted “good” thresholds are LCP at or below 2.5 seconds, INP at or below 200 milliseconds, and CLS at or below 0.1. Source: [Core Web Vitals threshold methodology](https://web.dev/articles/defining-core-web-vitals-thresholds).

## Accessibility implications

The search region, navigation, main content, and footer should remain semantic landmarks. WAI notes that landmarks help assistive-technology users understand and navigate page structure, while too many landmarks reduce their value. Source: [W3C WAI landmarks pattern](https://www.w3.org/WAI/ARIA/apg/patterns/landmarks/).

The existing native input, buttons, details/summary filters, status announcement, roving result focus, 44-pixel targets, forced-colors handling, and reduced-motion handling remain the baseline. Scope and result-type controls should use native radios, and the About library/version data should remain a semantic table.

## Portfolio evidence

Nielsen Norman Group's UX careers research reports that hiring managers expect finished designs or screenshots alongside process artifacts for design portfolios. Separate portfolio material should therefore show the accepted application and its evidence, not a decorative mockup. The study uses a convenience sample and does not claim population-level representativeness, so it is supporting guidance rather than universal truth. Source: [Nielsen Norman Group, User Experience Careers](https://media.nngroup.com/media/reports/free/UserExperienceCareers_2nd_Edition.pdf).

The `/about` route remains a short functional description and a generated library/version list so it does not compete with the lookup surface. The repository carries the architecture, verification method, generated regression reports, limitations, release workflows, and the unperformed human-evaluation protocol. Product captures belong in release or portfolio material only when they are generated from the accepted build.

## Repository and hosting architecture

GitHub recommends storing programmatically generated files outside Git, recommends individual objects no larger than 1 MiB, and enforces a 100 MiB single-object limit. The current generated catalog is about 132 MiB and its raw search asset is about 18 MiB, so committing the corpus would make the portfolio repository needlessly expensive to clone. Source: [GitHub repository limits](https://docs.github.com/en/repositories/creating-and-managing-repositories/repository-limits).

Vercel Hobby limits CLI source uploads to 100 MiB. The current static export is about 141 MiB, so it is not a reliable free release target without changing the corpus-delivery architecture. Source: [Vercel platform limits](https://vercel.com/docs/limits).

GitHub Pages permits a published site up to 1 GiB and a source repository with a recommended 1 GiB limit. A custom workflow can upload a prebuilt Pages artifact and deploy it with the official Pages actions. Sources: [GitHub Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) and [custom Pages workflows](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).

Release design:

- keep `public/catalog` and `catalog/.build` out of the public Git history;
- package the generated public catalog as a content-hashed GitHub Release asset;
- have CI and Pages workflows download that exact asset before test/build;
- deploy the static `out` directory with official Pages actions;
- support a repository subpath through one build-time base-path variable;
- keep the local full extraction path, lockfiles, catalog configuration, tests, benchmark definitions, and coverage logic in source.

If GitHub credentials or Pages permissions are unavailable, source initialization and workflow scaffolding can still be completed locally, but publication must be reported as blocked rather than implied.

## Validation boundary

Automated evidence can prove deterministic catalog construction, acceptance fixtures, execution of the curated recipes, retrieval regression, payload budgets, keyboard flows, static export, offline repeat access, and rendered accessibility checks. It cannot prove that representative developers prefer the tool or become faster with it. The repository includes a moderated protocol and an explicitly empty real-user evidence store for that next step.
