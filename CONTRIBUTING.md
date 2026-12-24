# Contributing

A Leyyo monorepo (the leyyo `mon` rules). Its packages live in `workspaces/<folder>` and share one
version; the root `workspaces` field lists them in build order. The developer tools (bump, commit,
publish, banner) come from the global leyyo CLI (`npm i -g @leyyo/cli-runner`); nothing a CI runs
needs it.

## Dependencies

- `@leyyo/core` comes from the registry; it is a peer dependency of every package, and a dev
  dependency for its own tests, at 2.0.111 or later: the version with `testResets` and with the
  idle connections of `connections` that the lazy part of `dataSourceContractSuite` reads.
- `@leyyo/server`, `vitest` and `vite` are optional peer dependencies of `@leyyo/test`: the kit
  loads `@leyyo/server` only when the test loaded it, and only `@leyyo/test/vitest` imports
  `vitest` and `vite` (`vitestConditions` reads Vite's `defaultServerConditions`).
- `@leyyo/doc` is an optional peer dependency of `@leyyo/test` (a dev dependency for its tests):
  a factory of `defineFactory` with `type` and no `build` loads it at its first record (`require`
  of the ES module, so `make()` stays synchronous) for `sampleOf`.
- The kit never depends on an area (sql, cache, broker...). An area brings its own test helpers
  under its `/testing` export and registers its resets in `testResets`.
- The shared suites of `@leyyo/test/vitest` (`guardSuite`, `dataSourceContractSuite`) know no area
  either: the test gives them the package, or the pool, setups, host and parts of an area. Their
  own tests run them against fakes in `test/fixtures/` (`fake-source.ts` is a small data source
  area); `src/vitest/fixtures/attacher.ts` ships with the package as the stand-in package of the
  attach-guard check.
- A new package with a process-wide state registers its `$testReset` in `testResets` in the same
  file, right after the instance.
- Inside this repository packages resolve to their source through the `@leyyo/test-mono`
  condition (tsconfig `customConditions`, Vitest `resolve.conditions`), in builds to `dist/`.
  `vitest.shared.ts` takes the conditions from `vitestConditions` by its source path, so the tests of
  the kit run under the conditions it gives the other repositories.

## Code

English, JSDoc on every export, `.ts` extensions in relative imports, `import type`, full
strictness, no `any`, standard TC39 decorators, `@leyyo/core` imported first.

- `@leyyo/test` attaches the in-memory HTTP server for the application: `attachGuard` of
  `@leyyo/core` lets it (`prv.6.5`). It attaches nothing else; the memory drivers of the areas are
  attached by the test in `setup`.
- The runner-neutral part asserts nothing: it answers values (`errorOf`) that any runner checks.
  Matchers and mocks live in `@leyyo/test/vitest`.

## Tests

- Vitest; tests live in each package's `test/` folder as `*.test.ts`, named by their id
  (`[test-t12] ...`, numbers from `commands/next-id.cjs` of leyyo/common-mono).
- `describe`/`test` are imported from `vitest` (never `it`); assertions use `node:assert`
  (`import { strict as assert } from 'node:assert'`), and `testMatch` of `@leyyo/core/testing`
  where it has no form (`same`, `like`, `error`, `anyOf`, `text`, `someOf`). Never Vitest's
  `expect`; ESLint asks for `test` and for an assertion in every test.
- Test runs are quiet: test workers write nothing to stdout (`vitest.setup.ts`).

## Before committing

`npm run check` must pass. Packages version on their own: every commit raises the version of each
package it changes and leaves the others as they are. Stage the files (`git add`), then
`leyyo commit "<message>"` raises the build number of the changed packages when needed
(`leyyo bump minor -w <workspace>` and the like for a bigger step). The pre-commit hook
(`leyyo guard`) refuses a commit that leaves a changed package at its version in `HEAD` or moves the
version of a package that did not change.
