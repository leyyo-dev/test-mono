import { describe, expect, it } from 'vitest';
import { lifecycle, NotFoundError } from '@leyyo/core';
import { vitestKit } from '@leyyo/test/vitest';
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

describe('[2.1] useTestApp, one application for the file', () => {
  const repo = vitestKit.mockOf(OrderRepo);
  const app = vitestKit.useTestApp({
    overrides: [{ key: OrderRepo, provider: { useValue: repo } }],
  });

  it('[2.1.1] the application runs inside the tests, with the mock in place', async () => {
    expect(lifecycle.state).toBe('running');
    repo.find.mockReturnValue({ id: 'm1', total: 3, secret: 's' });
    const result = await app().call(OrderController, 'get', { id: 'm1' });
    expect(result).toSucceed();
    expect(repo.find.mock.calls).toEqual([['m1']]);
  });

  it('[2.1.2] toFailWith checks the class and the params of a failed call and of a reply', async () => {
    repo.find.mockReturnValue(undefined);
    const result = await app().call(OrderController, 'get', { id: 'x' });
    expect(result).toFailWith(NotFoundError, { entity: 'order' });
    expect(result).not.toFailWith(NotFoundError, { entity: 'user' });
    expect(result).not.toSucceed();
    const reply = await app().inject({ method: 'GET', path: '/orders/x' });
    expect(reply).toFailWith(NotFoundError);
  });
});

describe('[2.2] useTestApp, one application per test', () => {
  const app = vitestKit.useTestApp({ per: 'test', config: { ORDERS_CURRENCY: 'USD' } });
  let first: unknown;

  it('[2.2.1] each test gets a running application', async () => {
    first = app();
    expect(await app().call(OrderController, 'get', { id: 'o1' })).toMatchObject({
      body: { currency: 'USD' },
    });
  });

  it('[2.2.2] the next test gets a new one', () => {
    expect(app()).not.toBe(first);
    expect(app().logs.some((r) => r.message === 'application started')).toBe(true);
  });
});

describe('[2.3] mockOf and outside the tests', () => {
  it('[2.3.1] mocks the methods of the class and its parents', () => {
    const mock = vitestKit.mockOf(ChildRepo);
    mock.count.mockReturnValue(7);
    expect(mock.count()).toBe(7);
    expect(mock.find('a')).toBeUndefined();
    expect(Object.keys(mock).sort()).toEqual(['count', 'find']);
  });

  it('[2.3.2] toSucceed fails on a reply of 400 or more, also one without an error body', () => {
    expect({ status: 500, headers: {}, body: undefined }).not.toSucceed();
    expect({ status: 503, headers: {}, body: 'down' }).not.toSucceed();
    expect({ status: 200, headers: {}, body: {} }).toSucceed();
  });
});
