# AI Usage Yellowpage design contract

## Intent

AI Usage Yellowpage is a public, high-frequency reference tool for developers who need to move from an approximate API name or task to an exact, versioned reference without leaving the keyboard. Its corpus deliberately spans AI frameworks, model-distribution tools, tokenization and tensor formats, data and scientific computing, media utilities, HTTP helpers, and commonly needed Python standard-library modules. The `/` route remains an uninterrupted product surface. The `/about/` route contains only a short description and the generated library/version inventory. Search responsiveness and documentation legibility outrank brand expression.

## Surface system

- Product register; deliberately minimal, flat ink-and-rule material model with no cards or elevation.
- System sans for interface copy and system monospace for signatures and identifiers; no font download.
- A 4px primitive spacing scale. Page gutters are 16px below 800px, 24px through laptop widths, and 32px at 1440px and above.
- The desktop workspace uses a 360px result column and a flexible detail column. Below 800px, one column is shown at a time.
- The About page uses the same flat system and a narrow reading measure. It does not repeat the repository's research or verification material.
- Controls are at least 44px tall. Every field, control, code block, and structural surface uses square edges; the interface has no shadows.
- Flat canvas, surface, ink, secondary ink, rule, selected, focus, success, warning, and error tokens are defined in `globals.css` for system-selected light and dark themes.
- Yellow communicates matches and current selection only. Blue is reserved for focus and links. State is never communicated by hue alone.
- Frequent search and keyboard actions are instant. Only hover/press color feedback uses a 100ms transition, and reduced-motion removes it.

## Component behavior

- Search is a labeled native input with result status announced separately.
- Core APIs is the default search depth. Every object is an explicit native-radio choice that lazy-loads modules, constants, attributes, and enum members and persists as `scope=all`.
- The persistent product descriptor, first-load guidance, and metadata state what the catalog contains, where it came from, and what opening a result provides.
- Library and kind filters use native multi-selectable checkbox controls.
- Results are native buttons in a list; Arrow Up/Down changes the active result, Enter opens it, Escape returns or clears, and `/` focuses search.
- Detail content converts common Markdown and reStructuredText literals into semantic paragraphs, lists, links, tables, and blockquotes without accepting upstream HTML.
- Signatures, examples, fenced code, parameter names, and return types use a lazy, Python-only Shiki bundle with system-selected light and dark themes. Search does not wait for the highlighter.
- Loading, empty, no-results, unavailable, offline, and retry states retain the query and filters.
- Non-obvious matches disclose the field or task term that produced the result.

## Evidence and public-release contract

- Corpus and coverage facts are read from generated catalog assets.
- Search-quality facts are generated from the checked-in 50-query API regression definition and the 51-record task catalog using the production rankers. Timing is labeled as a warm lab measurement.
- Human usefulness remains explicitly untested until the published evaluation protocol is run.
- Generated catalog JSON stays outside Git history and is distributed as a checksum-verified, content-hashed release asset.
- GitHub Pages builds supply the canonical site URL, repository base path, and source URL at build time.

## Verification contract

The critical path is: load catalog, type a fuzzy query, filter, open a result, read or copy a signature, share/reload the URL, and return to results. Verify this path at 320, 390, 768, 1280, and 1600 CSS pixels, in both color schemes, with keyboard-only input, reduced motion, forced colors, 200% zoom, and an offline repeat visit.
