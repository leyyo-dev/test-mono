import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { Field, Inject, Injectable, Input, Output } from '@leyyo/core';
import { Get, Path } from '@leyyo/common-http';
import { Controller, HttpServerHost } from '@leyyo/server';
import { testKit, type TestApp } from '@leyyo/test';

@Injectable()
class PriceList {
  hourly(model: string): number {
    return model.length > 0 ? 8 : 0;
  }
}

class QuoteParams {
  @Path()
  @Field('leyyo.core.PlainText')
  model!: string;
}

class QuoteDto {
  @Field('number')
  total!: number;
}

@Controller({ path: '/quotes' })
class QuotesController {
  @Inject(PriceList)
  accessor prices!: PriceList;

  @Get('/:model')
  @Input(QuoteParams)
  @Output(QuoteDto)
  quote(input: QuoteParams): QuoteDto {
    return Object.assign(new QuoteDto(), { total: this.prices.hourly(input.model) * 3 });
  }
}

describe('testKit.app overrides', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  test('[test-t130] the overrides reach the routes of inject as they reach call', async () => {
    app = await testKit.app({
      classes: [QuotesController, PriceList, HttpServerHost],
      overrides: [{ key: PriceList, provider: { useValue: { hourly: () => 5 } } }],
    });
    const called = await app.call(QuotesController, 'quote', { model: 'cargo' });
    assert.deepEqual(called.ok ? called.body : undefined, { total: 15 });
    const reply = await app.inject({ method: 'GET', path: '/quotes/cargo' });
    assert.equal(reply.status, 200);
    assert.deepEqual(reply.body, { total: 15 });
  });
});
