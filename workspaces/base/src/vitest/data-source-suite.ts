import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  config,
  Container,
  DeveloperError,
  HookSet,
  Injectable,
  packageGuard,
  ServiceUnavailableError,
  sourceHooks,
  type ConfigSource,
  type HookAddOptions,
  type HookTransport,
  type SourceClosed,
  type SourceHook,
  type SourceOpened,
} from '@leyyo/core';
import { attacherUrl, attachFromPackage } from './fixtures/attacher.ts';

/** A connection of a data source area, as the contract sees it. */
export interface DataSourceContractConnection {
  /** Its name in the pool; `main` for a setup without one. */
  readonly name: string;
  /** Whether it is open. */
  readonly isConnected: boolean;
  /** Opens it; does nothing when it is open. */
  connect(): Promise<void>;
  /** Closes it; does nothing when it is closed. */
  close(): Promise<void>;
}

/** The setup of a connection (`GraphdbMemory.create(name)`), as the contract sees it. */
export interface DataSourceContractSetup<C extends DataSourceContractConnection> {
  /** The connection may be down: the start goes on without it and it is tried again. */
  optional(): DataSourceContractSetup<C>;
  /** A hook of this connection only; may be called several times. */
  hook(hook: SourceHook | HookTransport, options?: HookAddOptions): DataSourceContractSetup<C>;
  /** Builds the connection and adds it to the pool. */
  attach(): C;
}

/** The pool of an area (`graphs`, `sqls`, `cache`), as the contract sees it. */
export interface DataSourceContractPool<C extends DataSourceContractConnection> {
  /** The connection of `name`, `main` without one; throws `leyyo.{area}.not-found`. */
  get(name?: string): C;
  /** The connection of `name`, or `undefined`. */
  find(name: string): C | undefined;
  /** Every attached connection, in the order they were attached. */
  list(): readonly C[];
  /** A hook or a transport of every connection of the area. */
  hook(hook: SourceHook | HookTransport, options?: HookAddOptions): void;
  /** Forgets the connections, the setups and the hooks. */
  $testReset(): void;
}

/** The host that opens the connections at bootstrap and closes them at shutdown (`GraphHost`). */
export interface DataSourceContractHost {
  /** Opens every connection; a required one that cannot open stops the start. */
  connect(): Promise<void>;
  /** Closes every connection. */
  close(): Promise<void>;
}

/** The checks of `@leyyo/app-infra` (`health`), as the contract reads them. */
export interface DataSourceContractHealth {
  /** Runs every check: `health.check()`. */
  check(): Promise<{ readonly components: Readonly<Record<string, unknown>> }>;
}

/** The metrics of an area (`graphdbMetrics`) and a service that renders them. */
export interface DataSourceContractMetrics<S> {
  /** A new service: `new MetricsService()` of `@leyyo/app-infra`. */
  service(): S;
  /** Attaches the area's metrics to it: `graphdbMetrics.attach(service)`. */
  attach(service: S): void;
  /** Its exposition text: `service.render()`. */
  render(service: S): Promise<string>;
}

/** The accessor decorator that injects a connection by its name (`InjectGraph(name)`). */
export type DataSourceContractInject<C extends DataSourceContractConnection> = (
  name: string,
) => <This>(
  target: ClassAccessorDecoratorTarget<This, C>,
  context: ClassAccessorDecoratorContext<This, C>,
) => ClassAccessorDecoratorResult<This, C>;

/** What `dataSourceContractSuite` tests: an area of data sources and one driver of it. */
export interface DataSourceContractTarget<C extends DataSourceContractConnection, S = unknown> {
  /**
   * The area: the keys of its developer errors (`leyyo.{area}.not-found`), its health checks
   * (`{area}-{name}`), its hook channels (`{area}.opened`) and the prefix of its metrics.
   */
  readonly area: string;
  /** The tech of the connections `setup` builds, as hook events carry it: `memory`. */
  readonly tech: string;
  /** The pool of the area: `graphs`. */
  readonly pool: DataSourceContractPool<C>;
  /**
   * A setup of a connection named `name` (`main` without one), its options given, not attached:
   * `GraphdbMemory.create(name).configure({})`.
   */
  setup(name?: string): DataSourceContractSetup<C>;
  /**
   * A setup without its options, for the checks of `leyyo.{area}.missing-options`:
   * `GraphdbMemory.create(name)`. Leave it out for an area whose setups need none.
   */
  readonly bare?: (name: string) => DataSourceContractSetup<C>;
  /** A new host of the area: `new GraphHost()`. */
  host(): DataSourceContractHost;
  /** One operation through the connection that reaches the data source: a query, a ping. */
  operate(connection: C): Promise<unknown>;
  /** The error class of a connection that is down or cannot open: `GraphUnavailableError`. */
  readonly unavailable: abstract new (...args: never[]) => Error;
  /**
   * Makes opening `connection` fail with the library's error of an unreachable server (`true`),
   * or work again (`false`); leave it out when the driver cannot fake it. The tests of optional
   * connections need it.
   */
  readonly failOpen?: (connection: C, isFailing: boolean) => void;
  /**
   * How long an optional connection that could not open waits before it is tried again, in
   * milliseconds; 1000 by default (`connections` of `@leyyo/core`).
   */
  readonly reopenMs?: number;
  /**
   * The health checks; the test file imports `@leyyo/app-infra` (`import '@leyyo/app-infra'`), so
   * the host registers them.
   */
  readonly health?: DataSourceContractHealth;
  /** The decorator that injects a connection: `(name) => InjectGraph(name)`. */
  readonly inject?: DataSourceContractInject<C>;
  /** The metrics of the area. */
  readonly metrics?: DataSourceContractMetrics<S>;
  /**
   * The resets of the area after every test, besides those of the suite (`pool.$testReset()`,
   * `sourceHooks`, `config`): `health.$testReset()`, `connections.$testReset()`,
   * `graphdbMetrics.$testReset()`.
   */
  reset?(): void;
}

/** A package that is no application, for the attach-guard check. */
const ATTACHER = '@test/attacher';

/** An empty config source, for the tests that need config loaded. */
const EMPTY_CONFIG: ConfigSource = { name: 'test', keys: () => [], get: () => undefined };

/**
 * The contract every data source area keeps (the leyyo `dsr` rule), tested through one of its
 * drivers: the pool and the setup, the host, only the application attaches (`prv.6.5`,
 * `prv.6.6`), optional connections and health checks, the hooks of the area and of one
 * connection, and the metrics. `file` is the number of the test file; the sections are
 * `[file.1]` to `[file.9]`, a section whose part of the target is left out is skipped:
 *
 * ```ts
 * import '@leyyo/app-infra';
 * import { connections } from '@leyyo/core';
 * import { health, MetricsService } from '@leyyo/app-infra';
 * import { dataSourceContractSuite } from '@leyyo/test/vitest';
 *
 * dataSourceContractSuite(9, {
 *   area: 'graphdb',
 *   tech: 'fake',
 *   pool: graphs,
 *   setup: (name) => FakeDatabase.create(name).configure({ url: 'fake://' }),
 *   bare: (name) => FakeDatabase.create(name),
 *   host: () => new GraphHost(),
 *   operate: (db) => db.execute('RETURN 1'),
 *   unavailable: GraphUnavailableError,
 *   failOpen: (db, isFailing) => {
 *     db.failOpen = isFailing ? fakeLibraryError('unavailable', 'refused') : undefined;
 *   },
 *   health,
 *   inject: (name) => InjectGraph(name),
 *   metrics: {
 *     service: () => new MetricsService(),
 *     attach: (service) => graphdbMetrics.attach(service),
 *     render: (service) => service.render(),
 *   },
 *   reset: () => {
 *     connections.$testReset();
 *     health.$testReset();
 *     graphdbMetrics.$testReset();
 *   },
 * });
 * ```
 */
export function dataSourceContractSuite<C extends DataSourceContractConnection, S>(
  file: number,
  target: DataSourceContractTarget<C, S>,
): void {
  new DataSourceContractSuite(target).define(file);
}

/** The tests of `dataSourceContractSuite` for one target. */
class DataSourceContractSuite<C extends DataSourceContractConnection, S> {
  /** What a test opened and closes when it ends, also when it fails. */
  private readonly _closers: (() => Promise<void>)[] = [];

  constructor(private readonly _target: DataSourceContractTarget<C, S>) {}

  /** Defines the sections `[file.1]` to `[file.9]`. */
  define(file: number): void {
    const target = this._target;
    afterEach(async () => {
      vi.useRealTimers();
      const closers = this._closers.splice(0);
      await Promise.allSettled(closers.map((c) => c()));
      target.pool.$testReset();
      sourceHooks.$testReset();
      config.$testReset();
      packageGuard.$testReset(ATTACHER);
      target.reset?.();
    });
    const id = (section: number): string => `${String(file)}.${String(section)}`;
    this._pool(id(1));
    this._setup(id(2));
    this._host(id(3));
    this._attachGuard(id(4));
    this._optional(id(5));
    this._health(id(6));
    this._areaHooks(id(7));
    this._ownHooks(id(8));
    this._metrics(id(9));
  }

  private _pool(id: string): void {
    const { area, pool } = this._target;
    describe(`[${id}] pool`, () => {
      it(`[${id}.1] finds an attached connection by its name, \`main\` without one`, () => {
        const named = this._target.setup('reports').attach();
        const unnamed = this._target.setup().attach();
        expect(unnamed.name).toBe('main');
        expect(pool.get('reports')).toBe(named);
        expect(pool.get()).toBe(unnamed);
        expect(pool.find('other')).toBeUndefined();
        expect(pool.list()).toEqual([named, unnamed]);
      });

      it(`[${id}.2] get throws for a missing name`, () => {
        expect(this._codeOf(() => pool.get('other'))).toBe(`leyyo.${area}.not-found`);
      });

      it(`[${id}.3] refuses a second connection of the same name`, () => {
        this._target.setup('main').attach();
        expect(this._codeOf(() => this._target.setup('main').attach())).toBe(
          `leyyo.${area}.duplicate-name`,
        );
      });
    });
  }

  private _setup(id: string): void {
    const { area, bare } = this._target;
    describe(`[${id}] setup`, () => {
      it(`[${id}.1] a setup is attached once`, () => {
        const setup = this._target.setup('once');
        setup.attach();
        expect(this._codeOf(() => setup.attach())).toBe(`leyyo.${area}.attached`);
      });

      it(`[${id}.2] a name is kebab-case`, () => {
        expect(this._codeOf(() => this._target.setup('Main').attach())).toBe(
          `leyyo.${area}.invalid-name`,
        );
      });

      it(`[${id}.3] .optional() is called once`, () => {
        expect(this._codeOf(() => this._target.setup('twice').optional().optional())).toBe(
          `leyyo.${area}.repeated-option`,
        );
      });

      it.runIf(bare !== undefined)(`[${id}.4] the options are required`, () => {
        expect(this._codeOf(() => bare?.('bare').attach())).toBe(`leyyo.${area}.missing-options`);
      });
    });
  }

  private _host(id: string): void {
    const { bare, failOpen, unavailable } = this._target;
    describe(`[${id}] host`, () => {
      it(`[${id}.1] opens every connection at bootstrap and closes them at shutdown`, async () => {
        const one = this._target.setup('one').attach();
        const two = this._target.setup('two').attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        expect([one.isConnected, two.isConnected]).toEqual([true, true]);
        await host.close();
        expect([one.isConnected, two.isConnected]).toEqual([false, false]);
      });

      it.runIf(bare !== undefined)(
        `[${id}.2] a setup left without attach() and its options stops the bootstrap`,
        async () => {
          bare?.('lost');
          await expect(this._target.host().connect()).rejects.toThrow(DeveloperError);
        },
      );

      it.runIf(failOpen !== undefined)(
        `[${id}.3] a required connection that cannot open stops the start`,
        async () => {
          const main = this._target.setup('main').attach();
          failOpen?.(main, true);
          const host = this._target.host();
          this._onEnd(() => host.close());
          await expect(host.connect()).rejects.toBeInstanceOf(unavailable);
        },
      );
    });
  }

  private _attachGuard(id: string): void {
    describe(`[${id}] only the application attaches (prv.6.5, prv.6.6)`, () => {
      it(`[${id}.1] an attach while the container creates an instance is refused`, () => {
        const setup = (): C => this._target.setup('in-ctor').attach();
        @Injectable()
        class Opener {
          readonly opened = setup();
        }
        expect(this._codeOf(() => new Container().get(Opener))).toBe(
          'leyyo.core.pool.attach-in-construction',
        );
      });

      it(`[${id}.2] an attach from the code of another package is refused`, () => {
        packageGuard.register(ATTACHER, attacherUrl);
        expect(this._codeOf(() => attachFromPackage(this._target.setup('from-lib')))).toBe(
          'leyyo.core.pool.attach-from-package',
        );
      });
    });
  }

  private _optional(id: string): void {
    const { failOpen, unavailable } = this._target;
    describe.runIf(failOpen !== undefined)(`[${id}] optional connections`, () => {
      it(`[${id}.1] one that cannot open lets the start go on, fails fast and comes back`, async () => {
        vi.useFakeTimers();
        const spare = this._target.setup('spare').optional().attach();
        failOpen?.(spare, true);
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        await expect(this._target.operate(spare)).rejects.toBeInstanceOf(unavailable);
        failOpen?.(spare, false);
        await vi.advanceTimersByTimeAsync(this._target.reopenMs ?? 1000);
        await this._target.operate(spare);
      });

      it(`[${id}.2] a required connection next to it still opens`, async () => {
        vi.useFakeTimers();
        const main = this._target.setup('main').attach();
        const spare = this._target.setup('spare').optional().attach();
        failOpen?.(spare, true);
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        expect([main.isConnected, spare.isConnected]).toEqual([true, false]);
        await this._target.operate(main);
      });
    });
  }

  private _health(id: string): void {
    const { area, failOpen, health, inject } = this._target;
    describe.runIf(health !== undefined)(`[${id}] health checks`, () => {
      it(`[${id}.1] every connection gets a non-critical check once @leyyo/app-infra is loaded`, async () => {
        config.load({ sources: [EMPTY_CONFIG] });
        this._target.setup('main').attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        expect(await this._componentOf(`${area}-main`)).toMatchObject({
          status: 'UP',
          critical: false,
        });
      });

      it.runIf(failOpen !== undefined)(
        `[${id}.2] an optional connection that cannot open is down, not critical and not required`,
        async () => {
          vi.useFakeTimers();
          config.load({ sources: [EMPTY_CONFIG] });
          const spare = this._target.setup('spare').optional().attach();
          failOpen?.(spare, true);
          const host = this._target.host();
          this._onEnd(() => host.close());
          await host.connect();
          expect(await this._componentOf(`${area}-spare`)).toMatchObject({
            status: 'DOWN',
            critical: false,
            required: false,
          });
        },
      );

      it.runIf(inject !== undefined)(
        `[${id}.3] the classes that inject a connection are its users`,
        async () => {
          config.load({ sources: [EMPTY_CONFIG] });
          this._target.setup('users').attach();
          const decorate = this._partOf(inject, 'inject');
          @Injectable()
          class UserRepo {
            @decorate('users') accessor connection!: C;
          }
          const host = this._target.host();
          this._onEnd(() => host.close());
          await host.connect();
          expect(new UserRepo().connection.name).toBe('users');
          expect(await this._componentOf(`${area}-users`)).toMatchObject({
            required: true,
            usedBy: ['UserRepo'],
          });
        },
      );
    });
  }

  private _areaHooks(id: string): void {
    const { area, pool, tech } = this._target;
    describe(`[${id}] hooks of the area`, () => {
      it(`[${id}.1] a hook object gets opened and closed once, with the fields of the connection`, async () => {
        const opened: SourceOpened[] = [];
        const closed: SourceClosed[] = [];
        pool.hook({ opened: (e) => void opened.push(e), closed: (e) => void closed.push(e) });
        const connection = this._target.setup('reports').attach();
        await connection.connect();
        await connection.connect();
        await this._flush();
        expect(opened).toHaveLength(1);
        expect(opened[0]).toMatchObject({ area, tech, name: 'reports', omitted: [] });
        expect(opened[0]?.sharedWith).toBeUndefined();
        expect(Date.parse(opened[0]?.openedAt ?? '')).not.toBeNaN();
        expect(closed).toHaveLength(0);
        await connection.close();
        await connection.close();
        await this._flush();
        expect(closed).toHaveLength(1);
        expect(closed[0]).toMatchObject({ area, tech, name: 'reports' });
        expect(closed[0]?.openMs).toBeGreaterThanOrEqual(0);
        expect(Date.parse(closed[0]?.closedAt ?? '')).not.toBeNaN();
      });

      it(`[${id}.2] a transport gets the events on ${area}.opened and ${area}.closed`, async () => {
        const sent: { channel: string; data: object }[] = [];
        pool.hook(this._recordingTransport(sent));
        const connection = this._target.setup().attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        expect(sent.map((s) => s.channel)).toEqual([`${area}.opened`, `${area}.closed`]);
        expect(sent[0]?.data).toMatchObject({ area, tech, name: 'main' });
        expect(sent[1]?.data).toMatchObject({ area, tech, name: 'main' });
      });

      it(`[${id}.3] without a hook nothing is built`, async () => {
        // Core asks the set whether a hook would take the event; nothing may be emitted.
        const original = Object.getOwnPropertyDescriptor(HookSet.prototype, '$leyyo');
        const emit = vi.fn();
        vi.spyOn(HookSet.prototype, '$leyyo', 'get').mockImplementation(function (
          this: HookSet<object>,
        ) {
          const view = original?.get?.call(this) as HookSet<object>['$leyyo'];
          return { ...view, emit };
        });
        const connection = this._target.setup().attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        expect(emit).not.toHaveBeenCalled();
      });

      it(`[${id}.4] a failing hook or transport fails neither connect nor close`, async () => {
        pool.hook({
          opened: () => {
            throw new ServiceUnavailableError();
          },
          closed: () => Promise.reject(new ServiceUnavailableError()),
        });
        pool.hook({
          send: () => Promise.reject(new ServiceUnavailableError()),
          request: () => Promise.reject(new ServiceUnavailableError()),
          consume: () => Promise.resolve(() => Promise.resolve()),
        });
        const connection = this._target.setup().attach();
        await expect(connection.connect()).resolves.toBeUndefined();
        expect(connection.isConnected).toBe(true);
        await expect(connection.close()).resolves.toBeUndefined();
        await this._flush();
      });

      it(`[${id}.5] $testReset forgets the hooks`, async () => {
        const recorder = this._recordingHook();
        pool.hook(recorder.hook);
        pool.$testReset();
        const connection = this._target.setup().attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        expect(recorder.opened).toEqual([]);
      });
    });
  }

  private _ownHooks(id: string): void {
    const { area, pool } = this._target;
    describe(`[${id}] hooks of one connection`, () => {
      it(`[${id}.1] a connection with a hook of its own sends to it, not to the hook of the area`, async () => {
        const shared = this._recordingHook();
        const own = this._recordingHook();
        pool.hook(shared.hook);
        const connection = this._target.setup('reports').hook(own.hook).attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        expect([own.opened, own.closed]).toEqual([['reports'], ['reports']]);
        expect([shared.opened, shared.closed]).toEqual([[], []]);
      });

      it(`[${id}.2] another connection without hooks of its own still sends to the area`, async () => {
        const shared = this._recordingHook();
        const own = this._recordingHook();
        pool.hook(shared.hook);
        const reports = this._target.setup('reports').hook(own.hook).attach();
        const main = this._target.setup().attach();
        await reports.connect();
        await main.connect();
        await reports.close();
        await main.close();
        await this._flush();
        expect(own.opened).toEqual(['reports']);
        expect(shared.opened).toEqual(['main']);
      });

      it(`[${id}.3] a hook of the area with override takes the events and the own hook is skipped`, async () => {
        const overriding = this._recordingHook();
        const plain = this._recordingHook();
        const own = this._recordingHook();
        pool.hook(overriding.hook, { override: true });
        pool.hook(plain.hook);
        const connection = this._target.setup('reports').hook(own.hook).attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        expect([overriding.opened, overriding.closed]).toEqual([['reports'], ['reports']]);
        expect(plain.opened).toEqual([]);
        expect([own.opened, own.closed]).toEqual([[], []]);
      });

      it(`[${id}.4] a hook of every data source reaches a connection of the area`, async () => {
        const every = this._recordingHook();
        const sent: { channel: string; data: object }[] = [];
        sourceHooks.hook(every.hook);
        sourceHooks.hook(this._recordingTransport(sent));
        const connection = this._target.setup().attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        expect([every.opened, every.closed]).toEqual([['main'], ['main']]);
        expect(sent.map((s) => s.channel)).toEqual([`${area}.opened`, `${area}.closed`]);
      });

      it(`[${id}.5] .hook(...) may be called several times; each hook gets the events`, async () => {
        const first = this._recordingHook();
        const second = this._recordingHook();
        const connection = this._target.setup().hook(first.hook).hook(second.hook).attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        expect(first.opened).toEqual(['main']);
        expect(second.opened).toEqual(['main']);
      });

      it(`[${id}.6] .hook(...) after attach is refused`, () => {
        const setup = this._target.setup();
        setup.attach();
        expect(this._codeOf(() => setup.hook(this._recordingHook().hook))).toBe(
          `leyyo.${area}.attached`,
        );
      });
    });
  }

  private _metrics(id: string): void {
    const { area, metrics } = this._target;
    describe.runIf(metrics !== undefined)(`[${id}] metrics`, () => {
      it(`[${id}.1] operations are counted and timed, labelled by the connection, also when attached twice`, async () => {
        const kit = this._partOf(metrics, 'metrics');
        config.load({ sources: [EMPTY_CONFIG] });
        const service = kit.service();
        kit.attach(service);
        kit.attach(service);
        const connection = this._target.setup('metered').attach();
        this._onEnd(() => connection.close());
        await connection.connect();
        await this._target.operate(connection);
        const text = await kit.render(service);
        const labelled = `\\{[^}\\n]*connection="metered"[^}\\n]*\\}`;
        expect(text).toMatch(new RegExp(`^${area}_\\w+_total${labelled} [1-9]`, 'm'));
        expect(text).toMatch(new RegExp(`^${area}_\\w+_seconds_count${labelled} [1-9]`, 'm'));
      });

      it(`[${id}.2] nothing is measured before the metrics are attached`, async () => {
        const kit = this._partOf(metrics, 'metrics');
        const connection = this._target.setup('quiet').attach();
        this._onEnd(() => connection.close());
        await connection.connect();
        await this._target.operate(connection);
        config.load({ sources: [EMPTY_CONFIG] });
        const service = kit.service();
        kit.attach(service);
        expect(await kit.render(service)).not.toContain('connection="quiet"');
      });
    });
  }

  /**
   * A part of the target a section needs; the section runs only when it is given
   * (`describe.runIf`), so a missing one is a mistake of the suite.
   */
  private _partOf<T>(value: T | undefined, part: string): T {
    if (value === undefined) {
      throw new DeveloperError(
        'leyyo.test.missing-part',
        'A section of the contract runs without its part',
        {
          part,
          hint: 'Each section of dataSourceContractSuite runs only when the target gives its part.',
          fix: `Give "${part}" in the target of dataSourceContractSuite, or leave the section skipped.`,
        },
      );
    }
    return value;
  }

  /** Closes what a test opened (a host, a connection) once it ended, before the resets. */
  private _onEnd(close: () => Promise<void>): void {
    this._closers.push(close);
  }

  /** The check of `name` in the health report. */
  private async _componentOf(name: string): Promise<unknown> {
    const report = await this._partOf(this._target.health, 'health').check();
    return report.components[name];
  }

  /** The key of a developer error thrown by `call`; `undefined` for anything else. */
  private _codeOf(call: () => unknown): string | undefined {
    try {
      call();
    } catch (e) {
      return e instanceof DeveloperError ? e.code : undefined;
    }
    return undefined;
  }

  /** Lets the hooks, which run after the work without being awaited, finish. */
  private _flush(): Promise<void> {
    return new Promise((resolve) => setImmediate(resolve));
  }

  /** A hook that keeps the names of the connections it was told about, by event. */
  private _recordingHook(): { hook: SourceHook; opened: string[]; closed: string[] } {
    const opened: string[] = [];
    const closed: string[] = [];
    return {
      hook: {
        opened: (e) => void opened.push(e.name),
        closed: (e) => void closed.push(e.name),
      },
      opened,
      closed,
    };
  }

  /** A transport that keeps what it was sent. */
  private _recordingTransport(sent: { channel: string; data: object }[]): HookTransport {
    return {
      send: (channel, data) => {
        sent.push({ channel, data });
        return Promise.resolve();
      },
      request: () => Promise.reject(new ServiceUnavailableError()),
      consume: () => Promise.resolve(() => Promise.resolve()),
    };
  }
}
