import '../guard.ts';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  expect,
  onTestFinished,
  vi,
  type Mocked,
} from 'vitest';
import { DeveloperError, type AnyClass, type BaseError } from '@leyyo/core';
import type { TestHttpHandler, TestHttpServer } from '../http-server.ts';
import type { TestApp, TestAppOptions } from '../test-app.ts';
import type { TestFiles, TestFolder } from '../test-folder.ts';
import { testKit } from '../test-kit.ts';

export {
  dataSourceContractSuite,
  type DataSourceContractConnection,
  type DataSourceContractHealth,
  type DataSourceContractHost,
  type DataSourceContractInject,
  type DataSourceContractMetrics,
  type DataSourceContractPool,
  type DataSourceContractSetup,
  type DataSourceContractTarget,
} from './data-source-suite.ts';
export { guardSuite } from './guard-suite.ts';

/** How `useTestApp` runs the application in a test file. */
export interface UseTestAppOptions extends TestAppOptions {
  /**
   * `file`: one application for the file (default); `test`: a new one for every test. With `file`
   * the tests share it: an `override(...)` and the captured `logs` of one test stay for the next.
   */
  readonly per?: 'file' | 'test';
}

/** The class of an error, for `toFailWith`. */
type ErrorClassOf<E extends BaseError> = abstract new (...args: never[]) => E;

/** The matchers of the test kit, added to `expect` when `@leyyo/test/vitest` is imported. */
export interface TestKitMatchers<R = unknown> {
  /**
   * The outcome (a call result, an HTTP reply, a thrown error) failed with an error of
   * `errorClass`, told apart by its class (or its name, for an error revived from a reply), with
   * at least `params`.
   */
  toFailWith<E extends BaseError>(errorClass: ErrorClassOf<E>, params?: Record<string, unknown>): R;
  /** The outcome is a successful call result or a reply below 400. */
  toSucceed(): R;
}

/* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars -- the augmentation repeats the type parameters of vitest's Matchers */
declare module 'vitest' {
  interface Matchers<
    R extends void | Promise<void> = void | Promise<void>,
    T = unknown,
  > extends TestKitMatchers<R> {}
}
/* eslint-enable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars */

/** The Vitest helpers of the test kit. */
export interface VitestKit {
  /**
   * Starts a test application before the file (`per: 'test'`: before every test) and stops it
   * after, which runs every reset. The returned function answers the running application.
   */
  useTestApp(options?: UseTestAppOptions): () => TestApp;
  /**
   * An object of the type of `cls` whose prototype methods (of the class and its parents) are
   * `vi.fn()` mocks returning `undefined`; give it to `override` or `overrides`. Members that live
   * on the instance (fields, arrow functions in fields) and accessors are not mocked.
   */
  mockOf<T extends object>(cls: abstract new (...args: never[]) => T): Mocked<T>;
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
            fix: "Call app() inside test(...) or a hook of the same file, not at the describe level:\nconst app = vitestKit.useTestApp({ ... });\ntest('[1.1.1] ...', async () => { await app().call(OrderController, 'get', { id: 'x' }); });",
          },
        );
      }
      return app;
    };
  }

  mockOf<T extends object>(cls: abstract new (...args: never[]) => T): Mocked<T> {
    const mock: Record<string, unknown> = {};
    let proto: unknown = cls.prototype;
    while (proto !== null && proto !== Object.prototype) {
      for (const name of Object.getOwnPropertyNames(proto)) {
        const descriptor = Object.getOwnPropertyDescriptor(proto, name);
        if (name !== 'constructor' && !(name in mock) && typeof descriptor?.value === 'function') {
          mock[name] = vi.fn();
        }
      }
      proto = Object.getPrototypeOf(proto);
    }
    return mock as Mocked<T>;
  }

  async httpServer(handler: TestHttpHandler): Promise<TestHttpServer> {
    const made: { server?: TestHttpServer } = {};
    this._afterTest('httpServer', () => made.server?.close());
    made.server = await testKit.httpServer(handler);
    return made.server;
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
            fix: "Call server() inside test(...) or a hook of the same file:\nconst server = vitestKit.useHttpServer(() => ({ body: {} }));\ntest('[1.1.1] ...', async () => { await fetch(server().url); });",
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
 * `vitestKit.httpServer(...)`, `vitestKit.useHttpServer(...)`, `vitestKit.tempFolder(...)`.
 */
export const vitestKit: VitestKit = new VitestKitImpl();

const describeOutcome = (outcome: unknown): string => {
  const error = testKit.errorOf(outcome);
  return error === undefined ? 'a success' : `${error.name} ${JSON.stringify(error.params)}`;
};

expect.extend({
  toFailWith(
    received: unknown,
    errorClass: ErrorClassOf<BaseError> & AnyClass,
    params?: Record<string, unknown>,
  ) {
    const error = testKit.errorOf(received);
    const isClass =
      error !== undefined && (error instanceof errorClass || error.name === errorClass.name);
    const hasParams =
      params === undefined ||
      (error !== undefined && this.equals(error.params, expect.objectContaining(params)));
    return {
      pass: isClass && hasParams,
      message: () =>
        `expected ${this.isNot ? 'not ' : ''}to fail with ${errorClass.name}` +
        `${params === undefined ? '' : ` ${JSON.stringify(params)}`}, got ${describeOutcome(received)}`,
    };
  },
  toSucceed(received: unknown) {
    return {
      pass: testKit.errorOf(received) === undefined,
      message: () =>
        `expected ${this.isNot ? 'not ' : ''}to succeed, got ${describeOutcome(received)}`,
    };
  },
});
