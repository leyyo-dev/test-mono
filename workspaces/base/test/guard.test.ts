import { guardSuite } from '@leyyo/test/vitest';

guardSuite(6, '@leyyo/test', () => import('@leyyo/test'));
