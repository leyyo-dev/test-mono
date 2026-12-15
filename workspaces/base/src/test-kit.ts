import {
  BaseError,
  HttpError,
  httpErrorRegistry,
  reviveError,
  testResets,
  type ConfigSource,
  type InvokeResult,
  type PublicError,
} from '@leyyo/core';
import { testTool, type UntilOptions } from '@leyyo/core/testing';
import type { HttpReply } from '@leyyo/server';
import { AssertionError } from 'node:assert';
import { isDeepStrictEqual } from 'node:util';
import { TestHttpServerImpl, type TestHttpHandler, type TestHttpServer } from './http-server.ts';
import { configSource, TestAppImpl, type TestApp, type TestAppOptions } from './test-app.ts';
import { TestFolderImpl, type TestFiles, type TestFolder } from './test-folder.ts';
import { TestTempRootImpl, type TestTempRoot } from './test-temp-root.ts';

/** The entry of the test kit. */
export interface TestKit {
  /**
   * Builds and starts an application for a test: config from `config` only, the overrides
   * applied, the memory drivers attached in `setup`, an in-memory HTTP server with `http`. A
   * failed start puts every state back before it throws.
   */
  app(options?: TestAppOptions): Promise<TestApp>;
  /** Runs every reset of `testResets`: every package's process-wide state back to its start. */
  reset(): Promise<void>;
  /**
   * The error of an outcome (a call result, an HTTP reply, a thrown value), as its class: the error of a failed call result, the error of an
   * HTTP reply with a status of 400 or more (revived from its body by its name; the `HttpError`
   * of its status when the body is no error, so an empty 500 is a failure too), a thrown error
   * (wrapped as a `BaseError` when native); `undefined` for a success.
   */
  errorOf(outcome: unknown): BaseError | undefined;
  /**
   * Asserts that `outcome` (as read by `errorOf`) failed with an error of `errorClass`, told apart
   * by its class (or its name, for an error revived from a reply), whose params hold at least
   * `params`, each compared deeply.
   * @throws {AssertionError} of `node:assert` when it succeeded or failed otherwise.
   */
  assertFailure(
    outcome: unknown,
    errorClass: abstract new (...args: never[]) => BaseError,
    params?: Readonly<Record<string, unknown>>,
  ): void;
  /**
   * Asserts that `outcome` is a success: a successful call result, a reply below 400, or no error.
   * @throws {AssertionError} of `node:assert` when `errorOf` finds an error in it.
   */
  assertSuccess(outcome: unknown): void;
  /** A config source of raw values by key, named `test`. */
  configSource(values: Readonly<Record<string, unknown>>): ConfigSource;
  /**
   * Starts a fake HTTP server on `127.0.0.1` and a free port, for a client under test: every
   * request is read (its body parsed as JSON when it is JSON), kept in `requests` and answered by
   * `handler`. Close it with `close()`; `vitestKit.httpServer` and `vitestKit.useHttpServer` close
   * it on their own.
   */
  httpServer(handler: TestHttpHandler): Promise<TestHttpServer>;
  /**
   * A new folder in the system's temp folder with `files` in it. Remove it with `remove()`;
   * `vitestKit.tempFolder` removes it on its own.
   * @throws {DeveloperError} `leyyo.test.file-outside` for a path that leaves the folder.
   */
  tempFolder(files?: TestFiles): TestFolder;
  /**
   * The temp folders of the tests of the repository `repo` (its folder name, `cli-mono`): its
   * prefix, a fresh folder, and the sweep of those left behind. `vitestKit.useTempRoot` uses it.
   */
  tempRoot(repo: string): TestTempRoot;
  /**
   * Waits for what arrives later (a message consumed, a job run, a row written) instead of a loop
   * of the test's own: asks `check` every `intervalMs` (10 by default) until it returns a truthy
   * value, which it resolves with; a throw counts as not yet. `testTool.until` of
   * `@leyyo/core/testing`.
   * @example `const job = await testKit.until(() => sent.find((m) => m.to === 'ada@velo.app'));`
   * @throws {DeveloperError} `leyyo.core.testing.until-timed-out` after `timeoutMs` (5000 by
   * default), with the last error of `check` as `cause`.
   */
  until<T>(check: () => T | Promise<T>, options?: UntilOptions): Promise<NonNullable<T>>;
}

class TestKitImpl implements TestKit {
  async app(options: TestAppOptions = {}): Promise<TestApp> {
    const app = new TestAppImpl(options);
    try {
      await app.start();
    } catch (e) {
      await app.stop().catch(() => undefined);
      throw e;
    }
    return app;
  }

  reset(): Promise<void> {
    return testResets.$testRun();
  }

  errorOf(outcome: unknown): BaseError | undefined {
    if (outcome instanceof Error) {
      return BaseError.cast(outcome);
    }
    if (typeof outcome !== 'object' || outcome === null) {
      return undefined;
    }
    // A fetch Response has `ok` too, but also headers: it is read below by its status.
    if ('ok' in outcome && !('headers' in outcome)) {
      return (outcome as InvokeResult).ok ? undefined : this._failureOf(outcome as InvokeResult);
    }
    if ('status' in outcome && 'headers' in outcome) {
      const reply = outcome as HttpReply;
      if (reply.status < 400) {
        return undefined;
      }
      if (this._isPublicError(reply.body)) {
        return reviveError(reply.body);
      }
      // A failure without an error body (an empty 500, a proxy's page) is a failure all the same.
      const ErrorClass = httpErrorRegistry.find(reply.status) ?? HttpError;
      return new ErrorClass(`HTTP ${String(reply.status)} without an error body`, {
        status: reply.status,
      });
    }
    return undefined;
  }

  assertFailure(
    outcome: unknown,
    errorClass: abstract new (...args: never[]) => BaseError,
    params?: Readonly<Record<string, unknown>>,
  ): void {
    const error = this.errorOf(outcome);
    // A revived error is told apart by its name: its class may be another copy of the package.
    const name = error?.name;
    const isClass = error instanceof errorClass || (name !== undefined && name === errorClass.name);
    const errorParams: Readonly<Record<string, unknown>> = error?.params ?? {};
    const hasParams =
      params === undefined ||
      Object.entries(params).every(([key, value]) => isDeepStrictEqual(errorParams[key], value));
    if (!isClass || !hasParams) {
      throw new AssertionError({
        message:
          `expected to fail with ${errorClass.name}` +
          `${params === undefined ? '' : ` ${JSON.stringify(params)}`}, got ${this._describe(error)}`,
        actual: error,
        expected: { name: errorClass.name, ...(params === undefined ? {} : { params }) },
        operator: 'assertFailure',
      });
    }
  }

  assertSuccess(outcome: unknown): void {
    const error = this.errorOf(outcome);
    if (error !== undefined) {
      throw new AssertionError({
        message: `expected to succeed, got ${this._describe(error)}`,
        actual: error,
        expected: undefined,
        operator: 'assertSuccess',
      });
    }
  }

  configSource(values: Readonly<Record<string, unknown>>): ConfigSource {
    return configSource(values);
  }

  async httpServer(handler: TestHttpHandler): Promise<TestHttpServer> {
    const server = new TestHttpServerImpl(handler);
    await server.listen();
    return server;
  }

  tempFolder(files: TestFiles = {}): TestFolder {
    return new TestFolderImpl(files);
  }

  tempRoot(repo: string): TestTempRoot {
    return new TestTempRootImpl(repo);
  }
  until<T>(check: () => T | Promise<T>, options?: UntilOptions): Promise<NonNullable<T>> {
    return testTool.until(check, options);
  }

  /** An error, or a success, in a few words for a failure message. */
  private _describe(error: BaseError | undefined): string {
    return error === undefined ? 'a success' : `${error.name} ${JSON.stringify(error.params)}`;
  }

  private _failureOf(result: InvokeResult): BaseError | undefined {
    if (result.ok) {
      return undefined;
    }
    // A failed result without its error (a hand-made one) is a failure all the same.
    const { error } = result as { readonly error?: BaseError };
    return (
      error ??
      new (httpErrorRegistry.find(result.status) ?? HttpError)(
        `HTTP ${String(result.status)} without an error`,
        { status: result.status },
      )
    );
  }

  private _isPublicError(body: unknown): body is PublicError {
    return (
      typeof body === 'object' &&
      body !== null &&
      typeof (body as { name?: unknown }).name === 'string'
    );
  }
}

/**
 * The test kit: `testKit.app(...)`, `testKit.reset()`, `testKit.errorOf(...)`,
 * `testKit.assertFailure(...)`, `testKit.assertSuccess(...)`, `testKit.httpServer(...)`, `testKit.tempFolder(...)`,
 * `testKit.tempRoot(...)`.
 */
export const testKit: TestKit = new TestKitImpl();
