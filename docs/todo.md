# Todo

## Next

- [1][low] Move the repos to the shared Vitest helper for the **`module` condition** (dropped for
  the AWS SDK and the LLM SDKs): `vitestConditions.of(mode, sourceCondition)` of
  `@leyyo/test/vitest` exists, but no repo's `vitest.shared.ts` uses it yet; the 14 repos still copy
  it (audit of 2026-11-15, section 7).
