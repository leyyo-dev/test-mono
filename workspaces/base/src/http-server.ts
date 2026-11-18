import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A request the fake HTTP server of `testKit.httpServer` received, its body read. */
export interface TestHttpRequest {
  /** `GET`, `POST`, ... */
  readonly method: string;
  /** The path with its query, as sent: `/v1/chat?stream=true`. */
  readonly url: string;
  /** The path without its query: `/v1/chat`. */
  readonly path: string;
  /** The query of the URL. */
  readonly query: URLSearchParams;
  /** The headers, names in lower case. */
  readonly headers: IncomingHttpHeaders;
  /** The body as text; `''` without a body. */
  readonly text: string;
  /** The body read as JSON; the text when it is no JSON, `undefined` without a body. */
  readonly body: unknown;
}

/** The answer of a handler of `testKit.httpServer`. */
export interface TestHttpReply {
  /** The status; 200 when left out. */
  readonly status?: number;
  /** Headers of the answer; `content-type` is `application/json` for a body that is no text. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Text and bytes are sent as they are, anything else as JSON; no body when left out. */
  readonly body?: unknown;
}

/**
 * Answers a request of the fake HTTP server: a reply, or nothing when the handler wrote the answer
 * itself through `response` (a stream, a connection broken halfway). A handler that throws is
 * answered with a 500 and the error's message as text.
 */
export type TestHttpHandler = (
  request: TestHttpRequest,
  response: ServerResponse,
) => TestHttpReply | undefined | Promise<TestHttpReply | undefined>;

/** A fake HTTP server on `127.0.0.1` and a free port, made by `testKit.httpServer`. */
export interface TestHttpServer {
  /** The base URL, without a trailing slash: `http://127.0.0.1:53211`. */
  readonly url: string;
  /** The requests received so far, in order. */
  readonly requests: readonly TestHttpRequest[];
  /** Ends the open connections and stops the server; a second call does nothing. */
  close(): Promise<void>;
}

/** The server behind `testKit.httpServer`. */
export class TestHttpServerImpl implements TestHttpServer {
  private readonly _requests: TestHttpRequest[] = [];
  private readonly _server = createServer((request, response) => {
    let text = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      text += chunk;
    });
    request.on('end', () => {
      let received: TestHttpRequest;
      try {
        received = this._requestOf(
          request.method ?? 'GET',
          request.url ?? '/',
          request.headers,
          text,
        );
      } catch {
        // A target that is not a URL (`//a:99999`): answered 400 here, in a stream listener,
        // where a throw would end the test run.
        response.writeHead(400).end();
        return;
      }
      this._requests.push(received);
      void this._answer(received, response);
    });
  });
  private _url = '';
  private _closing: Promise<void> | undefined;

  constructor(private readonly _handler: TestHttpHandler) {}

  get url(): string {
    return this._url;
  }

  get requests(): readonly TestHttpRequest[] {
    return this._requests;
  }

  /** Starts listening on a free port of `127.0.0.1`. */
  async listen(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this._server.once('error', reject);
      this._server.listen(0, '127.0.0.1', () => {
        this._server.off('error', reject);
        resolve();
      });
    });
    const address = this._server.address() as AddressInfo;
    this._url = `http://127.0.0.1:${String(address.port)}`;
  }

  close(): Promise<void> {
    this._closing ??= new Promise<void>((resolve) => {
      if (!this._server.listening) {
        resolve();
        return;
      }
      this._server.close(() => {
        resolve();
      });
      this._server.closeAllConnections();
    });
    return this._closing;
  }

  private _requestOf(
    method: string,
    url: string,
    headers: IncomingHttpHeaders,
    text: string,
  ): TestHttpRequest {
    const parsed = new URL(url, 'http://127.0.0.1');
    return {
      method,
      url,
      path: parsed.pathname,
      query: parsed.searchParams,
      headers,
      text,
      body: this._bodyOf(text),
    };
  }

  private _bodyOf(text: string): unknown {
    if (text === '') {
      return undefined;
    }
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  private async _answer(request: TestHttpRequest, response: ServerResponse): Promise<void> {
    // Whatever the handler or its reply does, the request ends here: `_answer` runs as `void`, so a
    // throw would be an unhandled rejection of the test run.
    try {
      const reply = await this._handler(request, response);
      if (reply === undefined || response.writableEnded) {
        return;
      }
      const body = reply.body;
      const isRaw = typeof body === 'string' || body instanceof Uint8Array;
      const text = body === undefined ? undefined : isRaw ? body : JSON.stringify(body);
      const headers: Record<string, string> = {
        ...(body === undefined || isRaw ? {} : { 'content-type': 'application/json' }),
        ...reply.headers,
      };
      if (response.headersSent) {
        response.end(text);
        return;
      }
      response.writeHead(reply.status ?? 200, headers);
      response.end(text);
    } catch (e) {
      this._fail(response, e);
    }
  }

  /** Answers 500 with the error's message, or cuts the response when its head went out. */
  private _fail(response: ServerResponse, e: unknown): void {
    if (response.headersSent) {
      response.destroy();
      return;
    }
    response.writeHead(500, { 'content-type': 'text/plain' });
    response.end(e instanceof Error ? e.message : String(e));
  }
}
