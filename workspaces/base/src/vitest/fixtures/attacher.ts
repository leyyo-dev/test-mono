import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

// A stand-in for another package: `dataSourceContractSuite` registers this folder as the package
// `@test/attacher` for one test, so an attach made here comes from the code of a package.

/** The URL of this file, given to `packageGuard.register` as the stand-in package's folder. */
export const attacherUrl = import.meta.url;

/**
 * Attaches a setup from the stand-in package's code. The code is compiled under a file name of its
 * own in this folder, which no source map covers: with source maps on (`--enable-source-maps`, a
 * runner that maps the built files to their sources) a frame of this file itself would be named by
 * its source file, in another folder than the one registered, and the attach would pass as made by
 * the test kit.
 */
export const attachFromPackage = new Script('(setup) => setup.attach()', {
  filename: fileURLToPath(new URL('attacher-code.js', import.meta.url)),
}).runInThisContext() as (setup: { attach(): unknown }) => unknown;
