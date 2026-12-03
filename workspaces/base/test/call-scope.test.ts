import { afterEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { testMatch } from '@leyyo/core/testing';
import { Field, Inject, Injectable, Output, type BaseError, type CallScoped } from '@leyyo/core';
import { Get } from '@leyyo/common-http';
import { Controller } from '@leyyo/server';
import { testKit, type TestApp } from '@leyyo/test';

const events: string[] = [];

@Injectable({ scope: 'call' })
class Ledger implements CallScoped {
  private readonly _lines: string[] = [];

  add(line: string): number {
    this._lines.push(line);
    return this._lines.length;
  }

  complete(): void {
    events.push(`complete ${this._lines.join(',')}`);
  }

  fail(error: BaseError): void {
    events.push(`fail ${error.message}`);
  }

  release(): void {
    events.push('release');
  }
}

@Injectable()
class LedgerService {
  @Inject(Ledger)
  accessor ledger!: Ledger;

  record(line: string): number {
    return this.ledger.add(line);
  }
}

class CountDto {
  @Field('leyyo.core.Integer')
  count!: number;
}

@Controller({ path: '/ledger' })
class LedgerController {
  @Inject(LedgerService)
  accessor service!: LedgerService;

  @Get()
  @Output(CountDto)
  write(): CountDto {
    this.service.record('a');
    return Object.assign(new CountDto(), { count: this.service.record('b') });
  }
}

describe('the call scope in tests', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
    events.length = 0;
  });

  test('[test-t44] an HTTP request has one ledger, completed and released after it', async () => {
    app = await testKit.app();
    const reply = await app.inject({ method: 'GET', path: '/ledger' });
    testMatch.same(reply.body, { count: 2 });
    testMatch.same(events, ['complete a,b', 'release']);
    await app.inject({ method: 'GET', path: '/ledger' });
    testMatch.same(events.slice(2), ['complete a,b', 'release']);
  });

  test('[test-t45] call goes through the same ends', async () => {
    app = await testKit.app();
    testMatch.like(await app.call(LedgerController, 'write'), { body: { count: 2 } });
    testMatch.same(events, ['complete a,b', 'release']);
  });

  test('[test-t46] inCall tests a service without a handler; a failure runs fail', async () => {
    app = await testKit.app();
    const service = app.get(LedgerService);
    assert.equal(await app.inCall(() => service.record('x')), 1);
    await assert.rejects(
      app.inCall(() => {
        service.record('y');
        throw new Error('broken');
      }),
      testMatch.error({ message: 'broken' }),
    );
    testMatch.same(events, ['complete x', 'release', 'fail broken', 'release']);
  });
});
