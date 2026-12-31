import type { TryManager } from '../manager';
import type { Uninferred } from '../foreign';

/**
 * The shape of the `.try` map: the catchable members of `T`, minus `try`
 * itself so the map cannot be nested.
 *
 * @template T - the decorated class
 * @template K - the members registered as catchable
 */
export type TryProperties<T, K extends keyof T> = Omit<Pick<T, K>, 'try'>;

/**
 * A class `T` together with everything {@link TryCatch} adds to it.
 *
 * An alternative to declaration merging with {@link TryCatchExtension}, useful
 * where you need the combined type as an expression rather than on the class
 * declaration itself.
 *
 * @template T - the decorated class
 * @template K - the members registered as catchable, defaulting to all of them
 *
 * @example
 * ```ts
 * import { TryCatch, Try, type Tryable } from '@status/try';
 *
 * @TryCatch()
 * class Loader {
 *   @Try()
 *   load(): string {
 *     throw new Error('nope');
 *   }
 * }
 *
 * const loader = new Loader() as Tryable<Loader, 'load'>;
 *
 * loader.try.load(); // null
 * ```
 */
export type Tryable<T extends object, K extends keyof T = keyof T> = T &
  TryCatchExtension<T, K>;

/**
 * The class {@link tryClass} hands back: newable with the original's
 * constructor parameters, building instances that carry `.try`, with the
 * original's statics alongside.
 *
 * The construct signature is declared here rather than inherited, which is
 * what types an instance as {@link Tryable}. `Pick` keeps the statics and
 * leaves the original construct signature behind, so `new` resolves only to
 * this one. An abstract class stays abstract: it cannot be constructed, and a
 * subclass extends it as it would the original.
 *
 * Declared from `ConstructorParameters` and `InstanceType`, it carries what
 * those carry: an overloaded constructor keeps only its last overload, and a
 * generic class's type parameters are lost. Fix them before wrapping, with an
 * instantiation expression — `tryClass(Map<string, number>, …)`.
 *
 * @template C - the class being wrapped
 * @template K - the members its instances can catch through `.try`
 *
 * @example
 * ```ts
 * import { tryClass, type TryClass } from '@status/try';
 *
 * class Client {
 *   connect(): void {
 *     throw new Error('refused');
 *   }
 * }
 *
 * const Safe: TryClass<typeof Client, 'connect'> = tryClass(Client, {
 *   connect: {},
 * });
 *
 * new Safe().try.connect(); // null
 * ```
 */
export type TryClass<
  C extends abstract new (...args: any[]) => object,
  K extends keyof InstanceType<C>,
> = (C extends new (...args: any[]) => object
  ? new (...args: ConstructorParameters<C>) => Tryable<InstanceType<C>, K>
  : abstract new (
      ...args: ConstructorParameters<C>
    ) => Tryable<InstanceType<C>, K>) &
  Pick<C, keyof C>;

/**
 * The function {@link tryFn} hands back: the original, callable as before,
 * carrying a `.try` that catches.
 *
 * `F` is kept whole on both sides rather than rebuilt from `Parameters` and
 * `ReturnType`, which keep only the last overload. An overloaded function such
 * as `JSON.parse` keeps every overload through `.try`, and a generic function
 * keeps its type parameters. Whatever properties the function carries —
 * `debounce(fn).cancel` — stay typed on the wrapper, and only there: `.try` is
 * the call alone, so they read as `never` through it. Its construct signatures
 * are not removed, though `new` on `.try` throws.
 *
 * @template F - the function being wrapped
 *
 * @example
 * ```ts
 * import { tryFn, type TryFn } from '@status/try';
 *
 * const parse: TryFn<typeof JSON.parse> = tryFn(JSON.parse, {
 *   returnOnError: {},
 * });
 *
 * parse('nope'); // throws SyntaxError
 * parse.try('nope'); // {}
 * ```
 */
export type TryFn<F extends (...args: any[]) => any> = F & {
  try: F & { readonly [K in keyof F]: never };
};

/**
 * The members {@link TryCatch} adds to a decorated class at runtime.
 *
 * A decorator cannot change the type of the class it decorates, so these are
 * declared by merging an interface of the same name — without that, `.try` and
 * `getTryManager()` exist at runtime but the compiler does not know it.
 *
 * @template T - the decorated class
 * @template K - the members registered as catchable
 *
 * @example
 * ```ts
 * import { TryCatch, Try, type TryCatchExtension } from '@status/try';
 *
 * interface Loader extends TryCatchExtension<Loader, 'load'> {}
 *
 * @TryCatch<Loader>()
 * class Loader {
 *   @Try()
 *   load(): string {
 *     throw new Error('nope');
 *   }
 * }
 *
 * new Loader().try.load(); // null
 * ```
 */
export interface TryCatchExtension<
  T extends object,
  K extends keyof T,
> extends TryMethods<T, K> {
  try: TryProperties<T, K>;
}

/**
 * The manager accessor {@link TryCatch} adds to a decorated class.
 *
 * @template T - the decorated class
 * @template K - the members registered as catchable
 *
 * @example
 * ```ts
 * import { TryCatch, Try, type TryCatchExtension, type TryManager } from '@status/try';
 *
 * interface Loader extends TryCatchExtension<Loader, 'load'> {}
 *
 * @TryCatch<Loader>()
 * class Loader {
 *   @Try()
 *   load(): string {
 *     throw new Error('nope');
 *   }
 * }
 *
 * const manager: TryManager<Loader, 'load'> = new Loader().getTryManager();
 * ```
 */
export interface TryMethods<T extends object, K extends keyof T> {
  /** The registry holding this instance's catchers. One per class, shared by every instance. */
  getTryManager(): TryManager<T, K>;
}

/**
 * Class-wide defaults passed to {@link TryCatch}, applied to every member it
 * registers.
 *
 * Only `runOnError` and `catchIf` are settable here. `returnOnError` is
 * per-member and lives on {@link TryOptions}, because a single fallback value rarely suits every
 * member of a class.
 *
 * @template Instance - the object `runOnError` reads as `instance`. The handler
 * serves every member, so its `arguments` stay `any[]`.
 *
 * @example
 * ```ts
 * import { TryCatch, Try, type TryCatchExtension } from '@status/try';
 *
 * interface Loader extends TryCatchExtension<Loader, 'load'> {}
 *
 * @TryCatch<Loader>({
 *   runOnError: ({ property }) => console.warn(`${property} failed`),
 * })
 * class Loader {
 *   @Try()
 *   load(): string {
 *     throw new Error('nope');
 *   }
 * }
 *
 * new Loader().try.load(); // null, after the warning
 * ```
 */
export interface TryCatchOptions<Instance = any> extends SharedOptions<
  any[],
  Instance
> {}

/**
 * The description of a caught error, handed to `runOnError`.
 *
 * @template Args - the arguments of the member that threw
 * @template Instance - the object that member was called on
 * @template E - what was thrown, as `catchIf` narrows it
 *
 * @example
 * ```ts
 * import { CatchError, type TryError } from '@status/try';
 *
 * class Loader {
 *   @CatchError({
 *     runOnError: ({ property, error }: TryError) =>
 *       console.warn(`${property}: ${error.message}`),
 *   })
 *   load(): string {
 *     throw new Error('nope');
 *   }
 * }
 *
 * new Loader().load(); // null, after warning "load: nope"
 * ```
 */
export interface TryError<Args extends any[] = any[], Instance = any, E = Error> {
  /** The error the member threw. */
  error: E;
  /**
   * Name of the member that threw. A symbol-named member arrives in its
   * `String()` form — `Symbol(parse)` — so this is always safe to interpolate.
   */
  property: string;
  /** Arguments the member was called with, in the order they were passed. */
  arguments: Args;
  /** The configured fallback, before `runOnError` has had its chance to replace it. */
  returnOnError: any;
  /**
   * The object the member was called on: the class for a static, the raw target
   * under {@link tryWrap}, the built object under {@link tryClass}, and the
   * call's `this` under {@link tryFn}, which may be `undefined`.
   *
   * It is not enumerable, so logging or spreading a `TryError` leaves it out.
   * Inside a constructor it may be only partly built.
   */
  readonly instance: Instance;
}

/**
 * Internal. What `catchIf` takes: a type guard, or any test answering yes or
 * no.
 */
export type ErrorPredicate<E> =
  ((error: unknown) => error is E) | ((error: unknown) => boolean);

/**
 * Options common to the class-wide and per-member forms. Not exported; its
 * members surface on {@link TryCatchOptions} and {@link TryOptions}.
 */
interface SharedOptions<Args extends any[], Instance, E = Error> {
  /**
   * Decides which errors are caught. It runs first, with whatever was thrown.
   * For an error it declines nothing else happens: `runOnError` is not called,
   * `returnOnError` is not applied, and the error propagates unchanged. Without
   * one every error is caught. If the predicate itself throws, that error
   * propagates instead.
   *
   * A member's own wins over a class-wide one, so `() => true` opts a member
   * out of the class's.
   *
   * @param error - what was thrown, which need not be an `Error`
   * @returns whether to catch it
   */
  catchIf?: ErrorPredicate<E>;

  /**
   * Runs when a member throws — logging, metrics — called with the
   * {@link TryError} before the fallback value is handed back.
   *
   * Its return value is **not** discarded. Anything other than `null` or
   * `undefined` is handed to the caller in place of `returnOnError`. Mind
   * implicit arrow returns: `({ error }) => logger.warn(error)` returns
   * whatever `logger.warn` returns, quietly replacing the configured fallback.
   * Give the handler a block body to run it purely as a side effect. To hand
   * back `null` or `undefined` on purpose, return them wrapped in {@link asIs}.
   *
   * @param tryError - what threw, where, and what would otherwise be returned
   * @returns a replacement for `returnOnError`, or `null`/`undefined` to leave it alone
   */
  // `E` is held out of inference here: `catchIf` alone decides it
  runOnError?(tryError: TryError<Args, Instance, Uninferred<E>>): any;
}

/**
 * Per-member catching behavior, passed to {@link Try}, {@link Catch} or
 * {@link CatchError}.
 *
 * `returnOnError` is the value a caught member yields, defaulting to `null`.
 * `runOnError` runs first, with the {@link TryError}; if it returns anything
 * other than `null` or `undefined`, that value is yielded instead.
 *
 * An `async` member yields a `Promise` of that value, not the value itself —
 * `await` it before comparing.
 *
 * @template Args - the arguments `runOnError` reads
 * @template Instance - the object `runOnError` reads as `instance`
 * @template E - the error `runOnError` reads, decided by `catchIf`
 *
 * @example
 * ```ts
 * import { CatchError } from '@status/try';
 *
 * class Loader {
 *   @CatchError({ returnOnError: [] })
 *   list(): string[] {
 *     throw new Error('nope');
 *   }
 * }
 *
 * new Loader().list(); // []
 * ```
 */
export interface TryOptions<
  Args extends any[] = any[],
  Instance = any,
  E = Error,
> extends SharedOptions<Args, Instance, E> {
  /**
   * Value a caught member yields in place of throwing. Defaults to `null`, and
   * a non-nullish return from `runOnError` takes precedence over it. For an
   * `undefined` fallback, wrap it: `asIs(undefined)`. See {@link asIs}.
   */
  returnOnError?: any;
}

/**
 * The members {@link tryWrap} should make catchable, each with its own
 * {@link TryOptions}.
 *
 * Every key is optional and every key has to be a member of `T`, so a typo is a
 * compile error rather than a member that silently never catches. The map is
 * also what types the resulting `.try`, which is why `tryWrap` needs none of
 * the declaration merging the decorators do.
 *
 * Keys cannot be narrowed to callable members only. A getter and a data
 * property are indistinguishable to the type system — `get config(): string`
 * has the same type as `config: string` — so a data property is rejected at
 * runtime off its descriptor instead.
 *
 * The names `Object` declares are left out. A type that declares one too —
 * `toString` on a `Date`, a `URL`, a class of your own — would otherwise carry
 * that key, and TypeScript checks an object literal against it with the
 * literal's inherited `toString`, which is not an options object, so no map for
 * such a type would compile, whatever member it named. Nothing is lost: the
 * `.try` map answers those names itself before any catcher, which is why
 * `tryWrap` refuses them at runtime. See
 * {@link https://github.com/jfrazx/try/issues/34 | issue #34}.
 *
 * A map built ahead of the call keeps its own type with `satisfies`. Annotated
 * as `TryMembers<T>` instead, it is widened to every member of `T`, and `.try`
 * then types every one of them, mapped or not — the annotation is all the
 * compiler has left to go on.
 *
 * When `T` is wrong about what is there — a `.d.ts` that leaves a member out,
 * an object typed as `object` — correct `T` rather than loosening the map: a
 * module augmentation for a dependency, or a target widened at the call
 * (`target as Client & { reconnect(): void }`). The map and `.try` follow the
 * corrected type, and a typo stays an error. A looser map would let typos
 * through again. A TypeScript `private` member stays out of reach: an
 * augmentation cannot redeclare it and an intersection naming it reduces to
 * `never`. A `protected` one is reachable only through the intersection, which
 * redeclares it public. See
 * {@link https://github.com/jfrazx/try/issues/43 | issue #43}.
 *
 * @template T - the object being wrapped
 *
 * @example
 * ```ts
 * import { tryWrap, type TryMembers } from '@status/try';
 *
 * const members = { parse: { returnOnError: {} } } satisfies TryMembers<JSON>;
 *
 * tryWrap(JSON, members).try.parse('nope'); // {}
 * ```
 */
export type TryMembers<T extends object> = {
  [K in Exclude<keyof T, keyof typeof Object.prototype>]?: TryOptions<
    MemberArguments<T[K]>,
    T
  >;
};

/**
 * Internal. A member map that infers one error type per member from its
 * `catchIf`, for the first overload of {@link tryWrap} and {@link tryClass}.
 *
 * The whole map is what `E` is read back out of. Intersected with a second
 * inferred map, `catchIf` narrows to `Error` or its own type rather than its
 * own. {@link TryMembers} stays the second overload, which is what a map
 * forwarded as that type resolves to.
 *
 * @template T - the object whose members are mapped
 * @template E - each mapped member's error, keyed by member
 */
export type NarrowedMembers<T extends object, E> = {
  [K in keyof E]: {
    catchIf?: ErrorPredicate<E[K]>;
    returnOnError?: any;
    // a method, as on `SharedOptions`: a handler annotated with a narrower
    // error would otherwise send the whole map to the second overload, and
    // every other member would lose its narrowing
    runOnError?(
      tryError: TryError<
        K extends keyof T ? MemberArguments<T[K]> : any[],
        T,
        Uninferred<unknown extends E[K] ? Error : E[K]>
      >,
    ): any;
  };
};

/**
 * Internal. Whether a function's last two overloads take different parameters.
 *
 * Each signature here is matched with one of the function's, from the last
 * back. A function with only one leaves the first with nothing to match, which
 * TypeScript 6 answers by repeating the one there is and 4.9 by `unknown[]` or
 * by not matching at all. None of those is an overload.
 */
export type Overloaded<M> = M extends {
  (...args: infer A): any;
  (...args: infer B): any;
}
  ? unknown[] extends A
    ? false
    : [A, B] extends [B, A]
      ? false
      : true
  : false;

/**
 * Internal. A member's parameters; a getter has none. A getter that returns a
 * function reads as that function, since the types cannot tell it from a
 * method.
 *
 * An overloaded member keeps `any[]`: inference reads the last overload alone,
 * and the call that threw may have been to another.
 */
export type MemberArguments<M> = unknown extends M
  ? any[]
  : [Extract<M, Function>] extends [never]
    ? []
    : true extends Overloaded<M>
      ? any[]
      : Extract<M, Function> extends (...args: infer A) => any
        ? A
        : any[];

/**
 * Internal. Refuses a member whose parameters do not begin with the handler's,
 * for a decorator that was not told which member it is on. Intersected with the
 * descriptor, it asks nothing of one that matches, and of any other a property
 * no descriptor has, whose name is what the compiler then reports.
 *
 * Beginning with them is enough: a handler often needs only the first argument.
 * One annotated with an array or a rest names every argument, so there the
 * whole list has to match. Adding `...any[]` to it would swallow the rest.
 *
 * A handler that takes anything is let through first, without looking at the
 * member: where the member's parameters are a type parameter of its class, a
 * question about them stays open and nothing is assignable to it. An overloaded
 * member is let through too, having no one list to compare.
 */
export type HandlerMatches<Args extends any[], M> = unknown[] extends Args
  ? unknown
  : true extends Overloaded<M>
    ? unknown
    : MemberArguments<M> extends (
          number extends Args['length'] ? Args : [...Args, ...any[]]
        )
      ? unknown
      : { 'runOnError expects other arguments than the member takes': Args };

/**
 * Internal. One decorated member, queued at decoration time for registration
 * when the class decorator runs.
 *
 * The descriptor is deliberately not carried here. What a member decorator is
 * handed is the member as it stood at that moment, and a decorator applied
 * above it may replace the member afterwards — so the descriptor is read from
 * the prototype at registration time instead, once every member decorator has
 * had its turn.
 */
export interface DecoratedEventMap<T extends object, K extends keyof T> {
  options: RegistrationOptions;
  /**
   * The prototype the decorator was applied to. A member that always catches
   * is installed here rather than on the prototype of whatever subclass
   * happened to be constructed first.
   */
  prototype: object;
  property: K;
}

/** Internal. {@link TryOptions} plus the resolved `alwaysCatch` flag each decorator hard-sets; never user-supplied. */
export interface RegistrationOptions extends TryOptions<any[], any, any> {
  alwaysCatch: boolean;
}

/**
 * Internal. Which object a catcher runs the original against, decided per
 * wrapped object rather than library-wide.
 *
 * `proxy` is the decorator path. `this` inside a decorated member stays
 * proxy-transparent, so another decorated member reached through it still
 * catches, and a derived object reading `.try` runs against itself.
 *
 * `raw` is {@link tryWrap}. A foreign object's method should see that object as
 * `this`, and some insist on it: a builtin with internal slots — `Map`, `Set`,
 * `Date`, `WeakMap`, `Promise`, a typed array — and any class using `#private`
 * fields. Handed a Proxy, those throw, and the catcher then catches it. Every
 * successful call would come back as the fallback, so a wrapped `Map` would
 * report every key as missing.
 */
export type TryReceiver = 'proxy' | 'raw';

/** Internal. The rule contract used by the handler and catcher chains: test, then act. */
export interface ShouldHandle {
  shouldHandle(): boolean;
  handle(): any;
}
