import fs, { existsSync, readFileSync } from 'node:fs';
import { connect } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, test } from 'vitest';
import { strict as assert } from 'node:assert';
import { testMatch } from '@leyyo/core/testing';
import { DeveloperError } from '@leyyo/core';
import { testKit, type TestFolder, type TestHttpServer } from '@leyyo/test';
import { vitestKit } from '@leyyo/test/vitest';

/** The DeveloperError key of what `call` threw, or `undefined`. */
function codeOf(call: () => unknown): string | undefined {
  try {
    call();
  } catch (e) {
    return e instanceof DeveloperError ? e.code : undefined;
  }
  return undefined;
}

describe('testKit.httpServer', () => {
  let server: TestHttpServer | undefined;

  afterEach(async () => {
    await server?.close();
  });

  test('[test-t65] answers with the reply of the handler and keeps the requests, bodies parsed', async () => {
    server = await testKit.httpServer((request) =>
      request.path === '/v1/chat'
        ? { status: 201, headers: { 'x-trace': 't1' }, body: { echo: request.body } }
        : { status: 404 },
    );
    const reply = await fetch(`${server.url}/v1/chat?stream=true`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer k' },
      body: JSON.stringify({ model: 'x' }),
    });
    assert.equal(reply.status, 201);
    assert.equal(reply.headers.get('content-type'), 'application/json');
    assert.equal(reply.headers.get('x-trace'), 't1');
    testMatch.same(await reply.json(), { echo: { model: 'x' } });
    assert.equal((await fetch(`${server.url}/other`)).status, 404);
    testMatch.same(
      server.requests.map((r) => [r.method, r.path, r.query.get('stream')]),
      [
        ['POST', '/v1/chat', 'true'],
        ['GET', '/other', null],
      ],
    );
    assert.equal(server.requests[0]?.headers.authorization, 'Bearer k');
    assert.equal(server.requests[1]?.body, undefined);
  });

  test('[test-t66] text is sent as it is; a body that is no JSON reaches the handler as text', async () => {
    server = await testKit.httpServer((request) => ({
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${String(request.body)}\n\n`,
    }));
    const reply = await fetch(server.url, { method: 'POST', body: 'not json' });
    assert.equal(reply.headers.get('content-type'), 'text/event-stream');
    assert.equal(await reply.text(), 'data: not json\n\n');
    assert.equal(server.requests[0]?.text, 'not json');
  });

  test('[test-t67] a handler that throws is a 500 with its message; one that writes itself is left alone', async () => {
    server = await testKit.httpServer((request, response) => {
      if (request.path === '/raw') {
        response.writeHead(202);
        response.end('raw');
        return;
      }
      throw new DeveloperError('test.down', 'the fake is down');
    });
    const failed = await fetch(`${server.url}/boom`);
    assert.equal(failed.status, 500);
    assert.equal(await failed.text(), 'the fake is down');
    const raw = await fetch(`${server.url}/raw`);
    testMatch.same([raw.status, await raw.text()], [202, 'raw']);
  });

  test('[test-t68] close ends the open connections, stops the server and may be called twice', async () => {
    server = await testKit.httpServer((_request, response) => {
      response.writeHead(200);
      response.write('partial');
    });
    const reply = await fetch(server.url);
    const reading = reply.text().then(
      () => 'ended',
      () => 'broken',
    );
    await server.close();
    await server.close();
    assert.equal(await reading, 'broken');
    await assert.rejects(fetch(server.url));
  });

  test('[test-t69] a reply that cannot be sent is a 500, or a cut answer after its head; never unhandled', async () => {
    server = await testKit.httpServer((request, response) => {
      if (request.path === '/headed') {
        response.writeHead(200);
        response.write('partial');
        return { status: 201, body: { n: 1 } };
      }
      return request.path === '/status' ? { status: 1 } : { body: { n: 1n } };
    });
    assert.equal((await fetch(`${server.url}/status`)).status, 500);
    assert.equal((await fetch(`${server.url}/bigint`)).status, 500);
    const headed = await fetch(`${server.url}/headed`);
    assert.equal(headed.status, 200);
    assert.equal(await headed.text(), 'partial{"n":1}');
  });

  test('[test-t70] a request target that is not a URL is answered 400, never a crash', async () => {
    server = await testKit.httpServer(() => ({ status: 200 }));
    const { port } = new URL(server.url);
    const head = await new Promise<string>((resolve, reject) => {
      const socket = connect(Number(port), '127.0.0.1', () => {
        socket.write('GET //a:99999 HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n');
      });
      let text = '';
      socket.setEncoding('utf8');
      socket.on('data', (chunk: string) => {
        text += chunk;
      });
      socket.on('end', () => {
        resolve(text);
      });
      socket.on('error', reject);
    });
    assert.match(head, /^HTTP\/1\.1 400 /);
    assert.equal(server.requests.length, 0);
  });
});

describe('testKit.tempFolder', () => {
  let folder: TestFolder | undefined;

  afterEach(() => {
    folder?.remove();
  });

  test('[test-t71] writes the files, their folders created, and removes the folder', () => {
    folder = testKit.tempFolder({
      'templates/order.html': '<h1>{{id}}</h1>',
      'data.bin': new Uint8Array([1, 2]),
    });
    assert.equal(readFileSync(folder.pathOf('templates/order.html'), 'utf8'), '<h1>{{id}}</h1>');
    testMatch.same([...readFileSync(folder.pathOf('data.bin'))], [1, 2]);
    folder.write({ 'templates/order.html': 'v2' });
    assert.equal(readFileSync(folder.pathOf('templates/order.html'), 'utf8'), 'v2');
    folder.remove();
    folder.remove();
    assert.equal(existsSync(folder.path), false);
  });

  test('[test-t72] refuses a path that leaves the folder, and leaves nothing behind', () => {
    folder = testKit.tempFolder();
    const target = folder;
    assert.equal(
      codeOf(() => {
        target.write({ '../escape.txt': 'x' });
      }),
      'leyyo.test.file-outside',
    );
    assert.equal(
      codeOf(() => target.pathOf('/etc/hosts')),
      'leyyo.test.file-outside',
    );
    assert.equal(
      codeOf(() => testKit.tempFolder({ '../escape.txt': 'x' })),
      'leyyo.test.file-outside',
    );
  });
});

describe('vitestKit.httpServer and vitestKit.tempFolder clean up after the test', () => {
  let serverUrl = '';
  let folderPath = '';
  let fromBeforeEach: TestFolder | undefined;

  beforeEach(() => {
    fromBeforeEach = vitestKit.tempFolder({ 'a.txt': 'a' });
  });

  test('[test-t73] made inside a test', async () => {
    const server = await vitestKit.httpServer(() => ({ body: { ok: true } }));
    const folder = vitestKit.tempFolder({ 'a.txt': 'a' });
    serverUrl = server.url;
    folderPath = folder.path;
    testMatch.same(await (await fetch(server.url)).json(), { ok: true });
    assert.equal(existsSync(folder.pathOf('a.txt')), true);
    assert.equal(existsSync(fromBeforeEach?.pathOf('a.txt') ?? ''), true);
  });

  test('[test-t74] are gone in the next test', async () => {
    assert.match(serverUrl, /^http:\/\/127\.0\.0\.1:\d+$/);
    await assert.rejects(fetch(serverUrl));
    assert.equal(existsSync(folderPath), false);
  });
});

describe('outside a test', () => {
  let code: string | undefined;

  beforeAll(() => {
    code = codeOf(() => vitestKit.tempFolder());
  });

  test('[test-t75] vitestKit.tempFolder is refused in beforeAll, where nothing would remove it', () => {
    assert.equal(code, 'leyyo.test.outside-test');
  });
});

describe('vitestKit.useHttpServer', () => {
  let calls = 0;
  const server = vitestKit.useHttpServer(() => ({ body: { n: ++calls } }));
  const outside = codeOf(() => server());

  test('[test-t76] one server for the tests of the file', async () => {
    testMatch.same(await (await fetch(server().url)).json(), { n: 1 });
  });

  test('[test-t77] the same server in the next test', async () => {
    testMatch.same(await (await fetch(server().url)).json(), { n: 2 });
    assert.equal(server().requests.length, 2);
  });

  test('[test-t78] outside the tests there is no server', () => {
    assert.equal(outside, 'leyyo.test.outside-test');
  });
});

describe('the temp folders of a repository', () => {
  test('[test-t79] each test file runs in a temp folder of its own, named after the repository', () => {
    assert.ok(path.basename(os.tmpdir()).startsWith(testKit.tempRoot('test-mono').prefix));
  });

  test('[test-t80] a run sweeps the folders of the repository left a day ago; the rest stay', () => {
    const root = testKit.tempRoot('some-mono');
    const outer = fs.mkdtempSync(path.join(os.tmpdir(), 'outer-'));
    const old = path.join(outer, `${root.prefix}old`);
    const fresh = path.join(outer, `${root.prefix}new`);
    const other = path.join(outer, 'leyyo-test-other-mono-old');
    const file = path.join(outer, `${root.prefix}file`);
    for (const folder of [old, fresh, other]) {
      fs.mkdirSync(path.join(folder, 'inner'), { recursive: true });
    }
    fs.writeFileSync(file, '');
    const twoDaysAgo = Date.now() / 1000 - 2 * 24 * 60 * 60;
    for (const item of [old, other, file]) {
      fs.utimesSync(item, twoDaysAgo, twoDaysAgo);
    }
    testMatch.same(root.sweep(outer), [old]);
    testMatch.same(
      [old, fresh, other, file].map((p) => fs.existsSync(p)),
      [false, true, true, true],
    );
    testMatch.same(root.sweep(path.join(outer, 'missing')), []);
    assert.ok(path.basename(root.create(outer)).startsWith(root.prefix));
  });
});

describe('until', () => {
  test('[test-t160] testKit.until waits for what arrives later and gives it; past timeoutMs it is a developer error', async () => {
    const consumed: string[] = [];
    setTimeout(() => consumed.push('orders.order-created'), 30);
    const found = await testKit.until(() => consumed.find((t) => t.startsWith('orders.')));
    assert.equal(found, 'orders.order-created');
    await assert.rejects(
      testKit.until(() => false, { timeoutMs: 30 }),
      testMatch.error({ code: 'leyyo.core.testing.until-timed-out' }),
    );
  });
});
