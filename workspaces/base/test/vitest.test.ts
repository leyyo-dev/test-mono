import fs from 'node:fs';
import { describe, test, vi } from 'vitest';
import { AssertionError, strict as assert } from 'node:assert';
import { DeveloperError, lifecycle, NotFoundError } from '@leyyo/core';
import { testKit } from '@leyyo/test';
import { vitestConditions, vitestKit } from '@leyyo/test/vitest';
import { createServer, defaultServerConditions } from 'vite';
import { OrderController, OrderRepo } from './fixture.ts';
import { slugTool, titleSlug, type SlugTool } from './fixtures/slug-tool.ts';

class BaseRepo {
  count(): number {
    return 1;
  }
}

class ChildRepo extends BaseRepo {
  find(id: string): string {
    return id;
  }
}

describe('useTestApp, one application for the file', () => {
  const repo = vitestKit.mockOf(OrderRepo);
  const app = vitestKit.useTestApp({
    overrides: [{ key: OrderRepo, provider: { useValue: repo } }],
  });

  test('[test-t100] the application runs inside the tests, with the mock in place', async () => {
    assert.equal(lifecycle.state, 'running');
    repo.find.mockReturnValue({ id: 'm1', total: 3, secret: 's' });
    const result = await app().call(OrderController, 'get', { id: 'm1' });
    testKit.assertSuccess(result);
    assert.deepEqual(repo.find.mock.calls, [['m1']]);
  });

  test('[test-t101] assertFailure checks the class and the params of a failed call and of a reply', async () => {
    repo.find.mockReturnValue(undefined);
    const result = await app().call(OrderController, 'get', { id: 'x' });
    testKit.assertFailure(result, NotFoundError, { entity: 'order' });
    assert.throws(() => {
      testKit.assertFailure(result, NotFoundError, { entity: 'user' });
    }, AssertionError);
    assert.throws(() => {
      testKit.assertSuccess(result);
    }, AssertionError);
    const reply = await app().inject({ method: 'GET', path: '/orders/x' });
    testKit.assertFailure(reply, NotFoundError);
  });
});

describe('useTestApp, one application per test', () => {
  const app = vitestKit.useTestApp({ per: 'test', config: { ORDERS_CURRENCY: 'USD' } });
  let first: unknown;

  test('[test-t102] each test gets a running application', async () => {
    first = app();
    const result = await app().call(OrderController, 'get', { id: 'o1' });
    assert.ok(result.ok);
    assert.equal((result.body as { currency?: unknown }).currency, 'USD');
  });

  test('[test-t103] the next test gets a new one', () => {
    assert.notEqual(app(), first);
    assert.ok(app().logs.some((r) => r.message === 'application started'));
  });
});

describe('mockOf and outside the tests', () => {
  test('[test-t104] mocks the methods of the class and its parents', () => {
    const mock = vitestKit.mockOf(ChildRepo);
    mock.count.mockReturnValue(7);
    assert.equal(mock.count(), 7);
    assert.equal(mock.find('a'), undefined);
    assert.deepEqual(Object.keys(mock).sort(), ['count', 'find']);
  });

  test('[test-t105] assertSuccess fails on a reply of 400 or more, also one without an error body', () => {
    assert.throws(() => {
      testKit.assertSuccess({ status: 500, headers: {}, body: undefined });
    }, AssertionError);
    assert.throws(() => {
      testKit.assertSuccess({ status: 503, headers: {}, body: 'down' });
    }, AssertionError);
    testKit.assertSuccess({ status: 200, headers: {}, body: {} });
  });

  test('[test-t106] assertFailure fails on a success and on another class', () => {
    assert.throws(
      () => {
        testKit.assertFailure({ status: 200, headers: {}, body: {} }, NotFoundError);
      },
      { name: 'AssertionError', message: /expected to fail with NotFoundError, got a success/ },
    );
    assert.throws(() => {
      testKit.assertFailure({ status: 500, headers: {}, body: undefined }, NotFoundError);
    }, AssertionError);
  });
});

class LinkRepo {
  @Remember
  accessor last = 'none';

  async load(id: string): Promise<string> {
    return Promise.resolve(id);
  }
}

function Remember<V>(
  target: ClassAccessorDecoratorTarget<LinkRepo, V>,
): ClassAccessorDecoratorResult<LinkRepo, V> {
  return target;
}

describe('mockOf, the shapes of a Leyyo export', () => {
  test('[test-t139] mocks an instance whose class is not exported, by its interface, and leaves it as it is', () => {
    const mock = vitestKit.mockOf(slugTool);
    mock.create.mockReturnValue('a-b');
    assert.equal(mock.create('A B'), 'a-b');
    assert.equal(mock.lower('X'), undefined);
    assert.deepEqual(mock.create.mock.calls, [['A B']]);
    assert.deepEqual(Object.keys(mock).sort(), ['create', 'isTaken', 'lower', 'made', 'separator']);
    assert.equal(slugTool.create('A B'), 'a-b');
    assert.equal(Object.hasOwn(slugTool, 'create'), false);
  });

  test('[test-t140] getters are properties answering undefined, a value of values, or what a spy says', () => {
    const mock = vitestKit.mockOf(slugTool, { separator: '_' });
    assert.equal(mock.separator, '_');
    assert.equal(mock.made, undefined);
    vi.spyOn(mock, 'made', 'get').mockReturnValue(4);
    assert.equal(mock.made, 4);
  });

  test('[test-t141] async methods answer a resolved undefined, sync ones undefined', async () => {
    const mock = vitestKit.mockOf(slugTool);
    const taken = mock.isTaken('x');
    assert.ok(taken instanceof Promise);
    assert.equal(await taken, undefined);
    mock.isTaken.mockResolvedValue(true);
    assert.equal(await mock.isTaken('x'), true);
    assert.equal(mock.create('x'), undefined);
    const repo = vitestKit.mockOf(LinkRepo);
    assert.ok(repo.load('a') instanceof Promise);
    assert.equal(await repo.load('a'), undefined);
  });

  test('[test-t142] functions of values become the implementations of the mocks, other values stay as given', () => {
    const repo = vitestKit.mockOf(OrderRepo, {
      find: (id) => ({ id, total: 1, secret: 's' }),
    });
    assert.deepEqual(repo.find('o9'), { id: 'o9', total: 1, secret: 's' });
    assert.deepEqual(repo.find.mock.calls, [['o9']]);
    const links = vitestKit.mockOf(LinkRepo, { last: 'l1' });
    assert.equal(links.last, 'l1');
    links.last = 'l2';
    assert.equal(links.last, 'l2');
    assert.equal(vitestKit.mockOf(LinkRepo).last, undefined);
  });

  test('[test-t143] without a source, every member read is one vi.fn and the mock is no promise', async () => {
    const mock = vitestKit.mockOf<SlugTool>(undefined, { separator: '.' });
    assert.equal(mock.separator, '.');
    assert.equal(Reflect.get(mock, 'create'), Reflect.get(mock, 'create'));
    mock.create.mockReturnValue('x');
    assert.equal(mock.create('X'), 'x');
    assert.equal((mock as unknown as { then?: unknown }).then, undefined);
    assert.equal(await Promise.resolve(mock), mock);
    assert.equal(Object.prototype.toString.call(mock), '[object Object]');
  });
});

describe('mockInPlace', () => {
  test('[test-t144] replaces the members of the live instance, so code importing it sees the mocks', async () => {
    const mock = vitestKit.mockInPlace(slugTool, { separator: '+' });
    assert.equal(mock, slugTool);
    mock.create.mockReturnValue('mocked');
    assert.equal(titleSlug('A B'), 'mocked');
    assert.equal(slugTool.separator, '+');
    assert.equal(await slugTool.isTaken('taken'), undefined);
    assert.equal(slugTool.lower('X'), undefined);
  });

  test('[test-t145] puts the originals back when the test ends, also after two mocks of one instance', () => {
    assert.equal(titleSlug('A B'), 'a-b');
    assert.equal(slugTool.separator, '-');
    assert.equal(slugTool.lower('X'), 'x');
    assert.equal(Object.hasOwn(slugTool, 'create'), false);
    assert.deepEqual(Object.keys(slugTool).sort(), ['_separator', 'count', 'lower']);
    vitestKit.mockInPlace(slugTool);
    vitestKit.mockInPlace(slugTool, { separator: '*' });
    assert.equal(slugTool.separator, '*');
  });

  test('[test-t146] the second mock of the previous test is gone too', async () => {
    assert.equal(slugTool.separator, '-');
    assert.equal(await slugTool.isTaken('taken'), true);
    assert.equal(Object.getOwnPropertyDescriptor(slugTool, 'separator'), undefined);
  });

  test('[test-t147] a frozen instance is refused before anything changes', () => {
    const frozen = Object.freeze(new OrderRepo());
    assert.throws(
      () => vitestKit.mockInPlace(frozen),
      (e: unknown) => e instanceof DeveloperError && e.code === 'leyyo.test.mock-locked',
    );
    assert.deepEqual(frozen.find('o1')?.id, 'o1');
  });
});

describe('vitestConditions', () => {
  const server = [...defaultServerConditions.filter((c) => c !== 'module'), 'module-sync'];

  test('[test-t107] dist mode answers the conditions of Node without the source condition', () => {
    assert.deepEqual(vitestConditions.of('dist', '@leyyo/x-mono'), server);
  });

  test('[test-t108] any other mode adds the source condition to the conditions of Node', () => {
    assert.deepEqual(vitestConditions.of('test', '@leyyo/x-mono'), ['@leyyo/x-mono', ...server]);
    assert.deepEqual(vitestConditions.of('development', '@leyyo/x-mono'), [
      '@leyyo/x-mono',
      ...server,
    ]);
  });

  test('[test-t109] module is absent in both modes, though Vite lists it', () => {
    assert.ok(defaultServerConditions.includes('module'));
    assert.ok(!vitestConditions.of('dist', '@leyyo/x-mono').includes('module'));
    assert.ok(!vitestConditions.of('test', '@leyyo/x-mono').includes('module'));
  });

  test('[test-t110] the source condition comes first, and every call answers a new array', () => {
    const conditions = vitestConditions.of('test', '@leyyo/x-mono');
    assert.equal(conditions[0], '@leyyo/x-mono');
    assert.equal(conditions.indexOf('@leyyo/x-mono'), conditions.lastIndexOf('@leyyo/x-mono'));
    conditions.push('extra');
    assert.ok(!vitestConditions.of('test', '@leyyo/x-mono').includes('extra'));
  });

  /**
   * Which file of the package `name` with `exports` a test file gets, and which one a package in
   * `node_modules` that the test file imports: the first through Vite with the conditions of the
   * kit, the second from Node itself (`import` and `require`).
   */
  const copiesOf = async (exports: Record<string, string>): Promise<unknown> => {
    const folder = vitestKit.tempFolder({
      'package.json': '{ "type": "module" }',
      'node_modules/realm/package.json': JSON.stringify({ name: 'realm', exports }),
      'node_modules/realm/index.mjs': "export const file = 'index.mjs';",
      'node_modules/realm/bundler.mjs': "export const file = 'bundler.mjs';",
      'node_modules/realm/index.js': "exports.file = 'index.js';",
      'node_modules/user/package.json': '{ "name": "user", "type": "module", "main": "index.js" }',
      'node_modules/user/index.js': [
        "import { createRequire } from 'node:module';",
        "export { file as imported } from 'realm';",
        "export const required = createRequire(import.meta.url)('realm').file;",
      ].join('\n'),
      'entry.js':
        "export { file as test } from 'realm'; export { imported, required } from 'user';",
    });
    const conditions = vitestConditions.of('test', '@leyyo/x-mono');
    const vite = await createServer({
      root: folder.path,
      configFile: false,
      logLevel: 'silent',
      appType: 'custom',
      server: { middlewareMode: true, ws: false, watch: null },
      optimizeDeps: { noDiscovery: true },
      resolve: { conditions },
      ssr: { resolve: { conditions, externalConditions: conditions } },
    });
    try {
      return { ...(await vite.ssrLoadModule('/entry.js')) };
    } finally {
      await vite.close();
    }
  };

  test('[test-t179] a package with a CommonJS file, an ES module for Node and one for bundlers is loaded once: a test gets the copy that Node gives its packages', async () => {
    assert.deepEqual(
      await copiesOf({
        module: './bundler.mjs',
        'module-sync': './index.mjs',
        node: './index.js',
        default: './index.mjs',
      }),
      { test: 'index.mjs', imported: 'index.mjs', required: 'index.mjs' },
    );
  });

  test('[test-t180] module-sync wins or loses by its place in the exports, with or without an import key, as in Node', async () => {
    const same = (file: string): unknown => ({ test: file, imported: file, required: file });
    assert.deepEqual(
      await copiesOf({ 'module-sync': './index.mjs', default: './index.js' }),
      same('index.mjs'),
    );
    assert.deepEqual(
      await copiesOf({ node: './index.js', 'module-sync': './index.mjs' }),
      same('index.js'),
    );
    assert.deepEqual(
      await copiesOf({ 'module-sync': './index.mjs', import: './bundler.mjs' }),
      same('index.mjs'),
    );
  });
});

describe('the shared suites', () => {
  test('[test-t156] define their tests with test and assert with node:assert and testMatch, never it or expect', () => {
    for (const name of ['guard-suite.ts', 'data-source-suite.ts']) {
      const source = fs.readFileSync(new URL(`../src/vitest/${name}`, import.meta.url), 'utf8');
      const imported = (/import \{([^}]*)\} from 'vitest';/.exec(source)?.[1] ?? '')
        .split(',')
        .map((i) => i.trim());
      assert.ok(imported.includes('test'), name);
      assert.ok(!imported.includes('it') && !imported.includes('expect'), name);
      assert.ok(source.includes("import { strict as assert } from 'node:assert';"), name);
      assert.match(
        source,
        /import \{[^}]*\btestMatch\b[^}]*\} from '@leyyo\/core\/testing';/,
        name,
      );
      assert.doesNotMatch(source, /\b(it|expect)\(/, name);
    }
  });
});
