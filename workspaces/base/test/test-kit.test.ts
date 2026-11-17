import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { testMatch } from '@leyyo/core/testing';
import {
  asl,
  container,
  defineAslRules,
  Field,
  HttpError,
  InternalServerError,
  lifecycle,
  NotFoundError,
  Output,
  Settings,
  settings,
  testResets,
} from '@leyyo/core';
import { Get } from '@leyyo/common-http';
import { Controller, HttpServerHost } from '@leyyo/server';
import { testKit, type TestApp } from '@leyyo/test';
import { OrderController, OrderRepo } from './fixture.ts';

interface ShopFields {
  tenantId: string;
}

const shop = defineAslRules<ShopFields>('test.kit.Shop', { tenantId: 'leyyo.core.PlainText' });

class ContextDto {
  @Field('leyyo.core.PlainText') correlationId!: string;
  @Field('leyyo.core.PlainText') tenantId!: string;
}

@Controller({ path: '/context' })
class ContextController {
  @Get()
  @Output(ContextDto)
  read(): ContextDto {
    return Object.assign(new ContextDto(), {
      correlationId: asl.correlationId,
      tenantId: shop.tenantId,
    });
  }
}

@Settings('test.kit.ShopSettings')
class ShopSettings {
  @Field('leyyo.core.Integer') limit = 10;
}

describe('[1.1] testKit.app', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  test('[1.1.1] calls an endpoint through the pipeline: the output whitelist drops unknown fields', async () => {
    app = await testKit.app({ config: { ORDERS_CURRENCY: 'TRY' } });
    const result = await app.call(OrderController, 'get', { id: 'o1' });
    testMatch.like(result, { ok: true, body: { id: 'o1', total: 12.5, currency: 'TRY' } });
    assert.equal(result.ok && (result.body as Record<string, unknown>)['secret'], undefined);
    assert.equal(lifecycle.state, 'running');
  });

  test('[1.1.2] a failed call is an error result; errorOf gives its class and params', async () => {
    app = await testKit.app();
    const result = await app.call(OrderController, 'get', { id: 'none' });
    const error = testKit.errorOf(result);
    assert.ok(error instanceof NotFoundError);
    testMatch.like(error.params, { entity: 'order', id: 'none' });
    assert.equal(
      app.logs.some((r) => r.message === 'order missing'),
      true,
    );
  });

  test('[1.1.3] overrides replace a provider, before the start and while running', async () => {
    const fake = { find: (id: string) => ({ id, total: 1, secret: 'x' }) };
    app = await testKit.app({ overrides: [{ key: OrderRepo, provider: { useValue: fake } }] });
    testMatch.like(await app.call(OrderController, 'get', { id: 'any' }), {
      ok: true,
      body: { id: 'any', total: 1 },
    });
    const later = { find: () => undefined };
    app.override(OrderRepo, { useValue: later });
    assert.equal(app.get(OrderRepo), later);
  });

  test('[1.1.4] inject sends a request to the in-memory HTTP server', async () => {
    app = await testKit.app({ http: { contextPath: 'orders-api' } });
    const found = await app.inject({ method: 'GET', path: '/orders-api/orders/o1' });
    assert.equal(found.status, 200);
    testMatch.like(found.body, { id: 'o1', currency: 'EUR' });
    const missing = await app.inject({ method: 'GET', path: '/orders-api/orders/none' });
    assert.equal(missing.status, 404);
    assert.ok(testKit.errorOf(missing) instanceof NotFoundError);
  });

  test('[1.1.5] without http, inject is a developer error', async () => {
    app = await testKit.app({ classes: [OrderController, OrderRepo], http: false });
    assert.throws(() => app?.inject({ method: 'GET', path: '/x' }), { message: /no HTTP server/ });
  });

  test('[1.1.6] classes give the application a container of its own', async () => {
    app = await testKit.app({ classes: [OrderController, OrderRepo, HttpServerHost] });
    assert.notEqual(app.container, container);
    assert.ok(app.get(OrderRepo) instanceof OrderRepo);
    assert.equal(lifecycle.state, 'define');
  });

  test('[1.1.7] run opens a test context with the given correlation id', async () => {
    app = await testKit.app();
    const { asl } = await import('@leyyo/core');
    assert.equal(
      app.run(() => asl.correlationId, { correlationId: 'c-1' }),
      'c-1',
    );
  });

  test('[1.1.8] stop runs every reset, and a second stop does nothing', async () => {
    app = await testKit.app({ overrides: [{ key: OrderRepo, provider: { useValue: {} } }] });
    await app.stop();
    await app.stop();
    assert.equal(lifecycle.state, 'define');
    assert.equal(container.isResolved(OrderRepo), false);
    assert.ok(testResets.names.includes('leyyo.core.container'));
  });
});

describe('[1.2] testKit.errorOf', () => {
  test('[1.2.1] a success has no error; a thrown native error is wrapped', () => {
    assert.equal(
      testKit.errorOf({ ok: true, body: 1, durationMs: 0, durationKind: 'fast' }),
      undefined,
    );
    assert.equal(testKit.errorOf({ status: 200, headers: {}, body: {} }), undefined);
    assert.ok(testKit.errorOf(new Error('boom'))?.message.includes('boom'));
    assert.equal(testKit.errorOf('text'), undefined);
  });

  test('[1.2.2] a reply of 400 or more is a failure, also without an error body', () => {
    const empty = testKit.errorOf({ status: 500, headers: {}, body: undefined });
    assert.ok(empty instanceof InternalServerError);
    testMatch.like(empty.params, { status: 500 });
    assert.ok(
      testKit.errorOf({ status: 502, headers: {}, body: '<html>bad gateway</html>' }) instanceof
        HttpError,
    );
    assert.ok(testKit.errorOf({ status: 418, headers: {}, body: {} }) instanceof HttpError);
  });
});

describe('[1.3] call context and settings', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  test('[1.3.1] call runs with the given correlation id and context values', async () => {
    app = await testKit.app();
    const result = await app.call(ContextController, 'read', undefined, {
      correlationId: 'c-42',
      values: [[shop.tokens.tenantId, 't1']],
    });
    testMatch.like(result, { ok: true, body: { correlationId: 'c-42', tenantId: 't1' } });
  });

  test('[1.3.2] settings values reach their class through its types', async () => {
    app = await testKit.app({ settings: { 'test.kit.ShopSettings': { limit: '5' } } });
    assert.equal(settings.get(ShopSettings).limit, 5);
  });

  test('[1.3.3] a settings value its type refuses stops the start', async () => {
    await assert.rejects(
      testKit.app({ settings: { 'test.kit.ShopSettings': { limit: 'many' } } }),
      testMatch.error({ name: 'ConfigLoadError' }),
    );
    assert.equal(lifecycle.state, 'define');
  });
});
