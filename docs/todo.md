# Todo

## Resets of the packages

Registered in `testResets` on 2026-11-08 (`@leyyo/core` 4.1.89): the pools, metrics, subscribers,
listeners and workers of every area, the HTTP, WebSocket and gRPC servers (closed, then reset),
grpc clients and health, entity-mono's context, repositories, hooks and stores, the ORM pools,
the caller settings, `texts` of `@leyyo/common-i18n`, the health of `@leyyo/app-infra`, and the
assert and Zod validator of rule-mono.

- Left: leyyo/scheduler-mono (`scheduler`, `schedulerMetrics`); it had uncommitted work of another
  session on 2026-11-08.
- A new package with a process-wide state registers its `$testReset` in the same file, right
  after the instance.

## Next

- The remote client on the in-memory server: a client provider of `@leyyo/http/testing` whose
  `send` goes to a handler function, and `app.remote()` in the kit that points it at `inject`.
- SQL in tests: a helper under `@leyyo/sql/testing` that attaches SQLite `:memory:`.
- Context values in `call`: the values of `run` reach a handler only with `joinScope`; a
  `call(..., { values, correlationId })` option that fills them through `prepare`.
- Settings in `testKit.app` (`settings` values like `config`).
