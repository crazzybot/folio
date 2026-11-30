# Contributing to Folio

Thanks for taking the time to help. Bug reports, ideas and pull requests are
all welcome.

## Reporting bugs and asking for features

- **Bugs** — open an issue with the *Bug report* form. Include your OS, Folio
  version (**Folio → About Folio**) and, if you can, a small Markdown file that
  shows the problem.
- **Features** — open an issue with the *Feature request* form before writing
  a large change, so we can agree on the approach first.
- **Security issues** — please don't open a public issue; see
  [SECURITY.md](SECURITY.md).

## Development setup

You need Node.js 20.19 or later (CI uses 24) and npm.

```bash
git clone https://github.com/crazzybot/folio.git
cd folio

# Desktop app (builds the frontend too)
cd desktop && npm install && npm start
```

For live-reload development of the desktop app, running the live demo
locally and the project's layout, see [docs/development.md](docs/development.md).

## Before opening a pull request

Run the same checks as CI for the parts you changed:

```bash
# frontend/
npm run lint && npx tsc --noEmit && npm test

# desktop/
npx tsc --noEmit && npm test

# packages/core/
npm run typecheck && npm test
```

A few things worth knowing:

- **Document IDs are part of links.** The scanner (`packages/core/src/scanner.ts`)
  is tested against `tests/fixtures/expected-scan.json`; IDs and titles must
  stay stable, since deep links and marks rely on them. If you change
  scanning rules, update the fixture deliberately.
- **Untrusted Markdown.** Documents may come from cloned repositories, so
  rendering and file serving are locked down (see
  "How Folio protects you" in [SECURITY.md](SECURITY.md)). Changes that loosen the HTML
  sanitizer, the CSP, the served file types or Electron's sandboxing need a
  clear reason in the PR.
- **Docs.** If you change behavior a user can see, add it to `CHANGELOG.md`
  under `## [Unreleased]`, and update the user docs in `docs-site/` when it
  ships. The README lists only the core features.

## Commit messages

We use [Conventional Commits](https://www.conventionalcommits.org/) with the
area as the scope, for example:

```
feat(desktop): open recent folders from the Dock menu
fix(frontend): keep scroll position when a document reloads
docs: explain the skipDirs setting
```

Keep pull requests focused on one change; small PRs get reviewed faster.

## Contributor License Agreement

Before we can merge your first pull request, you need to sign the
[Contributor License Agreement](CLA.md). You sign it once, from your pull
request: a bot posts a comment with a link, and the check passes when
you've signed.

The agreement says that you keep the copyright in your work, and that you
give the project a broad license to use it, including under licenses other
than MIT. Folio's code is released under the [MIT License](LICENSE), and your
contribution will always be available under the license Folio used when you
contributed it.

If you write the code for an employer, or your employment contract gives it
rights to code you write, check with your employer before you sign.

Bug reports, ideas and feedback don't need the agreement. Anything you
share in issues and discussions can be used freely to improve Folio.
