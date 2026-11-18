import { beforeEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { DeveloperError, Field, Fqn } from '@leyyo/core';
import { testMatch } from '@leyyo/core/testing';
import { defineFactory, testKit, type FactoryDefinition } from '@leyyo/test';

interface Order {
  id: string;
  total: number;
  status: 'open' | 'paid';
  deletedAt?: Date;
}

/** The DeveloperError key of what `call` threw, or `undefined`. */
function codeOf(call: () => unknown): string | undefined {
  try {
    call();
  } catch (e) {
    return e instanceof DeveloperError ? e.code : undefined;
  }
  return undefined;
}

const saved: Order[][] = [];
const orders = defineFactory<Order, 'paid' | 'trashed' | 'big'>({
  build: ({ index, sequence }) => ({
    id: `o-${String(sequence)}`,
    total: 10 * index,
    status: 'open',
  }),
  states: {
    paid: (order) => ({ ...order, status: 'paid' }),
    trashed: (order) => ({ ...order, deletedAt: new Date(0) }),
    big: (order) => ({ ...order, total: order.total + 1000 }),
  },
  persist: (records) => {
    saved.push(records);
    return Promise.resolve();
  },
});

beforeEach(() => {
  orders.$testReset();
  saved.length = 0;
});

describe('[13.1] make', () => {
  test('[13.1.1] one record without count, built from its context', () => {
    testMatch.same(orders.make(), { id: 'o-1', total: 0, status: 'open' });
  });

  test('[13.1.2] an array with count, the index from 0 in each call', () => {
    const many = orders.count(3).make();
    testMatch.same(
      many.map((o) => [o.id, o.total]),
      [
        ['o-1', 0],
        ['o-2', 10],
        ['o-3', 20],
      ],
    );
    testMatch.same(orders.count(0).make(), []);
  });

  test('[13.1.3] a count that is no whole number of 0 or more is a developer error', () => {
    assert.equal(
      codeOf(() => orders.count(-1)),
      'leyyo.test.factory.count-invalid',
    );
    assert.equal(
      codeOf(() => orders.count(1.5)),
      'leyyo.test.factory.count-invalid',
    );
  });
});

describe('[13.2] states', () => {
  test('[13.2.1] a state changes the built record', () => {
    const many = orders.count(2).state('paid').make();
    testMatch.same(
      many.map((o) => o.status),
      ['paid', 'paid'],
    );
  });

  test('[13.2.2] several states apply in order, also over calls of state', () => {
    const order = orders.state('paid', 'trashed').state('big').make();
    testMatch.same(order, { id: 'o-1', total: 1000, status: 'paid', deletedAt: new Date(0) });
  });

  test('[13.2.3] an unknown state is a developer error naming the states', () => {
    let error: unknown;
    try {
      orders.state('gone' as 'paid');
    } catch (e) {
      error = e;
    }
    assert.ok(error instanceof DeveloperError);
    assert.equal(error.code, 'leyyo.test.factory.state-unknown');
    testMatch.like(error.params, { state: 'gone', states: ['paid', 'trashed', 'big'] });
    const plain = defineFactory<Order>({ build: () => ({ id: 'x', total: 0, status: 'open' }) });
    assert.equal(
      codeOf(() => plain.state('paid')),
      'leyyo.test.factory.state-unknown',
    );
  });
});

describe('[13.3] overrides', () => {
  test('[13.3.1] an object wins last, after the states', () => {
    testMatch.same(orders.state('big').make({ total: 99 }), {
      id: 'o-1',
      total: 99,
      status: 'open',
    });
  });

  test('[13.3.2] a function gets the built record and its context', () => {
    const many = orders
      .count(2)
      .state('big')
      .make((order, { index }) => ({ id: `${order.id}-${String(index)}`, total: order.total * 2 }));
    testMatch.same(
      many.map((o) => [o.id, o.total]),
      [
        ['o-1-0', 2000],
        ['o-2-1', 2020],
      ],
    );
  });
});

describe('[13.4] create', () => {
  test('[13.4.1] builds the records and saves them through persist in one call', async () => {
    const many = await orders.count(3).state('paid').create({ total: 5 });
    assert.equal(saved.length, 1);
    testMatch.same(saved[0], many);
    testMatch.same(
      many.map((o) => [o.id, o.status, o.total]),
      [
        ['o-1', 'paid', 5],
        ['o-2', 'paid', 5],
        ['o-3', 'paid', 5],
      ],
    );
  });

  test('[13.4.2] one record without count', async () => {
    const order = await orders.create();
    testMatch.same(order, { id: 'o-1', total: 0, status: 'open' });
    testMatch.same(saved, [[order]]);
  });

  test('[13.4.3] without persist it is a developer error and builds nothing', async () => {
    const plain = defineFactory<Order>({
      build: ({ sequence }) => ({ id: String(sequence), total: 0, status: 'open' }),
    });
    await assert.rejects(
      plain.count(2).create(),
      (e) => e instanceof DeveloperError && e.code === 'leyyo.test.factory.persist-missing',
    );
    assert.equal(plain.nextSequence, 1);
  });
});

describe('[13.5] sequence', () => {
  test('[13.5.1] counts across the calls and builders of one factory', async () => {
    orders.make();
    orders.count(2).state('paid').make();
    await orders.create();
    assert.equal(orders.make().id, 'o-5');
    assert.equal(orders.nextSequence, 6);
  });

  test('[13.5.2] each factory has its own', () => {
    const other = defineFactory<Order>({
      build: ({ sequence }) => ({ id: `p-${String(sequence)}`, total: 0, status: 'open' }),
    });
    orders.count(3).make();
    assert.equal(other.make().id, 'p-1');
  });

  test('[13.5.3] $testReset and the resets of testResets start it at 1 again', async () => {
    orders.count(3).make();
    orders.$testReset();
    assert.equal(orders.make().id, 'o-1');
    orders.count(3).make();
    await testKit.reset();
    assert.equal(orders.make().id, 'o-1');
  });
});

describe('[13.6] builders', () => {
  test('[13.6.1] every step answers a new builder; the factory and a kept builder stay as they were', () => {
    const paid = orders.state('paid');
    const three = paid.count(3);
    const big = three.state('big');
    assert.notEqual(paid, orders);
    assert.notEqual(three, paid);
    assert.notEqual(big, three);
    testMatch.same(orders.make().status, 'open');
    assert.equal(paid.make().status, 'paid');
    assert.equal(three.make().length, 3);
    assert.equal(three.make()[0]?.total, 0);
    assert.equal(big.make()[0]?.total, 1000);
    assert.equal(paid.count(1).make().length, 1);
  });
});

@Fqn('com.test.factory.Customer')
class CustomerDto {
  @Field('leyyo.core.PlainText') name!: string;
  @Field('leyyo.core.Integer') age!: number;
}

describe('[13.7] definition', () => {
  test('[13.7.1] a type without build samples the DTO through @leyyo/doc, other values per record', () => {
    const customers = defineFactory({ type: CustomerDto });
    const many = customers.count(3).make({ age: 7 });
    for (const customer of many) {
      assert.equal(typeof customer.name, 'string');
      assert.equal(customer.age, 7);
    }
    assert.equal(new Set(many.map((c) => c.name)).size, 3);
  });

  test('[13.7.2] a type by its FQN, the same values as by class for the same sequence', () => {
    const byName = defineFactory<CustomerDto>({ type: 'com.test.factory.Customer' });
    const byClass = defineFactory({ type: CustomerDto });
    testMatch.same(byName.make(), byClass.make());
  });

  test('[13.7.3] neither build nor type is a developer error', () => {
    assert.equal(
      codeOf(() => defineFactory({} as FactoryDefinition<Order>)),
      'leyyo.test.factory.build-missing',
    );
  });
});
