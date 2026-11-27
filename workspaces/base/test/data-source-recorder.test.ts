import { ServiceUnavailableError } from '@leyyo/core';
import { testTool } from '@leyyo/core/testing';
import { dataSourceContractSuite } from '@leyyo/test/vitest';
import {
  fakeCoreMetrics,
  FakeSourceHost,
  FakeSourceSetup,
  fakeSources,
} from './fixtures/fake-source.ts';

// The recorder given by the caller (`infra: () => testTool.infra()`), and the lazy open without its
// `native` and without a gate; the sections of the parts left out (optional connections, inject,
// the options check) and the test of a failed first open are skipped.
dataSourceContractSuite(12, {
  area: 'fake',
  tech: 'memory',
  pool: fakeSources,
  setup: (name) => FakeSourceSetup.create(name).configure({}),
  host: () => new FakeSourceHost(),
  operate: (source) => source.query(),
  unavailable: ServiceUnavailableError,
  infra: () => testTool.infra(),
  lazy: {
    setup: (name) => FakeSourceSetup.create(name).configure({ eager: false }),
  },
  reset: () => {
    fakeCoreMetrics.$testReset();
  },
});
