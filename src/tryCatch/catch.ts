import type { HandlerMatches, MemberArguments, TryOptions } from '../interfaces';
import { registerMember } from './register';

/**
 * Marks a method or accessor as catchable on every call, for use with
 * {@link TryCatch}.
 *
 * This is what sets it apart from {@link Try}: a direct call is caught too,
 * not only a call through the `.try` map. The member is registered with the
 * class either way, so it appears on `.try` alongside the rest.
 *
 * Both paths resolve the same catcher and the same merged options, so a
 * `runOnError` passed to {@link TryCatch} applies to a direct call as well.
 *
 * The catching is in place from the moment the class is defined, so it covers a
 * call made before anything is constructed, a reference taken off the
 * prototype, and a call the constructor itself makes.
 *
 * {@link CatchError} is the standalone equivalent, for a class that wants no
 * `.try` map at all.
 *
 * With no type arguments, `runOnError` is checked against the member: one
 * annotated with arguments the member does not take is refused. With the class
 * alone that check is skipped. Name the member too, as in
 * `@Catch<Example, 'method'>`, to have `arguments` and `instance` typed for you.
 *
 * @template T - the class owning the decorated member
 * @template Args - the arguments `runOnError` expects, read off its annotation
 * @template E - the error `runOnError` reads, decided by `catchIf`
 * @param tryOptions - per-member catching behavior, overriding the class defaults
 * @returns a method decorator that registers the member with its class
 *
 * @example
 * ```ts
 * import { TryCatch, Catch, type TryCatchExtension } from '@status/try';
 *
 * interface Example extends TryCatchExtension<Example, 'method'> {}
 *
 * @TryCatch<Example>()
 * class Example {
 *   @Catch()
 *   method(): string {
 *     throw new Error('Error');
 *   }
 * }
 *
 * const example = new Example();
 *
 * example.method(); // null
 * example.try.method(); // null
 * ```
 */
export function Catch<T extends object = any, Args extends any[] = any[], E = Error>(
  tryOptions?: TryOptions<Args, T, E>,
): <M>(
  target: T,
  property: PropertyKey,
  descriptor: TypedPropertyDescriptor<M> & HandlerMatches<Args, M>,
) => void;
/**
 * {@link Catch} for a named member, which types `arguments` and `instance` from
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
export function Catch<T extends object, K extends keyof T, E = Error>(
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
export function Catch<T extends object = any, Args extends any[] = any[], E = Error>(
  tryOptions?: TryOptions<Args, T, E>,
): <M>(
  target: T,
  property: PropertyKey,
  descriptor: TypedPropertyDescriptor<M> & HandlerMatches<Args, M>,
) => void;
export function Catch<T extends object>(tryOptions: TryOptions<any, any, any> = {}) {
  return <K extends keyof T>(
    target: T,
    property: string | K,
    _descriptor: PropertyDescriptor,
  ): void => {
    return registerMember('Catch', target, property, {
      ...tryOptions,
      alwaysCatch: true,
    });
  };
}
