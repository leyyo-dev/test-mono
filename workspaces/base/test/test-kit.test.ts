import { afterEach, describe, expect, it } from 'vitest';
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

const shop = defineAslRules<ShopFields>('test.kit.Shop', { tenantId: 'text' });

class ContextDto {
  @Field('text') correlationId!: string;
  @Field('text') tenantId!: string;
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
  @Field('integer') limit = 10;
}

describe('[1.1] testKit.app', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  it('[1.1.1] calls an endpoint through the pipeline: the output whitelist drops unknown fields', async () => {
    app = await testKit.app({ config: { ORDERS_CURRENCY: 'TRY' } });
    const result = await app.call(OrderController, 'get', { id: 'o1' });
    expect(result).toMatchObject({ ok: true, body: { id: 'o1', total: 12.5, currency: 'TRY' } });
    expect(result.ok && (result.body as Record<string, unknown>)['secret']).toBeUndefined();
    expect(lifecycle.state).toBe('running');
  });

  it('[1.1.2] a failed call is an error result; errorOf gives its class and params', async () => {
    app = await testKit.app();
    const result = await app.call(OrderController, 'get', { id: 'none' });
    const error = testKit.errorOf(result);
    expect(error).toBeInstanceOf(NotFoundError);
    expect(error?.params).toMatchObject({ entity: 'order', id: 'none' });
    expect(app.logs.some((r) => r.message === 'order missing')).toBe(true);
  });

  it('[1.1.3] overrides replace a provider, before the start and while running', async () => {
    const fake = { find: (id: string) => ({ id, total: 1, secret: 'x' }) };
    app = await testKit.app({ overrides: [{ key: OrderRepo, provider: { useValue: fake } }] });
    expect(await app.call(OrderController, 'get', { id: 'any' })).toMatchObject({
      ok: true,
      body: { id: 'any', total: 1 },
    });
    const later = { find: () => undefined };
    app.override(OrderRepo, { useValue: later });
    expect(app.get(OrderRepo)).toBe(later);
  });

  it('[1.1.4] inject sends a request to the in-memory HTTP server', async () => {
    app = await testKit.app({ http: { contextPath: 'orders-api' } });
    const found = await app.inject({ method: 'GET', path: '/orders-api/orders/o1' });
    expect(found.status).toBe(200);
    expect(found.body).toMatchObject({ id: 'o1', currency: 'EUR' });
    const missing = await app.inject({ method: 'GET', path: '/orders-api/orders/none' });
    expect(missing.status).toBe(404);
    expect(testKit.errorOf(missing)).toBeInstanceOf(NotFoundError);
  });

  it('[1.1.5] without http, inject is a developer error', async () => {
    app = await testKit.app({ classes: [OrderController, OrderRepo], http: false });
    expect(() => app?.inject({ method: 'GET', path: '/x' })).toThrow('no HTTP server');
  });

  it('[1.1.6] classes give the application a container of its own', async () => {
    app = await testKit.app({ classes: [OrderController, OrderRepo, HttpServerHost] });
    expect(app.container).not.toBe(container);
    expect(app.get(OrderRepo)).toBeInstanceOf(OrderRepo);
    expect(lifecycle.state).toBe('define');
  });

  it('[1.1.7] run opens a test context with the given correlation id', async () => {
    app = await testKit.app();
    const { asl } = await import('@leyyo/core');
    expect(app.run(() => asl.correlationId, { correlationId: 'c-1' })).toBe('c-1');
  });

  it('[1.1.8] stop runs every reset, and a second stop does nothing', async () => {
    app = await testKit.app({ overrides: [{ key: OrderRepo, provider: { useValue: {} } }] });
    await app.stop();
    await app.stop();
    expect(lifecycle.state).toBe('define');
    expect(container.isResolved(OrderRepo)).toBe(false);
    expect(testResets.names).toContain('leyyo.core.container');
  });
});

describe('[1.2] testKit.errorOf', () => {
  it('[1.2.1] a success has no error; a thrown native error is wrapped', () => {
    expect(testKit.errorOf({ ok: true, body: 1, durationMs: 0, durationKind: 'fast' })).toBe(
      undefined,
    );
    expect(testKit.errorOf({ status: 200, headers: {}, body: {} })).toBeUndefined();
    expect(testKit.errorOf(new Error('boom'))?.message).toContain('boom');
    expect(testKit.errorOf('text')).toBeUndefined();
  });

  it('[1.2.2] a reply of 400 or more is a failure, also without an error body', () => {
    const empty = testKit.errorOf({ status: 500, headers: {}, body: undefined });
    expect(empty).toBeInstanceOf(InternalServerError);
    expect(empty?.params).toMatchObject({ status: 500 });
    expect(
      testKit.errorOf({ status: 502, headers: {}, body: '<html>bad gateway</html>' }),
    ).toBeInstanceOf(HttpError);
    expect(testKit.errorOf({ status: 418, headers: {}, body: {} })).toBeInstanceOf(HttpError);
  });
});

describe('[1.3] call context and settings', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  it('[1.3.1] call runs with the given correlation id and context values', async () => {
    app = await testKit.app();
    const result = await app.call(ContextController, 'read', undefined, {
      correlationId: 'c-42',
      values: [[shop.tokens.tenantId, 't1']],
    });
    expect(result).toMatchObject({ ok: true, body: { correlationId: 'c-42', tenantId: 't1' } });
  });

  it('[1.3.2] settings values reach their class through its types', async () => {
    app = await testKit.app({ settings: { 'test.kit.ShopSettings': { limit: '5' } } });
    expect(settings.get(ShopSettings).limit).toBe(5);
  });

  it('[1.3.3] a settings value its type refuses stops the start', async () => {
    await expect(
      testKit.app({ settings: { 'test.kit.ShopSettings': { limit: 'many' } } }),
    ).rejects.toMatchObject({ name: 'ConfigLoadError' });
    expect(lifecycle.state).toBe('define');
  });
});
