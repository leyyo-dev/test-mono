import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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

describe('[8.1] testKit.httpServer', () => {
  let server: TestHttpServer | undefined;

  afterEach(async () => {
    await server?.close();
  });

  it('[8.1.1] answers with the reply of the handler and keeps the requests, bodies parsed', async () => {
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
    expect(reply.status).toBe(201);
    expect(reply.headers.get('content-type')).toBe('application/json');
    expect(reply.headers.get('x-trace')).toBe('t1');
    expect(await reply.json()).toEqual({ echo: { model: 'x' } });
    expect((await fetch(`${server.url}/other`)).status).toBe(404);
    expect(server.requests.map((r) => [r.method, r.path, r.query.get('stream')])).toEqual([
      ['POST', '/v1/chat', 'true'],
      ['GET', '/other', null],
    ]);
    expect(server.requests[0]?.headers.authorization).toBe('Bearer k');
    expect(server.requests[1]?.body).toBeUndefined();
  });

  it('[8.1.2] text is sent as it is; a body that is no JSON reaches the handler as text', async () => {
    server = await testKit.httpServer((request) => ({
      headers: { 'content-type': 'text/event-stream' },
      body: `data: ${String(request.body)}\n\n`,
    }));
    const reply = await fetch(server.url, { method: 'POST', body: 'not json' });
    expect(reply.headers.get('content-type')).toBe('text/event-stream');
    expect(await reply.text()).toBe('data: not json\n\n');
    expect(server.requests[0]?.text).toBe('not json');
  });

  it('[8.1.3] a handler that throws is a 500 with its message; one that writes itself is left alone', async () => {
    server = await testKit.httpServer((request, response) => {
      if (request.path === '/raw') {
        response.writeHead(202);
        response.end('raw');
        return;
      }
      throw new DeveloperError('test.down', 'the fake is down');
    });
    const failed = await fetch(`${server.url}/boom`);
    expect(failed.status).toBe(500);
    expect(await failed.text()).toBe('the fake is down');
    const raw = await fetch(`${server.url}/raw`);
    expect([raw.status, await raw.text()]).toEqual([202, 'raw']);
  });

  it('[8.1.4] close ends the open connections, stops the server and may be called twice', async () => {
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
    expect(await reading).toBe('broken');
    await expect(fetch(server.url)).rejects.toThrow();
  });
});

describe('[8.2] testKit.tempFolder', () => {
  let folder: TestFolder | undefined;

  afterEach(() => {
    folder?.remove();
  });

  it('[8.2.1] writes the files, their folders created, and removes the folder', () => {
    folder = testKit.tempFolder({
      'templates/order.html': '<h1>{{id}}</h1>',
      'data.bin': new Uint8Array([1, 2]),
    });
    expect(readFileSync(folder.pathOf('templates/order.html'), 'utf8')).toBe('<h1>{{id}}</h1>');
    expect([...readFileSync(folder.pathOf('data.bin'))]).toEqual([1, 2]);
    folder.write({ 'templates/order.html': 'v2' });
    expect(readFileSync(folder.pathOf('templates/order.html'), 'utf8')).toBe('v2');
    folder.remove();
    folder.remove();
    expect(existsSync(folder.path)).toBe(false);
  });

  it('[8.2.2] refuses a path that leaves the folder, and leaves nothing behind', () => {
    folder = testKit.tempFolder();
    const target = folder;
    expect(
      codeOf(() => {
        target.write({ '../escape.txt': 'x' });
      }),
    ).toBe('leyyo.test.file-outside');
    expect(codeOf(() => target.pathOf('/etc/hosts'))).toBe('leyyo.test.file-outside');
    expect(codeOf(() => testKit.tempFolder({ '../escape.txt': 'x' }))).toBe(
      'leyyo.test.file-outside',
    );
  });
});

describe('[8.3] vitestKit.httpServer and vitestKit.tempFolder clean up after the test', () => {
  let serverUrl = '';
  let folderPath = '';
  let fromBeforeEach: TestFolder | undefined;

  beforeEach(() => {
    fromBeforeEach = vitestKit.tempFolder({ 'a.txt': 'a' });
  });

  it('[8.3.1] made inside a test', async () => {
    const server = await vitestKit.httpServer(() => ({ body: { ok: true } }));
    const folder = vitestKit.tempFolder({ 'a.txt': 'a' });
    serverUrl = server.url;
    folderPath = folder.path;
    expect(await (await fetch(server.url)).json()).toEqual({ ok: true });
    expect(existsSync(folder.pathOf('a.txt'))).toBe(true);
    expect(existsSync(fromBeforeEach?.pathOf('a.txt') ?? '')).toBe(true);
  });

  it('[8.3.2] are gone in the next test', async () => {
    expect(serverUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    await expect(fetch(serverUrl)).rejects.toThrow();
    expect(existsSync(folderPath)).toBe(false);
  });
});

describe('[8.4] outside a test', () => {
  let code: string | undefined;

  beforeAll(() => {
    code = codeOf(() => vitestKit.tempFolder());
  });

  it('[8.4.1] vitestKit.tempFolder is refused in beforeAll, where nothing would remove it', () => {
    expect(code).toBe('leyyo.test.outside-test');
  });
});

describe('[8.5] vitestKit.useHttpServer', () => {
  let calls = 0;
  const server = vitestKit.useHttpServer(() => ({ body: { n: ++calls } }));
  const outside = codeOf(() => server());

  it('[8.5.1] one server for the tests of the file', async () => {
    expect(await (await fetch(server().url)).json()).toEqual({ n: 1 });
  });

  it('[8.5.2] the same server in the next test', async () => {
    expect(await (await fetch(server().url)).json()).toEqual({ n: 2 });
    expect(server().requests).toHaveLength(2);
  });

  it('[8.5.3] outside the tests there is no server', () => {
    expect(outside).toBe('leyyo.test.outside-test');
  });
});
