# Contributing

## Setup

- Node: version in `.nvmrc`.
- pnpm: version in `package.json` `packageManager`.
- Docker: the pre-commit hook runs gitleaks in a container.

```bash
pnpm install
```

Local run: see `README.md`.

## Workflow

1. Every change has an Azure Boards work item.
2. Branch off `main`: `<type>/<work-item>-<slug>`, e.g. `feat/45012-pin-messages`.
3. Run the checks before pushing:

   ```bash
   pnpm lint
   pnpm test
   pnpm build
   ```

   After changing an `apps/<api>/openapi-definition.yml`, regenerate the types:
   `pnpm --filter @ogcio/api-types codegen`. CI fails on drift.
   Edits under `docs/wiki` must pass `pnpm wiki:check` (pre-commit runs it).

4. Open a pull request to `main` and fill the template.
5. A code owner approves; the Azure pipeline must pass.
6. Squash merge. The PR title becomes the commit on `main`.

## Commits and PR titles

[Conventional Commits](https://www.conventionalcommits.org), checked by commitlint.
Work item last.

```text
feat(citizen-portal): pin messages AB#45012
```

Scope: the app folder, e.g. `citizen-portal`, `messaging-api`.

Commit hooks (husky):

- `commit-msg`: commitlint.
- `pre-commit`: gitleaks secret scan, then `pnpm lint` and `pnpm wiki:check`.

## Releases

Merging to `main` deploys to dev.
release-please versions each app from `release-please/`. Merging its release PR tags `<app>-v*`; the tag deploys that app to prod.

## Maintainers

See `MAINTAINERS.md`.
