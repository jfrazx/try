import type { HandlerMatches, MemberArguments, TryOptions } from '../interfaces';
import { registerMember } from './register';

/**
 * Marks a method or accessor as catchable, for use with {@link TryCatch}.
 *
 * The decorated member is unchanged when called directly — it still throws.
 * Calling it through the `.try` map is what applies the catching. A caught
 * error yields `null` unless `returnOnError` says otherwise; an `async` member
 * yields a `Promise` of that value, so `await` it before comparing.
 *
 * With no type arguments, `runOnError` is checked against the member: one
 * annotated with arguments the member does not take is refused. With the class
 * alone that check is skipped. Name the member too, as in
 * `@Try<Example, 'method'>`, to have `arguments` and `instance` typed for you.
 *
 * @template T - the class owning the decorated member
 * @template Args - the arguments `runOnError` expects, read off its annotation
 * @template E - the error `runOnError` reads, decided by `catchIf`
 * @param tryOptions - per-member catching behavior, overriding the class defaults
 * @returns a method decorator that registers the member with its class
 *
 * @example
 * ```ts
 * import { TryCatch, Try, type TryCatchExtension } from '@status/try';
 *
 * interface Example extends TryCatchExtension<Example, 'method'> {}
 *
 * @TryCatch<Example>()
 * class Example {
 *   @Try()
 *   method(): string {
 *     throw new Error('Error');
 *   }
 * }
 *
 * const example = new Example();
 *
 * example.method(); // throws Error('Error')
 * example.try.method(); // null
 * ```
 */
export function Try<T extends object = any, Args extends any[] = any[], E = Error>(
  tryOptions?: TryOptions<Args, T, E>,
): <M>(
  target: T,
  property: PropertyKey,
  descriptor: TypedPropertyDescriptor<M> & HandlerMatches<Args, M>,
) => void;
/**
 * {@link Try} for a named member, which types `arguments` and `instance` from
 * it without annotating `runOnError`. A method of another name is refused.
 *
 * A `private` member is not in `keyof T`, so annotate the handler for one
 * instead.
 *
 * @template T - the class owning the decorated member
 * @template K - the member the options are for
 * @template E - the error `runOnError` reads. It is not inferred once `T` and
 * `K` are given, so name it to match `catchIf`
 * @param tryOptions - per-member catching behavior, overriding the class defaults
 * @returns a method decorator that registers the member with its class
 */
export function Try<T extends object, K extends keyof T, E = Error>(
  tryOptions?: TryOptions<MemberArguments<T[K]>, T, E>,
): (
  target: T,
  property: K,
  // not `TypedPropertyDescriptor<T[K]>`: it is invariant in the member's type,
  // and `T[K]` has already replaced a method's `this`, so one returning `this`
  // would be refused. `target` and `property` are what name the member.
  descriptor: PropertyDescriptor,
) => void;
/**
 * The first signature again. `ReturnType` and `Parameters` read a function's
 * last signature, and without this one they would read the named form, which
 * with no member to name takes none.
 *
 * @hidden
 */
export function Try<T extends object = any, Args extends any[] = any[], E = Error>(
  tryOptions?: TryOptions<Args, T, E>,
): <M>(
  target: T,
  property: PropertyKey,
  descriptor: TypedPropertyDescriptor<M> & HandlerMatches<Args, M>,
) => void;
export function Try<T extends object>(tryOptions: TryOptions<any, any, any> = {}) {
  return <K extends keyof T>(
    target: T,
    property: string | K,
    _descriptor: PropertyDescriptor,
  ): void => {
    return registerMember('Try', target, property, {
      ...tryOptions,
      alwaysCatch: false,
    });
  };
}
