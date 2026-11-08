import {
  BaseError,
  reviveError,
  testResets,
  type ConfigSource,
  type InvokeResult,
  type PublicError,
} from '@leyyo/core';
import type { HttpReply } from '@leyyo/server';
import { configSource, TestAppImpl, type TestApp, type TestAppOptions } from './test-app.ts';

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
   * HTTP reply with a status of 400 or more (revived from its body by its name), a thrown error
   * (wrapped as a `BaseError` when native); `undefined` for a success.
   */
  errorOf(outcome: unknown): BaseError | undefined;
  /** A config source of raw values by key, named `test`. */
  configSource(values: Readonly<Record<string, unknown>>): ConfigSource;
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
      return reply.status >= 400 && this._isPublicError(reply.body)
        ? reviveError(reply.body)
        : undefined;
    }
    return undefined;
  }

  configSource(values: Readonly<Record<string, unknown>>): ConfigSource {
    return configSource(values);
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

/** The test kit: `testKit.app(...)`, `testKit.reset()`, `testKit.errorOf(...)`. */
export const testKit: TestKit = new TestKitImpl();
