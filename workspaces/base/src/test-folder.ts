import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative } from 'node:path';
import { DeveloperError } from '@leyyo/core';

/** Files by their path inside a folder (`templates/order.html`), as text or bytes. */
export type TestFiles = Readonly<Record<string, string | Uint8Array>>;

/** A folder of the system's temp folder with files in it, made by `testKit.tempFolder`. */
export interface TestFolder {
  /** The absolute path of the folder. */
  readonly path: string;
  /** The absolute path of `file` inside the folder. */
  pathOf(file: string): string;
  /**
   * Writes `files` into the folder, their folders created; a file that exists is replaced.
   * @throws {DeveloperError} `leyyo.test.file-outside` for a path that leaves the folder.
   */
  write(files: TestFiles): void;
  /** Removes the folder and everything in it; a second call does nothing. */
  remove(): void;
}

/** The folder behind `testKit.tempFolder`. */
export class TestFolderImpl implements TestFolder {
  readonly path: string;

  constructor(files: TestFiles) {
    this.path = mkdtempSync(join(tmpdir(), 'leyyo-test-'));
    try {
      this.write(files);
    } catch (e) {
      this.remove();
      throw e;
    }
  }

  pathOf(file: string): string {
    const path = join(this.path, file);
    const inside = relative(this.path, path);
    if (isAbsolute(file) || inside === '' || inside.startsWith('..') || isAbsolute(inside)) {
      throw new DeveloperError('leyyo.test.file-outside', 'A file of a test folder leaves it', {
        file,
        hint: 'The files of testKit.tempFolder live inside its folder, so remove() takes all of them.',
        fix: "Give a relative path inside the folder: testKit.tempFolder({ 'templates/order.html': '...' }).",
      });
    }
    return path;
  }

  write(files: TestFiles): void {
    for (const [file, content] of Object.entries(files)) {
      const path = this.pathOf(file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, content);
    }
  }

  remove(): void {
    rmSync(this.path, { recursive: true, force: true });
  }
}
