import { guardSuite } from '@leyyo/test/vitest';

// The base loads again with the driver; its duplicate is forgotten, so the driver's own is checked.
guardSuite(7, '@test/guard-driver', () => import('./fixtures/guard-driver.ts'));
