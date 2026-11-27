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
6. **Remotes in tests**: `remote: true` attaches `MemoryHttpClientProvider` of `@leyyo/http/testing`
   (2026-11-08), whose handler sends every request to the in-memory server; a remote of the service
   calls the service itself.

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
