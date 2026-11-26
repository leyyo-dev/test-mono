// A data source area of its own, kept small, for the tests of `dataSourceContractSuite`: a pool,
// setups, a host with optional connections and health checks, hooks, an inject decorator and
// metrics, built like the areas build theirs. Its folder is registered as a package, so its
// frames are the area's when the attach guard looks for the caller. Its health checks and metrics
// go to `healthChecks` / `metricFactory` of the core (the `infra` option of the suite).
import {
  attachGuard,
  type Connection,
  DeveloperError,
  healthChecks,
  type HookAddOptions,
  HookSet,
  type HookTransport,
  type MetricCounter,
  metricFactory,
  type MetricHistogram,
  packageGuard,
  ServiceUnavailableError,
  setupChecks,
  type SourceHook,
  sourceHookTool,
} from '@leyyo/core';

const AREA = 'fake';
const OWNER = '@test/fake-source';
const NAME = /^[a-z][a-z0-9-]*$/;

packageGuard.register(OWNER, import.meta.url);

/** The hooks of the area. */
const fakeHooks = new HookSet<SourceHook>(AREA, OWNER);

/** The metrics of the fake area through `metricFactory`, created at their first use. */
class FakeCoreMetrics {
  private _metrics: { operations: MetricCounter; duration: MetricHistogram } | undefined;

  count(connection: string, op: string): void {
    this._metrics ??= {
      operations: metricFactory.createCounter({
        name: 'fake_operations_total',
        help: 'Operations of the fake area',
        labelNames: ['connection', 'op', 'result'],
      }),
      duration: metricFactory.createHistogram({
        name: 'fake_operation_duration_seconds',
        help: 'How long the operations of the fake area took',
        labelNames: ['connection', 'op'],
      }),
    };
    this._metrics.operations.inc({ connection, op, result: 'ok' });
    this._metrics.duration.observe({ connection, op }, 0.001);
  }

  $testReset(): void {
    this._metrics = undefined;
  }
}

/** The metrics of the fake area through the core. */
export const fakeCoreMetrics = new FakeCoreMetrics();

/** A connection of the fake area. */
export class FakeSource {
  /** When set, opening fails as if the server could not be reached. */
  isFailing = false;
  /** When set, the open connection's server does not answer, as after a network cut. */
  isDropped = false;
  private _isConnected = false;
  private _openedAt = 0;

  constructor(
    readonly name: string,
    readonly isOptional: boolean,
    private readonly _own: HookSet<SourceHook> | undefined,
  ) {}

  get isConnected(): boolean {
    return this._isConnected;
  }

  connect(): Promise<void> {
    if (this._isConnected) {
      return Promise.resolve();
    }
    if (this.isFailing) {
      return Promise.reject(
        new ServiceUnavailableError('The fake connection is down', { name: this.name }),
      );
    }
    this._isConnected = true;
    this._openedAt = Date.now();
    fakeCoreMetrics.count(this.name, 'connect');
    sourceHookTool.opened(fakeHooks, {
      area: AREA,
      tech: 'memory',
      name: this.name,
      driver: this,
      settings: { options: {} },
      options: {},
      library: undefined,
      own: this._own,
    });
    return Promise.resolve();
  }

  close(): Promise<void> {
    if (this._isConnected) {
      this._isConnected = false;
      sourceHookTool.closed(fakeHooks, {
        area: AREA,
        tech: 'memory',
        name: this.name,
        openedAt: this._openedAt,
        own: this._own,
      });
    }
    return Promise.resolve();
  }

  /** One query; refused while the connection is down. */
  query(): Promise<number> {
    if (!this._isConnected || this.isDropped) {
      return Promise.reject(
        new ServiceUnavailableError('The fake connection is down', { name: this.name }),
      );
    }
    fakeCoreMetrics.count(this.name, 'query');
    return Promise.resolve(1);
  }
}

/** The pool of the fake area. */
class FakeSourcePool {
  private readonly _sources = new Map<string, FakeSource>();
  private readonly _pending = new Set<FakeSourceSetup>();
  private readonly _users = new Map<string, Set<string>>();

  get(name = 'main'): FakeSource {
    const found = this._sources.get(name);
    if (found === undefined) {
      throw new DeveloperError('leyyo.fake.not-found', 'No fake connection of this name', { name });
    }
    return found;
  }

  find(name: string): FakeSource | undefined {
    return this._sources.get(name);
  }

  list(): FakeSource[] {
    return [...this._sources.values()];
  }

  hook(value: SourceHook | HookTransport, options?: HookAddOptions): void {
    fakeHooks.add(value, options);
  }

  use(name: string, user: string): void {
    const users = this._users.get(name) ?? new Set<string>();
    users.add(user);
    this._users.set(name, users);
  }

  usersOf(name: string): readonly string[] {
    return [...(this._users.get(name) ?? [])];
  }

  track(setup: FakeSourceSetup): void {
    this._pending.add(setup);
  }

  add(setup: FakeSourceSetup, source: FakeSource): void {
    this._pending.delete(setup);
    if (this._sources.has(source.name)) {
      throw new DeveloperError(
        'leyyo.fake.duplicate-name',
        'A fake connection of this name is attached',
        {
          name: source.name,
        },
      );
    }
    this._sources.set(source.name, source);
  }

  verify(): void {
    for (const setup of [...this._pending]) {
      setup.attach();
    }
  }

  $testReset(): void {
    this._sources.clear();
    this._pending.clear();
    this._users.clear();
    fakeHooks.$testReset();
  }
}

/** The pool of the fake area. */
export const fakeSources = new FakeSourcePool();

/** The setup of a fake connection: `FakeSourceSetup.create(name).configure({})`. */
export class FakeSourceSetup {
  private _options: object | undefined;
  private _isOptional = false;
  private _hooks: HookSet<SourceHook> | undefined;
  private _isUsed = false;

  static create(name = 'main'): FakeSourceSetup {
    return new FakeSourceSetup(name);
  }

  private constructor(private readonly _name: string) {
    attachGuard.check({ kind: 'fake connection', name: _name, owner: OWNER, skipCreator: true });
    fakeSources.track(this);
  }

  configure(options: object): this {
    this._assertOpen();
    this._assertOnce(this._options !== undefined, 'configure');
    this._options = options;
    return this;
  }

  optional(): this {
    this._assertOpen();
    this._assertOnce(this._isOptional, 'optional');
    this._isOptional = true;
    return this;
  }

  hook(value: SourceHook | HookTransport, options?: HookAddOptions): this {
    this._assertOpen();
    this._hooks ??= new HookSet<SourceHook>(AREA, OWNER);
    this._hooks.add(value, options);
    return this;
  }

  attach(): FakeSource {
    this._assertOpen();
    attachGuard.check({ kind: 'fake connection', name: this._name, owner: OWNER });
    if (this._options === undefined) {
      throw new DeveloperError('leyyo.fake.missing-options', 'A fake setup needs .configure(...)', {
        name: this._name,
      });
    }
    if (!NAME.test(this._name)) {
      throw new DeveloperError('leyyo.fake.invalid-name', 'A fake connection name is kebab-case', {
        name: this._name,
      });
    }
    this._isUsed = true;
    const source = new FakeSource(this._name, this._isOptional, this._hooks);
    fakeSources.add(this, source);
    return source;
  }

  private _assertOnce(isGiven: boolean, method: string): void {
    setupChecks.once(isGiven ? true : undefined, method, { area: 'fake', name: this._name });
  }

  private _assertOpen(): void {
    setupChecks.open(this._isUsed, { area: 'fake', name: this._name });
  }
}

/**
 * Opens the fake connections at bootstrap; an optional one is tried again every second. Its health
 * checks go to `healthChecks` of the core.
 */
export class FakeSourceHost {
  private readonly _timers = new Set<NodeJS.Timeout>();

  async connect(): Promise<void> {
    fakeSources.verify();
    await Promise.all(fakeSources.list().map((s) => this._open(s)));
    for (const source of fakeSources.list()) {
      this._register(source);
    }
  }

  async close(): Promise<void> {
    for (const timer of this._timers) {
      clearTimeout(timer);
    }
    this._timers.clear();
    await Promise.allSettled(fakeSources.list().map((s) => s.close()));
  }

  /** A non-critical check of `source` in `healthChecks`, with its connection. */
  private _register(source: FakeSource): void {
    const connection: Connection = {
      area: AREA,
      name: source.name,
      isRequired: !source.isOptional,
      get isUp(): boolean {
        return source.isConnected;
      },
      get users(): readonly string[] {
        return fakeSources.usersOf(source.name);
      },
      assertUp: () => undefined,
      report: () => undefined,
      use: (user) => {
        fakeSources.use(source.name, user);
      },
    };
    healthChecks.register({
      name: `fake-${source.name}`,
      critical: false,
      connection,
      // An aborted signal (the check ran out of time) is answered at once, with its reason.
      check: (signal) =>
        signal.aborted
          ? Promise.reject(signal.reason as Error)
          : source.isConnected && !source.isDropped
            ? Promise.resolve()
            : Promise.reject(
                new ServiceUnavailableError('The fake connection is down', { name: source.name }),
              ),
    });
  }

  private async _open(source: FakeSource): Promise<void> {
    try {
      await source.connect();
    } catch (e) {
      if (!source.isOptional) {
        throw e;
      }
      this._retry(source);
    }
  }

  private _retry(source: FakeSource): void {
    const timer = setTimeout(() => {
      this._timers.delete(timer);
      source.connect().catch(() => {
        this._retry(source);
      });
    }, 1000);
    this._timers.add(timer);
  }
}

/** Injects a fake connection by its name, read on every access; the class becomes its user. */
export function InjectFake(
  name: string,
): <This>() => ClassAccessorDecoratorResult<This, FakeSource> {
  return <This>(): ClassAccessorDecoratorResult<This, FakeSource> => ({
    get(this: This): FakeSource {
      fakeSources.use(name, (this as object).constructor.name);
      return fakeSources.get(name);
    },
  });
}
