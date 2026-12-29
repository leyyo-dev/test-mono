import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { testMatch } from '@leyyo/core/testing';
import {
  asl,
  CALL_REQUEST,
  container,
  defineAslRules,
  Field,
  HttpError,
  Inject,
  Injectable,
  InternalServerError,
  lifecycle,
  NoInput,
  NotFoundError,
  Output,
  Settings,
  settings,
  testResets,
  type HandlerContext,
} from '@leyyo/core';
import { Get } from '@leyyo/common-http';
import { Controller, HttpServerHost } from '@leyyo/server';
import { testKit, type TestApp } from '@leyyo/test';
import { OrderController, OrderRepo } from './fixture.ts';

/** A service no controller reaches, as the class under test of a unit test is. */
@Injectable()
class OrderReport {
  @Inject(OrderRepo)
  accessor repo!: OrderRepo;
}

interface ShopFields {
  tenantId: string;
}

const shop = defineAslRules<ShopFields>('test.kit.Shop', { tenantId: 'leyyo.core.PlainText' });

class ContextDto {
  @Field('leyyo.core.PlainText')
  correlationId!: string;
  @Field('leyyo.core.PlainText')
  tenantId!: string;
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

@Controller({ path: '/whoami' })
class WhoamiController {
  @Get()
  @NoInput()
  @Output('string')
  read(_input: undefined, ctx: HandlerContext): string {
    const headers = ctx.find(CALL_REQUEST)?.headers ?? {};
    return `${headers['authorization'] ?? 'none'} ${headers['tenant'] ?? 'none'}`;
  }
}

@Settings('test.kit.ShopSettings')
class ShopSettings {
  @Field('leyyo.core.Integer')
  limit = 10;
}

describe('testKit.app', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  test('[test-t87] calls an endpoint through the pipeline: the output whitelist drops unknown fields', async () => {
    app = await testKit.app({ config: { ORDERS_CURRENCY: 'TRY' } });
    const result = await app.call(OrderController, 'get', { id: 'o1' });
    testMatch.like(result, { ok: true, body: { id: 'o1', total: 12.5, currency: 'TRY' } });
    assert.equal(result.ok && 'secret' in result.body, false);
    assert.equal(lifecycle.state, 'running');
  });

  test('[test-t161] the body of a call is typed as its method returns it, with no cast', async () => {
    app = await testKit.app({ config: { ORDERS_CURRENCY: 'TRY' } });
    const result = await app.call(OrderController, 'get', { id: 'o1' });
    assert.ok(result.ok);
    // `total` is a number and `currency` a string here for `npm run x:type`, not `unknown`.
    const total: number = result.body.total;
    const currency: string = result.body.currency;
    assert.deepEqual([total, currency], [12.5, 'TRY']);
    // A member known only as a string still compiles, with an `unknown` body.
    const member = 'get';
    const loose = await app.call(OrderController, member, { id: 'o1' });
    testMatch.like(loose, { ok: true });
  });

  test('[test-t133] a call as a user carries its bearer token and headers in the call request', async () => {
    app = await testKit.app();
    testMatch.like(
      await app.call(WhoamiController, 'read', undefined, {
        as: 't-1',
        headers: { Tenant: 'velo' },
      }),
      {
        ok: true,
        body: 'Bearer t-1 velo',
      },
    );
    testMatch.like(await app.call(WhoamiController, 'read'), { ok: true, body: 'none none' });
  });

  test('[test-t88] a failed call is an error result; errorOf gives its class and params', async () => {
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

  test('[test-t89] overrides replace a provider, before the start and while running', async () => {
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

  test('[test-t90] inject sends a request to the in-memory HTTP server', async () => {
    app = await testKit.app({ http: { contextPath: 'orders-api' } });
    const found = await app.inject({ method: 'GET', path: '/orders-api/orders/o1' });
    assert.equal(found.status, 200);
    testMatch.like(found.body, { id: 'o1', currency: 'EUR' });
    const missing = await app.inject({ method: 'GET', path: '/orders-api/orders/none' });
    assert.equal(missing.status, 404);
    assert.ok(testKit.errorOf(missing) instanceof NotFoundError);
  });

  test('[test-t91] without http, inject is a developer error', async () => {
    app = await testKit.app({ classes: [OrderController, OrderRepo], http: false });
    assert.throws(() => app?.inject({ method: 'GET', path: '/x' }), { message: /no HTTP server/ });
  });

  test('[test-t188] with classes a dependency the test did not give fails the start and names it', async () => {
    await assert.rejects(
      testKit.app({ classes: [OrderController, HttpServerHost] }),
      testMatch.error({
        code: 'leyyo.core.di.no-provider',
        message: 'No provider for OrderRepo, required by the @Inject accessor OrderController.repo',
      }),
    );
  });

  test('[test-t189] with classes a dependency given as an override or in classes starts', async () => {
    app = await testKit.app({
      classes: [OrderController, HttpServerHost],
      overrides: [{ key: OrderRepo, provider: { useValue: new OrderRepo() } }],
    });
    assert.ok(app.get(OrderController).repo instanceof OrderRepo);
    await app.stop();
    app = await testKit.app({
      classes: [OrderController, OrderRepo, HttpServerHost],
    });
    assert.ok(app.get(OrderController).repo instanceof OrderRepo);
  });

  test('[test-t190] strict without classes is a developer error', async () => {
    await assert.rejects(
      testKit.app({ strict: true }),
      testMatch.error({ code: 'leyyo.test.strict-without-classes' }),
    );
  });

  test('[test-t192] strict: false starts a service without its dependency, which fails at its first read', async () => {
    await assert.rejects(
      testKit.app({ classes: [OrderReport], http: false }),
      testMatch.error({ code: 'leyyo.core.di.no-provider', params: { requiredBy: 'OrderReport' } }),
    );
    app = await testKit.app({ classes: [OrderReport], strict: false, http: false });
    const report = app.get(OrderReport);
    assert.throws(() => report.repo, { message: /No provider for OrderRepo/ });
  });

  test('[test-t193] without classes a dependency the test did not replace is the real class', async () => {
    app = await testKit.app();
    assert.ok(app.get(OrderController).repo instanceof OrderRepo);
  });

  test('[test-t92] classes give the application a container of its own', async () => {
    app = await testKit.app({ classes: [OrderController, OrderRepo, HttpServerHost] });
    assert.notEqual(app.container, container);
    assert.ok(app.get(OrderRepo) instanceof OrderRepo);
    assert.equal(lifecycle.state, 'define');
  });

  test('[test-t93] run opens a test context with the given correlation id', async () => {
    app = await testKit.app();
    const { asl } = await import('@leyyo/core');
    assert.equal(
      app.run(() => asl.correlationId, { correlationId: 'c-1' }),
      'c-1',
    );
  });

  test('[test-t94] stop runs every reset, and a second stop does nothing', async () => {
    app = await testKit.app({ overrides: [{ key: OrderRepo, provider: { useValue: {} } }] });
    await app.stop();
    await app.stop();
    assert.equal(lifecycle.state, 'define');
    assert.equal(container.isResolved(OrderRepo), false);
    assert.ok(testResets.names.includes('leyyo.core.container'));
  });
});

describe('testKit.errorOf', () => {
  test('[test-t95] a success has no error; a thrown native error is wrapped', () => {
    assert.equal(
      testKit.errorOf({ ok: true, body: 1, durationMs: 0, durationKind: 'fast' }),
      undefined,
    );
    assert.equal(testKit.errorOf({ status: 200, headers: {}, body: {} }), undefined);
    assert.ok(testKit.errorOf(new Error('boom'))?.message.includes('boom'));
    assert.equal(testKit.errorOf('text'), undefined);
  });

  test('[test-t134] a fetch Response of 500 is a failure, not a success because it has ok', () => {
    const failed = testKit.errorOf(new Response('oops', { status: 500 }));
    assert.ok(failed instanceof InternalServerError);
    assert.equal(testKit.errorOf(new Response('{}', { status: 200 })), undefined);
    const handMade = testKit.errorOf({ ok: false, status: 404, durationMs: 0 });
    assert.ok(handMade instanceof NotFoundError);
  });

  test('[test-t96] a reply of 400 or more is a failure, also without an error body', () => {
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

describe('call context and settings', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  test('[test-t97] call runs with the given correlation id and context values', async () => {
    app = await testKit.app();
    const result = await app.call(ContextController, 'read', undefined, {
      correlationId: 'c-42',
      values: [[shop.tokens.tenantId, 't1']],
    });
    testMatch.like(result, { ok: true, body: { correlationId: 'c-42', tenantId: 't1' } });
  });

  test('[test-t98] settings values reach their class through its types', async () => {
    app = await testKit.app({ settings: { 'test.kit.ShopSettings': { limit: '5' } } });
    assert.equal(settings.get(ShopSettings).limit, 5);
  });

  test('[test-t99] a settings value its type refuses stops the start', async () => {
    await assert.rejects(
      testKit.app({ settings: { 'test.kit.ShopSettings': { limit: 'many' } } }),
      testMatch.error({ name: 'ConfigLoadError' }),
    );
    assert.equal(lifecycle.state, 'define');
  });
});
