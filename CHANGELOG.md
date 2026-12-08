# Changelog

All notable user-facing changes to vimimin are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.5.0] - 2026-12-08

### Changed

- Firefox 142 or later is required.
- User config: the options page rejects keymap entries with unknown action names and keymap modes other than `normal` (bindings for other modes never had an effect). When stored config contains invalid keymap or siteinfo entries, only those entries are ignored; previously one invalid entry discarded the whole config.
- The manifest declares that the extension collects no data.
- In-page search is faster on pages with many text nodes.

### Fixed

- Disabling vimimin from the toolbar icon now closes open hints, the search bar and finders, and drops a half-typed key sequence, as `Shift+Escape` already did.
- A malformed stored diagnostic record no longer breaks the diagnostics list on the options page.
- Creating a diagnostic record with a non-finite number of minutes is rejected.
- Copied Markdown links (`Y`, `;m`) escape backslashes and collapse line breaks in the link text, so the link no longer breaks.
- Search highlights land on the matched characters in text where lowercasing changes length (e.g. "İ").

## [0.4.0] - 2026-12-06

### Added

- Local diagnostics: key handling events are recorded in browser storage (no key characters, text or URLs), `Alt+Shift+D` saves an incident, and the options page can enable or disable recording, create records retroactively, export them as JSON and delete them. Private windows are never recorded.

### Fixed

- Keys stopped working until `Escape` after the focused input was removed from the page.
- A focused checkbox, radio button, button or select no longer disables key bindings; inputs inside shadow DOM (including closed shadow roots) are recognized as editable.
- Shifted sequences (`g T`, `g $`, `; Y`) resolve, and Alt/Meta combinations are left to the browser (`Cmd+D` no longer closes the tab).
- LDRize `j` / `k` move to the next or previous item instead of re-selecting the current one.
- Finders no longer get stuck in search mode when loading the list fails, a response arrives after cancelling, or focus moves elsewhere.
- `n` / `N` repeat the last search after the search bar is closed, and `Escape` clears the highlights.
- `Enter` that commits IME composition no longer triggers search or finder actions.
- The enabled state no longer diverges between the page and the toolbar icon.
- `p` reads URLs copied in other apps or origins without Firefox's paste prompt (requires the `clipboardRead` permission).

## [0.3.1] - 2026-03-16

No user-facing changes.

## [0.3.0] - 2026-03-16

### Changed

- LDRize centers the target item in the viewport instead of scrolling it to the top.

## [0.2.0] - 2026-03-12

First release.

### Added

- Vim-style scrolling: `j` / `k` / `h` / `l`, `gg` / `G`, `Ctrl+d` / `Ctrl+u`, `Ctrl+f` / `Ctrl+b`.
- Hint mode: click (`f`), open in new tab (`F`), copy link URL / text / Markdown (`;y` / `;Y` / `;m`).
- Incremental in-page search (`/`, `n`, `N`).
- Tab operations (`gt` / `gT`, `g0` / `g$`, `d`, `u`) and a fuzzy tab finder (`t`, `Ctrl+D` closes the selected tab).
- Fuzzy bookmark and history finders (`b`, `o`) and bookmark toggle (`a`).
- Copy the current URL or a Markdown link (`y`, `Y`), open a URL from the clipboard (`p`), reload (`r`), back / forward (`H` / `L`), previous / next page (`[[` / `]]`).
- LDRize item-by-item `j` / `k` on supported sites.
- Per-tab enable / disable with `Shift+Escape` or the toolbar icon, with icon feedback, and a URL pattern blacklist.
- Options page for a custom keymap and LDRize siteinfo.

[Unreleased]: https://github.com/fourside/vimimin/compare/v0.5.0...HEAD
[0.5.0]: https://github.com/fourside/vimimin/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/fourside/vimimin/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/fourside/vimimin/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/fourside/vimimin/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/fourside/vimimin/releases/tag/v0.2.0
