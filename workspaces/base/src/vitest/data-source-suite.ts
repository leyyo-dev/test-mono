import { strict as assert } from 'node:assert';
import { afterEach, describe, test, vi } from 'vitest';
import {
  config,
  connections,
  logger,
  Container,
  DeveloperError,
  drainNeeds,
  healthChecks,
  HookSet,
  Injectable,
  metricFactory,
  packageGuard,
  ServiceUnavailableError,
  sourceHooks,
  type ConfigSource,
  type HealthCheckSpec,
  type HookAddOptions,
  type HookTransport,
  type SourceClosed,
  type SourceHook,
  type SourceOpened,
} from '@leyyo/core';
import { testMatch, testTool, type RecordingInfra } from '@leyyo/core/testing';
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

/** The accessor decorator that injects a connection by its name (`InjectGraph(name)`). */
export type DataSourceContractInject<C extends DataSourceContractConnection> = (
  name: string,
) => <This>(
  target: ClassAccessorDecoratorTarget<This, C>,
  context: ClassAccessorDecoratorContext<This, C>,
) => ClassAccessorDecoratorResult<This, C>;

/**
 * The part of the target for a connection that opens on its first use (the leyyo rule `dsr.3.8`):
 * not eager, it stays idle at bootstrap and opens on its first operation.
 */
export interface DataSourceContractLazy<C extends DataSourceContractConnection> {
  /**
   * A setup of a connection named `name` (`main` without one) that opens on its first use, its
   * options given, not attached: `GraphdbMemory.create(name).configure({ eager: false })`.
   */
  setup(name?: string): DataSourceContractSetup<C>;
  /**
   * Reads what the library gives (`(db) => db.native`); the suite checks that it is a developer
   * error, `leyyo.{area}.not-open`, before the first use. Leave it out for a driver without one.
   */
  readonly native?: (connection: C) => unknown;
  /**
   * Holds the next open of `connection` until the function it answers is called
   * (`db.openGate = new Promise(...)`), so the concurrent first operations surely meet while it
   * opens. Leave it out when the driver cannot hold it; the operations are then only started
   * together.
   */
  readonly hold?: (connection: C) => () => void;
}

/**
 * The listeners of a messaging area (broker listeners, MQTT and Pub/Sub subscribers, queue
 * workers) for the contract: a listener bound to a connection opens it at start, and one held
 * back waits until it is started.
 */
export interface DataSourceContractListen<C extends DataSourceContractConnection> {
  /**
   * Defines the listener class the section uses, bound to the connection `name`, and gives its
   * class name; the suite calls it once per file, as decorators register for the process:
   * `(name) => { @Listener({ broker: name, purpose: 'audit' }) class AuditListener {...}; return AuditListener.name; }`.
   */
  define(name: string): string;
  /**
   * A setup of a connection named `name` that is not eager, its listeners started at start
   * (`isListening`) or held back: `BrokerMemory.create(name).configure({ listeners: isListening, eager: false })`.
   */
  setup(name: string, isListening: boolean): DataSourceContractSetup<C>;
  /**
   * Sends one message to the listener of `define` through `connection` and resolves whether it
   * got it (publish, then drain).
   */
  deliver(connection: C): Promise<boolean>;
  /** Starts the held listeners of `name`, of every connection without it: `listeners.start`. */
  start(name?: string): Promise<void>;
  /** The class names of the held listeners of `name`, of every connection without it. */
  held(name?: string): readonly string[];
  /** How many listeners run: `listeners.list().length`. */
  running(): number;
  /** The start of the log line that says listeners are held back: `listeners held back`. */
  readonly heldLine: string;
  /**
   * A setup of a driver that only sends, for a listener bound to it (a developer error at
   * start); leave it out for an area without one.
   */
  readonly sendOnly?: (name: string) => DataSourceContractSetup<C>;
  /** Stops the listeners and forgets what runs, after every test: `listeners.stop()` and its reset. */
  reset(): Promise<void>;
}

/** What `dataSourceContractSuite` tests: an area of data sources and one driver of it. */
export interface DataSourceContractTarget<C extends DataSourceContractConnection> {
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
   * `GraphdbMemory.create(name).configure({})`. The contract expects it to open at bootstrap: a
   * driver that opens on its first use is given here with `eager: true`, and its lazy open is
   * tested through `lazy`.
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
   * Cuts an open `connection` from its server as a network or a restart would (`true`), or lets
   * the server answer again (`false`), without closing the connection; leave it out when the
   * driver cannot fake it. The tests of a connection dropped after it opened need it.
   */
  readonly drop?: (connection: C, isDropped: boolean) => void;
  /**
   * How long an optional connection that could not open waits before it is tried again, in
   * milliseconds; 1000 by default (`connections` of `@leyyo/core`).
   */
  readonly reopenMs?: number;
  /** The decorator that injects a connection: `(name) => InjectGraph(name)`. */
  readonly inject?: DataSourceContractInject<C>;
  /**
   * Health and metrics through the contracts of `@leyyo/core` (`healthChecks`, `metricFactory`),
   * read from the recorder of `@leyyo/core/testing`: `true` lets the suite plug `testTool.infra()`
   * itself, a function plugs the recorder it returns (`() => testTool.infra()`). It turns on the
   * health and metrics sections; without it they are skipped. The suite resets `healthChecks`, `metricFactory` and `drainNeeds` after every
   * test, after `reset`, so the area creates its metrics at their first use and its own reset
   * forgets them.
   */
  readonly infra?: true | (() => RecordingInfra);
  /**
   * A connection that opens on its first use (`dsr.3.8`): it turns on the section of the lazy open
   * (idle at bootstrap and in its health check, opened once by its first operations); without it
   * the section is skipped.
   */
  readonly lazy?: DataSourceContractLazy<C>;
  /**
   * The listeners of a messaging area: it turns on the section of listeners opening a connection
   * at start and held listeners; without it the section is skipped.
   */
  readonly listen?: DataSourceContractListen<C>;
  /**
   * The resets of the area after every test, besides those of the suite (`pool.$testReset()`,
   * `connections`, `sourceHooks`, `config`): `graphdbMetrics.$testReset()`.
   */
  reset?(): void;
}

/** A package that is no application, for the attach-guard check. */
const ATTACHER = '@test/attacher';

/** An empty config source, for the tests that need config loaded. */
const EMPTY_CONFIG: ConfigSource = { name: 'test', keys: () => [], get: () => undefined };

/** A config source that tries a required connection once at start (`CONNECTIONS_START_TRIES`). */
const ONE_START_TRY: ConfigSource = {
  name: 'test',
  keys: () => ['CONNECTIONS_START_TRIES'],
  get: (key) => (key === 'CONNECTIONS_START_TRIES' ? '1' : undefined),
};

/**
 * The contract every data source area keeps (the leyyo `dsr` rule), tested through one of its
 * drivers: the pool and the setup, the host, only the application attaches (`prv.6.5`,
 * `prv.6.6`), optional connections and health checks, the hooks of the area and of one
 * connection, the metrics, with `lazy` a connection that opens on its first use (`dsr.3.8`), and with `listen` the listeners of a messaging area. `_file`, the number of the test file, is kept for the callers; the
 * tests carry ids of their own. A section whose part of the target is left out is skipped:
 *
 * ```ts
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
 *   inject: (name) => InjectGraph(name),
 *   infra: true,
 *   lazy: {
 *     setup: (name) => FakeDatabase.create(name).configure({ url: 'fake://' }),
 *     native: (db) => db.native,
 *     hold: (db) => {
 *       let release = (): void => undefined;
 *       db.openGate = new Promise((resolve) => {
 *         release = resolve;
 *       });
 *       return () => release();
 *     },
 *   },
 *   reset: () => {
 *     graphdbMetrics.$testReset();
 *   },
 * });
 * ```
 */
export function dataSourceContractSuite<C extends DataSourceContractConnection>(
  _file: number,
  target: DataSourceContractTarget<C>,
): void {
  new DataSourceContractSuite(target).define();
}

/** The tests of `dataSourceContractSuite` for one target. */
class DataSourceContractSuite<C extends DataSourceContractConnection> {
  /** What a test opened and closes when it ends, also when it fails. */
  private readonly _closers: (() => Promise<void>)[] = [];
  /** The recorder of the core contracts plugged in by the running test, with `infra`. */
  private _recorder: RecordingInfra | undefined;

  constructor(private readonly _target: DataSourceContractTarget<C>) {}

  /** Defines the sections. */
  define(): void {
    const target = this._target;
    afterEach(async () => {
      vi.useRealTimers();
      const closers = this._closers.splice(0);
      await Promise.allSettled(closers.map((c) => c()));
      await target.listen?.reset();
      target.pool.$testReset();
      connections.$testReset();
      sourceHooks.$testReset();
      config.$testReset();
      packageGuard.$testReset(ATTACHER);
      target.reset?.();
      if (target.infra !== undefined) {
        this._recorder = undefined;
        healthChecks.$testReset();
        metricFactory.$testReset();
        drainNeeds.$testReset();
      }
    });
    this._pool();
    this._setup();
    this._host();
    this._attachGuard();
    this._optional();
    this._dropped();
    this._health();
    this._areaHooks();
    this._ownHooks();
    this._metrics();
    this._lazy();
    this._listen();
  }

  private _pool(): void {
    const { area, pool } = this._target;
    describe(`pool`, () => {
      test(`[test-t12] finds an attached connection by its name, \`main\` without one`, () => {
        const named = this._target.setup('reports').attach();
        const unnamed = this._target.setup().attach();
        assert.equal(unnamed.name, 'main');
        assert.equal(pool.get('reports'), named);
        assert.equal(pool.get(), unnamed);
        assert.equal(pool.find('other'), undefined);
        assert.deepEqual(pool.list(), [named, unnamed]);
      });

      test(`[test-t13] get throws for a missing name`, () => {
        assert.equal(
          this._codeOf(() => pool.get('other')),
          `leyyo.${area}.not-found`,
        );
      });

      test(`[test-t14] refuses a second connection of the same name`, () => {
        this._target.setup('main').attach();
        assert.equal(
          this._codeOf(() => this._target.setup('main').attach()),
          `leyyo.${area}.duplicate-name`,
        );
      });
    });
  }

  private _setup(): void {
    const { area, bare } = this._target;
    describe(`setup`, () => {
      test(`[test-t15] a setup is attached once`, () => {
        const setup = this._target.setup('once');
        setup.attach();
        assert.equal(
          this._codeOf(() => setup.attach()),
          'leyyo.core.setup.attached',
        );
      });

      test(`[test-t16] a name is kebab-case`, () => {
        assert.equal(
          this._codeOf(() => this._target.setup('Main').attach()),
          `leyyo.${area}.invalid-name`,
        );
      });

      test(`[test-t17] .optional() is called once`, () => {
        assert.equal(
          this._codeOf(() => this._target.setup('twice').optional().optional()),
          'leyyo.core.setup.repeated-option',
        );
      });

      test.runIf(bare !== undefined)(`[test-t18] the options are required`, () => {
        assert.equal(
          this._codeOf(() => bare?.('bare').attach()),
          `leyyo.${area}.missing-options`,
        );
      });
    });
  }

  private _host(): void {
    const { bare, failOpen, unavailable } = this._target;
    describe(`host`, () => {
      test(`[test-t19] opens every connection at bootstrap and closes them at shutdown`, async () => {
        const one = this._target.setup('one').attach();
        const two = this._target.setup('two').attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        assert.deepEqual([one.isConnected, two.isConnected], [true, true]);
        await host.close();
        assert.deepEqual([one.isConnected, two.isConnected], [false, false]);
      });

      test.runIf(bare !== undefined)(
        `[test-t20] a setup left without attach() and its options stops the bootstrap`,
        async () => {
          bare?.('lost');
          await assert.rejects(
            this._target.host().connect(),
            (e: unknown) =>
              e instanceof DeveloperError &&
              e.code === `leyyo.${this._target.area}.missing-options`,
          );
        },
      );

      test.runIf(failOpen !== undefined)(
        `[test-t21] a required connection that cannot open stops the start`,
        async () => {
          // One try: the tries again of an unavailable server at start are core's own tests.
          config.load({ sources: [ONE_START_TRY] });
          const main = this._target.setup('main').attach();
          failOpen?.(main, true);
          const host = this._target.host();
          this._onEnd(() => host.close());
          await assert.rejects(host.connect(), (e: unknown) => e instanceof unavailable);
        },
      );
    });
  }

  private _attachGuard(): void {
    describe(`only the application attaches (prv.6.5, prv.6.6)`, () => {
      test(`[test-t22] an attach while the container creates an instance is refused`, () => {
        const setup = (): C => this._target.setup('in-ctor').attach();
        @Injectable()
        class Opener {
          readonly opened = setup();
        }
        assert.equal(
          this._codeOf(() => new Container().get(Opener)),
          'leyyo.core.pool.attach-in-construction',
        );
      });

      test(`[test-t23] an attach from the code of another package is refused`, () => {
        packageGuard.register(ATTACHER, attacherUrl);
        assert.equal(
          this._codeOf(() => attachFromPackage(this._target.setup('from-lib'))),
          'leyyo.core.pool.attach-from-package',
        );
      });
    });
  }

  private _optional(): void {
    const { failOpen, unavailable } = this._target;
    describe.runIf(failOpen !== undefined)(`optional connections`, () => {
      test(`[test-t24] one that cannot open lets the start go on, fails fast and comes back`, async () => {
        vi.useFakeTimers();
        const spare = this._target.setup('spare').optional().attach();
        failOpen?.(spare, true);
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        await assert.rejects(this._target.operate(spare), (e: unknown) => e instanceof unavailable);
        failOpen?.(spare, false);
        await vi.advanceTimersByTimeAsync(this._target.reopenMs ?? 1000);
        // The host opened it again by itself, not the operation that follows (a lazy driver).
        assert.equal(spare.isConnected, true);
        await this._target.operate(spare);
      });

      test(`[test-t25] a required connection next to it still opens`, async () => {
        vi.useFakeTimers();
        const main = this._target.setup('main').attach();
        const spare = this._target.setup('spare').optional().attach();
        failOpen?.(spare, true);
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        assert.deepEqual([main.isConnected, spare.isConnected], [true, false]);
        await this._target.operate(main);
      });
    });
  }

  /** A connection closed, or cut from its server after it opened. */
  private _dropped(): void {
    const { drop, unavailable } = this._target;
    const isCore = this._target.infra !== undefined;
    describe(`a connection that is closed or dropped`, () => {
      test(`[test-t135] an operation after close() fails with the unavailable class`, async () => {
        config.load({ sources: [EMPTY_CONFIG] });
        const connection = this._target.setup('closed').attach();
        await connection.connect();
        await connection.close();
        await assert.rejects(
          this._target.operate(connection),
          (e: unknown) => e instanceof unavailable,
        );
      });

      test.runIf(drop !== undefined && isCore)(
        `[test-t136] a connection dropped after it opened is down and unavailable, and comes back with its server`,
        async () => {
          this._plugInfra();
          config.load({ sources: [EMPTY_CONFIG] });
          const main = this._target.setup('main').attach();
          const host = this._target.host();
          this._onEnd(() => host.close());
          await host.connect();
          drop?.(main, true);
          testMatch.like(await this._componentOf(`${this._target.area}-main`), { status: 'DOWN' });
          await assert.rejects(
            this._target.operate(main),
            (e: unknown) => e instanceof unavailable,
          );
          drop?.(main, false);
          // The health probe opens it again (`isConnected ? ping() : connect()`).
          testMatch.like(await this._componentOf(`${this._target.area}-main`), { status: 'UP' });
          await this._target.operate(main);
        },
      );
    });
  }

  private _health(): void {
    const { area, failOpen, inject } = this._target;
    const isCore = this._target.infra !== undefined;
    describe.runIf(isCore)(`health checks`, () => {
      test(`[test-t26] every connection gets a non-critical check once a health package is plugged in`, async () => {
        this._plugInfra();
        config.load({ sources: [EMPTY_CONFIG] });
        this._target.setup('main').attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        testMatch.like(await this._componentOf(`${area}-main`), {
          status: 'UP',
          critical: false,
        });
      });

      test(`[test-t137] a check given an aborted signal fails at once with the signal's reason`, async () => {
        const recorder = this._plugInfra();
        config.load({ sources: [EMPTY_CONFIG] });
        this._target.setup('main').attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        const check = this._partOf(recorder, 'infra').checks.get(`${area}-main`);
        const spec = this._partOf(check, `the check ${area}-main`);
        // The health package aborts the signal when the check ran out of time; the check gives up
        // then instead of waiting for the server or the driver's own timeout.
        const reason = new ServiceUnavailableError('The health check ran out of time');
        const controller = new AbortController();
        controller.abort(reason);
        await assert.rejects(spec.check(controller.signal), (e: unknown) => e === reason);
      });

      test.runIf(failOpen !== undefined)(
        `[test-t27] an optional connection that cannot open is down, not critical and not required`,
        async () => {
          vi.useFakeTimers();
          this._plugInfra();
          config.load({ sources: [EMPTY_CONFIG] });
          const spare = this._target.setup('spare').optional().attach();
          failOpen?.(spare, true);
          const host = this._target.host();
          this._onEnd(() => host.close());
          await host.connect();
          testMatch.like(await this._componentOf(`${area}-spare`), {
            status: 'DOWN',
            critical: false,
            required: false,
          });
        },
      );

      test.runIf(inject !== undefined)(
        `[test-t28] the classes that inject a connection are its users`,
        async () => {
          this._plugInfra();
          config.load({ sources: [EMPTY_CONFIG] });
          this._target.setup('users').attach();
          const decorate = this._partOf(inject, 'inject');
          @Injectable()
          class UserRepo {
            @decorate('users')
            accessor connection!: C;
          }
          const host = this._target.host();
          this._onEnd(() => host.close());
          await host.connect();
          assert.equal(new UserRepo().connection.name, 'users');
          testMatch.like(await this._componentOf(`${area}-users`), {
            required: true,
            usedBy: ['UserRepo'],
          });
        },
      );
    });
  }

  private _areaHooks(): void {
    const { area, pool, tech } = this._target;
    describe(`hooks of the area`, () => {
      test(`[test-t29] a hook object gets opened and closed once, with the fields of the connection`, async () => {
        const opened: SourceOpened[] = [];
        const closed: SourceClosed[] = [];
        pool.hook({ opened: (e) => void opened.push(e), closed: (e) => void closed.push(e) });
        const connection = this._target.setup('reports').attach();
        await connection.connect();
        await connection.connect();
        await this._flush();
        assert.equal(opened.length, 1);
        testMatch.like(opened[0], { area, tech, name: 'reports', omitted: [] });
        assert.equal(opened[0]?.sharedWith, undefined);
        assert.ok(!Number.isNaN(Date.parse(opened[0]?.openedAt ?? '')));
        assert.equal(closed.length, 0);
        await connection.close();
        await connection.close();
        await this._flush();
        assert.equal(closed.length, 1);
        testMatch.like(closed[0], { area, tech, name: 'reports' });
        assert.ok((closed[0]?.openMs ?? -1) >= 0);
        assert.ok(!Number.isNaN(Date.parse(closed[0]?.closedAt ?? '')));
      });

      test(`[test-t30] a transport gets the events on ${area}.opened and ${area}.closed`, async () => {
        const sent: { channel: string; data: object }[] = [];
        pool.hook(this._recordingTransport(sent));
        const connection = this._target.setup().attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        assert.deepEqual(
          sent.map((s) => s.channel),
          [`${area}.opened`, `${area}.closed`],
        );
        testMatch.like(sent[0]?.data, { area, tech, name: 'main' });
        testMatch.like(sent[1]?.data, { area, tech, name: 'main' });
      });

      test(`[test-t31] without a hook nothing is built`, async () => {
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
        assert.equal(emit.mock.calls.length, 0);
      });

      test(`[test-t32] a failing hook or transport fails neither connect nor close`, async () => {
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
        await assert.doesNotReject(connection.connect());
        assert.equal(connection.isConnected, true);
        await assert.doesNotReject(connection.close());
        await this._flush();
      });

      test(`[test-t33] $testReset forgets the hooks`, async () => {
        const recorder = this._recordingHook();
        pool.hook(recorder.hook);
        pool.$testReset();
        const connection = this._target.setup().attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        assert.deepEqual(recorder.opened, []);
      });
    });
  }

  private _ownHooks(): void {
    const { area, pool } = this._target;
    describe(`hooks of one connection`, () => {
      test(`[test-t34] a connection with a hook of its own sends to it, not to the hook of the area`, async () => {
        const shared = this._recordingHook();
        const own = this._recordingHook();
        pool.hook(shared.hook);
        const connection = this._target.setup('reports').hook(own.hook).attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        assert.deepEqual([own.opened, own.closed], [['reports'], ['reports']]);
        assert.deepEqual([shared.opened, shared.closed], [[], []]);
      });

      test(`[test-t35] another connection without hooks of its own still sends to the area`, async () => {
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
        assert.deepEqual(own.opened, ['reports']);
        assert.deepEqual(shared.opened, ['main']);
      });

      test(`[test-t36] a hook of the area with override takes the events and the own hook is skipped`, async () => {
        const overriding = this._recordingHook();
        const plain = this._recordingHook();
        const own = this._recordingHook();
        pool.hook(overriding.hook, { override: true });
        pool.hook(plain.hook);
        const connection = this._target.setup('reports').hook(own.hook).attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        assert.deepEqual([overriding.opened, overriding.closed], [['reports'], ['reports']]);
        assert.deepEqual(plain.opened, []);
        assert.deepEqual([own.opened, own.closed], [[], []]);
      });

      test(`[test-t37] a hook of every data source reaches a connection of the area`, async () => {
        const every = this._recordingHook();
        const sent: { channel: string; data: object }[] = [];
        sourceHooks.hook(every.hook);
        sourceHooks.hook(this._recordingTransport(sent));
        const connection = this._target.setup().attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        assert.deepEqual([every.opened, every.closed], [['main'], ['main']]);
        assert.deepEqual(
          sent.map((s) => s.channel),
          [`${area}.opened`, `${area}.closed`],
        );
      });

      test(`[test-t38] .hook(...) may be called several times; each hook gets the events`, async () => {
        const first = this._recordingHook();
        const second = this._recordingHook();
        const connection = this._target.setup().hook(first.hook).hook(second.hook).attach();
        await connection.connect();
        await connection.close();
        await this._flush();
        assert.deepEqual(first.opened, ['main']);
        assert.deepEqual(second.opened, ['main']);
      });

      test(`[test-t39] .hook(...) after attach is refused`, () => {
        const setup = this._target.setup();
        setup.attach();
        assert.equal(
          this._codeOf(() => setup.hook(this._recordingHook().hook)),
          'leyyo.core.setup.attached',
        );
      });
    });
  }

  /** The metrics section: the metrics of `metricFactory`, read from the recorder. */
  private _metrics(): void {
    const { area } = this._target;
    describe.runIf(this._target.infra !== undefined)(`metrics`, () => {
      test(`[test-t40] operations are counted and timed through metricFactory, labelled by the connection`, async () => {
        const recorder = this._partOf(this._plugInfra(), 'infra');
        config.load({ sources: [EMPTY_CONFIG] });
        const connection = this._target.setup('metered').attach();
        this._onEnd(() => connection.close());
        await connection.connect();
        // Only what the operation measures counts: a driver that measures its connect alone fails.
        const before = this._callsOf(recorder, 'metered');
        await this._target.operate(connection);
        assert.ok(
          this._callsOf(recorder, 'metered') > before,
          'the operation measured nothing labelled connection="metered"',
        );
        const counted = this._measuredOf(recorder, 'counter', 'inc', 'metered');
        const timed = this._measuredOf(recorder, 'histogram', 'observe', 'metered');
        assert.ok(
          counted.some((n) => new RegExp(`^${area}_\\w+_total$`).test(n)),
          `no ${area}_*_total counter labelled connection="metered": ${counted.join(', ')}`,
        );
        assert.ok(
          timed.some((n) => new RegExp(`^${area}_\\w+_seconds$`).test(n)),
          `no ${area}_*_seconds histogram labelled connection="metered": ${timed.join(', ')}`,
        );
      });

      test(`[test-t41] nothing is measured before a metrics package is plugged in`, async () => {
        const connection = this._target.setup('quiet').attach();
        this._onEnd(() => connection.close());
        await connection.connect();
        await this._target.operate(connection);
        config.load({ sources: [EMPTY_CONFIG] });
        const recorder = this._partOf(this._plugInfra(), 'infra');
        const measured = [...recorder.metrics.values()].flatMap((m) =>
          m.calls.filter((c) => c.labels['connection'] === 'quiet'),
        );
        assert.deepEqual(measured, []);
        // Plugged in, the next operation is measured: the silence above was the plug, not the driver.
        await this._target.operate(connection);
        assert.ok(this._callsOf(recorder, 'quiet') > 0, 'nothing measured after the plug');
      });
    });
  }

  /** A connection that opens on its first use (`dsr.3.8`), with `lazy`. */
  private _lazy(): void {
    const { area, failOpen, lazy, pool, unavailable } = this._target;
    const isCore = this._target.infra !== undefined;
    describe.runIf(lazy !== undefined)(`a connection that opens on its first use (dsr.3.8)`, () => {
      test(`[test-t150] an optional one stays idle at bootstrap: not open, idle in connections and UP in its health check, without opening`, async () => {
        const part = this._partOf(lazy, 'lazy');
        this._plugInfra();
        config.load({ sources: [EMPTY_CONFIG] });
        const opened = this._recordingHook();
        pool.hook(opened.hook);
        // Optional: the check of an idle required connection opens it (test-t158).
        const main = part.setup('main').optional().attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        assert.equal(main.isConnected, false);
        assert.equal(connections.find(area, 'main')?.isIdle, true);
        if (part.native !== undefined) {
          assert.equal(
            this._codeOf(() => part.native?.(main)),
            `leyyo.${area}.not-open`,
          );
        }
        // With health and metrics through the core: the check of an idle optional connection is UP
        // and asks its server nothing.
        if (isCore) {
          testMatch.like(await this._componentOf(`${area}-main`), {
            status: 'UP',
            details: { connection: 'idle' },
          });
        }
        await this._flush();
        assert.equal(main.isConnected, false);
        assert.deepEqual(opened.opened, []);
      });

      test.runIf(isCore)(
        `[test-t158] a required one stays idle at bootstrap, and its health check opens it before the first call`,
        async () => {
          const part = this._partOf(lazy, 'lazy');
          this._plugInfra();
          config.load({ sources: [EMPTY_CONFIG] });
          const opened = this._recordingHook();
          pool.hook(opened.hook);
          const main = part.setup('main').attach();
          const host = this._target.host();
          this._onEnd(() => host.close());
          await host.connect();
          assert.equal(main.isConnected, false);
          assert.equal(connections.find(area, 'main')?.isIdle, true);
          const component = await this._componentOf(`${area}-main`);
          testMatch.like(component, { status: 'UP' });
          assert.notEqual(this._detailsOf(component)['connection'], 'idle');
          await this._flush();
          assert.equal(main.isConnected, true);
          assert.equal(connections.find(area, 'main')?.isIdle, false);
          assert.deepEqual(opened.opened, ['main']);
        },
      );

      test.runIf(isCore && failOpen !== undefined)(
        `[test-t159] the health check of a required one whose server is down reads DOWN before the first call`,
        async () => {
          const part = this._partOf(lazy, 'lazy');
          this._plugInfra();
          config.load({ sources: [EMPTY_CONFIG] });
          const main = part.setup('main').attach();
          const host = this._target.host();
          this._onEnd(() => host.close());
          failOpen?.(main, true);
          // The start does not open it, so a server that is down does not stop it.
          await host.connect();
          testMatch.like(await this._componentOf(`${area}-main`), { status: 'DOWN' });
          assert.equal(main.isConnected, false);
          failOpen?.(main, false);
        },
      );

      test(`[test-t151] its first operations open it once, also when they come together; it closes at shutdown and stays closed`, async () => {
        const part = this._partOf(lazy, 'lazy');
        this._plugInfra();
        config.load({ sources: [EMPTY_CONFIG] });
        const opened = this._recordingHook();
        pool.hook(opened.hook);
        const main = part.setup('main').attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        const release = part.hold?.(main);
        const first = this._target.operate(main);
        const second = this._target.operate(main);
        if (release !== undefined) {
          // Held: both wait on the one open that began.
          await this._flush();
          assert.equal(main.isConnected, false);
          assert.equal(connections.find(area, 'main')?.isIdle, false);
          release();
        }
        await Promise.all([first, second]);
        await this._flush();
        assert.equal(main.isConnected, true);
        assert.deepEqual(opened.opened, ['main']);
        assert.equal(connections.find(area, 'main')?.isIdle, false);
        if (part.native !== undefined) {
          assert.notEqual(part.native(main), undefined);
        }
        if (isCore) {
          const component = await this._componentOf(`${area}-main`);
          testMatch.like(component, { status: 'UP' });
          assert.notEqual(this._detailsOf(component)['connection'], 'idle');
        }
        await this._target.operate(main);
        await host.close();
        assert.equal(main.isConnected, false);
        await assert.rejects(this._target.operate(main), (e: unknown) => e instanceof unavailable);
        await this._flush();
        assert.deepEqual(opened.opened, ['main']);
      });

      test.runIf(failOpen !== undefined)(
        `[test-t152] a first operation that cannot open fails with the unavailable class, and the next one opens it`,
        async () => {
          const part = this._partOf(lazy, 'lazy');
          config.load({ sources: [EMPTY_CONFIG] });
          const main = part.setup('main').attach();
          const host = this._target.host();
          this._onEnd(() => host.close());
          failOpen?.(main, true);
          // The start does not open it, so a server that is down does not stop it.
          await host.connect();
          await assert.rejects(
            this._target.operate(main),
            (e: unknown) => e instanceof unavailable,
          );
          assert.equal(main.isConnected, false);
          failOpen?.(main, false);
          await this._target.operate(main);
          assert.equal(main.isConnected, true);
        },
      );
    });
  }

  /** The listeners of a messaging area, with `listen`. */
  private _listen(): void {
    const { area, listen } = this._target;
    const isCore = this._target.infra !== undefined;
    const key = area.toUpperCase();
    // The listener of the section, defined once for the file: decorators register for the process.
    let listener: string | undefined;
    const listenerOf = (part: DataSourceContractListen<C>): string => {
      listener ??= part.define('listened');
      return listener;
    };
    describe.runIf(listen !== undefined)(`listeners`, () => {
      test(`[test-t162] a connection with a listener opens at start though it is not eager, and the listener gets its messages; ${key}_EAGER=false does not hold it`, async () => {
        const part = this._partOf(listen, 'listen');
        listenerOf(part);
        config.load({ sources: [testTool.source({ [`${key}_EAGER`]: 'false' })] });
        const listened = part.setup('listened', true).attach();
        const other = part.setup('other', true).attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        testMatch.same([listened.isConnected, other.isConnected], [true, false]);
        assert.equal(part.running(), 1);
        assert.equal(await part.deliver(listened), true);
      });

      test(`[test-t163] a held listener does not start at start: logged once, its connection idle and its check showing it, until it is started`, async () => {
        const part = this._partOf(listen, 'listen');
        const name = listenerOf(part);
        this._plugInfra();
        config.load({ sources: [EMPTY_CONFIG] });
        const lines = logger.$testCapture();
        const listened = part.setup('listened', false).optional().attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        assert.equal(listened.isConnected, false);
        assert.equal(part.running(), 0);
        testMatch.same(part.held(), [name]);
        testMatch.same(part.held('other'), []);
        const held = lines.filter((l) => l.message.startsWith(part.heldLine));
        assert.equal(held.length, 1);
        assert.equal(held[0]?.level, 'info');
        if (isCore) {
          testMatch.like(await this._componentOf(`${area}-listened`), {
            status: 'UP',
            details: { connection: 'idle', held: [name] },
          });
        }
        await part.start('listened');
        assert.equal(listened.isConnected, true);
        assert.equal(part.running(), 1);
        testMatch.same(part.held(), []);
        assert.equal(connections.find(area, 'listened')?.hasInbound, true);
        assert.equal(await part.deliver(listened), true);
      });

      test(`[test-t164] ${key}_LISTENERS=off holds the listeners of every connection back, over its own setting`, async () => {
        const part = this._partOf(listen, 'listen');
        const name = listenerOf(part);
        config.load({ sources: [testTool.source({ [`${key}_LISTENERS`]: 'off' })] });
        const listened = part.setup('listened', true).attach();
        const host = this._target.host();
        this._onEnd(() => host.close());
        await host.connect();
        assert.equal(listened.isConnected, false);
        testMatch.same(part.held('listened'), [name]);
        await part.start();
        assert.equal(part.running(), 1);
        assert.equal(await part.deliver(listened), true);
      });

      test.runIf(listen?.sendOnly !== undefined)(
        `[test-t165] a listener bound to a driver that only sends is a developer error at start`,
        async () => {
          const part = this._partOf(listen, 'listen');
          listenerOf(part);
          config.load({ sources: [EMPTY_CONFIG] });
          const listened = this._partOf(part.sendOnly, 'listen.sendOnly')('listened').attach();
          const host = this._target.host();
          this._onEnd(() => host.close());
          assert.equal(
            await testTool.rejectionCodeOf(host.connect()),
            'leyyo.core.connections.inbound-on-outbound',
          );
          assert.equal(listened.isConnected, false);
        },
      );
    });
  }

  /** How many calls the recorder took labelled by `connection`, over every metric. */
  private _callsOf(recorder: RecordingInfra, connection: string): number {
    return [...recorder.metrics.values()].reduce(
      (sum, m) => sum + m.calls.filter((c) => c.labels['connection'] === connection).length,
      0,
    );
  }

  /**
   * The names of the metrics of `kind` that took an `op` labelled by `connection` in the
   * recorder.
   */
  private _measuredOf(
    recorder: RecordingInfra,
    kind: 'counter' | 'histogram',
    op: 'inc' | 'observe',
    connection: string,
  ): string[] {
    return [...recorder.metrics.values()]
      .filter(
        (m) =>
          m.kind === kind &&
          m.calls.some((c) => c.op === op && c.labels['connection'] === connection),
      )
      .map((m) => m.spec.name);
  }

  /**
   * Plugs the recorder of `infra` into the core contracts, once per test, and answers it; does
   * nothing without `infra`.
   */
  private _plugInfra(): RecordingInfra | undefined {
    const infra = this._target.infra;
    if (this._recorder === undefined && infra !== undefined) {
      this._recorder = infra === true ? testTool.infra() : infra();
    }
    return this._recorder;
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

  /**
   * The check of `name` that the area registered in `healthChecks`, run once and read as a health
   * package reports it.
   */
  private async _componentOf(name: string): Promise<unknown> {
    const check = this._partOf(this._plugInfra(), 'infra').checks.get(name);
    return check === undefined ? undefined : this._run(check);
  }

  /**
   * Runs a check registered in `healthChecks`: `UP` when it resolves (or the status and the
   * details it resolves with), `DOWN` when it throws; `critical`, `required` and `usedBy` from its
   * spec and its connection.
   */
  private async _run(check: HealthCheckSpec): Promise<Record<string, unknown>> {
    let status = 'UP';
    let details: unknown;
    try {
      const result = await check.check(new AbortController().signal);
      if (typeof result === 'object' && result !== null && 'status' in result) {
        status = String(result.status);
        details = 'details' in result ? result.details : undefined;
      }
    } catch {
      status = 'DOWN';
    }
    const component: Record<string, unknown> = { status, critical: check.critical ?? true };
    if (details !== undefined) {
      component['details'] = details;
    }
    const connection = check.connection;
    if (connection !== undefined) {
      component['required'] = connection.isRequired;
      component['usedBy'] = [...connection.users];
    }
    return component;
  }

  /** The details of a component read by `_componentOf`; empty without them. */
  private _detailsOf(component: unknown): Readonly<Record<string, unknown>> {
    if (typeof component === 'object' && component !== null && 'details' in component) {
      const details = component.details;
      if (typeof details === 'object' && details !== null) {
        return details as Record<string, unknown>;
      }
    }
    return {};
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
