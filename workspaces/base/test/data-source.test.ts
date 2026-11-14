import { ServiceUnavailableError } from '@leyyo/core';
import { dataSourceContractSuite } from '@leyyo/test/vitest';
import {
  fakeHealth,
  fakeMetrics,
  FakeMetricsService,
  FakeSourceHost,
  FakeSourceSetup,
  fakeSources,
  InjectFake,
} from './fixtures/fake-source.ts';

dataSourceContractSuite(9, {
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
  health: fakeHealth,
  inject: (name) => InjectFake(name),
  metrics: {
    service: () => new FakeMetricsService(),
    attach: (service) => {
      fakeMetrics.attach(service);
    },
    render: (service) => service.render(),
  },
  reset: () => {
    fakeHealth.$testReset();
    fakeMetrics.$testReset();
  },
});
