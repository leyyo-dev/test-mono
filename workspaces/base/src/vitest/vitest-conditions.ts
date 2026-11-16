import { defaultServerConditions } from 'vite';

/** The resolve conditions of a monorepo's Vitest config. */
export interface VitestConditions {
  /**
   * The conditions for `resolve.conditions`, `ssr.resolve.conditions` and
   * `ssr.resolve.externalConditions` of the given Vite `mode`: `dist` resolves the packages of the
   * repository to their built `dist/` output, any other mode to their source through
   * `sourceCondition` (the monorepo's own condition, `@leyyo/broker-mono`), which comes first.
   *
   * Vite's `defaultServerConditions` without `module`: packages such as the AWS SDK point that
   * condition at files Node cannot load (ES modules whose imports have no file extensions), and
   * Node itself never reads it; so a test resolves a package as Node does when it runs.
   * Every call answers a new array.
   */
  of(mode: string, sourceCondition: string): string[];
}

class VitestConditionsImpl implements VitestConditions {
  of(mode: string, sourceCondition: string): string[] {
    const server = defaultServerConditions.filter((c) => c !== 'module');
    return mode === 'dist' ? server : [sourceCondition, ...server];
  }
}

/** The resolve conditions of a Vitest config: `vitestConditions.of(mode, sourceCondition)`. */
export const vitestConditions: VitestConditions = new VitestConditionsImpl();
