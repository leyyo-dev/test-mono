import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DeveloperError } from '@leyyo/core';
import { RealRunKindItems, type RealRunKind } from './real-run-kind.ts';
import type { RealRunResult } from './real-run-result.ts';

/** How long a writer waits for another writer of the same repository. */
const LOCK_WAIT_MS = 10_000;
/** How long a waiting writer sleeps between two tries. */
const LOCK_STEP_MS = 20;
/** The age from which a lock counts as left behind by a run cut short. */
const LOCK_STALE_MS = 30_000;

/** What a suite that needs a real server runs against: the first three fields of its line. */
export interface RealRunTarget {
  /** The package the suite tests: `@leyyo/document-couchbase`. */
  readonly package: string;
  /** The server and its version, as the site shows it: `Couchbase Server 8.0.3`. */
  readonly target: string;
  /** What kind of server it is. */
  readonly kind: RealRunKind;
}

/** One line of `docs/real-runs.json`. */
export interface RealRunLine extends RealRunTarget {
  /** The local day of the run, `YYYY-MM-DD`. */
  readonly date: string;
  /** `pass` only when every test of the run passed. */
  readonly result: RealRunResult;
  /** The number of tests that ran. */
  readonly tests: number;
}

/** How one suite ended, as a runner reports it. */
export interface RealRunSuite {
  /** The absolute path of the test file: it names the repository and, with `name`, the suite. */
  readonly file: string;
  /** The name of the suite inside its file. */
  readonly name: string;
  /** The number of tests that ran (passed or failed); skipped ones do not count. */
  readonly tests: number;
  /** Whether a test or a hook of the suite failed. */
  readonly failed: boolean;
}

/** A task of a runner, as far as `tally` reads it (a suite, a file or a test of Vitest). */
export interface RealRunTask {
  readonly type: string;
  readonly result?: { readonly state: string } | undefined;
  readonly tasks?: readonly RealRunTask[];
}

/** What `record` takes from elsewhere than the machine; tests give them. */
export interface RealRunOptions {
  /** The repository root; found from the test file without it. */
  readonly root?: string;
  /** The time of the run; now without it. */
  readonly now?: Date;
  /** The variables the switch is read from; `process.env` without it. */
  readonly env?: Readonly<Record<string, string | undefined>>;
}

/**
 * The runs of a repository against real servers, kept in its `docs/real-runs.json`
 * (`{ "runs": [ { package, target, kind, date, result, tests } ] }`), from which the site builds
 * the "Last real run" of every package.
 */
export interface RealRuns {
  /** The variable that switches the recording on: `LEYYO_REAL_RUNS=1`. */
  readonly envKey: string;
  /** Whether the recording is on: the variable is `1` or `true`. */
  isOn(env?: Readonly<Record<string, string | undefined>>): boolean;
  /**
   * The repository root above `from` (a file or a folder): the nearest folder whose
   * `package.json` has `workspaces`, else the nearest folder with a `package.json`.
   */
  rootOf(from: string): string | undefined;
  /** The tests of `task` that ran, and whether one of them or `task` itself failed. */
  tally(task: RealRunTask): Pick<RealRunSuite, 'tests' | 'failed'>;
  /**
   * Records that `suite` ran against `run`, and answers the line now in the file. Nothing is
   * written and `undefined` is the answer when the recording is off, or when no test of the suite
   * ran and nothing failed (a skipped suite).
   *
   * A package, target and kind have one line per day: the sum of the last result of each of their
   * suites that ran that day, so several test files of one package make one line and a second run
   * of the day replaces the line instead of adding one. Older lines are never touched. The file is
   * created when missing, written through a temp file and a rename, and guarded by a lock, so
   * test files that end at the same time lose no line.
   * @throws {DeveloperError} `leyyo.test.real-run-invalid` for an empty package or target or an
   * unknown kind (also when the recording is off); `leyyo.test.real-runs-no-root` when no
   * `package.json` is above the test file; `leyyo.test.real-runs-unreadable` for a file that is
   * not `{ "runs": [...] }` (it is left as it is); `leyyo.test.real-runs-locked` when another
   * writer holds the lock too long.
   */
  record(
    run: RealRunTarget,
    suite: RealRunSuite,
    options?: RealRunOptions,
  ): RealRunLine | undefined;
}

/** The results of the day by run (`package`, `target`, `kind`) and suite, next to the lock. */
interface DayState {
  date: string;
  runs: Record<string, Record<string, { tests: number; failed: boolean }>>;
}

class RealRunsImpl implements RealRuns {
  readonly envKey = 'LEYYO_REAL_RUNS';

  isOn(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
    const value = env[this.envKey];
    return value === '1' || value === 'true';
  }

  rootOf(from: string): string | undefined {
    let nearest: string | undefined;
    let current = path.resolve(from);
    for (;;) {
      const manifest = this._readJson(path.join(current, 'package.json'));
      if (typeof manifest === 'object' && manifest !== null) {
        if ('workspaces' in manifest) {
          return current;
        }
        nearest ??= current;
      }
      const parent = path.dirname(current);
      if (parent === current) {
        return nearest;
      }
      current = parent;
    }
  }

  tally(task: RealRunTask): Pick<RealRunSuite, 'tests' | 'failed'> {
    const state = task.result?.state;
    if (task.tasks === undefined) {
      const ran = task.type === 'test' && (state === 'pass' || state === 'fail');
      return { tests: ran ? 1 : 0, failed: state === 'fail' };
    }
    let tests = 0;
    let failed = state === 'fail';
    for (const child of task.tasks) {
      const part = this.tally(child);
      tests += part.tests;
      failed ||= part.failed;
    }
    return { tests, failed };
  }

  record(
    run: RealRunTarget,
    suite: RealRunSuite,
    options: RealRunOptions = {},
  ): RealRunLine | undefined {
    this._check(run);
    if (!this.isOn(options.env) || (suite.tests === 0 && !suite.failed)) {
      return undefined;
    }
    const root = options.root ?? this.rootOf(suite.file);
    if (root === undefined) {
      throw new DeveloperError(
        'leyyo.test.real-runs-no-root',
        'No package.json above the test file names the repository of docs/real-runs.json',
        {
          file: suite.file,
          hint: 'The runs are recorded in docs/real-runs.json of the repository root: the nearest folder above the test file whose package.json has workspaces, else the nearest one with a package.json.',
          fix: 'Run the suite from a test file inside a repository.',
        },
      );
    }
    const date = this._dateOf(options.now ?? new Date());
    const cache = path.join(root, 'node_modules', '.cache', 'leyyo-test');
    fs.mkdirSync(cache, { recursive: true });
    const lock = path.join(cache, 'real-runs.lock');
    const owner = this._lock(lock);
    try {
      const sum = this._sumOfDay(path.join(cache, 'real-runs.json'), date, run, {
        ...suite,
        file: path.relative(root, suite.file),
      });
      const line: RealRunLine = {
        package: run.package,
        target: run.target,
        kind: run.kind,
        date,
        result: sum.failed ? 'fail' : 'pass',
        tests: sum.tests,
      };
      this._writeLine(path.join(root, 'docs', 'real-runs.json'), line);
      return line;
    } finally {
      this._unlock(lock, [owner]);
    }
  }

  /** Refuses a run that the site could not show. */
  private _check(run: RealRunTarget): void {
    const isKnown = (RealRunKindItems as readonly string[]).includes(run.kind);
    if (isKnown && run.package !== '' && run.target !== '') {
      return;
    }
    throw new DeveloperError(
      'leyyo.test.real-run-invalid',
      'A real run needs a package, a target and a known kind',
      {
        package: run.package,
        target: run.target,
        kind: run.kind,
        hint: `The line of docs/real-runs.json names the package, the server it ran against and its kind: ${RealRunKindItems.join(', ')}.`,
        fix: "Give all three: vitestKit.useRealRun({ package: '@leyyo/document-couchbase', target: 'Couchbase Server 8.0.3', kind: 'container' }).",
      },
    );
  }

  /** The local day of `time` as `YYYY-MM-DD`. */
  private _dateOf(time: Date): string {
    const two = (value: number): string => String(value).padStart(2, '0');
    return `${String(time.getFullYear())}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
  }

  /**
   * Puts the result of `suite` into the state of the day (`file`, emptied on a new day) and
   * answers the sum of the suites of `run` that ran this day.
   */
  private _sumOfDay(
    file: string,
    date: string,
    run: RealRunTarget,
    suite: RealRunSuite,
  ): Pick<RealRunSuite, 'tests' | 'failed'> {
    const read = this._readJson(file) as Partial<DayState> | undefined;
    const state: DayState =
      read?.date === date && typeof read.runs === 'object'
        ? { date, runs: read.runs }
        : { date, runs: {} };
    const key = [run.package, run.target, run.kind].join('\n');
    const suites = (state.runs[key] ??= {});
    suites[`${suite.file}\n${suite.name}`] = { tests: suite.tests, failed: suite.failed };
    this._writeJson(file, state);
    let tests = 0;
    let failed = false;
    for (const one of Object.values(suites)) {
      tests += one.tests;
      failed ||= one.failed;
    }
    return { tests, failed };
  }

  /** Replaces the line of the same package, target, kind and date in `file`, else adds `line`. */
  private _writeLine(file: string, line: RealRunLine): void {
    let doc: { runs: unknown[] } = { runs: [] };
    if (fs.existsSync(file)) {
      const read = this._readJson(file) as { runs?: unknown } | null | undefined;
      if (typeof read !== 'object' || read === null || !Array.isArray(read.runs)) {
        throw new DeveloperError(
          'leyyo.test.real-runs-unreadable',
          'docs/real-runs.json is not { "runs": [...] }',
          {
            file,
            hint: 'The file is JSON with one key, runs, a list of lines; a file of another shape is left as it is, so no line of it is lost.',
            fix: 'Repair the file by hand (git diff shows what broke it), or restore it with git checkout, then run the suite again.',
          },
        );
      }
      doc = { ...read, runs: [...(read.runs as unknown[])] };
    }
    const same = (one: unknown): boolean => {
      const other = one as Partial<RealRunLine> | null;
      return (
        other?.package === line.package &&
        other.target === line.target &&
        other.kind === line.kind &&
        other.date === line.date
      );
    };
    const index = doc.runs.findIndex(same);
    if (index === -1) {
      doc.runs.push(line);
    } else if (JSON.stringify(doc.runs[index]) === JSON.stringify(line)) {
      return;
    } else {
      doc.runs[index] = line;
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    this._writeJson(file, doc);
  }

  /** The JSON of `file`; `undefined` when it is missing or is not JSON. */
  private _readJson(file: string): unknown {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return undefined;
    }
  }

  /** Writes `value` as Prettier formats it, through a temp file of the same folder and a rename. */
  private _writeJson(file: string, value: unknown): void {
    const temp = `${file}.${String(process.pid)}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`);
    fs.renameSync(temp, file);
  }

  /**
   * Takes the lock folder `lock`, waiting for another writer; a lock older than `LOCK_STALE_MS`
   * was left by a run cut short and is taken over. Answers the owner: the name of the file that
   * marks the lock as this writer's.
   */
  private _lock(lock: string): string {
    const owner = randomUUID();
    const start = Date.now();
    const sleeper = new Int32Array(new SharedArrayBuffer(4));
    for (;;) {
      try {
        fs.mkdirSync(lock);
        fs.writeFileSync(path.join(lock, owner), '');
        return owner;
      } catch {
        // Held by another writer, left behind, or removed before the owner was written.
      }
      try {
        // The owners are read before the age, so only the stale lock is removed, never a newer one.
        const owners = fs.readdirSync(lock);
        if (Date.now() - fs.statSync(lock).mtimeMs >= LOCK_STALE_MS) {
          this._unlock(lock, owners);
          continue;
        }
      } catch {
        // Released in between: try again at once.
        continue;
      }
      if (Date.now() - start >= LOCK_WAIT_MS) {
        throw new DeveloperError(
          'leyyo.test.real-runs-locked',
          'Another writer holds the lock of docs/real-runs.json too long',
          {
            lock,
            hint: 'Test files that end together write their lines one after the other, behind a lock folder; a writer waits ten seconds for it.',
            fix: 'Run the suite again; a lock left by a run cut short is taken over after thirty seconds, or remove the lock folder by hand.',
          },
        );
      }
      // Sleeps without a timer, so a test file with fake timers cannot stop the wait.
      Atomics.wait(sleeper, 0, 0, LOCK_STEP_MS);
    }
  }

  /**
   * Removes the lock folder of `owners`. One that another writer took over meanwhile stays: its
   * owner is another file, and a folder that is not empty is not removed.
   */
  private _unlock(lock: string, owners: readonly string[]): void {
    try {
      for (const owner of owners) {
        fs.unlinkSync(path.join(lock, owner));
      }
      fs.rmdirSync(lock);
    } catch {
      // Not this lock any more.
    }
  }
}

/**
 * The runs against real servers: `realRuns.record(run, suite)` writes the line of a suite that
 * ran; under Vitest, `vitestKit.useRealRun(run)` does it for the suite it is called in.
 */
export const realRuns: RealRuns = new RealRunsImpl();
