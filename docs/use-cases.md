# Use cases

The reasons behind features, written down when they were decided, so the examples, the tutorials
and the getting-started guide (Phase 6 of leyyo/common-mono's `docs/todo.md`) can tell the story
behind each API. One section per feature: the situation, what NestJS does, what Leyyo offers and
what it brings. The decisions themselves are in `docs/design.md`.

## A test application from the test's own values (2026-11-08)

**Situation.** A test needs the service started with a few config values, one repository replaced
by a mock, and its log lines at hand, and nothing from the developer's environment variables.

**In NestJS.** `Test.createTestingModule({ imports, providers }).overrideProvider(X).useValue(...)`
builds the module graph for the test, and works well; config still reads `process.env` unless the
test replaces `ConfigService`, mocks need `useMocker` with a package such as `@golevelup/ts-jest`,
and logs are not captured.

**What Leyyo offers.** `testKit.app({ config, settings, overrides, setup })` builds and starts the
application with the given values as its only config source, settings checked by their
`@Settings` classes, providers replaced before the start and the memory drivers of the areas
attached in `setup`; `app.logs` holds the captured lines. `vitestKit.useTestApp` starts it before
the file and stops it after; `vitestKit.mockOf(Class)` mocks every method.

```ts
const repo = vitestKit.mockOf(OrderRepo);
const app = vitestKit.useTestApp({
  config: { ORDERS_CURRENCY: 'TRY' },
  overrides: [{ key: OrderRepo, provider: { useValue: repo } }],
  setup: () => {
    SqlSqlite.create().configure({ file: ':memory:' }).attach();
  },
});
```

**What it brings.**

- No module list to repeat in every test: there are no modules.
- A test never depends on the machine's environment.
- Databases, caches and brokers in memory through the areas' own drivers, no containers.

**test-u3**

## A handler called through the whole pipeline, without a server

**Situation.** A test wants to call `OrderController.get` and see what a client would see:
middleware, input validation, the output cast and the error answer, but without a port.

**In NestJS.** Unit tests call `new Controller(...)` directly and skip guards, pipes and
interceptors; e2e tests start a real server and use supertest. Nothing runs the pipeline without
HTTP.

**What Leyyo offers.** `app.call(Controller, 'method', input)` runs a handler through the whole
pipeline in a context of its own and never throws: it answers the result or the error result.
`app.inCall(fn)` runs code as a call, so call-scoped instances get `complete`, `fail` and
`release`.

```ts
const result = await app().call(OrderController, 'get', { id: 'x' });
testKit.assertFailure(result, NotFoundError, { entity: 'order' });
```

**What it brings.**

- A unit test sees the same validation, middleware and output whitelist as production.
- Transport-neutral: the same call tests a handler served over HTTP, WebSocket or a broker.

**test-u4**

## The HTTP contract tested from both ends, in memory (2026-11-08)

**Situation.** A service has a contract, its controller and a remote client other services use.
The test should prove that the client and the server agree, without ports.

**In NestJS.** Fastify's `inject` answers without a network, and works as well as Leyyo's for the
server side; a client of the service is tested against a mock or a real server.

**What Leyyo offers.** `app.inject({ method, path, query, headers, body })` sends to the in-memory
HTTP server with the same routes and pipeline. With `remote: true` every outgoing request of the
application (`HttpClient`, the remotes) goes to its own in-memory server, so the service's remote
calls the service itself.

```ts
const app = await testKit.app({ remote: true });
const order = await app.get(OrderRemote).one({ orderId: 7 }); // through the client, into the server
testKit.assertFailure(await app.inject({ method: 'GET', path: '/orders/x' }), NotFoundError);
```

**What it brings.**

- A change on one side of the contract that the other does not follow fails a test.
- Timeouts and signals behave as over the network (`GatewayTimeoutError` for a timeout).

**test-u5**

## One reset for every package (2026-11-08)

**Situation.** Tests share a process. A registry, a pool, a config or a metric left by one test
changes the next, and before the kit a test ended with six to eight hand-written `$testReset`
calls, about 70 across the repositories; a forgotten one leaked.

**In NestJS.** Every test builds a new module graph, which isolates providers better than Leyyo
does; global state outside the container is the developer's concern.

**What Leyyo offers.** Every package registers the reset of its process-wide state in
`testResets` of `@leyyo/core` when it loads; `stop()` of a test application, or `testKit.reset()`,
runs them all, the last registered first, and throws the failures together.

```ts
testResets.register('velo.orders.cache', () => orderCache.$testReset()); // in the package
await app.stop(); // in the test: every reset of every package
```

**What it brings.**

- A test never needs to know which packages keep state.
- A package whose state leaks is fixed once, in the package, never in each test.

**Why it is shaped this way.** The core keeps about 50 module-level singletons; whether a test
may get its own container and registry is an open decision (leyyo/common-mono todo [112]). Until
then the resets are the one way, and Nest's per-test module isolates better.

**test-u6**

## Errors asserted by their class

**Situation.** A test expects "order not found" from a call, whether it threw, returned an error
result or came back as a 404 answer from the in-memory server.

**In NestJS.** A test checks `response.status` and parses the body, or catches an exception and
compares its message.

**What Leyyo offers.** `testKit.errorOf(outcome)` gives the error of a failed call, of a reply of
400 or more (revived by its name) or of a thrown value, as its class;
`testKit.assertFailure(outcome, ErrorClass, params?)` checks the class and at least the given
params. Both throw the `AssertionError` of `node:assert`, so they work under any runner.

```ts
testKit.assertFailure(result, NotFoundError, { entity: 'order' });
testKit.assertSuccess(await app.inject({ method: 'GET', path: '/orders/7' }));
```

**What it brings.**

- One assertion for every way a call can fail.
- An empty 500 fails `assertSuccess` too, as the `HttpError` of its status.

**test-u7**

## Suites every package and every driver passes

**Situation.** Thirty data-source drivers (SQL, document, graph, cache, broker...) must behave
alike: the same pool, setup, optional connections, health checks, hooks and metrics. Every package
must refuse a second copy of itself.

**In NestJS.** Each module and each driver package is tested its own way; nothing checks that two
database modules behave alike.

**What Leyyo offers.** `dataSourceContractSuite(file, target)` of `@leyyo/test/vitest` runs the
contract every data-source area keeps, through one of its drivers (usually the memory driver);
`guardSuite(file, packageName, load)` gives every package the two tests of its guard.

```ts
guardSuite(2, '@leyyo/graphdb-neo4j', () => import('@leyyo/graphdb-neo4j'));

dataSourceContractSuite(9, {
  area: 'graphdb',
  tech: 'fake',
  pool: graphs,
  setup: (name) => FakeDatabase.create(name).configure({ url: 'fake://' }),
  host: () => new GraphHost(),
  operate: (db) => db.execute('RETURN 1'),
  unavailable: GraphUnavailableError,
  infra: true,
  reset: () => graphdbMetrics.$testReset(),
});
```

**What it brings.**

- A new driver proves the shared contract in one call instead of copying hundreds of tests.
- A change of the contract reaches every area through one suite.

**test-u8**

## Fake servers and temp folders that clean up after themselves

**Situation.** A client package is tested against a fake HTTP server; a template test needs files
on disk. A test that fails halfway leaves a port open or a folder behind.

**In NestJS.** Teams use nock or msw for HTTP and `fs.mkdtemp` by hand.

**What Leyyo offers.** `testKit.httpServer(handler)` starts a fake server on `127.0.0.1` and a free
port that records every request; `testKit.tempFolder(files)` writes files into a new temp folder
and refuses paths that leave it. The `vitestKit` versions close and remove them when the test ends,
also when it fails; `vitestKit.useTempRoot` gives every test file its own temp folder.

```ts
const server = await vitestKit.httpServer((request) =>
  request.path === '/v1/chat' ? { body: { id: 'c1' } } : { status: 404 },
);
```

**What it brings.**

- A real socket for the client under test, and the requests it sent to assert on.
- No ports or folders left behind by a failed run.

**test-u9**

## Test records from factories (2026-11-18)

**Situation.** A test of a list needs twenty orders, three of them paid and one trashed; a demo
needs a store full of plausible records. Written by hand, every test builds its records again,
with fields that drift from the DTO and ids that collide between tests.

**In NestJS.** Nothing built in. Teams write their own builders, or add a library (fishery,
`@faker-js/faker` with factory helpers, typeorm-seeding), each with its own model and none of them
aware of the DTOs or the persistence layer.

**In Leyyo.** `defineFactory` of `@leyyo/test` (Laravel's model factories): one factory per record
type builds valid records, with named states and overrides, and saves them through the
`persist` the factory is given (an entity repository, a raw insert):

```ts
const orders = defineFactory<Order>({
  build: ({ index, sequence }) => ({ id: `o-${sequence}`, total: 10 * index, status: 'open' }),
  states: { paid: (o) => ({ ...o, status: 'paid' }) },
  persist: (records) => repo.insertMany(records),
});
orders.count(3).state('paid').make();
await orders.count(20).create();
```

Without `build`, a factory of a DTO (`type: CreateOrderDto`) takes its values from `sampleOf` of
`@leyyo/doc`, seeded by the sequence, so each record differs and every run gives the same ones.
The sequence counts across the calls of a factory and resets with the other resets of the test
kit.

**What it brings.** Records that follow the DTO, written once per type; states that name what a
test is about (`paid`, `trashed`); seeds of demo data through the same repository the service
uses (leyyo/sql-mono's seeds), so system fields, caches and events are right.

**test-u10**

## One made-up world for every test and sample: Velo (2026-11-18)

**Situation.** Every test invents its own data: `John Doe`, `test@test.com`, `Product 1`,
`velo.Order`. Nothing tests Turkish letters, a right-to-left name, a currency without
cents or a time zone of 5:45, and now and then a made-up name turns out to be a real company or a
real person's address.

**In NestJS.** Nothing built in; teams use `@faker-js/faker`, whose random values change between
runs unless seeded and know nothing of the domain.

**In Leyyo.** `@leyyo/test-velo` is one made-up bicycle shop chain, Velo, shared by the tests,
the samples and the docs: 17 real cities in 17 countries, 19 people whose names cover many
languages and scripts, 8 brands with 4 models each, 5 suppliers, branches, colours in 13
languages, reviews, logos, and seeded factories over them (`defineFactory`):

```ts
import { veloFactories, veloPeople } from '@leyyo/test-velo';

const orders = veloFactories.orders.count(17).make(); // one per branch, in its currency
const mai = veloPeople.find((p) => p.id === 'thi-mai-nguyen'); // family name first, ễ
```

**What it brings.**

- Data that tests what breaks: `ı` and `ß` in names, Arabic and Hangul, JPY and ISK without a
  minor unit, UTC+5:30 and +5:45, an apostrophe in a family name, a person with one name.
- The same records on every run, and the same world in a test, a sample and a README.
- Nothing real by accident: brands, suppliers and models were searched on the web before they
  were chosen, addresses are on made-up streets, e-mails on `.example`, IBANs on bank codes no
  bank uses, cards only Stripe's test numbers; every mention links to `docs/velo.md`.

**test-u11**

## Mocks of what Leyyo itself exports (2026-11-27)

**Situation.** Leyyo code exports an instance typed by its interface, with the class hidden
(`export const slugTool: SlugTool = new SlugToolImpl()`), next to DI classes. A test needs a mock
of such an instance, with its getters (readonly properties of the interface) and its `async`
methods, and the code under test imports `slugTool` directly, so nothing can be handed in.

**In NestJS.** `createMock<SlugTool>()` of `@golevelup/ts-jest` mocks by the interface for
`useMocker`; code that imports a module-level instance is patched with `jest.spyOn` method by
method, and each spy has to be restored by hand or by `restoreMocks`.

**What Leyyo offers.** `vitestKit.mockOf(slugTool)` mocks every method of the instance and its
prototype chain, `async` ones answering a resolved `undefined`, and its getters as properties;
`values` starts members. `vitestKit.mockOf<SlugTool>()` mocks by the interface alone.
`vitestKit.mockInPlace(slugTool)` mocks the live instance and puts it back when the test ends.

```ts
const slugs = vitestKit.mockInPlace(slugTool, { separator: '_' });
slugs.isTaken.mockResolvedValueOnce(true);
```

**What it brings.**

- One helper for both shapes of a Leyyo export: a DI class and an instance of a hidden class.
- No leaked mock: the instance is the original again in the next test, also after a failure.
- `await` on a mocked `async` method never meets a plain `undefined` where a promise was due.

**test-u148** test-t139, test-t140, test-t141, test-t142, test-t143, test-t144, test-t145, test-t146, test-t147

## A driver that opens on its first use, held to the same contract (2026-11-27)

**Situation.** A service has a graph driver used by one nightly job. Opening it at bootstrap costs
a connection on every pod, and a graph server that is down would stop the start for a job that
runs once a day. The driver opens on its first query instead (`eager: false`), and its tests must
show it stays idle until then, opens only once when two queries arrive together, and survives a
server that is down at the start.

**In NestJS.** A lazy connection is a hand-written getter in each module; its tests, when there
are any, check one driver at a time.

**What Leyyo offers.** `dataSourceContractSuite` takes a `lazy` part: a `setup` of the driver that
opens on its first use, and optionally `native` (what the library gives, a developer error before
the first use) and `hold` (holds the open so the first operations surely meet). The suite checks
that the connection is idle at bootstrap, in `connections` and in its health check, opens once for
concurrent first operations, closes at shutdown, and that a failed first open does not stop the
start and is tried again by the next operation. The eager `setup` keeps the rest of the contract.

```ts
dataSourceContractSuite(9, {
  // ... area, pool, setup, host, operate, unavailable, failOpen
  lazy: {
    setup: (name) => FakeDatabase.create(name).configure({ url: 'fake://', eager: false }),
    native: (db) => db.native,
  },
});
```

**What it brings.**

- Every lazy driver proves the same open: idle until used, opened once, never stopping the start.
- A double open under concurrent first calls is caught by the suite, not in production.

**test-u155** test-t150, test-t151, test-t152

## The last run against a real server, recorded by the suite itself (2026-12-23)

**Situation.** A driver's README says it was tested against Couchbase 8, but nobody can say when:
the suite that needs the server is skipped wherever its keys are missing, so a green check proves
nothing about the real server. The site shows a "Last real run" per package, and its lines were
written by hand.

**In NestJS.** Nothing records it; a team keeps such a list in a wiki, if at all.

**What Leyyo offers.** The gated suite says once what it runs against; a run with
`LEYYO_REAL_RUNS=1` writes its line (date, pass or fail, the number of tests that ran) to
`docs/real-runs.json` of the repository. A skipped suite writes nothing, the suites of one package
add up to one line, and a second run of the day replaces the line instead of adding one.

```ts
describe.skipIf(url === undefined)('Couchbase server', () => {
  vitestKit.useRealRun({
    package: '@leyyo/document-couchbase',
    target: 'Couchbase Server 8.0.3 (couchbase/server:8.0.3)',
    kind: 'container',
  });
  // ... the tests
});
```

**What it brings.**

- The claim "runs on the real server" has a date, a result and a test count next to it, written by
  the run itself.
- The daily checks leave the tracked file alone: only a run switched on is a record.
- Test files that end together lose no line.

**test-u178** test-t166, test-t167, test-t168, test-t169, test-t170, test-t171, test-t172, test-t173, test-t174, test-t175, test-t176, test-t177
