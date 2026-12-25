import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import { DeveloperError } from '@leyyo/core';
import { RealRunKindItems, realRuns, type RealRunSuite, type RealRunTarget } from '@leyyo/test';
import { vitestKit } from '@leyyo/test/vitest';
import { check } from 'prettier';

const ON = { LEYYO_REAL_RUNS: '1' };
const DAY = new Date(2026, 11, 23, 12);
const NEXT_DAY = new Date(2026, 11, 24, 12);
const COUCHBASE: RealRunTarget = {
  package: '@leyyo/document-couchbase',
  target: 'Couchbase Server 8.0.3',
  kind: 'container',
};

/** A suite of `file` in a repository at `root` that ran `tests` tests. */
function suiteOf(root: string, file: string, tests: number, failed = false): RealRunSuite {
  return {
    file: path.join(root, 'workspaces/couchbase/test', file),
    name: 'server',
    tests,
    failed,
  };
}

/** The text and the lines of `docs/real-runs.json` of `root`. */
function fileOf(root: string): { text: string; runs: unknown[] } {
  const text = fs.readFileSync(path.join(root, 'docs/real-runs.json'), 'utf8');
  return { text, runs: (JSON.parse(text) as { runs: unknown[] }).runs };
}

describe('realRuns.record', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('[test-t166] the file is made with the line of the suite, as Prettier formats it, only when switched on', async () => {
    const root = vitestKit.tempFolder().path;
    const suite = suiteOf(root, 'couchbase.test.ts', 39);
    assert.equal(realRuns.envKey, 'LEYYO_REAL_RUNS');
    assert.equal(realRuns.isOn({}), false);
    assert.equal(realRuns.isOn({ LEYYO_REAL_RUNS: '0' }), false);
    assert.equal(realRuns.isOn({ LEYYO_REAL_RUNS: 'true' }), true);
    assert.equal(realRuns.record(COUCHBASE, suite, { root, now: DAY, env: {} }), undefined);
    assert.deepEqual(fs.readdirSync(root), []);

    const line = realRuns.record(COUCHBASE, suite, { root, now: DAY, env: ON });
    const expected = { ...COUCHBASE, date: '2026-12-23', result: 'pass', tests: 39 };
    assert.deepEqual(line, expected);
    const { text, runs } = fileOf(root);
    assert.deepEqual(runs, [expected]);
    assert.deepEqual(Object.keys(runs[0] as object), [
      'package',
      'target',
      'kind',
      'date',
      'result',
      'tests',
    ]);
    assert.equal(await check(text, { parser: 'json' }), true);
    assert.equal(text.endsWith('}\n'), true);
  });

  test('[test-t167] a second run of the day replaces its line, the same result leaves the file alone, a new day adds a line', () => {
    const old = { ...COUCHBASE, date: '2026-12-16', result: 'pass', tests: 39 };
    const other = { package: '@leyyo/document-mongodb', target: 'MongoDB 8', kind: 'container' };
    const folder = vitestKit.tempFolder({
      'docs/real-runs.json': JSON.stringify({ runs: [old, { ...other, date: '2026-12-23' }] }),
    });
    const root = folder.path;
    realRuns.record(COUCHBASE, suiteOf(root, 'couchbase.test.ts', 39), { root, now: DAY, env: ON });
    realRuns.record(COUCHBASE, suiteOf(root, 'couchbase.test.ts', 41), { root, now: DAY, env: ON });
    const today = { ...COUCHBASE, date: '2026-12-23', result: 'pass', tests: 41 };
    assert.deepEqual(fileOf(root).runs, [old, { ...other, date: '2026-12-23' }, today]);

    const file = folder.pathOf('docs/real-runs.json');
    const stamp = new Date(2026, 0, 1);
    fs.utimesSync(file, stamp, stamp);
    realRuns.record(COUCHBASE, suiteOf(root, 'couchbase.test.ts', 41), { root, now: DAY, env: ON });
    assert.equal(fs.statSync(file).mtimeMs, stamp.getTime());

    realRuns.record(COUCHBASE, suiteOf(root, 'couchbase.test.ts', 2, true), {
      root,
      now: NEXT_DAY,
      env: ON,
    });
    assert.deepEqual(fileOf(root).runs.slice(2), [
      today,
      { ...COUCHBASE, date: '2026-12-24', result: 'fail', tests: 2 },
    ]);
  });

  test('[test-t168] the suites of one package make one line: their tests summed, pass only when all passed', () => {
    const root = vitestKit.tempFolder().path;
    const options = { root, now: DAY, env: ON };
    realRuns.record(COUCHBASE, suiteOf(root, 'couchbase.test.ts', 39), options);
    const failed = realRuns.record(COUCHBASE, suiteOf(root, 'limits.test.ts', 3, true), options);
    assert.deepEqual([failed?.result, failed?.tests], ['fail', 42]);
    // The failing file alone, run again and green: its own part changes, the other stays.
    const fixed = realRuns.record(COUCHBASE, suiteOf(root, 'limits.test.ts', 4), options);
    assert.deepEqual([fixed?.result, fixed?.tests], ['pass', 43]);
    assert.equal(fileOf(root).runs.length, 1);
    // Another target of the same package is a line of its own.
    realRuns.record(
      { ...COUCHBASE, target: 'Couchbase Capella', kind: 'account' },
      suiteOf(root, 'couchbase.test.ts', 39),
      options,
    );
    assert.equal(fileOf(root).runs.length, 2);
  });

  test('[test-t169] a suite that ran no test writes nothing; a hook that failed before the tests writes fail', () => {
    const root = vitestKit.tempFolder().path;
    const options = { root, now: DAY, env: ON };
    assert.equal(
      realRuns.record(COUCHBASE, suiteOf(root, 'couchbase.test.ts', 0), options),
      undefined,
    );
    assert.deepEqual(fs.readdirSync(root), []);
    const line = realRuns.record(COUCHBASE, suiteOf(root, 'couchbase.test.ts', 0, true), options);
    assert.deepEqual([line?.result, line?.tests], ['fail', 0]);
  });

  test('[test-t170] an unknown kind or an empty name is refused also when off; a file of another shape is refused and left as it is', () => {
    const folder = vitestKit.tempFolder({ 'docs/real-runs.json': '[]\n' });
    const root = folder.path;
    const suite = suiteOf(root, 'couchbase.test.ts', 1);
    assert.deepEqual(RealRunKindItems, ['account', 'server', 'container', 'emulator']);
    for (const run of [
      { ...COUCHBASE, kind: 'docker' as 'container' },
      { ...COUCHBASE, package: '' },
      { ...COUCHBASE, target: '' },
    ]) {
      assert.throws(
        () => realRuns.record(run, suite, { root, env: {} }),
        (e: unknown) => e instanceof DeveloperError && e.code === 'leyyo.test.real-run-invalid',
      );
    }
    assert.throws(
      () => realRuns.record(COUCHBASE, suite, { root, env: ON }),
      (e: unknown) => e instanceof DeveloperError && e.code === 'leyyo.test.real-runs-unreadable',
    );
    assert.equal(fs.readFileSync(folder.pathOf('docs/real-runs.json'), 'utf8'), '[]\n');
    // The lock is released after the refusal.
    assert.deepEqual(fs.readdirSync(folder.pathOf('node_modules/.cache/leyyo-test')), [
      'real-runs.json',
    ]);
  });

  test('[test-t171] the file is found at the monorepo root above the workspace, else next to the nearest package.json', () => {
    const mono = vitestKit.tempFolder({
      'package.json': '{ "workspaces": ["workspaces/couchbase"] }',
      'workspaces/couchbase/package.json': '{}',
      'workspaces/couchbase/test/couchbase.test.ts': '',
    });
    const testFile = mono.pathOf('workspaces/couchbase/test/couchbase.test.ts');
    assert.equal(realRuns.rootOf(testFile), mono.path);
    realRuns.record(
      COUCHBASE,
      { file: testFile, name: 'server', tests: 5, failed: false },
      { now: DAY, env: ON },
    );
    assert.equal(fileOf(mono.path).runs.length, 1);

    const single = vitestKit.tempFolder({ 'package.json': '{}', 'test/a.test.ts': '' });
    assert.equal(realRuns.rootOf(single.pathOf('test/a.test.ts')), single.path);
    assert.equal(realRuns.rootOf(single.pathOf('test')), single.path);
  });

  test('[test-t172] tally counts the tests that ran, below any depth, and sees a failed test or hook', () => {
    const pass = { type: 'test', result: { state: 'pass' } };
    const fail = { type: 'test', result: { state: 'fail' } };
    const skipped = { type: 'test', result: { state: 'skip' } };
    const pending = { type: 'test' };
    const inner = { type: 'suite', result: { state: 'pass' }, tasks: [pass, skipped] };
    assert.deepEqual(realRuns.tally({ type: 'suite', tasks: [pass, pending, inner] }), {
      tests: 2,
      failed: false,
    });
    assert.deepEqual(realRuns.tally({ type: 'suite', tasks: [inner, fail] }), {
      tests: 2,
      failed: true,
    });
    assert.deepEqual(
      realRuns.tally({ type: 'suite', result: { state: 'fail' }, tasks: [skipped] }),
      {
        tests: 0,
        failed: true,
      },
    );
    assert.deepEqual(realRuns.tally({ type: 'suite', tasks: [] }), { tests: 0, failed: false });
  });

  test('[test-t173] test files of one repository that end at the same time lose no line, also behind a lock left by a run cut short', async () => {
    const folder = vitestKit.tempFolder();
    const root = folder.path;
    const lock = folder.pathOf('node_modules/.cache/leyyo-test/real-runs.lock');
    fs.mkdirSync(lock, { recursive: true });
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, old, old);
    const source = new URL('../src/real-runs.ts', import.meta.url).href;
    const code = `
      import { realRuns } from ${JSON.stringify(source)};
      const [root, name] = process.argv.slice(-2);
      for (const target of ['one', 'two', 'three']) {
        realRuns.record(
          { package: name, target, kind: 'emulator' },
          { file: root + '/test/' + name + '.test.ts', name: 'server', tests: 1, failed: false },
          { root },
        );
      }`;
    const names = Array.from({ length: 8 }, (_, index) => `@leyyo/writer-${String(index)}`);
    const run = promisify(execFile);
    await Promise.all(
      names.map((name) =>
        run(process.execPath, ['--input-type=module', '-e', code, '--', root, name], {
          cwd: path.dirname(fileURLToPath(import.meta.url)),
          env: { ...process.env, ...ON },
        }),
      ),
    );
    const { text, runs } = fileOf(root);
    assert.equal(runs.length, 24);
    const lines = runs as { package: string; target: string }[];
    assert.equal(new Set(lines.map((l) => `${l.package} ${l.target}`)).size, 24);
    assert.equal(await check(text, { parser: 'json' }), true);
    assert.deepEqual(fs.readdirSync(path.join(root, 'docs')), ['real-runs.json']);
    assert.equal(fs.existsSync(lock), false);
  });

  test('[test-t184] a writer that lost its lock to the next one leaves that lock in place', () => {
    const folder = vitestKit.tempFolder();
    const lock = folder.pathOf('node_modules/.cache/leyyo-test/real-runs.lock');
    const rename = fs.renameSync;
    // While this writer works, its lock grows stale and another writer takes it over.
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      fs.rmSync(lock, { recursive: true });
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'next'), '');
      rename(from, to);
    });
    realRuns.record(COUCHBASE, suiteOf(folder.path, 'a.test.ts', 1), {
      root: folder.path,
      now: DAY,
      env: ON,
    });
    assert.deepEqual(fs.readdirSync(lock), ['next']);
  });

  test('[test-t185] a waiter that saw a stale lock does not remove the one another waiter took over', () => {
    const folder = vitestKit.tempFolder();
    const lock = folder.pathOf('node_modules/.cache/leyyo-test/real-runs.lock');
    fs.mkdirSync(lock, { recursive: true });
    fs.writeFileSync(path.join(lock, 'dead'), '');
    const old = new Date(Date.now() - 60_000);
    fs.utimesSync(lock, old, old);
    const stat = fs.statSync;
    const seen: string[][] = [];
    vi.spyOn(fs, 'statSync').mockImplementation(((file: string) => {
      const result = stat(file);
      if (file === lock) {
        seen.push(fs.readdirSync(lock));
        fs.rmSync(lock, { recursive: true });
        if (seen.length === 1) {
          // The other waiter is faster: the lock is its own from here on, until the next look.
          fs.mkdirSync(lock);
          fs.writeFileSync(path.join(lock, 'next'), '');
        }
      }
      return result;
    }) as never);
    realRuns.record(COUCHBASE, suiteOf(folder.path, 'a.test.ts', 1), {
      root: folder.path,
      now: DAY,
      env: ON,
    });
    assert.deepEqual(seen, [['dead'], ['next']]);
    assert.equal(fs.existsSync(lock), false);
  });
});
