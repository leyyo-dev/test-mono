import {
  asl,
  CALL_REQUEST,
  callRunner,
  Container,
  compileHandler,
  config,
  container as globalContainer,
  DeveloperError,
  GatewayTimeoutError,
  Lifecycle,
  lifecycle as globalLifecycle,
  logger,
  packageGuard,
  Registry,
  settings,
  testResets,
  type AnyClass,
  type ConfigSource,
  type HandlerContext,
  type HandlerPlan,
  type InjectionKey,
  type InvokeResult,
  type LogRecord,
  type ProviderSpec,
  type RunOptions,
  type SettingsValues,
  type TestContextOptions,
} from '@leyyo/core';
import type { HttpClientReply, HttpClientRequest } from '@leyyo/http';
import type { HttpReply, InjectedRequest, MemoryHttpProvider } from '@leyyo/server';

/** A provider replaced for a test: `{ key: OrderRepo, provider: { useValue: fakeRepo } }`. */
export interface TestOverride<T = unknown> {
  readonly key: InjectionKey<T>;
  readonly provider: ProviderSpec<T>;
}

/** The HTTP server of a test application: an in-memory server under `contextPath`. */
export interface TestHttpOptions {
  /** The first path segment of every route, as in the application (`orders-api`). */
  readonly contextPath?: string;
}

/**
 * The body of a successful `call` of a method: what it returns, awaited; `undefined` for a method
 * that streams (an async iterable goes in `stream`).
 */
export type TestCallBody<F> = F extends (...args: never[]) => infer R
  ? Awaited<R> extends AsyncIterable<unknown>
    ? undefined
    : Awaited<R>
  : unknown;

/** The result of `TestApp.call` of a method: a success with its typed body, or an error result. */
export type TestCallResult<B> =
  | (Omit<Extract<InvokeResult, { readonly ok: true }>, 'body'> & { readonly body: B })
  | Extract<InvokeResult, { readonly ok: false }>;

/** The context of one `call`: its correlation id, its values and a callback of the transport. */
export interface TestCallOptions extends RunOptions {
  /**
   * Calls as the user of this bearer token: `{ as: token }` puts `authorization: Bearer <token>`
   * into the call's request (`CALL_REQUEST`), where the security layer reads it, as an HTTP call
   * would.
   */
  readonly as?: string;
  /** Headers of the call's request (`CALL_REQUEST`), any case; `as` wins for `authorization`. */
  readonly headers?: Readonly<Record<string, string>>;
  /** Runs in the call's context before the pipeline, after `correlationId` and `values` are set. */
  readonly prepare?: (ctx: HandlerContext) => void;
}

/** How `testKit.app(...)` builds a test application. */
export interface TestAppOptions {
  /**
   * The only classes the application sees: a container of its own with these classes and a
   * lifecycle of its own. List the hosts too (`HttpServerHost`). Without it the application uses
   * the global container and lifecycle and sees every class the test file loaded, as in
   * production. A dependency given in neither `classes` nor `overrides` fails the start (`strict`).
   */
  readonly classes?: readonly AnyClass[];
  /**
   * Whether the container of `classes` is strict: the start fails with
   * `leyyo.core.di.no-provider`, naming the class, when an `@Inject` of a class it sees has neither
   * a class in `classes` nor an override (`overrides`), as `Test.createTestingModule` of NestJS
   * fails for a provider it was not given (nvl-1036). On by default with `classes`; with `false`
   * a dependency missing in a class that no controller, host or policy reaches (a service under
   * test) fails only at its first read. Without `classes` the application
   * runs the real classes, as in production, and `strict: true` is refused.
   */
  readonly strict?: boolean;
  /** Raw config values by key (`ORDERS_URL`), the only config source; no environment variables. */
  readonly config?: Readonly<Record<string, unknown>>;
  /**
   * Settings values by FQN and field (`{ 'sales.OrderSettings': { limit: 5 } }`), loaded with
   * `settings.load({ values })` over the packages' files, so they pass the types and validators of their
   * `@Settings` classes.
   */
  readonly settings?: SettingsValues;
  /** Providers replaced before the start. */
  readonly overrides?: readonly TestOverride[];
  /**
   * The in-memory HTTP server for `inject`, attached by the kit (`prv.6.5` lets the test kit attach
   * for the application). On by default when the test loaded `@leyyo/server`, which needs a server
   * for its controllers also when the test only uses `call`; `false` attaches none.
   */
  readonly http?: boolean | TestHttpOptions;
  /**
   * Sends every outgoing request (`HttpClient`, the remotes) to the application's own in-memory
   * server, through `MemoryHttpClientProvider` of `@leyyo/http/testing`: a remote of the service calls the
   * service itself, with no network. Needs `http`; off by default.
   */
  readonly remote?: boolean;
  /**
   * Runs after config is loaded and before the start: attach the memory drivers of the areas
   * (`GraphdbMemory.create().attach()`) and other providers here.
   */
  readonly setup?: () => void | Promise<void>;
  /** Collects the log lines in `logs` instead of writing them; on by default. */
  readonly captureLogs?: boolean;
}

/** A started application for a test; `stop()` puts every state back. */
export interface TestApp {
  /** The container the application resolves from. */
  readonly container: Container;
  /**
   * The captured log lines, oldest first, the ones written while the application starts too;
   * empty when `captureLogs` is off. A later `logger.$testCapture()` begins a capture of its own,
   * and this list gets no more lines.
   */
  readonly logs: readonly LogRecord[];
  /** The instance or value of `key`. */
  get<T>(key: InjectionKey<T>): T;
  /**
   * Replaces the provider of `key` while the application runs: the next resolution of `key` gets
   * the new one, while instances that already took the old one keep it (a controller that resolved
   * its repository). Replace what a call uses in `overrides`, before the start.
   */
  override<T>(key: InjectionKey<T>, provider: ProviderSpec<T>): void;
  /**
   * Calls the endpoint `member` of `cls` with `input` through the whole pipeline (enrichers,
   * checks, input cast and validation, interceptors, the output whitelist, response pipes) without
   * a server, in a context of its own with the correlation id and the values of `options` (the
   * fields of `defineAslRules` by their tokens). Never throws: a failure is an error result
   * (`testKit.errorOf(result)`). With the name of a method of `cls`, the body of a success is
   * typed as that method returns it (`TestCallResult`), so a test needs no cast: `if (result.ok)
   * result.body.id`; the output whitelist only drops fields, so the type is at most wider.
   */
  call<C extends AnyClass, M extends keyof InstanceType<C> & string>(
    cls: C,
    member: M,
    input?: unknown,
    options?: TestCallOptions,
  ): Promise<TestCallResult<TestCallBody<InstanceType<C>[M]>>>;
  /** `call` with a member known only as a string: the body of a success is `unknown`. */
  call(
    cls: AnyClass,
    member: string,
    input?: unknown,
    options?: TestCallOptions,
  ): Promise<InvokeResult>;
  /** Sends a request to the in-memory HTTP server, through the same routes as a real one. */
  inject(request: InjectedRequest): Promise<HttpReply>;
  /** Runs `fn` in a test context, with its values and correlation id. */
  run<R>(fn: () => R, options?: TestContextOptions): R;
  /**
   * Runs `fn` as a call (`callRunner.run` of `@leyyo/core`), so a service that reads call-scoped
   * instances is tested without a handler: `complete` after a success, `fail` after a failure, then
   * `release`.
   */
  inCall<R>(fn: () => R | Promise<R>, kind?: string): Promise<R>;
  /** Stops the application and runs every reset (`testResets`); a second call does nothing. */
  stop(): Promise<void>;
}

/** The limit of one call of `remote: true` (`TestAppImpl._limitOf`). */
interface CallLimit {
  /** Rejects when the request's signal aborts or its timeout passes. */
  readonly aborted: Promise<never>;
  /** The error a failed call ends with: a `GatewayTimeoutError` once the timeout passed. */
  errorOf(e: unknown): unknown;
  /** Stops listening to the request's signal. */
  dispose(): void;
}

/** The timeout of a request that `remote: true` sends to the in-memory server. */
const REMOTE_TIMEOUT_MS = 10_000;

/**
 * A test application; `testKit.app(...)` creates and starts it.
 * @internal
 */
export class TestAppImpl implements TestApp {
  readonly container: Container;
  private readonly _lifecycle: Lifecycle;
  private readonly _plans = new Map<AnyClass, Map<string, HandlerPlan>>();
  private _logs: LogRecord[] = [];
  private _http: MemoryHttpProvider | undefined;
  private _stopped = false;

  constructor(private readonly _options: TestAppOptions) {
    const classes = _options.classes;
    if (classes === undefined) {
      if (_options.strict === true) {
        throw new DeveloperError(
          'leyyo.test.strict-without-classes',
          'A strict test application needs the list of its classes',
          {
            hint: 'strict checks that every dependency of the classes the application sees is given; without classes it sees every class the file loaded, the real ones of every dependency.',
            fix: 'List the classes under test and the hosts, which is strict by itself: testKit.app({ classes: [OrderService], overrides: [...] }).',
          },
        );
      }
      this.container = globalContainer;
      this._lifecycle = globalLifecycle;
    } else {
      this.container = new Container({ classes: [...classes], strict: _options.strict !== false });
      this._lifecycle = new Lifecycle({ container: this.container, registry: new Registry() });
    }
  }

  get logs(): readonly LogRecord[] {
    return this._logs;
  }

  /** Loads config, applies the overrides, attaches the in-memory providers and starts. */
  async start(): Promise<void> {
    if (this._options.captureLogs !== false) {
      this._logs = logger.$testCapture();
    }
    config.load({ sources: [configSource(this._options.config ?? {})] });
    const values = this._options.settings;
    if (values !== undefined) {
      settings.load({ values });
    }
    for (const item of this._options.overrides ?? []) {
      this.container.$testOverride(item.key, item.provider);
    }
    const http = this._options.http ?? packageGuard.has('@leyyo/server');
    if (http !== false) {
      const { MemoryHttpProvider } = await import('@leyyo/server');
      const contextPath = http === true ? undefined : http.contextPath;
      this._http = MemoryHttpProvider.create()
        .http(contextPath === undefined ? {} : { contextPath })
        .attach();
    }
    if (this._options.remote === true) {
      await this._attachRemote();
    }
    await this._options.setup?.();
    await this._lifecycle.start();
  }

  get<T>(key: InjectionKey<T>): T {
    return this.container.get(key);
  }

  override<T>(key: InjectionKey<T>, provider: ProviderSpec<T>): void {
    this.container.$testOverride(key, provider);
  }

  /**
   *
   */
  call<C extends AnyClass, M extends keyof InstanceType<C> & string>(
    cls: C,
    member: M,
    input?: unknown,
    options?: TestCallOptions,
  ): Promise<TestCallResult<TestCallBody<InstanceType<C>[M]>>>;
  /**
   *
   */
  call(
    cls: AnyClass,
    member: string,
    input?: unknown,
    options?: TestCallOptions,
  ): Promise<InvokeResult>;
  call(
    cls: AnyClass,
    member: string,
    input?: unknown,
    options: TestCallOptions = {},
  ): Promise<InvokeResult> {
    const { correlationId, values = [], prepare, as, headers } = options;
    const request =
      as === undefined && headers === undefined
        ? undefined
        : {
            headers: {
              ...Object.fromEntries(
                Object.entries(headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
              ),
              ...(as === undefined ? {} : { authorization: `Bearer ${as}` }),
            },
            query: {},
          };
    return this._planOf(cls, member).invoke(input, (ctx) => {
      if (correlationId !== undefined) {
        asl.setCorrelationId(correlationId);
      }
      for (const [key, value] of values) {
        asl.set(key, value);
      }
      if (request !== undefined) {
        ctx.setLocal(CALL_REQUEST, request);
      }
      prepare?.(ctx);
    });
  }

  inject(request: InjectedRequest): Promise<HttpReply> {
    if (this._http === undefined) {
      throw new DeveloperError(
        'leyyo.test.http-off',
        'The test application has no HTTP server; install @leyyo/server and leave `http` on',
        {
          path: request.path,
          hint: 'inject() sends the request to the in-memory HTTP server of @leyyo/server; the kit attaches it only when the test loaded @leyyo/server and http is not false.',
          fix: "Install @leyyo/server as a dev dependency, import it in the test (import '@leyyo/server';) and leave http on (drop http: false), or use app.call(Controller, 'method', input) instead.",
        },
      );
    }
    return this._http.inject(request);
  }

  run<R>(fn: () => R, options: TestContextOptions = {}): R {
    return asl.$test(options, fn);
  }

  inCall<R>(fn: () => R | Promise<R>, kind = 'test'): Promise<R> {
    return callRunner.run(kind, fn);
  }

  async stop(): Promise<void> {
    if (this._stopped) {
      return;
    }
    this._stopped = true;
    try {
      const state = this._lifecycle.state;
      if (state === 'running' || state === 'ready') {
        await this._lifecycle.stop();
      }
    } finally {
      // A stop that fails still puts every state back, so the next test starts clean.
      try {
        if (this._lifecycle !== globalLifecycle) {
          this._lifecycle.$testReset();
        }
      } finally {
        await testResets.$testRun();
      }
    }
  }

  private async _attachRemote(): Promise<void> {
    const server = this._http;
    if (server === undefined) {
      throw new DeveloperError(
        'leyyo.test.remote-without-http',
        'remote: true sends the requests to the in-memory HTTP server; leave `http` on',
        {
          hint: "remote: true routes every outgoing request to the application's own in-memory HTTP server, so it needs that server.",
          fix: 'Import @leyyo/server in the test and drop http: false: testKit.app({ remote: true }), or leave remote off.',
        },
      );
    }
    const { MemoryHttpClientProvider } = await import('@leyyo/http/testing');
    MemoryHttpClientProvider.create()
      .client({ timeoutMs: REMOTE_TIMEOUT_MS })
      .handle(async (request) => {
        const limit = this._limitOf(request);
        try {
          const injected = await Promise.race([
            this._requestOf(request, limit).then((r) => server.inject(r)),
            limit.aborted,
          ]);
          const reply = await this._replyOf(injected, limit);
          // The server routes HEAD as GET; the client gets no body for it.
          return request.method === 'HEAD' ? { ...reply, body: new Uint8Array() } : reply;
        } catch (e) {
          throw limit.errorOf(e);
        } finally {
          limit.dispose();
        }
      })
      .attach();
  }

  /**
   * An outgoing request as a request of the in-memory server: the path and query of its URL; a
   * streamed body (an upload) is read whole first.
   */
  private async _requestOf(request: HttpClientRequest, limit: CallLimit): Promise<InjectedRequest> {
    const url = new URL(request.url);
    const type = this._headerOf(request.headers, 'content-type') ?? '';
    const body =
      request.body === undefined || request.body instanceof Uint8Array
        ? request.body
        : await this._bytesOf(request.body, limit);
    const text =
      body === undefined || body.length === 0 ? undefined : new TextDecoder().decode(body);
    const method = request.method === 'HEAD' ? 'GET' : request.method;
    if (method === 'OPTIONS') {
      throw new DeveloperError(
        'leyyo.test.remote-method',
        'The in-memory server has no OPTIONS routes; remote: true cannot send one',
        {
          url: request.url,
          hint: 'The in-memory server answers only the routes of the controllers; it has no OPTIONS (CORS preflight) routes.',
          fix: 'Send the request with another method in the test, or leave remote off and mock the remote with vitestKit.mockOf(...) for this call.',
        },
      );
    }
    return {
      method,
      path: `${url.pathname}${url.search}`,
      headers: request.headers,
      ...(text === undefined ? {} : { body: type.includes('json') ? this._jsonOf(text) : text }),
    };
  }

  /**
   * A JSON body as the server gets it: parsed, or the text as it is when it is no JSON, so the
   * server answers it as a real one would (400) instead of the test failing in the kit.
   */
  private _jsonOf(text: string): unknown {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return text;
    }
  }

  /**
   * How long a call of `remote: true` may take: until the request's signal aborts or its timeout
   * passes. `aborted` rejects then; `errorOf` turns a timeout into a `GatewayTimeoutError`.
   */
  private _limitOf(request: HttpClientRequest): CallLimit {
    const deadline = AbortSignal.timeout(request.timeoutMs);
    const signal =
      request.signal === undefined ? deadline : AbortSignal.any([request.signal, deadline]);
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<never>((_resolve, reject) => {
      onAbort = () => {
        reject(signal.reason as Error);
      };
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    });
    aborted.catch(() => undefined);
    return {
      aborted,
      errorOf: (e) =>
        deadline.aborted
          ? new GatewayTimeoutError('The in-memory server did not answer in time', {
              url: request.url,
              timeoutMs: request.timeoutMs,
            })
          : e,
      dispose: () => {
        signal.removeEventListener('abort', onAbort);
      },
    };
  }

  /**
   * The bytes of a streamed body (a reply's or an upload's), read until it ends or the call's
   * limit passes; text chunks are encoded as UTF-8. The stream is stopped (`return()`) then, so a
   * stream that never ends neither holds the call nor keeps running.
   */
  private async _bytesOf(
    chunks: AsyncIterable<string | Uint8Array>,
    limit: CallLimit,
  ): Promise<Uint8Array> {
    const iterator = chunks[Symbol.asyncIterator]();
    const parts: Uint8Array[] = [];
    let size = 0;
    try {
      for (;;) {
        const next = await Promise.race([iterator.next(), limit.aborted]);
        if (next.done === true) {
          return this._joinOf(parts, size);
        }
        const part =
          typeof next.value === 'string' ? new TextEncoder().encode(next.value) : next.value;
        parts.push(part);
        size += part.length;
      }
    } catch (e) {
      // Stops the handler's stream; a stream stuck in an await takes it at its next step.
      void iterator.return?.().catch(() => undefined);
      throw e;
    }
  }

  /** The parts of a body as one array of bytes. */
  private _joinOf(parts: readonly Uint8Array[], size: number): Uint8Array {
    const whole = new Uint8Array(size);
    let at = 0;
    for (const part of parts) {
      whole.set(part, at);
      at += part.length;
    }
    return whole;
  }

  /** A reply of the in-memory server as the client gets it: headers in lowercase, bytes. */
  private async _replyOf(reply: HttpReply, limit: CallLimit): Promise<HttpClientReply> {
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(reply.headers)) {
      headers[name.toLowerCase()] = typeof value === 'string' ? value : value.join(', ');
    }
    if (reply.stream !== undefined) {
      headers['content-type'] = reply.stream.contentType;
      return {
        status: reply.status,
        headers,
        body: await this._bytesOf(reply.stream.chunks, limit),
      };
    }
    let text: string | undefined;
    if (reply.contentType !== undefined) {
      headers['content-type'] = reply.contentType;
      text = String(reply.body);
    } else if (reply.body !== undefined) {
      headers['content-type'] ??= 'application/json; charset=utf-8';
      text = JSON.stringify(reply.body);
    }
    return {
      status: reply.status,
      headers,
      body: text === undefined ? new Uint8Array() : new TextEncoder().encode(text),
    };
  }

  private _headerOf(headers: Readonly<Record<string, string>>, name: string): string | undefined {
    return Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1];
  }

  private _planOf(cls: AnyClass, member: string): HandlerPlan {
    let plans = this._plans.get(cls);
    if (plans === undefined) {
      plans = new Map();
      this._plans.set(cls, plans);
    }
    let plan = plans.get(member);
    if (plan === undefined) {
      plan = compileHandler(cls, member, { container: this.container });
      plans.set(member, plan);
    }
    return plan;
  }
}

/**
 * The config source of raw values by key, named `test`.
 * @internal
 */
export function configSource(values: Readonly<Record<string, unknown>>): ConfigSource {
  return {
    name: 'test',
    keys: () => Object.keys(values),
    get: (key) => values[key],
  };
}
