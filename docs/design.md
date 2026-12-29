# Design

The test kit of Leyyo, decided with the user on 2026-11-08.

## What was there

Leyyo was testable before the kit, but every test assembled the pieces itself:
`new Container({ classes })`, `container.$testOverride`, `new Lifecycle(...)`, `compileHandler(...)
.invoke(...)`, `MemoryHttpProvider.inject(...)`, `config.$testSet`, `logger.$testCapture()`,
`asl.$test(...)`, and six to eight `$testReset` calls at the end (about 70 of them across the
repositories). A forgotten one leaked state into the next test.

## Decisions

1. **One reset registry in `@leyyo/core`**: `testResets.register(name, reset)` when a module loads,
   `testResets.$testRun()` runs them all, the last registered first, and throws the failures
   together. The core registers its own (container, lifecycle, registry lock, config, settings,
   logger, providers, pipeline, ASL, correlation, languages, known PII, setup). The name stays
   `testResets`: production code calls `register`; only `$testRun` is test-only.

   Registered in `testResets` on 2026-11-08 (`@leyyo/core` 4.1.89): the pools, metrics,
   subscribers, listeners and workers of every area, the HTTP, WebSocket and gRPC servers (closed,
   then reset), grpc clients and health, entity-mono's context, repositories, hooks and stores, the
   ORM pools, the caller settings, `i18n` of `@leyyo/common-i18n`, the health of
   `@leyyo/app-infra`, and the assert and Zod validator of rule-mono, and the scheduler with its
   metrics.

2. **Runner-neutral kit with a Vitest subpath**: `@leyyo/test` asserts in the `node:assert` way
   (`testKit.assertFailure`, `testKit.assertSuccess` throw its `AssertionError`), so it works under
   any runner; `@leyyo/test/vitest` adds `useTestApp` and `mockOf`. No `expect` matchers: tests
   assert with `node:assert` (the leyyo `tst` rule).
3. **Area helpers stay in their areas**: the kit never depends on sql, cache, broker...; each area
   keeps its memory driver and helpers under its `/testing` export. A heavy helper (a container
   runner) may become a workspace of its own in that area (`@leyyo/sql-test`).
4. **The kit attaches for the application**: `attachGuard` (`prv.6.5`) skips the frames of
   `@leyyo/test`, so the kit attaches the in-memory HTTP server itself. It is on whenever the test
   loaded `@leyyo/server`, which needs a server for its controllers even when the test only calls
   them. The stand-in package of `dataSourceContractSuite` (test-t23, an attach from another
   package) runs its attach from code compiled under a file name of its own in the fixture's
   folder (`node:vm`, 2026-12-23, Claude's decision): with source maps on, a frame of the built
   fixture file is named by its source file (`src/vitest/fixtures/`), which is the kit's own
   folder and not the one registered (`dist/vitest/fixtures/`), so the attach passed as the kit's
   and the test failed under `npm run test:dist`.
5. **SQL in tests**: SQLite `:memory:` through the SQLite driver of leyyo/sql-mono, attached in
   `setup` (`SqlSqlite.create().configure({ file: ':memory:' }).attach()`); one line, so no helper.
   SQL a dialect of its own uses runs against the real container.
6. **Remotes in tests**: `remote: true` attaches `MemoryHttpClientProvider` of `@leyyo/http/testing`
   (2026-11-08), whose handler sends every request to the in-memory server; a remote of the service
   calls the service itself.
7. **Runs against real servers** (2026-12-23, site-33; the decisions below are Claude's, taken
   without the user): `vitestKit.useRealRun({ package, target, kind })` in a gated suite writes
   its line to `docs/real-runs.json` of the repository through `realRuns.record` (runner-neutral,
   in `@leyyo/test`).
   - **Off unless `LEYYO_REAL_RUNS=1`.** Weighed against always-on: the file is tracked, the
     server keys of a developer machine are set all the time, and every repository is checked many
     times a day (also by agents that stage only their own files), so an always-on write would
     leave a changed `docs/real-runs.json` in every repository every day, and a run of one test
     (`-t`, one file) would be recorded as the run of the package. The switch makes a line a
     deliberate record; CI simply never sets it, so no CI check is needed.
   - **One line per package, target, kind and day**, replaced by the next run of the day; lines of
     earlier days stay (the todo's append-only: the site keeps the newest line per package and
     target). The same outcome does not rewrite the file.
   - **Suites add up.** A package with several gated suites or files (document-mongodb has four)
     gets one line: the sum of the last result of each suite that ran that day, kept in
     `node_modules/.cache/leyyo-test/real-runs.json` (untracked in every repository). No run
     identity is needed for it, and running one file again changes only its own part.
   - **The count comes from Vitest's task tree** in an `aroundAll` of the suite (`pass` and `fail`
     states; a failed hook marks the suite). A skipped suite runs no hook, which is what keeps it
     from writing. It was an `afterAll` until 2026-12-24: Vitest runs the one registered first
     last, and none after one that throws, so a suite whose setup failed and whose own cleanup then
     tripped left no record, and six broken files of entity-mono on Couchbase counted as `pass`
     (test-t181). The hook carries the one `eslint-disable` of the file: Vitest 5 reads the second
     parameter as fixtures and takes only a destructuring pattern.
   - **A lock folder, not a merge**: workers are processes (forks), so the read-change-rename of
     the file is guarded by `mkdir` of `real-runs.lock` next to the state, waited for with
     `Atomics.wait` (a test file with fake timers cannot stall it), given up after 10 seconds and
     taken over when 30 seconds old. The lock holds a file named after its owner; a writer removes
     that file, then the folder only when it is empty, so neither a slow holder (test-t184) nor a
     second waiter that saw the same stale lock (test-t185) removes the lock of the next one. A
     holder stopped for more than 30 seconds still finishes its write: the worst outcome is one
     lost line.
   - `RealRunKind` and `RealRunResult` are literals (`lit`), registered in `src/literals.ts`.
   - Not done here: the other repositories do not call it yet (adoption is planned per repository).
8. **`vitestConditions` answers Node's own conditions** (2026-12-24, common-2070; Claude's decision):
   Vite's server conditions without `module` and with `module-sync`. Dropping `module` alone left a
   gap: Vite took the `node` file of `graphql` 17 (CommonJS) for the test, and Node its
   `module-sync` file (an ES module) for the packages in `node_modules`, two realms in one test.
   - `module-sync` follows `process.features.require_module`, as Node's own condition does.
   - The opposite, a config that keeps `module`, hides the gap: Vitest hands `ssr.resolve.conditions`
     to its workers as `--conditions`, so Node reads the bundler's file too. Such a test runs on a
     file no application loads, so this repository's own `vitest.shared.ts` moved to the kit.
   - test-t179 and test-t180 load small packages from a temp folder through a Vite server and through
     Node, and compare the files.
9. **`classes` is strict by default** (2026-12-29, test-191; Claude's decision; it replaces the
   opt-in `strict: true` of 2026-12-24): a test that lists its classes said what it wants to run, so
   a dependency it forgot fails the start and is named. Before, that held only for what a
   controller, host or policy reaches; for a service under test the failure waited for the first
   read, where code that catches errors hid it. `strict: false` stays for a class whose missing
   dependency the test never reaches.
   - Without `classes` nothing changes: that is the application as in production, its dependencies
     are the real ones on purpose, as with `imports: [AppModule]` of NestJS.
   - A warning for each real class such a test runs was weighed and left out: every end-to-end test
     would get it, for every class it did not replace, and the kit cannot tell a forgotten class
     from a wanted one.

## NestJS and the kit

| Need                | NestJS                                                        | Leyyo                                                                    |
| ------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Build an app        | `Test.createTestingModule({ imports, providers }).compile()`  | `testKit.app({ config, overrides })`; no modules to list                 |
| Replace a provider  | `overrideProvider(X).useValue(...)`, `overrideGuard/Pipe/...` | `overrides`, `app.override(...)`; a guard's callback `$testSetCallback`  |
| Mocks               | none built in; `useMocker` with `@golevelup/ts-jest`          | `vitestKit.mockOf(Class \| instance)`, `vitestKit.mockInPlace(instance)` |
| End to end          | a real port and supertest                                     | `app.inject(...)`: the same routes and pipeline, no port                 |
| One handler         | `new Controller(...)`, the pipeline skipped                   | `app.call(Controller, 'method', input)` through the whole pipeline       |
| Databases           | none; each team builds its own                                | the memory drivers of the areas (`setup`)                                |
| State between tests | a new module per test                                         | `stop()` runs every reset of every package                               |
| Errors              | none                                                          | `errorOf`, `assertFailure(outcome, ErrorClass, params)`, by class        |
| Logs                | none                                                          | `app.logs`                                                               |

## Velo (2026-11-18)

`@leyyo/test-velo` (`workspaces/velo`) is the example world of the samples, docs and tests: Velo,
a made-up bicycle shop chain. The leyyo rule `prd.8` says how it is used; the page every mention
of a brand links to is `docs/velo.md`. The lists are in the code (`places.ts`, `people.ts`,
`catalog.ts`); what was decided on the way:

- Cities and person names were proposed and approved by the user one by one, spread over
  countries, languages and scripts, each for what it tests. Brands, suppliers and models were
  approved as lists; branches, streets, reviews and colours were left to Claude under the same
  checks.
- Every name is checked against strong words in any language (sexual and vulgar words, insults,
  slurs; mild slang is no reason to drop a name) and searched on the web for real companies and
  products of the field.
- Dropped as real: the brand Bobbin (a British kids' bike brand), the suppliers Haakman
  Onderdelen B.V. (a Dutch Haakman company) and Southern Spoke Ltd (Southern Spokes in Dunedin),
  "Longcloud Wheelworks" (Wheelworks, a New Zealand wheel builder), the models Daisy (Glerc,
  Jamis) and Ocelote (Ocelot of Instinctiv and Bianchi), and the known models Orca, Marlin,
  Chameleon, Rockhopper, Larkspur, Orange and the brands Condor, Fuji, Mango, Lime, Puma, Frog.
  The branches Velo Nørrebro and Velo Fitzroy moved to Christianshavn and Footscray (Vélo 94 in
  Nørrebro, Velo Cycles near Fitzroy).
- Logos are icons without a name, except the chain's; the first Corvelli logo (three slanted
  stripes) was redrawn as a swallow, as stripes recall a sports brand.
- E-mail addresses are on `.example` (RFC 2606); phone numbers only in the North American range
  kept for fiction (555-0100 to 555-0199), other countries get none until a fiction range is
  known for them; IBANs use bank codes no bank uses; card numbers are Stripe's test numbers.
- The exchange rates of `veloCurrencies` are made up, so a test never depends on a market.
- Old tests move to the dictionary when they change for another reason; the docs and the tests
  with the FQNs of the old examples moved in one go on 2026-11-21.
