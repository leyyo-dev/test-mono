import '../leyyo/guard.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  afterAll,
  aroundAll,
  afterEach,
  beforeAll,
  beforeEach,
  onTestFinished,
  vi,
  type Mocked,
} from 'vitest';
import { DeveloperError } from '@leyyo/core';
import type { TestHttpHandler, TestHttpServer } from '../http-server.ts';
import { realRuns, type RealRunOptions, type RealRunTarget } from '../real-runs.ts';
import type { TestApp, TestAppOptions } from '../test-app.ts';
import type { TestFiles, TestFolder } from '../test-folder.ts';
import type { TestTempRoot } from '../test-temp-root.ts';
import { testKit } from '../test-kit.ts';

export {
  dataSourceContractSuite,
  type DataSourceContractConnection,
  type DataSourceContractHost,
  type DataSourceContractInject,
  type DataSourceContractLazy,
  type DataSourceContractListen,
  type DataSourceContractPool,
  type DataSourceContractSetup,
  type DataSourceContractTarget,
} from './data-source-suite.ts';
export { guardSuite } from './guard-suite.ts';
export { vitestConditions, type VitestConditions } from './vitest-conditions.ts';

/** How `useTestApp` runs the application in a test file. */
export interface UseTestAppOptions extends TestAppOptions {
  /**
   * `file`: one application for the file (default); `test`: a new one for every test. With `file`
   * the tests share it: an `override(...)` and the captured `logs` of one test stay for the next.
   */
  readonly per?: 'file' | 'test';
}

/** The Vitest helpers of the test kit. */
export interface VitestKit {
  /**
   * Starts a test application before the file (`per: 'test'`: before every test) and stops it
   * after, which runs every reset. The returned function answers the running application.
   */
  useTestApp(options?: UseTestAppOptions): () => TestApp;
  /**
   * A new mock object of the type of a class: its prototype methods (of the class and its parents)
   * are `vi.fn()` mocks answering `undefined` (an `async` method a resolved `undefined`), its
   * accessors (`get`, `accessor`) are properties answering `undefined`; give it to `override` or
   * `overrides`. Instance fields are not on the class; `values` adds them. `values` gives a
   * member its start: a function becomes the implementation of the member's `vi.fn()`, anything
   * else its value (`mockOf(OrderRepo, { find: () => undefined })`).
   */
  mockOf<T extends object>(
    cls: abstract new (...args: never[]) => T,
    values?: Partial<T>,
  ): Mocked<T>;
  /**
   * A new mock object shaped like `instance`, for an instance whose class is not exported
   * (`slugTool: SlugTool`): its methods (own, arrow functions in fields, and of its prototype
   * chain) are `vi.fn()` mocks, its getters properties answering `undefined` (`vi.spyOn(mock,
   * 'name', 'get')` changes them); other fields are left out unless `values` gives them. The
   * instance itself is not touched; `mockInPlace` replaces its members instead.
   *
   * Without `instance` (`mockOf<SlugTool>()`), a mock by the interface alone: every member read
   * is a `vi.fn()` made at its first read, and the same one after; `then` and symbols are never
   * made up, so the mock is not a promise. Members that are values (`readonly headerKey`) come
   * from `values`.
   */
  mockOf<T extends object>(instance?: T, values?: Partial<T>): Mocked<T>;
  /**
   * Mocks the members of the live `instance` in place, as `mockOf(instance, values)` would make
   * them, and puts the originals back when the test ends, also when it fails: for code that
   * imports the exported instance (`slugTool`) instead of receiving it. Answers the instance.
   * @throws {DeveloperError} `leyyo.test.outside-test` outside a test and `beforeEach`;
   * `leyyo.test.mock-locked` for a frozen, sealed or non-extensible instance.
   */
  mockInPlace<T extends object>(instance: T, values?: Partial<T>): Mocked<T>;
  /**
   * `testKit.httpServer(handler)`, closed when the test ends. Call it inside a test or a
   * `beforeEach`; for one server of the whole file, `useHttpServer`.
   * @throws {DeveloperError} `leyyo.test.outside-test` outside a test and `beforeEach`.
   */
  httpServer(handler: TestHttpHandler): Promise<TestHttpServer>;
  /**
   * Starts `testKit.httpServer(handler)` before the file and closes it after; the returned
   * function answers the running server. Call it at the level of the file or a `describe`.
   */
  useHttpServer(handler: TestHttpHandler): () => TestHttpServer;
  /**
   * `testKit.tempFolder(files)`, removed when the test ends. Call it inside a test or a
   * `beforeEach`.
   * @throws {DeveloperError} `leyyo.test.outside-test` outside a test and `beforeEach`;
   * `leyyo.test.file-outside` for a path that leaves the folder.
   */
  tempFolder(files?: TestFiles): TestFolder;
  /**
   * Gives every test file of the repository a temp folder of its own as `os.tmpdir()` (`TMPDIR`),
   * removed with all it holds when the file ends: call it in the repository's `vitest.setup.ts`
   * with `import.meta.url`, whose folder names the repository. The folders a run cut short left a
   * day ago or earlier are swept first; nothing else of the machine's temp folder is touched. Each
   * variable of `env` points to a folder of that name inside it while the file runs
   * (`{ NODE_COMPILE_CACHE: 'node-compile-cache' }`).
   */
  useTempRoot(setupUrl: string, env?: Readonly<Record<string, string>>): TestTempRoot;
  /**
   * Records the run of a suite that needs a real server in `docs/real-runs.json` of the
   * repository (`realRuns.record`): call it once, first in the gated `describe` (at the level of
   * the file: for all its tests). After the suite, with `LEYYO_REAL_RUNS=1`, the line of `run`
   * gets the tests that ran and `pass` only when all of them and every hook of the suite passed. A skipped
   * suite (`describe.skipIf(url === undefined)`) runs no hook, so it writes nothing.
   * @throws {DeveloperError} `leyyo.test.real-run-invalid` at once for an empty package or target
   * or an unknown kind; after the suite, the errors of `realRuns.record`.
   */
  useRealRun(run: RealRunTarget, options?: RealRunOptions): void;
}

class VitestKitImpl implements VitestKit {
  useTestApp(options: UseTestAppOptions = {}): () => TestApp {
    let app: TestApp | undefined;
    const { per = 'file', ...appOptions } = options;
    const start = async (): Promise<void> => {
      app = await testKit.app(appOptions);
    };
    const stop = async (): Promise<void> => {
      await app?.stop();
      app = undefined;
    };
    if (per === 'test') {
      beforeEach(start);
      afterEach(stop);
    } else {
      beforeAll(start);
      afterAll(stop);
    }
    return () => {
      if (app === undefined) {
        throw new DeveloperError(
          'leyyo.test.outside-test',
          'The application of useTestApp runs only inside the tests of its file',
          {
            hint: 'useTestApp starts the application in beforeAll (beforeEach with per: test) and stops it after; outside a test there is none.',
            fix: "Call app() inside test(...) or a hook of the same file, not at the describe level:\nconst app = vitestKit.useTestApp({ ... });\ntest(name, async () => { await app().call(OrderController, 'get', { id: 'x' }); });",
          },
        );
      }
      return app;
    };
  }

  mockOf<T extends object>(
    source?: (abstract new (...args: never[]) => T) | T,
    values: Partial<T> = {},
  ): Mocked<T> {
    if (source === undefined) {
      return this._mockByInterface(values) as Mocked<T>;
    }
    const mock = {};
    const start: unknown = typeof source === 'function' ? source.prototype : source;
    this._mockMembers(mock, this._members(start), values);
    return mock as Mocked<T>;
  }

  mockInPlace<T extends object>(instance: T, values: Partial<T> = {}): Mocked<T> {
    if (!Object.isExtensible(instance)) {
      throw new DeveloperError(
        'leyyo.test.mock-locked',
        'A locked instance cannot be mocked in place',
        {
          hint: 'mockInPlace defines the mocks as own properties of the instance; a frozen, sealed or non-extensible object refuses them.',
          fix: 'Mock a copy with vitestKit.mockOf(instance) and give it to the code under test (override, overrides or a parameter).',
        },
      );
    }
    const target = instance as Record<string, unknown>;
    const given = values as Record<string, unknown>;
    const members = this._members(instance);
    const saved = new Map<string, PropertyDescriptor | undefined>();
    for (const [name, descriptor] of members) {
      if (this._isMocked(descriptor) || name in given) {
        saved.set(name, Object.getOwnPropertyDescriptor(target, name));
      }
    }
    for (const name of Object.keys(given)) {
      if (!saved.has(name)) {
        saved.set(name, Object.getOwnPropertyDescriptor(target, name));
      }
    }
    this._afterTest('mockInPlace', () => {
      for (const [name, descriptor] of saved) {
        if (descriptor === undefined) {
          Reflect.deleteProperty(target, name);
        } else {
          Object.defineProperty(target, name, descriptor);
        }
      }
    });
    this._mockMembers(target, members, given);
    return target as Mocked<T>;
  }

  async httpServer(handler: TestHttpHandler): Promise<TestHttpServer> {
    const made: { server?: TestHttpServer } = {};
    this._afterTest('httpServer', () => made.server?.close());
    made.server = await testKit.httpServer(handler);
    return made.server;
  }

  useTempRoot(setupUrl: string, env: Readonly<Record<string, string>> = {}): TestTempRoot {
    const root = testKit.tempRoot(path.basename(path.dirname(fileURLToPath(setupUrl))));
    const outer = os.tmpdir();
    root.sweep(outer);
    const own = root.create(outer);
    // Stubbed through Vitest, which puts the values back; never written by hand (y:env.7.1).
    const stub = (): void => {
      vi.stubEnv('TMPDIR', own);
      for (const [key, folder] of Object.entries(env)) {
        vi.stubEnv(key, path.join(own, folder));
      }
    };
    stub();
    // Again before every test: a test file that undoes its own stubs (vi.unstubAllEnvs in an
    // afterEach) undoes these too, and its next tests would write into the machine's temp folder.
    beforeEach(stub);
    afterAll(() => {
      vi.unstubAllEnvs();
      fs.rmSync(own, { recursive: true, force: true });
      // A folder with installed projects takes longer than Vitest's 10 s on a busy disk, and the
      // file then failed with every test passed.
    }, 60_000);
    return root;
  }

  useRealRun(run: RealRunTarget, options: RealRunOptions = {}): void {
    // Checked at once: the switch is off and the suite empty, so nothing is written.
    realRuns.record(run, { file: '', name: '', tests: 0, failed: false }, { env: {} });
    // Around the suite, not in an `afterAll`: Vitest runs the first registered one last and none
    // after one that throws, so a setup that failed and broke the suite's own cleanup too left no
    // record, and the run counted as passed (test-t181).
    // eslint-disable-next-line no-empty-pattern -- Vitest reads the second parameter as fixtures and takes only a destructuring pattern
    aroundAll(async (runSuite, {}, suite) => {
      try {
        await runSuite();
      } finally {
        realRuns.record(
          run,
          { file: suite.file.filepath, name: suite.fullTestName ?? '', ...realRuns.tally(suite) },
          options,
        );
      }
    });
  }

  useHttpServer(handler: TestHttpHandler): () => TestHttpServer {
    let server: TestHttpServer | undefined;
    beforeAll(async () => {
      server = await testKit.httpServer(handler);
    });
    afterAll(async () => {
      await server?.close();
      server = undefined;
    });
    return () => {
      if (server === undefined) {
        throw new DeveloperError(
          'leyyo.test.outside-test',
          'The server of useHttpServer runs only inside the tests of its file',
          {
            hint: 'useHttpServer starts the server in beforeAll and closes it in afterAll; outside a test there is none.',
            fix: 'Call server() inside test(...) or a hook of the same file:\nconst server = vitestKit.useHttpServer(() => ({ body: {} }));\ntest(name, async () => { await fetch(server().url); });',
          },
        );
      }
      return server;
    };
  }

  tempFolder(files: TestFiles = {}): TestFolder {
    const made: { folder?: TestFolder } = {};
    this._afterTest('tempFolder', () => {
      made.folder?.remove();
    });
    made.folder = testKit.tempFolder(files);
    return made.folder;
  }

  /**
   * The members of `start` and of its prototype chain by name, the nearest first, without
   * `constructor` and the members of `Object.prototype`.
   */
  private _members(start: unknown): Map<string, PropertyDescriptor> {
    const members = new Map<string, PropertyDescriptor>();
    let current = start;
    while (typeof current === 'object' && current !== null && current !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(current)) {
        const descriptor = Object.getOwnPropertyDescriptor(current, name);
        if (name !== 'constructor' && !members.has(name) && descriptor !== undefined) {
          members.set(name, descriptor);
        }
      }
      current = Object.getPrototypeOf(current);
    }
    return members;
  }

  /** Whether a member is mocked without a value: a method or an accessor. */
  private _isMocked(descriptor: PropertyDescriptor): boolean {
    return (
      descriptor.get !== undefined ||
      descriptor.set !== undefined ||
      typeof descriptor.value === 'function'
    );
  }

  /**
   * Defines on `target` a mock of every method and accessor of `members`, and the fields and the
   * other members of `values`.
   */
  private _mockMembers(
    target: object,
    members: ReadonlyMap<string, PropertyDescriptor>,
    values: Record<string, unknown>,
  ): void {
    for (const [name, descriptor] of members) {
      if (descriptor.get !== undefined || descriptor.set !== undefined) {
        let current = values[name];
        Object.defineProperty(target, name, {
          configurable: true,
          enumerable: true,
          get: () => current,
          set: (value: unknown) => {
            current = value;
          },
        });
      } else if (typeof descriptor.value === 'function' || name in values) {
        this._defineValue(target, name, values, descriptor.value);
      }
    }
    for (const name of Object.keys(values)) {
      if (!members.has(name)) {
        this._defineValue(target, name, values, undefined);
      }
    }
  }

  /**
   * Defines `name` on `target`: a `vi.fn()` of the function of `values` or of the `original`
   * method (answering a resolved `undefined` for an `async` one), else the value of `values`.
   */
  private _defineValue(
    target: object,
    name: string,
    values: Record<string, unknown>,
    original: unknown,
  ): void {
    const given = values[name];
    let value: unknown;
    if (typeof given === 'function') {
      value = vi.fn(given as (...args: unknown[]) => unknown);
    } else if (name in values) {
      value = given;
    } else if (Object.prototype.toString.call(original) === '[object AsyncFunction]') {
      value = vi.fn(() => Promise.resolve(undefined));
    } else {
      value = vi.fn();
    }
    Object.defineProperty(target, name, {
      configurable: true,
      enumerable: true,
      writable: true,
      value,
    });
  }

  /** A mock by an interface alone: every member read and not given is a `vi.fn()`, made once. */
  private _mockByInterface(values: Record<string, unknown>): object {
    const target: Record<PropertyKey, unknown> = {};
    for (const name of Object.keys(values)) {
      this._defineValue(target, name, values, undefined);
    }
    return new Proxy(target, {
      get: (own, key, receiver) => {
        if (typeof key === 'string' && key !== 'then' && !(key in own)) {
          own[key] = vi.fn();
        }
        const value: unknown = Reflect.get(own, key, receiver);
        return value;
      },
    });
  }

  /**
   * Runs `cleanup` when the current test ends; refused outside a test and `beforeEach`, before
   * the helper makes anything that would stay behind.
   */
  private _afterTest(helper: string, cleanup: () => void | Promise<void>): void {
    try {
      onTestFinished(cleanup);
    } catch {
      throw new DeveloperError(
        'leyyo.test.outside-test',
        `vitestKit.${helper} runs inside a test or a beforeEach, where it is cleaned up after the test`,
        {
          helper,
          hint: `vitestKit.${helper} removes what it made when the test ends; outside a test (in beforeAll, at the file level) there is no test to end.`,
          fix: `Call vitestKit.${helper}(...) inside test(...) or beforeEach, or use testKit.${helper}(...) in beforeAll and clean it up in afterAll (vitestKit.useHttpServer does it for a server).`,
        },
      );
    }
  }
}

/**
 * The Vitest helpers: `vitestKit.useTestApp(...)`, `vitestKit.mockOf(...)`,
 * `vitestKit.mockInPlace(...)`, `vitestKit.httpServer(...)`, `vitestKit.useHttpServer(...)`, `vitestKit.tempFolder(...)`, `vitestKit.useRealRun(...)`.
 */
export const vitestKit: VitestKit = new VitestKitImpl();
