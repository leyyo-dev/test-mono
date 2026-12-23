// leyyo-define:literal
const ITEMS = ['account', 'server', 'container', 'emulator'] as const;
/**
 * What a suite that needs a real server ran against: `account` (a cloud service or a paid plan),
 * `server` (a real server the team runs), `container` (an image of the Docker catalog) or
 * `emulator`.
 */
export type RealRunKind = (typeof ITEMS)[number];
/** The values of `RealRunKind`. */
export const RealRunKindItems: readonly [RealRunKind, ...RealRunKind[]] = ITEMS;
