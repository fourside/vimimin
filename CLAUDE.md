# vimimin

Firefox WebExtension (Manifest V3) providing Vimperator-like keyboard navigation.

## Conventions

- A new dependency with install scripts fails `npm install` (`.npmrc` `strict-allow-scripts`) until approved: `npm install-scripts approve|deny <pkg>`
- After changing any `uses:` in `.github/workflows/`, regenerate `.github/workflows/actions.lock` with `gh actions-lock` (extension `github/gh-actions-lock`)
