import fs from 'node:fs';
import path from 'node:path';

/** How long a test folder of a repository stays before a run counts it as left behind. */
const STALE_MS = 24 * 60 * 60 * 1000;

/**
 * The temp folders of the tests of one repository: each test file gets one of its own in the
 * machine's temp folder (`leyyo-test-<repo>-XXXXXX`, `vitestKit.useTempRoot`), removed when the
 * file ends. A run cut short (Ctrl-C, a crashed worker) never removes it, so every run first
 * sweeps the folders of the repository that were left a day ago or earlier.
 */
export interface TestTempRoot {
  /** The start of the name of every folder: `leyyo-test-<repo>-`. */
  readonly prefix: string;
  /** Makes a fresh folder of the repository in `outer`; answers its path. */
  create(outer: string): string;
  /**
   * Removes the folders of the repository in `outer` that nothing changed for a day; answers
   * their paths. Newer folders (another run of now), files and the folders of other repositories
   * stay.
   */
  sweep(outer: string, now?: number): string[];
}

/** `TestTempRoot` of one repository. */
export class TestTempRootImpl implements TestTempRoot {
  readonly prefix: string;

  constructor(repo: string) {
    this.prefix = `leyyo-test-${repo}-`;
  }

  create(outer: string): string {
    return fs.mkdtempSync(path.join(outer, this.prefix));
  }

  sweep(outer: string, now: number = Date.now()): string[] {
    let names: string[];
    try {
      names = fs.readdirSync(outer);
    } catch {
      return [];
    }
    const removed: string[] = [];
    for (const name of names.filter((n) => n.startsWith(this.prefix))) {
      const folder = path.join(outer, name);
      try {
        const stat = fs.lstatSync(folder);
        if (stat.isDirectory() && now - stat.mtimeMs >= STALE_MS) {
          fs.rmSync(folder, { recursive: true, force: true });
          removed.push(folder);
        }
      } catch {
        // Gone already: a test file in another worker swept it at the same time.
      }
    }
    return removed;
  }
}
