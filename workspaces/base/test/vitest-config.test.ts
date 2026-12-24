import { describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { testMatch } from '@leyyo/core/testing';
import { leyyoVitest } from '@leyyo/test/vitest-config';

describe('leyyoVitest', () => {
  test('[test-t182] config() is the whole Vitest config of an application: the decorators, Node, test/, the lazy classes loaded', () => {
    const config = leyyoVitest.config();
    assert.equal(config.oxc, false);
    testMatch.same(
      (config.plugins ?? []).map((p) => (p as { name: string }).name),
      ['leyyo:tc39-decorators'],
    );
    testMatch.same(config.test, {
      include: ['test/**/*.test.ts'],
      environment: 'node',
      env: { LEYYO_LAZY: 'off' },
    });
    const own = leyyoVitest.config({
      test: { setupFiles: ['./vitest.setup.ts'], env: { TZ: 'UTC' } },
      plugins: [{ name: 'own' }],
    });
    testMatch.same(
      (own.plugins ?? []).map((p) => (p as { name: string }).name),
      ['leyyo:tc39-decorators', 'own'],
    );
    testMatch.like(own.test, {
      setupFiles: ['./vitest.setup.ts'],
      env: { LEYYO_LAZY: 'off', TZ: 'UTC' },
    });
  });

  test('[test-t183] the plugin transforms the standard decorators of a .ts file and keeps the class names; node_modules and other files are left', async () => {
    const plugin = leyyoVitest.plugin();
    const transform = plugin.transform as (
      code: string,
      id: string,
    ) => Promise<{ code: string } | null>;
    const source = [
      'const seen: string[] = [];',
      'function Mark(_value: unknown, context: ClassDecoratorContext): void {',
      '  seen.push(String(context.name));',
      '}',
      '@Mark class Order {}',
      'export { seen, Order };',
    ].join('\n');
    const result = await transform.call({}, source, '/app/src/order.ts');
    assert.ok(result !== null);
    assert.ok(!result.code.includes('@Mark'));
    assert.ok(result.code.includes('__name') || result.code.includes('"Order"'));
    assert.equal(await transform.call({}, source, '/app/node_modules/x/order.ts'), null);
    assert.equal(await transform.call({}, source, '/app/src/order.js'), null);
  });
});
