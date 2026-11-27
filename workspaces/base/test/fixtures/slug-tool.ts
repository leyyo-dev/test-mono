/** Creates URL slugs; the shape of a Leyyo export: an interface, a hidden class, one instance. */
export interface SlugTool {
  /** The separator of the words. */
  readonly separator: string;
  /** The slug of `text`. */
  create(text: string): string;
  /** Whether `slug` is taken, asked of a store. */
  isTaken(slug: string): Promise<boolean>;
  /** The number of slugs made. */
  readonly made: number;
  /** Lowercases `text`. */
  lower: (text: string) => string;
}

class BaseTool {
  count = 0;

  get made(): number {
    return this.count;
  }
}

class SlugToolImpl extends BaseTool implements SlugTool {
  private readonly _separator = '-';

  lower = (text: string): string => text.toLowerCase();

  get separator(): string {
    return this._separator;
  }

  create(text: string): string {
    this.count++;
    return this.lower(text).split(' ').join(this.separator);
  }

  async isTaken(slug: string): Promise<boolean> {
    return Promise.resolve(slug === 'taken');
  }
}

/** The slug tool. */
export const slugTool: SlugTool = new SlugToolImpl();

/** Code that imports the instance instead of receiving it. */
export function titleSlug(title: string): string {
  return slugTool.create(title);
}
