# vimimin

Vimperator-like keyboard navigation for Firefox. Manifest V3 WebExtension.

## Features

- Vim-style scrolling and navigation
- Hit-a-hint link following (click, new tab, copy URL/text/markdown)
- Incremental in-page search
- Fuzzy tab / bookmark / history finder
- Per-tab enable/disable with toolbar icon feedback
- URL pattern blacklist

## Key Bindings

### Scrolling

| Key | Action |
|-----|--------|
| `j` / `k` | Scroll down / up |
| `h` / `l` | Scroll left / right |
| `gg` / `G` | Top / bottom of page |
| `Ctrl+d` / `Ctrl+u` | Half page down / up |
| `Ctrl+f` / `Ctrl+b` | Full page down / up |

### Hints

| Key | Action |
|-----|--------|
| `f` | Click link |
| `F` | Open in new tab |
| `;y` | Copy link URL |
| `;Y` | Copy link text |
| `;m` | Copy as markdown link |

### Yank

| Key | Action |
|-----|--------|
| `y` | Copy current URL |
| `Y` | Copy as markdown link |

### Search

| Key | Action |
|-----|--------|
| `/` | Start search |
| `n` / `N` | Next / previous match of the last search (`Escape` clears highlights) |

### Tabs

| Key | Action |
|-----|--------|
| `gt` / `gT` | Next / previous tab |
| `g0` / `g$` | First / last tab |
| `d` | Close tab |
| `u` | Restore closed tab |
| `t` | Fuzzy tab finder (`Ctrl+D` to close selected tab) |
| `b` | Fuzzy bookmark finder |
| `o` | Fuzzy history finder |
| `a` | Toggle bookmark for current page |
| `p` | Open clipboard URL in background tab |

### Navigation

| Key | Action |
|-----|--------|
| `H` | Go back |
| `L` | Go forward |
| `[[` | Previous page (pagination) |
| `]]` | Next page (pagination) |

### Other

| Key | Action |
|-----|--------|
| `r` | Reload page |
| `Shift+Escape` | Toggle extension on/off |
| `Escape` | Return to normal mode |

## Diagnostics

When keys stop working, press `Alt+Shift+D` to save a local diagnostic record
(no key characters, text or URLs are recorded). Export records from the options
page and see [docs/diagnostics.md](docs/diagnostics.md) for how to analyze them.

## Development

```bash
nvm use           # Node.js version is pinned in .nvmrc
npm install
npm run build     # Build to dist/
npm run dev       # Run in Firefox with live reload
npm test          # Run unit tests (vitest)
npm run test:e2e  # Run E2E tests (Playwright + Firefox, builds an E2E bundle)
npm run check     # Format check (Biome), lint (oxlint) and extension checks
npm run lint:ext  # Build and lint the extension package (web-ext)
npm run typecheck # Type check (src + e2e)
```

## Signing

Sign the extension for self-distribution (unlisted on AMO):

```bash
npx web-ext sign --source-dir=dist --channel=unlisted --api-key=<JWT issuer> --api-secret=<JWT secret>
```

API keys can be obtained from [AMO Developer Hub > API Keys](https://addons.mozilla.org/developers/addon/api/key/).

The signed `.xpi` file will be output to `web-ext-artifacts/`.

## Release

`main` only accepts pull requests that pass CI, so the version bump goes through a PR and the tag is pushed after it merges:

```bash
git switch main && git pull
git switch -c release/vX.Y.Z
npm version <patch|minor|major> --no-git-tag-version   # bumps package.json, package-lock.json and src/manifest.json
# in CHANGELOG.md, rename [Unreleased] to [X.Y.Z] - YYYY-MM-DD, add a new empty [Unreleased] and update the links
node scripts/release-notes.mjs vX.Y.Z                   # prints the release notes; fails on a version or changelog mismatch
git commit -am "chore: release vX.Y.Z"
git push -u origin release/vX.Y.Z                       # open a PR and merge it
git switch main && git pull
git tag vX.Y.Z && git push origin vX.Y.Z                # runs the Release workflow: version/changelog check, CI, AMO signing, GitHub release with the changelog section
```

## Requirements

- Firefox 142+. The extension targets the current Firefox release; the minimum version is raised whenever a newer API or manifest key is needed.
- Node.js (version pinned in `.nvmrc`)

## Notes

- `tslib` is listed as a devDependency because `playwright-webextext` depends on it at runtime but does not declare it in its own `dependencies`.
