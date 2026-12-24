import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { DeveloperError } from '@leyyo/core';
import { vitestKit } from '@leyyo/test/vitest';

// One repository for the suites below; inside the temp root of the file, removed with it.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'real-run-'));
const options = { root, now: new Date(2026, 11, 23, 12), env: { LEYYO_REAL_RUNS: '1' } };
const NEO4J = {
  package: '@leyyo/graphdb-neo4j',
  target: 'Neo4j 2026.01',
  kind: 'container',
} as const;
const NEPTUNE = {
  package: '@leyyo/graphdb-neptune',
  target: 'Amazon Neptune 1.4',
  kind: 'account',
} as const;

describe('a suite whose server is there', () => {
  vitestKit.useRealRun(NEO4J, options);

  test('[test-t174] its tests run', () => {
    assert.equal(fs.existsSync(path.join(root, 'docs')), false);
  });

  describe('inner', () => {
    test('[test-t175] the tests of an inner suite count too', () => {
      assert.equal(fs.existsSync(path.join(root, 'docs')), false);
    });
  });
});

describe.skipIf(options.env.LEYYO_REAL_RUNS === '1')('a suite whose server is missing', () => {
  vitestKit.useRealRun(NEPTUNE, options);

  test('[test-t176] never runs', () => {
    assert.fail('the suite is skipped');
  });
});

describe('after the suites', () => {
  test('[test-t177] the suite that ran has its line with the tests that ran; the skipped one wrote nothing; a wrong kind is refused at once', () => {
    const text = fs.readFileSync(path.join(root, 'docs/real-runs.json'), 'utf8');
    assert.deepEqual(JSON.parse(text), {
      runs: [{ ...NEO4J, date: '2026-12-23', result: 'pass', tests: 2 }],
    });
    assert.throws(
      () => {
        vitestKit.useRealRun({ ...NEO4J, kind: 'docker' as 'container' });
      },
      (e: unknown) => e instanceof DeveloperError && e.code === 'leyyo.test.real-run-invalid',
    );
  });

  test('[test-t181] a suite whose setup fails is recorded as failed, also when its own cleanup throws after it', async () => {
    const broken = fs.mkdtempSync(path.join(os.tmpdir(), 'real-run-broken-'));
    const top = fileURLToPath(new URL('../../../', import.meta.url));
    const run = promisify(execFile)(
      process.execPath,
      [
        path.join(top, 'node_modules/vitest/vitest.mjs'),
        'run',
        '--root',
        top,
        '--config',
        path.join(top, 'workspaces/base/test/fixtures/real-run/vitest.config.ts'),
      ],
      { cwd: top, env: { ...process.env, LEYYO_REAL_RUNS: '1', TEST_BROKEN_ROOT: broken } },
    );
    await assert.rejects(run, /the server is not ready/);
    const { runs } = JSON.parse(
      fs.readFileSync(path.join(broken, 'docs/real-runs.json'), 'utf8'),
    ) as { runs: { result: string; tests: number }[] };
    assert.deepEqual(
      runs.map((r) => [r.result, r.tests]),
      [['fail', 0]],
    );
  }, 60_000);
});
