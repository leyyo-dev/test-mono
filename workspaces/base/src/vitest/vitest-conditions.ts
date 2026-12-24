import { defaultServerConditions } from 'vite';

/** The resolve conditions of a monorepo's Vitest config. */
export interface VitestConditions {
  /**
   * The conditions for `resolve.conditions`, `ssr.resolve.conditions` and
   * `ssr.resolve.externalConditions` of the given Vite `mode`: `dist` resolves the packages of the
   * repository to their built `dist/` output, any other mode to their source through
   * `sourceCondition` (the monorepo's own condition, `@leyyo/broker-mono`), which comes first.
   *
   * The conditions Node itself has, so a test loads the file an application loads: Vite's
   * `defaultServerConditions`
   * - without `module`, a bundler's condition that Node never reads: packages such as the AWS SDK
   *   point it at files Node cannot load (ES modules whose imports have no file extensions);
   * - with `module-sync`, which Node has for `import` and `require` alike as long as it can
   *   `require` an ES module. Without it Vite takes the CommonJS file of a package such as
   *   `graphql` while Node gives its ES module to the packages that import it: two copies in one
   *   test.
   *
   * The order of the conditions means nothing: the order of the keys in a package's `exports`
   * decides. Every call answers a new array.
   */
  of(mode: string, sourceCondition: string): string[];
}

class VitestConditionsImpl implements VitestConditions {
  of(mode: string, sourceCondition: string): string[] {
    const server = defaultServerConditions.filter((c) => c !== 'module');
    // As Vite does for the config file: with --no-experimental-require-module Node drops it too.
    if (process.features.require_module) {
      server.push('module-sync');
    }
    return mode === 'dist' ? server : [sourceCondition, ...server];
  }
}

/** The resolve conditions of a Vitest config: `vitestConditions.of(mode, sourceCondition)`. */
export const vitestConditions: VitestConditions = new VitestConditionsImpl();
