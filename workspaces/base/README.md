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

# @leyyo/test

The test kit of Leyyo: a started application for a test, providers replaced, endpoints called
through the whole pipeline without a server, requests to an in-memory HTTP server, captured logs,
errors checked by their class, and one reset of every state of every package.

```ts
import { describe, expect, it } from 'vitest';
import { NotFoundError } from '@leyyo/core';
import { vitestKit } from '@leyyo/test/vitest';

describe('[1.1] orders', () => {
  const repo = vitestKit.mockOf(OrderRepo);
  const app = vitestKit.useTestApp({
    config: { ORDERS_CURRENCY: 'TRY' },
    overrides: [{ key: OrderRepo, provider: { useValue: repo } }],
  });

  it('[1.1.1] a missing order is a 404', async () => {
    repo.find.mockReturnValue(undefined);
    expect(await app().call(OrderController, 'get', { id: 'x' })).toFailWith(NotFoundError, {
      entity: 'order',
    });
    expect(await app().inject({ method: 'GET', path: '/orders/x' })).toFailWith(NotFoundError);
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
    own in-memory server through `MemoryHttpClientProvider` of `@leyyo/http`, so a remote of the
    service calls the service itself; needs `http`.
  - `classes`: a container and a lifecycle of its own that see only these classes; list the hosts
    too (`HttpServerHost`). Without it the application uses the global ones, as in production.
  - `captureLogs`: the log lines go to `app.logs` instead of the console; on by default.
- The application: `get(key)`, `override(key, provider)` (the next resolution gets it; instances
  that took the old one keep it), `call(Controller, 'method', input, { correlationId, values, prepare })`
  (in a context of its own; `values` are `[token, value]` pairs, e.g. `[ctx.tokens.tenantId, 't1']`;
  never throws: an error result), `inject({ method, path, query, headers, body })`, `run(fn, { correlationId, values })`,
  `inCall(fn)` (runs `fn` as a call, so call-scoped instances get `complete`, `fail` and `release`),
  `logs`, `stop()`.
- `testKit.errorOf(outcome)`: the error of a failed call, of a reply of 400 or more (revived by
  its name) or of a thrown value, as its class; `undefined` for a success.
- `testKit.reset()`: every reset registered in `testResets` of `@leyyo/core`.

## `@leyyo/test/vitest`

Needs `vitest` (an optional peer dependency). Importing it adds the matchers to `expect`.

- `vitestKit.useTestApp(options)`: starts the application before the file (`per: 'test'`: before
  every test) and stops it after; the returned function answers the running one.
- `vitestKit.mockOf(Class)`: every method of the class and its parents as `vi.fn()`.
- `expect(outcome).toFailWith(ErrorClass, params?)`, `expect(outcome).toSucceed()`.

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
