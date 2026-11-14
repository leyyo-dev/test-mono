// A stand-in for another package: `dataSourceContractSuite` registers this folder as the package
// `@test/attacher` for one test, so an attach made here comes from the code of a package.

/** The URL of this file, given to `packageGuard.register` as the stand-in package's folder. */
export const attacherUrl = import.meta.url;

/** Attaches a setup from the stand-in package's code. */
export function attachFromPackage(setup: { attach(): unknown }): unknown {
  return setup.attach();
}
