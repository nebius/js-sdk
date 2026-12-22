# Contribution Guide

We appreciate your interest in contributing to the Nebius AI SDK. This guide explains the preferred workflow and common developer commands for working on this repository.

## 🐞 Reporting Issues

### Security Vulnerabilities

If you discover a security issue, report it promptly via the GitHub "Report a Vulnerability" tab:

[Report a vulnerability][new-security]

For more details on security policies see `SECURITY.md`.

### Bugs & Feature Requests

Before opening a new issue, search existing issues to avoid duplicates. If it's new, open an issue and include a short description, steps to reproduce (if a bug), and any relevant logs or test output.

File a new issue here: [Create issue][new-issue]

## 🛠️ Contributing Code

Typical contribution flow:

1. Open an issue to discuss the change (bugfix, enhancement, or API adjustment).
2. Fork the repository and create a feature branch for your work.
3. Implement your changes and add tests covering the behaviour.
4. Run the linter, formatter and tests locally.
5. Push to your fork and open a Pull Request (PR) against the main branch for review.

Small, focused PRs are easier to review. Describe the motivation and include links to related issues.

## 💻 Development setup (Node.js / TypeScript)

Prerequisites:

- Node.js 24 for development (`nvm use`); the package supports Node.js 22 through 26
- npm (or pnpm/yarn) available on PATH
- The npm install provides the `buf` CLI used by the build for protobuf generation

Quick start:

```bash
# clone and install
git clone --recurse-submodules git@github.com:nebius/js-sdk.git
cd js-sdk
nvm use
npm ci

# build generated artifacts and TypeScript
npm run build

# generate docs (optional)
npm run docs
```

If you prefer `pnpm` or `yarn` use the equivalent install command (`pnpm install` / `yarn install`).

Regenerating generated code:

Run `npm run generate` to regenerate `src/api/` from the protobuf definitions in `nebius-api/`. The build runs this command automatically. Change the generators in `scripts/` rather than editing generated files.

## 🧪 Testing

Write tests using Jest (the project uses Jest for unit tests). Run tests locally with:

```bash
npm test

# run a single test file
npx jest src/__tests__/path/to/test.file.ts
```

E2E tests require valid Nebius credentials and are not suitable for public CI by default, but they are available in the GitHub CI.

### Runtime dependency compatibility

Use one of these commands from the repository root. Each command starts with
`npm ci`, builds both module formats, runs the local test suites and tests the
packed SDK in a temporary project.

```bash
npm run test:dependencies -- earliest
npm run test:dependencies -- locked
npm run test:dependencies -- latest
```

- `earliest` installs the lower bound of each direct runtime dependency in
  `package.json`. Keep the lower bounds at published versions.
- `locked` uses the dependency tree in `package-lock.json`.
- `latest` updates direct runtime dependencies within their declared ranges.

The commands leave the selected dependencies in `node_modules`. Run `npm ci` to
restore the locked versions. Keep the lock file current. Raise a lower bound
only when the SDK needs a newer API or a fix. The minimum versions test
compatibility. Use current releases for new installations.

The minimum gRPC version has stream types compatible with Node.js. Day.js
1.8.36 exports the duration type used in SDK declarations. Long 5.3.2 fixes
decoding of 64-bit values from `bigint`. The `node` condition in `tsconfig.json`
selects the Node.js declarations for YAML 2.0 in the CommonJS build.

To test an existing build, run `npm run test:consumer`. This command uses
`npm pack` and installs the archive with the same direct runtime versions as
the local SDK. The consumer compiles and runs CommonJS and ECMAScript modules
with TypeScript 6 and 7. It checks declaration files and uses only public SDK
imports. It needs access to the npm registry.

## 🔍 Code quality, linting & formatting

Use the project's npm scripts to check and fix style issues:

```bash
# lint
npm run lint

# fix lint issues
npm run lint:fix

# format with Prettier
npm run format

# check formatting
npm run format:check
```

If the repository uses git hooks (e.g. Husky), ensure they are installed in your environment. If unsure, run the lint/format commands before committing.

## Pre-commit & CI

Run the same linting/format/test commands locally that CI runs. This reduces PR churn and helps CI pass on the first run.

## Troubleshooting & notes

- Generated code in `src/api/` is authored by generator scripts. Avoid editing generated files by hand.
- If types or generated clients are missing, run `npm run generate`.
- For API docs, run `npm run docs` and open `docs/index.html`.

[issues]: https://github.com/nebius/js-sdk/issues
[new-issue]: https://github.com/nebius/js-sdk/issues/new/choose
[new-security]: https://github.com/nebius/js-sdk/security/advisories/new
