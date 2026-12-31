/**
 * Registered rather than made fresh, so a value wrapped by one build of the
 * package is read by the other: an application can load both the ES module and
 * the CommonJS one.
 */
const brand: unique symbol = Symbol.for('@status/try.asIs');

/**
 * A value {@link asIs} wrapped, to be handed back exactly as it is.
 *
 * @template V - the wrapped value
 *
 * @example
 * ```ts
 * import { asIs, type AsIs } from '@status/try';
 *
 * const absent: AsIs<undefined> = asIs(undefined);
 * ```
 */
export interface AsIs<V> {
  readonly [brand]: V;
}

/**
 * Marks a value to be handed to the caller exactly as it is, `undefined` and
 * `null` included.
 *
 * A `runOnError` returning nothing falls through to `returnOnError`, so it
 * cannot choose `undefined` or `null` by returning them. It returns
 * `asIs(undefined)` instead. `returnOnError: asIs(undefined)` sets an
 * `undefined` fallback, which a bare `undefined` does not.
 *
 * It is unwrapped from what `runOnError` returns, from what a promise it
 * returns resolves to, and from `returnOnError`. Anywhere else it is an
 * ordinary object.
 *
 * On a synchronous member, that promise has to be an ordinary one, as an
 * `async` handler's is. One of a `Promise` subclass, one with properties of its
 * own, and one from another library or realm all reach the caller untouched.
 *
 * @template V - the value's type
 * @param value - what the caller should be handed
 * @returns the wrapped value
 *
 * @example
 * ```ts
 * import { asIs, tryFn } from '@status/try';
 *
 * const parse = tryFn(JSON.parse, {
 *   returnOnError: {},
 *   runOnError: ({ error }) =>
 *     error instanceof SyntaxError ? asIs(undefined) : undefined,
 * });
 *
 * parse.try('nope'); // undefined
 * ```
 */
export const asIs = <V>(value: V): AsIs<V> => ({ [brand]: value });

/**
 * Internal. The value inside an {@link asIs} wrapper, and anything else as it
 * is. An object inheriting from a wrapper is not one.
 */
export const unwrapAsIs = (value: unknown): unknown =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, brand)
    ? (value as AsIs<unknown>)[brand]
    : value;

/**
 * Internal. {@link unwrapAsIs} for a value going straight to the caller, which
 * reads what an ordinary promise resolves to as well.
 *
 * Any other promise or thenable is handed over as it is. Chaining gives the
 * caller a new promise, without the `cancel` the handler's may carry, and calls
 * `then`, which on a lazy query builder runs the query. Several of those are
 * `Promise` subclasses.
 */
export const unwrapHandled = (value: unknown): unknown =>
  isOrdinaryPromise(value) ? value.then(unwrapAsIs) : unwrapAsIs(value);

/**
 * Only string-named properties count as a promise's own. Under `async_hooks`,
 * which tracing tools turn on, Node gives every promise symbol-named ones.
 */
const isOrdinaryPromise = (value: unknown): value is Promise<unknown> =>
  value instanceof Promise &&
  Object.getPrototypeOf(value) === Promise.prototype &&
  Object.getOwnPropertyNames(value).length === 0;
