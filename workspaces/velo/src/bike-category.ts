// samet-define:literal
const ITEMS = [
  'road',
  'mountain',
  'gravel',
  'touring',
  'city',
  'folding',
  'e-bike',
  'kids',
] as const;
/** The categories of the Velo bicycles; each brand makes one. */
export type BikeCategory = (typeof ITEMS)[number];
/** Every category of the Velo bicycles. */
export const BikeCategoryItems: readonly [BikeCategory, ...BikeCategory[]] = ITEMS;
