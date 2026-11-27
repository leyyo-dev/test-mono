// A data source area of its own, kept small, for the tests of `dataSourceContractSuite`: a pool,
// setups, a host with optional connections and health checks, hooks, an inject decorator and
// metrics, built like the areas build theirs. Its connections open through `connections` of the
// core: at bootstrap by default (a memory driver), on their first query with `eager: false`. Its folder is registered as a package, so its
// frames are the area's when the attach guard looks for the caller. Its health checks and metrics
// go to `healthChecks` / `metricFactory` of the core (the `infra` option of the suite).
import {
  attachGuard,
  connections,
  type ConnectionSpec,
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

/** The options of a fake connection. */
export interface FakeSourceOptions {
  /** Opens it at bootstrap; `true` by default, as for a memory driver (`dsr.3.8`). */
  readonly eager?: boolean;
}

/** A connection of the fake area. */
export class FakeSource {
  /** When set, opening fails as if the server could not be reached. */
  isFailing = false;
  /** When set, the open connection's server does not answer, as after a network cut. */
  isDropped = false;
  /** When set, an open waits for it, so a test can start several first queries meanwhile. */
  openGate: Promise<void> | undefined;
  private _isConnected = false;
  private _openedAt = 0;

  constructor(
    readonly name: string,
    readonly isOptional: boolean,
    readonly isEager: boolean,
    private readonly _own: HookSet<SourceHook> | undefined,
  ) {}

  get isConnected(): boolean {
    return this._isConnected;
  }

  /** What the library would give; a developer error before the connection opened. */
  get native(): { readonly name: string } {
    if (!this._isConnected) {
      throw new DeveloperError('leyyo.fake.not-open', 'The fake connection is not open yet', {
        name: this.name,
      });
    }
    return { name: this.name };
  }

  async connect(): Promise<void> {
    if (this._isConnected) {
      return;
    }
    await this.openGate;
    if (this.isFailing) {
      throw new ServiceUnavailableError('The fake connection is down', { name: this.name });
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

  /** Asks the server one cheap question; fails while the connection is down. */
  ping(): Promise<void> {
    return this._isConnected && !this.isDropped ? Promise.resolve() : Promise.reject(this._down());
  }

  /**
   * One query; opens a connection left for its first use (`ensureOpen` of its entry in
   * `connections`), refused while the connection is down.
   */
  async query(): Promise<number> {
    const connection = connections.find(AREA, this.name);
    connection?.assertUp();
    try {
      await connection?.ensureOpen();
      if (!this._isConnected || this.isDropped) {
        throw this._down();
      }
    } catch (e) {
      connection?.report(e);
      throw e;
    }
    connection?.report();
    fakeCoreMetrics.count(this.name, 'query');
    return 1;
  }

  private _down(): ServiceUnavailableError {
    return new ServiceUnavailableError('The fake connection is down', { name: this.name });
  }
}

/** The pool of the fake area. */
class FakeSourcePool {
  private readonly _sources = new Map<string, FakeSource>();
  private readonly _pending = new Set<FakeSourceSetup>();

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
    fakeHooks.$testReset();
  }
}

/** The pool of the fake area. */
export const fakeSources = new FakeSourcePool();

/** The setup of a fake connection: `FakeSourceSetup.create(name).configure({})`. */
export class FakeSourceSetup {
  private _options: FakeSourceOptions | undefined;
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

  configure(options: FakeSourceOptions): this {
    this._assertOpen();
    this._assertOnce(this._options !== undefined, 'configure');
    this._options = options;
    return this;
  }

  optional(): this {
    this._assertOpen();
    this._assertOnce(this._isOptional, 'optional');
    this._isOptional = true;
    connections.markOptional(AREA, this._name);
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
    const source = new FakeSource(
      this._name,
      this._isOptional,
      this._options.eager ?? true,
      this._hooks,
    );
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
 * Opens the fake connections through `connections` of the core: an eager one at bootstrap (an
 * optional one that cannot open is tried again in the background), any other on its first query.
 * Its health checks go to `healthChecks` of the core.
 */
export class FakeSourceHost {
  async connect(): Promise<void> {
    fakeSources.verify();
    const specs = fakeSources.list().map((s) => this._specOf(s));
    specs.forEach((s) => connections.register(s));
    await Promise.all(specs.map((s) => connections.start(s)));
    for (const source of fakeSources.list()) {
      this._register(source);
    }
  }

  async close(): Promise<void> {
    connections.stop(AREA);
    await Promise.allSettled(fakeSources.list().map((s) => s.close()));
  }

  /** How `connections` opens a fake connection, and when. */
  private _specOf(source: FakeSource): ConnectionSpec {
    return {
      area: AREA,
      name: source.name,
      open: () => source.connect(),
      probe: () => connections.probe(source),
      unavailable: () =>
        new ServiceUnavailableError('The fake connection is down', { name: source.name }),
      direction: 'outbound',
      isEager: source.isEager,
    };
  }

  /** A non-critical check of `source` in `healthChecks`, with its connection. */
  private _register(source: FakeSource): void {
    const connection = connections.find(AREA, source.name);
    healthChecks.register({
      name: `fake-${source.name}`,
      critical: false,
      ...(connection === undefined ? {} : { connection }),
      check: () => source.ping(),
    });
  }
}

/** Injects a fake connection by its name, read on every access; the class becomes its user. */
export function InjectFake(
  name: string,
): <This>() => ClassAccessorDecoratorResult<This, FakeSource> {
  return <This>(): ClassAccessorDecoratorResult<This, FakeSource> => ({
    get(this: This): FakeSource {
      const source = fakeSources.get(name);
      connections.find(AREA, name)?.use((this as object).constructor.name);
      return source;
    },
  });
}
