import { strict as assert } from 'node:assert';
import { afterAll, beforeAll, test } from 'vitest';
import { vitestKit } from '@leyyo/test/vitest';

// A suite whose server does not come up: its setup fails, and its cleanup trips over what the
// setup never made.
vitestKit.useRealRun(
  { package: '@leyyo/graphdb-neo4j', target: 'Neo4j 2026.01', kind: 'container' },
  { root: process.env['TEST_BROKEN_ROOT'] ?? '' },
);

const server: { close?: () => void } = {};

beforeAll(() => {
  throw new RangeError('the server is not ready');
});

afterAll(() => {
  (server.close as () => void)();
});

test('[test-t0] never runs', () => {
  assert.fail('the setup failed');
});
