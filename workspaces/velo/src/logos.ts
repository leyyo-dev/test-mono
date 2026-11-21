import { DeveloperError } from '@leyyo/core';
import { veloBrands, veloChain, veloSuppliers } from './catalog.ts';
/** The made-up logos of Velo, its brands and its suppliers. */
export interface VeloLogoTool {
  /** The ids that have a logo: the chain, the brands and the suppliers. */
  readonly ids: readonly string[];
  /**
   * The SVG file of a logo: icons without a name, except the chain's own; each says in its
   * `<title>` and `<desc>` that it is fictional.
   * @throws {DeveloperError} `leyyo.test.velo.logo-unknown` for an id without a logo.
   */
  fileOf(id: string): URL;
}

class VeloLogoToolImpl implements VeloLogoTool {
  readonly ids: readonly string[] = [
    veloChain.id,
    ...veloBrands.map((b) => b.id),
    ...veloSuppliers.map((s) => s.id),
  ];

  fileOf(id: string): URL {
    if (!this.ids.includes(id)) {
      throw new DeveloperError('leyyo.test.velo.logo-unknown', 'No Velo logo of this id', {
        id,
        ids: this.ids,
        hint: 'Logos exist for the chain, the brands and the suppliers of the Velo dictionary.',
        fix: 'Use the id of one of them (veloLogos.ids).',
      });
    }
    return new URL(`./assets/logos/${id}.svg`, import.meta.url);
  }
}

/** The made-up logos of Velo, its brands and its suppliers, as SVG files of the package. */
export const veloLogos: VeloLogoTool = new VeloLogoToolImpl();
