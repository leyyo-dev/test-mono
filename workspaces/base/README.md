<!-- prettier-ignore-start -->
<!-- banner:start -->
```text
   ░██                        ░██
   ░██                        ░██
░████████░███████  ░███████░████████
   ░██  ░██    ░██░██         ░██
   ░██  ░█████████ ░███████   ░██
   ░██  ░██              ░██  ░██
    ░████░███████  ░███████    ░████
```
<!-- banner:end -->
<!-- prettier-ignore-end -->

🟩 leyyo
🟩 testing
🟩 stable

🟦 typescript

🟥 x-be-component
🟥 x-mr-child

Stability: stable — follows semantic versioning from 1.0.

# @leyyo/test

The test kit of Leyyo: a started application for a test, providers replaced, endpoints called
through the whole pipeline without a server, requests to an in-memory HTTP server, captured logs,
errors checked by their class, and one reset of every state of every package.

```ts
import { describe, test } from 'vitest';
import { NotFoundError } from '@leyyo/core';
import { testKit } from '@leyyo/test';
import { vitestKit } from '@leyyo/test/vitest';

describe('orders', () => {
  const repo = vitestKit.mockOf(OrderRepo);
  const app = vitestKit.useTestApp({
    config: { ORDERS_CURRENCY: 'TRY' },
    overrides: [{ key: OrderRepo, provider: { useValue: repo } }],
  });

  test('[orders-t1] a missing order is a 404', async () => {
    repo.find.mockReturnValue(undefined);
    const result = await app().call(OrderController, 'get', { id: 'x' });
    testKit.assertFailure(result, NotFoundError, { entity: 'order' });
    testKit.assertFailure(await app().inject({ method: 'GET', path: '/orders/x' }), NotFoundError);
  });
});
```

## `testKit` (runner-neutral)

- `testKit.app(options)`: builds and starts an application; `stop()` stops it and runs every reset.
  - `config`: raw values by key, the only config source (no environment variables).
  - `settings`: values by settings FQN and field, loaded as a settings server, so they pass the
    types and validators of their `@Settings` classes; a refused value stops the start.
  - `overrides`: `{ key, provider }` pairs (`useValue`, `useClass`, `useFactory`) applied before
    the start.
  - `setup()`: runs before the start; attach the memory drivers of the areas here
    (`GraphdbMemory.create().attach()`).
  - `http`: the in-memory HTTP server of `@leyyo/server`, attached by the kit; on when the test
    loaded `@leyyo/server`, `{ contextPath }` for the first path segment, `false` for none.
  - `remote: true`: every outgoing request (`HttpClient`, the remotes) goes to the application's
    own in-memory server through `MemoryHttpClientProvider` of `@leyyo/http/testing`, so a remote of the
    service calls the service itself; needs `http`. A call ends at its timeout or its signal,
    also while the server has not answered or its stream does not end (`GatewayTimeoutError`
    for the timeout); a JSON body that does not parse reaches the server as text.
  - `classes`: a container and a lifecycle of its own that see only these classes; list the hosts
    too (`HttpServerHost`). A dependency the test gave neither in `classes` nor in `overrides`
    fails the start with `leyyo.core.di.no-provider`, naming the class and the accessor that needs
    it, as NestJS's testing module fails for a provider it was not given (test-t188, test-t189).
    Without `classes` the application uses the global ones, as in production: every class the file
    loaded is the real one unless `overrides` replaces it (test-t193), so a unit test lists its
    `classes` and an end-to-end test does not:

    ```ts
    const app = vitestKit.useTestApp({
      classes: [OrderService],
      overrides: [{ key: OrderRepository, provider: { useValue: orders } }],
    });
    ```

  - `strict`: with `false` an application of `classes` starts also when a service that no
    controller, host or policy reaches misses a dependency; the first read of it fails then, and
    code that catches the error hides it (test-t192). On by default with `classes`; `strict: true` without them is `leyyo.test.strict-without-classes`
    (test-t190).
  - `captureLogs`: the log lines go to `app.logs` instead of the console; on by default. The
    capture begins before the start, so `app.logs` also holds the lines written while the
    application starts (the warning of a `.native` override, "A knex shares a SQL connection").
    Read them there, not through `logger.$testCapture()` of `@leyyo/core`: every call of it
    begins a new capture in a new array. Called before `testKit.app(...)`, the kit's capture
    replaces it and its array stays empty; called after, its array sees only the lines from then
    on, and `app.logs` gets no more lines.
- The application: `get(key)`, `override(key, provider)` (the next resolution gets it; instances
  that took the old one keep it), `call(Controller, 'method', input, { correlationId, values, prepare })`
  (in a context of its own; `values` are `[token, value]` pairs, e.g. `[ctx.tokens.tenantId, 't1']`;
  never throws: an error result; test-t88; the body of a success is typed as the method returns
  it, so `if (result.ok) result.body.total` needs no cast, test-t161), `inject({ method, path, query, headers, body })` (a request to the in-memory HTTP server; the
  reply is an `HttpReply`: `status`, `headers` (the names as the server writes them: `ETag`,
  `Correlation-Id`) and `body`, the error object of a failure too, while `call` answers `ok` and
  `body`, and `status` only on a failure; an object `body` is sent as `application/json`, read as strictly as over
  the network, so `"100"` is no number), `run(fn, { correlationId, values })`,
  `inCall(fn)` (runs `fn` as a call, so call-scoped instances get `complete`, `fail` and `release`),
  `logs`, `stop()` (it puts every state back, also when the stop of the lifecycle fails).
- `testKit.errorOf(outcome)`: the error of a failed call, of a reply of 400 or more (revived by
  its name; the `HttpError` of its status when the body is no error, so an empty 500 fails
  `assertSuccess` too) or of a thrown value, as its class; `undefined` for a success.
- `testKit.assertFailure(outcome, ErrorClass, params?)`: the outcome failed with an error of that
  class (or of its name, when revived from a reply) whose params hold at least `params`;
  `testKit.assertSuccess(outcome)`: it did not fail. Both throw the `AssertionError` of
  `node:assert`, so they work under any runner.
- `testKit.reset()`: every reset registered in `testResets` of `@leyyo/core`.
- `testKit.httpServer(handler)`: a fake HTTP server on `127.0.0.1` and a free port, for a client
  under test. Every request is read (`method`, `url`, `path`, `query`, `headers`, `text`, and
  `body` parsed as JSON, the text when it is no JSON) and kept in `server.requests`. The handler
  answers `{ status, headers, body }` (text and bytes as they are, anything else as JSON), or
  writes through `response` itself and answers nothing (a stream, a connection broken halfway); a
  handler that throws is a 500 with its message. `server.url`, `server.close()` (ends the open
  connections too).
- `testKit.tempFolder(files)`: a new folder in the system's temp folder with the files in it
  (`{ 'templates/order.html': '...' }`, text or bytes); `folder.path`, `folder.pathOf(file)`,
  `folder.write(files)`, `folder.remove()`. A path that leaves the folder is refused
  (`leyyo.test.file-outside`).
- `testKit.tempRoot(repo)`: the temp folders of a repository's tests (`leyyo-test-<repo>-XXXXXX`):
  `prefix`, `create(outer)`, and `sweep(outer)`, which removes those left a day ago or earlier.
- `testKit.until(check, { timeoutMs, intervalMs })`: waits for what arrives later (a message
  consumed, a job run) instead of a loop of the test's own; asks `check` every 10 ms until it
  returns a truthy value and gives it. A throw counts as not yet; past `timeoutMs` (5000) it fails
  with `leyyo.core.testing.until-timed-out` (`testTool.until` of `@leyyo/core/testing`):
  `const job = await testKit.until(() => sent.find((m) => m.to === 'ada@velo.app'));`

```ts
const server = await testKit.httpServer((request) =>
  request.path === '/v1/chat' ? { body: { id: 'c1' } } : { status: 404 },
);
// ... the client under test calls server.url ...
testMatch.like(server.requests[0]?.body, { model: 'x' }); // testMatch of @leyyo/core/testing
await server.close();
```

## Model factories: `defineFactory`

A factory per entity builds valid records with fake values, with states, for tests and demos
(Laravel's model factories):

```ts
import { defineFactory } from '@leyyo/test';

const orders = defineFactory<Order, 'paid' | 'trashed'>({
  build: ({ index, sequence }) => ({ id: `o-${sequence}`, total: 10 * index, status: 'open' }),
  states: {
    paid: (order) => ({ ...order, status: 'paid' }),
    trashed: (order) => ({ ...order, deletedAt: new Date() }),
  },
  persist: (records) => repo.insertMany(records), // optional, for create()
});

orders.make(); // one record, not saved
orders.count(10).state('paid').make(); // ten
await orders.count(3).create(); // built, then saved through persist in one call
orders.make({ total: 99 }); // overrides win last
orders.make((order, { index }) => ({ total: order.total + index })); // or a function of the record
```

- `build({ index, sequence })`: `index` is the place of the record in its call (from 0),
  `sequence` counts the records of the factory across all its calls (from 1).
- `count(n)`: `make()` and `create()` answer an array (also for `count(1)`); without it one
  record. A count that is no whole number of 0 or more is `leyyo.test.factory.count-invalid`.
- `state(...names)`: the states apply in the order named, also over several `state` calls; an
  unknown name is `leyyo.test.factory.state-unknown`.
- Overrides (an object, or a function of the built record answering the values) are merged
  shallowly after the states.
- `create(overrides)`: needs `persist` (`leyyo.test.factory.persist-missing`, nothing built);
  answers the built records.
- Every step answers a new builder; the factory and a kept builder (`const paid = orders.state('paid')`)
  stay reusable.
- The sequence starts at 1 again with `orders.$testReset()` and with the resets of `testResets`
  (`testKit.reset()`, `app.stop()`): every factory is registered under `leyyo.test.factories`.
- `type` instead of `build`: the records are `sampleOf` of `@leyyo/doc` (an optional peer
  dependency, loaded at the first record; `leyyo.test.factory.doc-missing` without it), a DTO
  class or its FQN, seeded with the sequence so every record has other values:
  `defineFactory({ type: CustomerDto }).count(3).make({ age: 7 })`. Neither `build` nor `type` is
  `leyyo.test.factory.build-missing`.

## `@leyyo/test/vitest`

Needs `vitest` (an optional peer dependency). Its shared suites define their tests with `test` and
assert with `node:assert` and `testMatch` of `@leyyo/core/testing`, never `it` or `expect` (test-t156).

- `vitestKit.useTestApp(options)`: starts the application before the file (`per: 'test'`: before
  every test) and stops it after; the returned function answers the running one.
- `vitestKit.mockOf(Class | instance, values?)`: a new mock object: every method of the class
  (or of the instance and its prototype chain, for an instance whose class is not exported) as
  `vi.fn()`, an `async` one answering a resolved `undefined`; getters and `accessor`s as
  properties answering `undefined`. `values` starts members: a function becomes the
  implementation of the member's `vi.fn()`, anything else its value.
- `vitestKit.mockOf<Interface>(undefined, values?)`: a mock by the interface alone; every member
  read is a `vi.fn()`, made once; `then` never is, so the mock is not a promise (test-t143).
- `vitestKit.mockInPlace(instance, values?)`: mocks the members of the live instance itself, for
  code that imports it (`slugTool`) instead of receiving it, and puts the originals back when the
  test ends. Inside a test or a `beforeEach` only; a frozen instance is
  `leyyo.test.mock-locked`.
- `vitestKit.httpServer(handler)`, `vitestKit.tempFolder(files)`: the helpers of `testKit`,
  closed and removed when the test ends, also when it fails. Inside a test or a `beforeEach` only
  (`leyyo.test.outside-test` elsewhere, before anything is made).
- `vitestKit.useHttpServer(handler)`: one server for the tests of the file (or `describe`), started
  before them and closed after; the returned function answers it.
- `vitestKit.useTempRoot(import.meta.url, env?)`, in a repository's `vitest.setup.ts`: every test
  file gets a temp folder of its own as `os.tmpdir()`, removed with all it holds when the file
  ends; the folders a run cut short left behind are swept first. `env` points variables to
  folders inside it (`{ NODE_COMPILE_CACHE: 'node-compile-cache' }`).
- `vitestKit.useRealRun({ package, target, kind })`: the suite that needs a real server records
  its run in `docs/real-runs.json` of the repository; see "Runs against real servers" below.

With `per: 'file'` (the default) the tests of a file share one application: an `override(...)`
and the captured `logs` of one test stay for the next; use `per: 'test'` when that matters.
Leyyo exports an instance typed by its interface (`export const slugTool: SlugTool = new
SlugToolImpl()`), with its class unexported; `mockOf` takes that instance, and `mockInPlace`
replaces its members where the code under test imports it:

```ts
import { slugTool } from '../src/slug-tool.ts';

test('[orders-t2] a taken slug gets a suffix', async () => {
  const slugs = vitestKit.mockInPlace(slugTool, { separator: '_' });
  slugs.isTaken.mockResolvedValueOnce(true);
  vi.spyOn(slugs, 'made', 'get').mockReturnValue(3); // a readonly property of the interface
  // ... the code under test calls slugTool; the original is back after the test
});
```

Fields that hold values (not functions) are left out of the mock unless `values` gives them; a
mock by the interface alone knows no member, so its values come only from `values`.

### Runs against real servers: `vitestKit.useRealRun(run)`

A suite that needs a real server runs only when its keys are set (`testTool.envOf(...)`,
`describe.skipIf(...)`). It says once what it runs against, first in its `describe`; after the
suite its line is in `docs/real-runs.json` at the repository root (the monorepo root above the
workspace), from which the site builds the "Last real run" of every package:

```ts
import { vitestKit } from '@leyyo/test/vitest';

const url = testTool.envOf('DOCUMENT_COUCHBASE')['url'];

describe.skipIf(url === undefined)('Couchbase server', () => {
  vitestKit.useRealRun({
    package: '@leyyo/document-couchbase',
    target: 'Couchbase Server 8.0.3 (couchbase/server:8.0.3)',
    kind: 'container',
  });
  // ... the tests
});
```

```bash
LEYYO_REAL_RUNS=1 npm test
```

```json
{
  "runs": [
    {
      "package": "@leyyo/document-couchbase",
      "target": "Couchbase Server 8.0.3 (couchbase/server:8.0.3)",
      "kind": "container",
      "date": "2026-12-23",
      "result": "pass",
      "tests": 39
    }
  ]
}
```

- **Off unless switched on**: nothing is written without `LEYYO_REAL_RUNS=1` (or `true`), so the
  daily `npm run check` of a machine whose server keys are always set, and a CI, leave the tracked
  file alone. Switch it on for the run that is meant to be the record: the whole suite, not one
  test picked with `-t` (a line says how many tests ran, whichever ran).
- **A skipped suite writes nothing**: Vitest runs no hook of a suite whose tests are all skipped.
- `kind` is `account` (a cloud service or a paid plan), `server` (a real server the team runs),
  `container` (an image of the Docker catalog) or `emulator` (`RealRunKindItems`); `target` is
  the text the site shows. An unknown kind or an empty package or target is
  `leyyo.test.real-run-invalid` when the file is collected, also with the switch off.
- `result` is `pass` only when every test that ran and every hook of the suite passed; `tests` is
  the number that ran (skipped ones do not count, tests of inner suites do). A `beforeAll` that
  failed is `fail` with `tests: 0`. Called at the level of the file, it covers all its tests.
- **One line per package, target, kind and day**: several suites and test files of one package
  (`mongodb.test.ts`, `limits.test.ts`) add up to one line, the sum of the last result of each
  suite that ran that day; a second run of the day replaces the line, and a run with the same
  outcome does not touch the file. Lines of earlier days are never changed, so the file grows by
  at most one line a day per target. The parts of the day are kept in
  `node_modules/.cache/leyyo-test/real-runs.json`, never committed.
- The file is created when missing, written as Prettier formats it, through a temp file and a
  rename, behind a lock folder: test files that end at the same time lose no line. A lock left by
  a run cut short is taken over after 30 seconds, and a writer removes only its own lock (test-t184,
  test-t185); a file that is not `{ "runs": [...] }` is
  refused (`leyyo.test.real-runs-unreadable`) and left as it is.
- Another runner calls `realRuns.record(run, { file, name, tests, failed })` of `@leyyo/test`
  itself; `realRuns.tally(task)` counts the tests of a task tree, `realRuns.rootOf(file)` finds
  the repository.

### `vitestConditions.of(mode, sourceCondition)`

The resolve conditions of a monorepo's root `vitest.shared.ts`: in `--mode dist` the conditions
Node itself has, so the packages of the repository load from their built `dist/`; in any other mode
the repository's own source condition first, then the same list. Needs `vite` (an optional peer
dependency, installed with `vitest`).

The list is Vite's `defaultServerConditions` with two changes, so a test resolves a package as Node
does when it runs:

- `module` is left out: packages such as the AWS SDK point it at files Node cannot load (ES modules
  whose imports have no file extensions), and Node itself never reads it (test-t109).
- `module-sync` is added: Node has it for `import` and `require` alike as long as it can `require`
  an ES module (always on Node 24 and later, unless `--no-experimental-require-module` turns it off;
  then the kit leaves it out too). Without it a test got the CommonJS file of a package such as
  `graphql` 17 while the packages in `node_modules` got its ES module: two copies, and an error such
  as "GraphQLNonNull from another module or realm" (test-t179).

The order of the conditions means nothing; the order of the keys in the package's `exports` decides
(test-t180). Every call answers a new array.

```ts
import { vitestConditions } from '@leyyo/test/vitest';

export function defineLeyyoConfig(files: LeyyoTestFiles): ReturnType<typeof defineConfig> {
  return defineConfig(({ mode }): ViteUserConfig => {
    const conditions = vitestConditions.of(mode, '@leyyo/broker-mono');
    return {
      resolve: { conditions },
      ssr: { resolve: { conditions, externalConditions: conditions } },
      // ...
    };
  });
}
```

The config loads `@leyyo/test/vitest` from its build (Vite reads the config with Node's
conditions), so `defaultServerConditions` no longer needs an import from `vite` there.

### `guardSuite(file, packageName, load)`

The tests every package has for its guard (`src/leyyo/guard.ts`, the first import of its `index.ts`):
the package registers once per process, and a second copy fails at once with
`leyyo.core.package.duplicate` naming it (test-t43). It replaces the `guard.test.ts` written by hand:

```ts
import { guardSuite } from '@leyyo/test/vitest';

guardSuite(2, '@leyyo/graphdb-neo4j', () => import('@leyyo/graphdb-neo4j'));
// one copy per process: registered, and a second copy is refused
```

`load` imports the package from the test file, so it resolves as the test does (from the source
inside its monorepo). The packages of the same repository that load again with it (its base, an
area it builds on) are forgotten by the guard one by one, so no list of them is needed.

### `dataSourceContractSuite(file, target)`

The contract every data source area keeps (the leyyo `dsr` rule), tested through one of its
drivers, usually the memory driver or a fake of the base package. It needs `@leyyo/core` 2.0.111 or later. Its sections: the pool (by name, `main`, not found, duplicate names), the setup (attached once,
kebab-case names, `.optional()` once, required options), the host (opens and closes, a lost setup
and a required connection that cannot open stop the start), only the application attaches
(`prv.6.5`, `prv.6.6`), optional connections (the start goes on, calls fail fast, the connection
comes back), closed and dropped connections (an operation after `close()` fails with the
unavailable class; a connection cut from its server is down and unavailable, and comes back with
it), health checks (non-critical, down, `required` and `usedBy`, an aborted signal answered at once
with its reason), the hooks of the area and of one connection (`opened`/`closed`, transports,
override, `sourceHooks`, failing hooks), and the metrics (counted and timed by connection, nothing
before a metrics package is plugged in), with `lazy` a connection that opens on its first use
(`dsr.3.8`), and with `listen` the listeners of a messaging area. A section whose part of the
target is left out (`bare`, `failOpen`, `drop`, `inject`, `infra`, `lazy`, `listen`) is skipped.

An area registers its health checks and creates its metrics through the contracts of
`@leyyo/core` (`healthChecks`, `metricFactory`), never through `@leyyo/app-infra`. Its test gives
`infra`, and the suite reads them from the recorder of `@leyyo/core/testing` (`testTool.infra()`):

```ts
import { testTool } from '@leyyo/core/testing';
import { dataSourceContractSuite } from '@leyyo/test/vitest';

dataSourceContractSuite(9, {
  area: 'graphdb', // leyyo.graphdb.* keys, graphdb-<name> checks, graphdb.opened channels
  tech: 'fake',
  pool: graphs,
  setup: (name) => FakeDatabase.create(name).configure({ url: 'fake://' }),
  bare: (name) => FakeDatabase.create(name),
  host: () => new GraphHost(),
  operate: (db) => db.execute('RETURN 1'),
  unavailable: GraphUnavailableError,
  failOpen: (db, isFailing) => {
    db.failOpen = isFailing ? fakeLibraryError('unavailable', 'refused') : undefined;
  },
  drop: (db, isDropped) => {
    db.isDropped = isDropped; // its pings and queries fail as the library's unreachable server
  },
  inject: (name) => InjectGraph(name),
  infra: true, // or () => testTool.infra(), to plug a recorder of your own
  lazy: {
    setup: (name) => FakeDatabase.create(name).configure({ url: 'fake://', eager: false }),
    native: (db) => db.native,
    hold: (db) => {
      let release = (): void => undefined;
      db.openGate = new Promise((resolve) => {
        release = resolve;
      });
      return () => release();
    },
  },
  reset: () => {
    graphdbMetrics.$testReset(); // forgets its metrics; they are created again at their first use
  },
});
```

- `infra: true` plugs `testTool.infra()` into `healthChecks`, `metricFactory` and `drainNeeds` in
  the health and metrics tests; a function plugs the recorder it returns. The test file imports
  no `@leyyo/app-infra`.
- The health tests run the check the host registered (`{area}-{name}`): `UP` when it resolves,
  `DOWN` when it throws, `critical` from the check, `required` and `usedBy` from its
  `connection`. A check called with an aborted signal rejects at once with the signal's reason,
  so a check that only awaits its ping races the ping with the signal.
- `drop` cuts an open connection from its server without closing it; give it only to the memory or
  fake driver of the test, never to a run against a real server.
- The metrics tests look for a counter `{area}_*_total` and a histogram `{area}_*_seconds` that
  measured with the label `connection`, and for nothing measured before the recorder is plugged
  in.
- `setup` is the eager one: the contract expects it to open at bootstrap, so a driver that opens on
  its first use is given there with `eager: true`. Its lazy open is tested through `lazy`:
  - `lazy.setup(name)` gives a setup of the same driver that opens on its first use (`eager:
false`), not attached.
  - `[test-t150]`: an optional connection (`.optional()`): after the host connects, it is not
    open, `connections` marks it idle, and (with `infra`) its health check is `UP` with
    `details: { connection: 'idle' }`; no `opened` hook fires. With `lazy.native`, reading it
    before the first use is the developer error `leyyo.{area}.not-open`.
  - `[test-t158]`, with `infra`: a required connection (the default) stays idle at start too, but
    its health check opens it (one `opened` hook) and answers for the open connection.
  - `[test-t159]`, with `infra` and `failOpen`: the health check of a required idle connection
    whose server is down is `DOWN` before the first call.
  - `[test-t151]`: two first operations started together open it once (one `opened` hook), it is
    no longer idle, `native` answers and the health check is no longer idle; it closes at shutdown
    and an operation after that fails with the unavailable class. With `lazy.hold`, the open is
    held until the function it returns is called, so both operations surely wait on the one open
    that began; the area's fake or memory driver exposes a promise for it (`db.openGate`) that its
    `connect()` awaits. Without `hold` the operations are only started together.
  - `[test-t152]`, with `failOpen`: the start does not open it, so a server that is down does not
    stop the start; the first operation fails with the unavailable class and the next one, once
    the server is back, opens it.
  - Leave `native` out for a driver without one, `hold` for one that cannot hold its open.
- `listen` is for a messaging area (broker listeners, MQTT and Pub/Sub subscribers, queue
  workers). `listen.define(name)` defines the listener class of the section, bound to the
  connection `name`, once per file; `listen.setup(name, isListening)` gives a connection that is not
  eager, its listeners started at start or held back; `deliver` sends one message to the listener
  and resolves whether it got it; `start`, `held` and `running` read the area's listener registry;
  `heldLine` is the start of the log line of held listeners; `reset` stops the listeners after every
  test.
  - `[test-t162]`: a connection with a listener opens at start though it is not eager, also with
    `{AREA}_EAGER=false`, and its listener gets a message; one without a listener stays closed.
  - `[test-t163]`: a held listener does not start: its connection stays idle, the line of
    `heldLine` is logged once at `info`, `held()` names it, and (with `infra`) the health check is
    `UP` with `details: { connection: 'idle', held: [name] }`; `start(name)` opens the connection,
    runs the listener and marks the connection inbound.
  - `[test-t164]`: `{AREA}_LISTENERS=off` holds every listener back, over `isListening`; `start()`
    starts them all.
  - `[test-t165]`, with `listen.sendOnly`: a listener bound to a driver that only sends is
    `leyyo.core.connections.inbound-on-outbound` at start.
- After every test, after `reset`, the suite resets `healthChecks`, `metricFactory` and
  `drainNeeds`. So an area creates its metrics at their first use (not at import) and its own
  `$testReset` forgets them, or they would stay unbound after the first test.

After every test the suite closes the hosts and connections it opened, then resets the pool,
`connections`, `sourceHooks`, `config` and the target's own `reset` (and with `infra` the three contracts of the
core).

## `@leyyo/test/vitest-config`

The whole Vitest config of a Leyyo application, in two lines (nvl-1036):

```ts
import { leyyoVitest } from '@leyyo/test/vitest-config';

export default leyyoVitest.config();
```

It runs the standard (TC39) decorators: Vite's own transformer (Oxc) leaves them as they are and
Node.js cannot run them yet, so `.ts` files outside `node_modules` go through esbuild, the class
names kept (`oxc: false` with the plugin `leyyo:tc39-decorators`). The tests are
`test/**/*.test.ts` on Node, with the `@Lazy()` classes loaded before the start
(`LEYYO_LAZY=off`). `config({ test: { setupFiles: ['./vitest.setup.ts'] }, plugins: [...] })`
merges the `test` options over these (its `env` too) and adds the plugins after the decorators';
`leyyoVitest.plugin()` is the plugin alone, for a config of its own (test-t182, test-t183). It
needs `esbuild` and `vitest` (optional peers) and is its own entry point, so the tests never load
esbuild through `@leyyo/test/vitest`.

## Databases and other areas

The kit knows no area. A test attaches the memory implementation of each area it needs in
`setup`, as the application attaches its drivers; `stop()` forgets them with the other resets:

```ts
const app = await testKit.app({
  setup: () => {
    SqlSqlite.create().configure({ file: ':memory:' }).attach(); // SQL in memory
    CacheMemory.create().attach();
  },
});
```

SQL that only one database understands (`jsonb`, `RETURNING` of an older SQLite) runs against the
real container of the Docker catalog instead.

## Resets

Every package registers the `$testReset` of its process-wide states in `testResets` of
`@leyyo/core` when it loads; `stop()` runs them all, the last registered first. A package whose
state is missing there leaks into the next test: register it in the package, never in the test.
