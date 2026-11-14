import { ServiceUnavailableError } from '@leyyo/core';
import { dataSourceContractSuite } from '@leyyo/test/vitest';
import { FakeSourceHost, FakeSourceSetup, fakeSources } from './fixtures/fake-source.ts';

// Only the parts every area has: the sections of the parts left out (optional connections,
// health, metrics, the options check) are skipped.
dataSourceContractSuite(10, {
  area: 'fake',
  tech: 'memory',
  pool: fakeSources,
  setup: (name) => FakeSourceSetup.create(name).configure({}),
  host: () => new FakeSourceHost(),
  operate: (source) => source.query(),
  unavailable: ServiceUnavailableError,
});
