import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { testMatch } from '@leyyo/core/testing';
import { NotFoundError } from '@leyyo/core';
import { sqls } from '@leyyo/sql';
import { SqlSqlite } from '@leyyo/sql-sqlite';
import { testKit, type TestApp } from '@leyyo/test';
import { OrderRemote } from './fixture.ts';

describe('[3.1] remote: true', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  test('[3.1.1] a remote of the service calls the service itself, through the in-memory server', async () => {
    app = await testKit.app({ http: { contextPath: 'orders-api' }, remote: true });
    const remote = app.get(OrderRemote);
    testMatch.like(await remote.get({ id: 'o1' }), {
      id: 'o1',
      total: 12.5,
      currency: 'EUR',
    });
    const error: unknown = await remote.get({ id: 'none' }).catch((e: unknown) => e);
    assert.ok(error instanceof NotFoundError);
    testMatch.like(error.params, { entity: 'order', id: 'none' });
  });

  test('[3.1.2] remote needs the in-memory server', async () => {
    await assert.rejects(
      testKit.app({ http: false, remote: true }),
      testMatch.error({
        code: 'leyyo.test.remote-without-http',
      }),
    );
  });
});

describe('[3.2] SQLite in memory for SQL', () => {
  test('[3.2.1] a test attaches SQLite :memory: in setup; stop forgets it', async () => {
    const app = await testKit.app({
      setup: () => {
        SqlSqlite.create().configure({ file: ':memory:' }).attach();
      },
    });
    try {
      const db = sqls.get();
      await db.execute('CREATE TABLE orders (id TEXT PRIMARY KEY, total REAL)');
      await db.execute('INSERT INTO orders VALUES (?, ?)', ['o1', 12.5]);
      testMatch.like(await db.execute('SELECT * FROM orders'), {
        rows: [{ id: 'o1', total: 12.5 }],
      });
    } finally {
      await app.stop();
    }
    assert.equal(sqls.find(), undefined);
  });
});
