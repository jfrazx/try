import type { HandlerMatches, MemberArguments, TryOptions } from '../interfaces';
import { CatchRunner, claimMember, isCaught } from '../catcher';

/**
 * Always catches errors thrown by the decorated method or accessor.
 *
 * Standalone, unlike {@link Try} and {@link Catch} — the class needs no
 * {@link TryCatch} wrapper and there is no `.try` map. A caught error yields
 * `null` unless `returnOnError` says otherwise; an `async` member yields a
 * `Promise` of that value.
 *
 * Only one may be applied to a member. A second would build its catcher from
 * the wrapper the first installed: the inner one answers every call, so the
 * outer one's `returnOnError` and `runOnError` are never reached. The claim the
 * first one records is what lets that be rejected as the class is defined, and
 * it holds however many unrelated decorators stand between the two.
 *
 * With no type arguments, `runOnError` is checked against the member: one
 * annotated with arguments the member does not take is refused. With the class
 * alone that check is skipped. Name the member too, as in
 * `@CatchError<Example, 'method'>`, to have `arguments` and `instance` typed for
 * you.
 *
 * @template T - the class owning the decorated member
 * @template Args - the arguments `runOnError` expects, read off its annotation
 * @template E - the error `runOnError` reads, decided by `catchIf`
 * @param tryOptions - catching behavior for this member
 * @returns a method decorator that replaces the member's descriptor
 * @throws if the member is already caught
 *
 * @example
 * ```ts
 * import { CatchError } from '@status/try';
 *
 * class Example {
 *   @CatchError()
 *   method(): string {
 *     throw new Error('Error');
 *   }
 *
 *   @CatchError({ returnOnError: 'fallback' })
 *   withFallback(): string {
 *     throw new Error('Error');
 *   }
 * }
 *
 * const example = new Example();
 *
 * example.method(); // null
 * example.withFallback(); // 'fallback'
 * ```
 */
export function CatchError<
  T extends object = any,
  Args extends any[] = any[],
  E = Error,
>(
  tryOptions?: TryOptions<Args, T, E>,
): <M>(
  target: T,
  property: PropertyKey,
  descriptor: TypedPropertyDescriptor<M> & HandlerMatches<Args, M>,
) => PropertyDescriptor;
/**
 * {@link CatchError} for a named member, which types `arguments` and `instance`
 * from it without annotating `runOnError`. A method of another name is refused.
 *
 * A `private` member is not in `keyof T`, so annotate the handler for one
 * instead.
 *
 * @template T - the class owning the decorated member
 * @template K - the member the options are for
 * @template E - the error `runOnError` reads. It is not inferred once `T` and
 * `K` are given, so name it to match `catchIf`
 * @param tryOptions - catching behavior for this member
 * @returns a method decorator that replaces the member's descriptor
 * @throws if the member is already caught
 */
export function CatchError<T extends object, K extends keyof T, E = Error>(
  tryOptions?: TryOptions<MemberArguments<T[K]>, T, E>,
): (
  target: T,
  property: K,
  // not `TypedPropertyDescriptor<T[K]>`: it is invariant in the member's type,
  // and `T[K]` has already replaced a method's `this`, so one returning `this`
  // would be refused. `target` and `property` are what name the member.
  descriptor: PropertyDescriptor,
) => PropertyDescriptor;
/**
 * The first signature again. `ReturnType` and `Parameters` read a function's
 * last signature, and without this one they would read the named form, which
 * with no member to name takes none.
 *
 * @hidden
 */
export function CatchError<
  T extends object = any,
  Args extends any[] = any[],
  E = Error,
>(
  tryOptions?: TryOptions<Args, T, E>,
): <M>(
  target: T,
  property: PropertyKey,
  descriptor: TypedPropertyDescriptor<M> & HandlerMatches<Args, M>,
) => PropertyDescriptor;
export function CatchError<T extends object>(
  tryOptions: TryOptions<any, any, any> = {},
) {
  return <K extends keyof T>(
    target: T,
    property: string | K,
    descriptor: PropertyDescriptor,
  ): PropertyDescriptor => {
    if (isCaught(target, property)) {
      throw new Error(
        `[TryError]: Only one @CatchError can be applied to a member. Property '${String(property)}' is decorated more than once`,
      );
    }

    const catcher = CatchRunner.for<T, K>(property, descriptor, {
      tryOptions: { ...tryOptions, alwaysCatch: true },
    });

    claimMember(target, property);

    return catcher.modifyDescriptor();
  };
}
