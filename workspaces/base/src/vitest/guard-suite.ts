import { strict as assert } from 'node:assert';
import { describe, test, vi } from 'vitest';
import { packageGuard, type DeveloperError } from '@leyyo/core';
import { testMatch } from '@leyyo/core/testing';

/** The key of a second copy of a package (`packageGuard.register`). */
const DUPLICATE = 'leyyo.core.package.duplicate';

/** How many packages a fresh import may load again before the package itself; a stop for a loop. */
const MAX_RELOADS = 50;

/**
 * The tests every package has for its guard (`src/guard.ts`, the first import of its `index.ts`):
 * it is registered once per process, and a second copy fails at once with a duplicate-package
 * error that names it. `file` is the number of the test file (`[file.1]`); `load` imports the
 * package from the test file, so it resolves as the test does:
 *
 * ```ts
 * guardSuite(2, '@leyyo/graphdb-neo4j', () => import('@leyyo/graphdb-neo4j'));
 * ```
 *
 * Packages of the same repository that load again with the package (its base, an area it builds
 * on) are forgotten by the guard one by one before the package's own copy is checked; packages
 * from the registry are not loaded again.
 */
export function guardSuite(file: number, packageName: string, load: () => Promise<unknown>): void {
  new GuardSuite(packageName, load).define(`${String(file)}.1`);
}

/** The tests of `guardSuite` for one package. */
class GuardSuite {
  constructor(
    private readonly _packageName: string,
    private readonly _load: () => Promise<unknown>,
  ) {}

  /** Defines the suite `[id]`. */
  define(id: string): void {
    const packageName = this._packageName;
    describe(`[${id}] one copy per process`, () => {
      test(`[${id}.1] the key is set on globalThis under the shared symbol`, async () => {
        await this._load();
        const key = Symbol.for(`${packageName}/registry`);
        assert.equal((globalThis as Record<symbol, unknown>)[key], true);
        assert.equal(packageGuard.has(packageName), true);
      });

      test(`[${id}.2] importing the package again throws a duplicate-package error with its name`, async () => {
        await this._load();
        const error = await this._loadAgain();
        testMatch.like(error, { code: DUPLICATE, params: { packageName } });
      });
    });
  }

  /**
   * Imports the package as a fresh copy and answers what it threw. A duplicate of another package
   * (one that loads again with it) is forgotten and the import tried again, so the error answered
   * is the package's own, or the first other error.
   */
  private async _loadAgain(): Promise<unknown> {
    const forgotten = new Set<string>();
    for (let round = 0; round < MAX_RELOADS; round++) {
      vi.resetModules();
      const error = await this._load().then(
        () => undefined,
        (e: unknown) => e,
      );
      const other = this._duplicateOf(error);
      if (other === undefined || other === this._packageName || forgotten.has(other)) {
        return error;
      }
      forgotten.add(other);
      packageGuard.$testReset(other);
    }
    return undefined;
  }

  /**
   * The package a duplicate-package error names; `undefined` for any other value. Read by shape,
   * not `instanceof`: a copy of `@leyyo/core` loaded again has classes of its own.
   */
  private _duplicateOf(error: unknown): string | undefined {
    const { code, params } = (error ?? {}) as Partial<Pick<DeveloperError, 'code' | 'params'>>;
    const name = params?.['packageName'];
    return code === DUPLICATE && typeof name === 'string' ? name : undefined;
  }
}
