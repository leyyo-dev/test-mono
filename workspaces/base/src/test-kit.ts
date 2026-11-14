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
import type { HttpReply } from '@leyyo/server';
import { TestHttpServerImpl, type TestHttpHandler, type TestHttpServer } from './http-server.ts';
import { configSource, TestAppImpl, type TestApp, type TestAppOptions } from './test-app.ts';
import { TestFolderImpl, type TestFiles, type TestFolder } from './test-folder.ts';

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
    if ('ok' in outcome) {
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

  private _failureOf(result: InvokeResult): BaseError | undefined {
    return result.ok ? undefined : result.error;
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
 * `testKit.httpServer(...)`, `testKit.tempFolder(...)`.
 */
export const testKit: TestKit = new TestKitImpl();
