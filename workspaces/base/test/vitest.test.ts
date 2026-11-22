import { describe, test } from 'vitest';
import { AssertionError, strict as assert } from 'node:assert';
import { lifecycle, NotFoundError } from '@leyyo/core';
import { testKit } from '@leyyo/test';
import { vitestConditions, vitestKit } from '@leyyo/test/vitest';
import { defaultServerConditions } from 'vite';
import { OrderController, OrderRepo } from './fixture.ts';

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

describe('vitestConditions', () => {
  const server = defaultServerConditions.filter((c) => c !== 'module');

  test('[test-t107] dist mode answers the server conditions of Vite without the source condition', () => {
    assert.deepEqual(vitestConditions.of('dist', '@leyyo/x-mono'), server);
  });

  test('[test-t108] any other mode adds the source condition to the server conditions', () => {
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
});
