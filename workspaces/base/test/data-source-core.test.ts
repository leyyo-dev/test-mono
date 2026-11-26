import { ServiceUnavailableError } from '@leyyo/core';
import { dataSourceContractSuite } from '@leyyo/test/vitest';
import {
  fakeCoreMetrics,
  FakeSourceHost,
  FakeSourceSetup,
  fakeSources,
  InjectFake,
} from './fixtures/fake-source.ts';

// Health and metrics through the contracts of the core, read from the recorder the suite plugs in
// itself (`infra: true`).
dataSourceContractSuite(11, {
  area: 'fake',
  tech: 'memory',
  pool: fakeSources,
  setup: (name) => FakeSourceSetup.create(name).configure({}),
  bare: (name) => FakeSourceSetup.create(name),
  host: () => new FakeSourceHost(),
  operate: (source) => source.query(),
  unavailable: ServiceUnavailableError,
  failOpen: (source, isFailing) => {
    source.isFailing = isFailing;
  },
  drop: (source, isDropped) => {
    source.isDropped = isDropped;
  },
  inject: (name) => InjectFake(name),
  infra: true,
  reset: () => {
    fakeCoreMetrics.$testReset();
  },
});
