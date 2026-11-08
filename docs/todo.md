# Todo

## Resets of the packages

Registered in `testResets` on 2026-11-08 (`@leyyo/core` 4.1.89): the pools, metrics, subscribers,
listeners and workers of every area, the HTTP, WebSocket and gRPC servers (closed, then reset),
grpc clients and health, entity-mono's context, repositories, hooks and stores, the ORM pools,
the caller settings, `texts` of `@leyyo/common-i18n`, the health of `@leyyo/app-infra`, and the
assert and Zod validator of rule-mono, and the scheduler with its metrics.

- A new package with a process-wide state registers its `$testReset` in the same file, right
  after the instance.

## Next

- A check that `complete`, `fail` and `release` of call-scoped instances ran, once the call scope
  exists (leyyo/common-mono `docs/todo.md`, "call scope").
