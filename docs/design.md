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
   ORM pools, the caller settings, `texts` of `@leyyo/common-i18n`, the health of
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
   them.
5. **SQL in tests**: SQLite `:memory:` through the SQLite driver of leyyo/sql-mono, attached in
   `setup` (`SqlSqlite.create().configure({ file: ':memory:' }).attach()`); one line, so no helper.
   SQL a dialect of its own uses runs against the real container.
6. **Remotes in tests**: `remote: true` attaches `MemoryHttpClientProvider` of `@leyyo/http`
   (2026-11-08), whose handler sends every request to the in-memory server; a remote of the service
   calls the service itself.

## NestJS and the kit

| Need                | NestJS                                                        | Leyyo                                                                   |
| ------------------- | ------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Build an app        | `Test.createTestingModule({ imports, providers }).compile()`  | `testKit.app({ config, overrides })`; no modules to list                |
| Replace a provider  | `overrideProvider(X).useValue(...)`, `overrideGuard/Pipe/...` | `overrides`, `app.override(...)`; a guard's callback `$testSetCallback` |
| Mocks               | none built in; `useMocker` with `@golevelup/ts-jest`          | `vitestKit.mockOf(Class)`                                               |
| End to end          | a real port and supertest                                     | `app.inject(...)`: the same routes and pipeline, no port                |
| One handler         | `new Controller(...)`, the pipeline skipped                   | `app.call(Controller, 'method', input)` through the whole pipeline      |
| Databases           | none; each team builds its own                                | the memory drivers of the areas (`setup`)                               |
| State between tests | a new module per test                                         | `stop()` runs every reset of every package                              |
| Errors              | none                                                          | `errorOf`, `assertFailure(outcome, ErrorClass, params)`, by class       |
| Logs                | none                                                          | `app.logs`                                                              |
