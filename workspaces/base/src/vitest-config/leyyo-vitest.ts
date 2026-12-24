import { transform } from 'esbuild';
import type { Plugin } from 'vite';
import { defineConfig, type ViteUserConfig } from 'vitest/config';

/** The test options of `leyyoVitest.config`, over its defaults. */
export type LeyyoVitestTestOptions = NonNullable<ViteUserConfig['test']>;

/** What `leyyoVitest.config` takes: the Vitest config, its `test` options over the defaults. */
export interface LeyyoVitestOptions extends Omit<ViteUserConfig, 'test'> {
  readonly test?: LeyyoVitestTestOptions;
}

/** The Vitest config of a Leyyo application (`@leyyo/test/vitest-config`). */
export interface LeyyoVitest {
  /**
   * The Vite plugin that runs the standard (TC39) decorators: Vite's own transformer (Oxc) leaves
   * them as they are and Node.js cannot run them yet, so the `.ts` files outside `node_modules`
   * go through esbuild, with the class and function names kept (Leyyo names classes in its
   * messages). Needs `oxc: false` beside it.
   */
  plugin(): Plugin;
  /**
   * A Vitest config with the plugin and `oxc: false`, the tests of `test/**\/*.test.ts` on Node,
   * the `@Lazy()` classes loaded before the start (`LEYYO_LAZY=off`, as if `main.ts` imported
   * them): `export default leyyoVitest.config()` (nvl-1036). The `test` options are merged over
   * these defaults (its `env` too), the plugins added after the decorators'.
   */
  config(options?: LeyyoVitestOptions): ViteUserConfig;
}

class LeyyoVitestImpl implements LeyyoVitest {
  plugin(): Plugin {
    return {
      name: 'leyyo:tc39-decorators',
      enforce: 'pre',
      async transform(code, id) {
        if (!id.endsWith('.ts') || id.includes('/node_modules/')) {
          return null;
        }
        const result = await transform(code, {
          loader: 'ts',
          format: 'esm',
          target: 'es2025',
          sourcemap: true,
          keepNames: true,
          sourcefile: id,
          tsconfigRaw: { compilerOptions: { verbatimModuleSyntax: true } },
        });
        return { code: result.code, map: result.map };
      },
    };
  }

  config(options: LeyyoVitestOptions = {}): ViteUserConfig {
    const { test = {}, plugins = [], ...rest } = options;
    return defineConfig({
      ...rest,
      oxc: false,
      plugins: [this.plugin(), ...plugins],
      test: {
        include: ['test/**/*.test.ts'],
        environment: 'node',
        ...test,
        env: { LEYYO_LAZY: 'off', ...test.env },
      },
    });
  }
}

/** The Vitest config of a Leyyo application: `export default leyyoVitest.config()`. */
export const leyyoVitest: LeyyoVitest = new LeyyoVitestImpl();
