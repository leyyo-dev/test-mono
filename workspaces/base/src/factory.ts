import { DeveloperError, testResets } from '@leyyo/core';
import { createRequire } from 'node:module';

/** What `build`, a state and an override function get for one record. */
export interface FactoryContext {
  /** The place of the record in its call, from 0 (`count(3).make()` builds 0, 1 and 2). */
  readonly index: number;
  /**
   * The number of the record across every call of the factory, from 1; it goes back to 1 with
   * `factory.$testReset()` and with the resets of `testResets` (`testKit.reset()`, `app.stop()`).
   */
  readonly sequence: number;
}

/**
 * The values a call puts over the built record, last of all: an object, or a function of the
 * built record (its states applied) that answers them. Merged shallowly.
 */
export type FactoryOverrides<T> = Partial<T> | ((record: T, context: FactoryContext) => Partial<T>);

/** A state of a factory: answers the record changed (`(order) => ({ ...order, status: 'paid' })`). */
export type FactoryState<T> = (record: T, context: FactoryContext) => T;

/** A type `sampleOf` of `@leyyo/doc` knows: a DTO class, or its FQN. */
export type FactoryType<T> = (abstract new (...args: never[]) => T) | string;

/** The parts of a factory both forms share. */
interface FactoryDefinitionBase<T, S extends string> {
  /** The states by name, applied in the order `state(...)` names them. */
  readonly states?: Readonly<Record<S, FactoryState<T>>>;
  /** Saves the built records for `create()` (`(records) => repo.insertMany(records)`). */
  readonly persist?: (records: T[]) => unknown;
}

/** A factory that builds its records itself. */
interface FactoryBuildDefinition<T, S extends string> extends FactoryDefinitionBase<T, S> {
  /** Builds one valid record with fake values. */
  readonly build: (context: FactoryContext) => T;
  /** Not with `build`. */
  readonly type?: never;
}

/** A factory whose records are samples of a DTO. */
interface FactoryTypeDefinition<T, S extends string> extends FactoryDefinitionBase<T, S> {
  /**
   * The DTO whose `sampleOf` (of `@leyyo/doc`, an optional peer dependency, loaded at the first
   * record) is the record; seeded with the sequence, so every record has other values.
   */
  readonly type: FactoryType<T>;
  /** Not with `type`. */
  readonly build?: never;
}

/**
 * What `defineFactory` takes: `build` (one record from its context) or `type` (a DTO, sampled by
 * `@leyyo/doc`), the `states` and `persist` for `create()`.
 */
export type FactoryDefinition<T, S extends string = string> =
  FactoryBuildDefinition<T, S> | FactoryTypeDefinition<T, S>;

/**
 * A step of a factory; every method answers a new builder, so a builder can be kept and reused.
 * `TResult` is one record, or an array once `count` was called.
 */
export interface FactoryBuilder<T, S extends string = string, TResult = T> {
  /**
   * The same builder for `count` records: `make()` and `create()` answer an array.
   * @throws {DeveloperError} `leyyo.test.factory.count-invalid` for a count that is no whole
   * number of 0 or more.
   */
  count(count: number): FactoryBuilder<T, S, T[]>;
  /**
   * The same builder with the states `names` applied after the earlier ones, in this order.
   * @throws {DeveloperError} `leyyo.test.factory.state-unknown` for a name the factory has no
   * state for.
   */
  state(...names: S[]): FactoryBuilder<T, S, TResult>;
  /**
   * Builds the records without saving them: built, the states applied, then `overrides`.
   * @throws {DeveloperError} `leyyo.test.factory.doc-missing` for a `type` factory without
   * `@leyyo/doc` installed.
   */
  make(overrides?: FactoryOverrides<T>): TResult;
  /**
   * Builds the records as `make` does and saves them through `persist`, all in one call.
   * @throws {DeveloperError} `leyyo.test.factory.persist-missing` when the factory has no
   * `persist`; nothing is built then.
   */
  create(overrides?: FactoryOverrides<T>): Promise<TResult>;
}

/** A factory of an entity: the first builder, and the sequence its builders share. */
export interface Factory<T, S extends string = string> extends FactoryBuilder<T, S> {
  /** The sequence the next record gets. */
  readonly nextSequence: number;
  /** Only for tests: the sequence starts at 1 again. */
  $testReset(): void;
}

/** The `sampleOf` of `@leyyo/doc`, as the factories call it. */
type SampleOf = (type: FactoryType<unknown>, options: { seed: string }) => unknown;

/** What a factory and its builders share. */
class FactoryCore<T, S extends string> {
  sequence = 1;
  private _sampleOf: SampleOf | undefined;

  constructor(readonly definition: FactoryDefinition<T, S>) {}

  build(context: FactoryContext): T {
    const { build, type } = this.definition;
    if (build !== undefined) {
      return build(context);
    }
    this._sampleOf ??= this._loadSampleOf(type);
    return this._sampleOf(type, { seed: String(context.sequence) }) as T;
  }

  /** `@leyyo/doc` at the first sample; it shares the module cache of `import`, so one copy. */
  private _loadSampleOf(type: FactoryType<T>): SampleOf {
    try {
      const doc = createRequire(import.meta.url)('@leyyo/doc') as { sampleOf: SampleOf };
      return doc.sampleOf;
    } catch (e) {
      throw new DeveloperError(
        'leyyo.test.factory.doc-missing',
        'A factory of a type needs @leyyo/doc',
        {
          type: typeof type === 'string' ? type : type.name,
          cause: e,
          hint: 'A factory with type and no build takes its records from sampleOf of @leyyo/doc, an optional peer dependency of @leyyo/test.',
          fix: 'Install @leyyo/doc as a dev dependency, or give the factory a build function.',
        },
      );
    }
  }
}

/** A builder: the core, the count (none for one record) and the states. */
class FactoryBuilderImpl<T, S extends string, TResult> implements FactoryBuilder<T, S, TResult> {
  constructor(
    readonly core: FactoryCore<T, S>,
    private readonly _count: number | undefined,
    private readonly _states: readonly S[],
  ) {}

  count(count: number): FactoryBuilder<T, S, T[]> {
    if (!Number.isSafeInteger(count) || count < 0) {
      throw new DeveloperError('leyyo.test.factory.count-invalid', 'A factory count is invalid', {
        count,
        hint: 'count(n) builds n records; n is a whole number of 0 or more.',
        fix: 'Give a whole number: orders.count(3).make().',
      });
    }
    return new FactoryBuilderImpl<T, S, T[]>(this.core, count, this._states);
  }

  state(...names: S[]): FactoryBuilder<T, S, TResult> {
    const states = this.core.definition.states;
    for (const name of names) {
      if (states === undefined || !Object.hasOwn(states, name)) {
        throw new DeveloperError(
          'leyyo.test.factory.state-unknown',
          'A factory has no such state',
          {
            state: name,
            states: Object.keys(states ?? {}),
            hint: 'state(...) applies the states given to defineFactory in its states option.',
            fix: 'Add the state to the states of defineFactory, or fix its name.',
          },
        );
      }
    }
    return new FactoryBuilderImpl<T, S, TResult>(this.core, this._count, [
      ...this._states,
      ...names,
    ]);
  }

  make(overrides?: FactoryOverrides<T>): TResult {
    const records = this._makeAll(overrides);
    return (this._count === undefined ? records[0] : records) as TResult;
  }

  async create(overrides?: FactoryOverrides<T>): Promise<TResult> {
    const { persist } = this.core.definition;
    if (persist === undefined) {
      throw new DeveloperError(
        'leyyo.test.factory.persist-missing',
        'A factory without persist cannot create',
        {
          hint: 'create() saves the built records through the persist function of defineFactory; make() builds them without saving.',
          fix: 'Give defineFactory a persist function ((records) => repo.insertMany(records)), or call make().',
        },
      );
    }
    const records = this._makeAll(overrides);
    await persist(records);
    return (this._count === undefined ? records[0] : records) as TResult;
  }

  private _makeAll(overrides: FactoryOverrides<T> | undefined): T[] {
    const states = this.core.definition.states;
    return Array.from({ length: this._count ?? 1 }, (_, index) => {
      const context: FactoryContext = { index, sequence: this.core.sequence++ };
      let record = this.core.build(context);
      for (const name of this._states) {
        // state() let only known names in.
        record = (states as Record<S, FactoryState<T>>)[name](record, context);
      }
      if (overrides !== undefined) {
        const values = typeof overrides === 'function' ? overrides(record, context) : overrides;
        record = { ...record, ...values };
      }
      return record;
    });
  }
}

/** A factory: the first builder, one record, no states. */
class FactoryImpl<T, S extends string>
  extends FactoryBuilderImpl<T, S, T>
  implements Factory<T, S>
{
  constructor(core: FactoryCore<T, S>) {
    super(core, undefined, []);
  }

  get nextSequence(): number {
    return this.core.sequence;
  }

  $testReset(): void {
    this.core.sequence = 1;
  }
}

/** Every factory defined, weakly, so the resets of `testResets` reach their sequences. */
const factories = new Set<WeakRef<Factory<unknown>>>();

testResets.register('leyyo.test.factories', () => {
  for (const ref of factories) {
    const factory = ref.deref();
    if (factory === undefined) {
      factories.delete(ref);
    } else {
      factory.$testReset();
    }
  }
});

/**
 * Defines the factory of an entity: valid records with fake values, with states, for tests and
 * demos (Laravel's model factories).
 *
 * ```ts
 * const orders = defineFactory<Order>({
 *   build: ({ index, sequence }) => ({ id: `o-${sequence}`, total: 10 * index, status: 'open' }),
 *   states: { paid: (order) => ({ ...order, status: 'paid' }) },
 *   persist: (records) => repo.insertMany(records),
 * });
 * orders.count(10).state('paid').make();
 * await orders.count(3).create({ total: 99 });
 * ```
 * @throws {DeveloperError} `leyyo.test.factory.build-missing` without `build` and `type`.
 */
export function defineFactory<T, S extends string = string>(
  definition: FactoryDefinition<T, S>,
): Factory<T, S> {
  const { build, type } = definition as { build?: unknown; type?: unknown };
  if (typeof build !== 'function' && type === undefined) {
    throw new DeveloperError('leyyo.test.factory.build-missing', 'A factory needs build or type', {
      hint: 'A factory builds its records with build, or samples a DTO given as type through @leyyo/doc.',
      fix: "Give defineFactory a build function ((context) => ({ id: String(context.sequence) })) or a type (OrderDto, 'com.acme.orders.Order').",
    });
  }
  const factory = new FactoryImpl(new FactoryCore(definition));
  factories.add(new WeakRef(factory));
  return factory;
}
