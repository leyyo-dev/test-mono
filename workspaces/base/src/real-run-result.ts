// leyyo-define:literal
const ITEMS = ['pass', 'fail'] as const;
/** How a run against a real server ended: `pass` only when every test of it passed. */
export type RealRunResult = (typeof ITEMS)[number];
/** The values of `RealRunResult`. */
export const RealRunResultItems: readonly [RealRunResult, ...RealRunResult[]] = ITEMS;
