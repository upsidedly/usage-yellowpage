# Product implementation contract

Status: updated for the reference-workflow release on 2026-07-15

## Product scope

AI Usage Yellowpage is a static, version-pinned reference for Python AI, data, scientific, and utility libraries. It supports two related jobs:

1. Find and confirm a public API from an approximate or qualified name.
2. Find a verified, copyable recipe from a task description and then inspect the APIs it uses.

The primary work surface is `/`. `/about/` contains a short description and the generated library/version list. Repository documentation carries the implementation, evidence, and release detail.

## Release outcomes

1. **Focused API lookup:** Core APIs contains functions, classes, methods, and properties. Every object lazy-loads modules, constants, attributes, and enum members.
2. **Task lookup:** the generated task asset contains at least 50 project-curated recipes with input, output, device, library, and API links.
3. **Executable recipes:** every task's imports, code, result variable, and assertions run in the locked Python environment with external network access blocked; HTTP recipes use loopback fixtures.
4. **Measured ranking:** checked-in API cases and the generated all-task suite fail when their declared targets miss the accepted rank.
5. **Explainable results:** non-obvious API and task matches state the matched field or reason.
6. **Repeat access:** saved and recent references persist locally, with no account or synchronization claim.
7. **Direct entry:** shareable URL state, an OpenSearch description, installable web metadata, and a local Visual Studio Code extension open the same search route.
8. **Freshness disclosure:** the manifest exposes package versions and the snapshot date. The first release is explicitly a baseline with no previous-version diff.
9. **Public release support:** license, notices, contribution rules, catalog packaging, CI, Pages deployment, feedback intake, and weekly read-only update reporting are present.
10. **Evidence limits:** project-authored regression queries are labeled as regression evidence. The real-user store remains empty until the published protocol is run.

## Product holes and implemented controls

| Hole | User consequence | Control | Acceptance evidence |
| --- | --- | --- | --- |
| Complete corpus overwhelms common APIs | Dynamic and secondary objects crowd out frequent references | Core API scope, canonicality weights, and lazy complete scope | ranking and scope tests |
| API names do not answer implementation questions | A correct function still leaves setup and composition work | verified task records with imports, code, constraints, and linked APIs | task execution and browser flows |
| Task terms can collide with API names | Results appear in an unhelpful order | hybrid worker ranking with explicit API/task modes | worker and task benchmark tests |
| Repeated lookup loses context | Developers repeat the same searches | local saved and recent references | storage unit and browser tests |
| Entry requires opening the home page first | Lookup has unnecessary navigation | URL query contract, OpenSearch descriptor, and VS Code commands | export and extension checks |
| Version claims become stale | A copied call may target a different package release | visible versions, snapshot date, and baseline/change asset | manifest and catalog tests |
| A bad result has no improvement path | Repeated failures remain private | structured issue link and validated candidate importer | feedback tests and importer check |
| Automated metrics can be mistaken for user outcomes | Usefulness claims become unsupported | empty evidence store and published evaluation protocol | repository assertions |

## Data and interaction contract

- API and task search execute in a dedicated Web Worker.
- The Core API and task indexes are precached. The complete API index and detail shards are cached after use.
- URL state preserves query, result type, scope, library filters, kind filters, task facets, and selection.
- API and task selections use separate IDs. Existing `symbol=` links remain valid; task links use `task=`.
- Saved/recent values remain local to the browser origin and are capped. Storage failure must not block search.
- Task copy actions use verified authored imports/code. API documentation remains upstream-derived; missing content remains unavailable.
- Search failures distinguish fatal initialization errors from recoverable optional-index or query errors.

## Extraction contract

Each library uses the discovery source declared in `catalog/catalog.toml`:

- version-checked official Sphinx inventories, followed by resolution in the pinned runtime; or
- configured public runtime namespaces discovered through `__all__` or non-underscore names.

Runtime inspection recovers signatures, overloads, class members, identities/aliases, and docstrings. Griffe parses runtime docstrings into structured sections. The extractor does not currently parse type-stub or package source files separately.

## Evidence policy

- Corpus, versions, task count, and snapshot date come from generated assets.
- API retrieval metrics come from predeclared project regression cases.
- Task retrieval metrics query every public task by its first curated synonym or title. They measure catalog self-retrieval, not an external query distribution.
- Recipe verification means the exact authored code and assertions executed in the locked environment with the declared fixtures.
- Timing is labeled with its environment and exclusions.
- No testimonials, usage counts, field performance data, or developer-study outcomes are shown without collected evidence.

## Release workflow

- Generated corpus files remain outside Git history and are delivered as a content-hashed GitHub Release asset.
- Full catalog and task execution use the macOS ARM Python 3.12.11 environment.
- Linux CI verifies the static application and downloaded accepted assets without resolving the Python extraction environment.
- The package-update workflow reports newer versions but cannot edit manifests, lockfiles, releases, or deployments.
- A later snapshot needs an accepted prior artifact before additions, removals, changes, or package diffs can be reported.

## Verification matrix

The mutation owner verifies API and task search, ranking gates, task execution, filters, URL restoration, saved/recent recovery, copy/share, feedback, OpenSearch, VS Code URL generation, offline repeat use, static export, and release packaging. Rendered checks cover representative mobile/tablet/desktop widths, both system themes, keyboard-only use, 200% zoom, forced colors, and reduced motion. Two consecutive clean relevant passes are required for acceptance.
