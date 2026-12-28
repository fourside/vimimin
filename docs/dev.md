# Development Guide

## Commands

```bash
npm run build        # esbuild → dist/ (content.js, background.js, options.js, options.html, manifest, icons)
npm run dev          # live-reload dev server with web-ext + Firefox
npm run check        # biome format check + oxlint + scripts/check-extension.ts
npm run format       # biome format and organize imports (writes files)
npm run lint         # oxlint only
npm run lint:ext     # build, then web-ext lint with warnings as errors
npm run typecheck    # tsc (src + e2e)
npm run knip         # detect unused files, exports and dependencies
npm test             # vitest run
npm run test:e2e     # playwright test (builds with the E2E flag automatically)
npm run test:watch   # vitest watch mode
```

Run a single test file: `npx vitest run src/core/mode.test.ts`
Run a single E2E spec: `npm run test:e2e -- e2e/scroll.spec.ts` (builds with the E2E flag first)

## Architecture

Three entry points bundled by esbuild (IIFE, target firefox142):

- **`src/content/`** — Content script injected on all pages. `controller.ts` owns the mode state and dispatches actions; `actions/` holds the DOM-side implementations.
- **`src/background/`** — Background script. Handles tab, bookmark and history operations, per-tab enabled state (session storage), blacklist checks (local storage), and toolbar icon updates.
- **`src/options/`** — Options page: user config (keymap / siteinfo JSON) and diagnostics.
- **`src/core/`** — Pure logic with no DOM or browser API dependencies, unit-tested alongside each module.
- **`src/shared/`** — Code used by more than one entry point: content↔background message types and validation (`messages.ts`), `isObject` guard.
- **`src/ui/`** — DOM-creating UI components (hint overlay, search bar, finder modal).
- **`src/core/diag/`** — Diagnostic event schema, bounded log, sanitization and retention (pure). Wired in by `src/content/diag.ts`, `src/background/diag.ts` and the options page. See [diagnostics.md](diagnostics.md).
- **`src/types/`** — Hand-written declarations for the `browser.*` APIs used and Firefox-only DOM properties.

### Key patterns

**Actions:** `core/actions.ts` maps every action name to what it does (`page`, `hint`, `search`, `finder`, `background`). `ActionName` is derived from that table, keymap values are `ActionName`, and the controller dispatches with one `switch` on the action kind. Page actions are an exhaustive record in `content/actions/page-actions.ts`.

**Modes:** `core/mode.ts` defines `ModeState` (normal / insert / hint with its session / search with its session) and `nextState()`. A hint or search mode always carries its session, so a mode without a session cannot exist. Tab, bookmark and history finders are `FinderSession`s (sources in `FINDER_SOURCES`) that reuse the search mode.

**Messages:** `ContentMessage` is a union; `isContentMessage` validates through a per-type table keyed by message type, so adding a type without a validator is a type error. Content and options send through `sendToBackground`, which types the request; responses arrive as `unknown` and are narrowed with guards.

**Config:** `parseConfig` drops invalid keymap / siteinfo entries and returns them as issues. The options page refuses to save with issues; content scripts apply the valid part.

**Key handler:** Supports multi-key sequences (e.g. `gg`, `;y`) with a 300ms timeout to resolve ambiguity. Special notation: `<C-d>` for Ctrl+D.

## Formal models

`spec/` holds [Quint](https://quint-lang.org/) models of protocols that span asynchronous contexts:

- `spec/enabled_state.qnt`: the per-tab enabled state shared by the content script, the background script, `storage.session` and the toolbar icon.
- `spec/diag_purge.qnt`: turning diagnostics off, across the options page, the live recorders and the log keys in `storage.local`.

```bash
npx @informalsystems/quint run --main=allowedSite --invariant=consistent spec/enabled_state.qnt
```

`quint run` samples random executions; it reports a violation it finds but proves nothing when it finds none.

`spec/hint_labels.dfy` is a [Dafny](https://dafny.org/) proof about hint labels: `GenerateLabels` and `FilterLabels` mirror `src/core/hint-label.ts` and `src/core/hint-filter.ts`, and the lemmas prove that typing hint keys selects exactly the typed label and ends the hint mode within the label length. `spec/hint_labels.conform.mjs` compares the TypeScript with the proof compiled to JavaScript.

```bash
dafny verify --standard-libraries spec/hint_labels.dfy
dafny translate js --standard-libraries --include-runtime spec/hint_labels.dfy -o out/hint_labels
node spec/hint_labels.conform.mjs out/hint_labels.js   # needs bignumber.js next to it
```

Changing either TypeScript file means updating the mirrored Dafny code and re-running both.

`spec/ldrize.smt2` checks `findItemScroll` (`src/core/ldrize.ts`) with an SMT solver: when items are stacked in DOM order, "next" and "prev" pick the nearest item, and none is skipped while each is taller than the threshold. Each `check-sat` is preceded by its expected result.

```bash
z3 spec/ldrize.smt2
```

## Conventions

- Unit tests are co-located: `foo.test.ts` next to `foo.ts` in `src/`
- E2E tests in `e2e/` using Playwright + `playwright-webextext` on real Firefox (headless)
- Formatting by Biome (spaces, double quotes); linting by oxlint (`.oxlintrc.json`), which forbids type assertions other than `as const`
- Build copies `src/manifest.json`, `src/options/index.html` and `src/icons/` into `dist/` (not bundled by esbuild)
- Node.js version is pinned in `.nvmrc`
