import { afterEach, describe, test, vi } from 'vitest';
import { strict as assert } from 'node:assert';
import { BadRequestError, HttpError, lifecycle, testResets } from '@leyyo/core';
import { contract, Get, HttpApi } from '@leyyo/common-http';
import { HttpClient, Remote } from '@leyyo/http';
import { Controller } from '@leyyo/server';
import { testKit, type TestApp } from '@leyyo/test';

/** The contract of a feed that sends one item and then nothing, as another service sees it. */
@HttpApi('/feed')
class FeedApi {
  @Get('/')
  events(): Promise<unknown> {
    return contract(undefined);
  }
}

@Controller({ path: '/feed' })
class FeedController {
  @Get('/')
  async *events(): AsyncIterable<{ n: number }> {
    yield { n: 1 };
    // Never ends.
    await new Promise<void>(() => undefined);
  }
}

@Remote({ baseUrl: 'https://feed/feed-api', timeoutMs: 200 })
class FeedRemote extends FeedApi {}

describe('a stream through remote: true', () => {
  let app: TestApp | undefined;

  afterEach(async () => {
    await app?.stop();
    app = undefined;
  });

  test('[test-t84] a stream that does not end fails the call at its timeout', async () => {
    assert.equal(FeedController.name, 'FeedController');
    app = await testKit.app({ http: { contextPath: 'feed-api' }, remote: true });
    const remote = app.get(FeedRemote);
    const started = Date.now();
    const outcome: unknown = await remote.events().catch((e: unknown) => e);
    assert.ok(Date.now() - started < 3_000);
    assert.notEqual(testKit.errorOf(outcome), undefined);
  });

  test('[test-t85] a body that is no JSON reaches the server as text; the kit does not throw on it', async () => {
    app = await testKit.app({ http: { contextPath: 'feed-api' }, remote: true });
    const client = new HttpClient({ baseUrl: 'https://feed/feed-api', timeoutMs: 1_000 });
    const outcome: unknown = await client
      .post('/feed', '{not json', { headers: { 'content-type': 'application/json' } })
      .catch((e: unknown) => e);
    // The server answers it as a real one would: an HTTP error, never a SyntaxError of the kit.
    assert.ok(outcome instanceof HttpError);
  });

  test('[test-t86] a stop that fails still puts every state back', async () => {
    let isReset = false;
    testResets.register('test.kit.stream-flag', () => {
      isReset = true;
    });
    app = await testKit.app();
    const stop = vi.spyOn(lifecycle, 'stop').mockRejectedValueOnce(new BadRequestError('stuck'));
    const failed: unknown = await app.stop().catch((e: unknown) => e);
    stop.mockRestore();
    assert.ok(failed instanceof BadRequestError);
    assert.equal(isReset, true);
    app = undefined;
  });
});
