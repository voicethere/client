# Release guide — `@voicethere/client`

Tag-driven npm publish via [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) (`publish` job on `release/*` tag push).

## One-time setup

1. npm org **`@voicethere`** member with **read-write** publish rights (same as `@voicethere/agent` / `@voicethere/cli`).
2. Publishing uses npm trusted publishing (OIDC): a trusted publisher for `@voicethere/client` on npmjs.com points at this repo and the workflow file `ci.yml`. There is no `NPM_TOKEN` secret.

If publish fails with `404 Not Found - PUT @voicethere/client`:

- Check that the trusted publisher on npmjs.com names this repo and `ci.yml` exactly, and that the job has `id-token: write`.
- First publish can be done locally after `npm login` (org member): `npm publish --access public` from repo root on `main` after `npm run test:ci`.

## Release

```bash
git checkout main && git pull
# Bump CHANGELOG + package.json version if needed
git tag release/0.3.0
git push origin refs/tags/release/0.3.0
```

## Verify

```bash
npm view @voicethere/client version
npm view @voicethere/client exports
```
