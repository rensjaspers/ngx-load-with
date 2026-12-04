# Contributing to ngx-load-with

Thanks for helping out! Please follow the [Code of Conduct](https://github.com/rensjaspers/ngx-load-with/blob/main/CODE_OF_CONDUCT.md).

## Issues

Search the [issue tracker](https://github.com/rensjaspers/ngx-load-with/issues) first. For a bug, include the Angular version and a minimal reproduction.

## Development

Use the Node.js version in `.nvmrc` (any version Angular supports works too).

```bash
npm ci
npm test            # unit tests in watch mode (Vitest)
npm run check       # what CI runs: format, lint, tests with coverage, build
```

The library lives in `projects/ngx-load-with`. Tests must keep 100% coverage.

To check the packed library in a fresh app for a supported Angular major:

```bash
npm run build
scripts/test-consumer.sh 21
scripts/test-consumer.sh 22
```

## Pull requests

1. Create a branch and make your change with tests.
2. Run `npm run check`.
3. Use [Conventional Commits](https://www.conventionalcommits.org/) in the Angular style (`fix: …`, `feat: …`). Releases and the changelog are generated from them by semantic-release. Mark a breaking change with a `BREAKING CHANGE: …` footer in the commit body; a `!` after the type alone does not trigger a major release.
4. Open a pull request against `main`.

## Releases

Every push to `main` runs semantic-release in CI. It publishes to npm through [trusted publishing](https://docs.npmjs.com/trusted-publishers) (GitHub Actions OIDC), so no npm token is stored in the repository. The trusted publisher on npmjs.com points at `rensjaspers/ngx-load-with` and the workflow file `ci.yml`; renaming that file breaks publishing until the setting is updated.
