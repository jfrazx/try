import type { CatchError, TryCatchBinding, TryCatchPrepare } from '../interfaces';
import type { TryError } from '../../interfaces';
import type { OptionsContainer } from '../../options';
import { copyMetadata, copyOwnProperties } from '../../metadata';
import { isFunction } from '../../helpers';
import { unwrapAsIs, unwrapHandled } from '../../asIs';

/** Runs a decorated member inside try/catch and applies the resolved options to whatever it throws or returns. */
export abstract class ErrorCatcher<
  T extends object,
  K extends keyof T,
> implements CatchError<T, K> {
  protected abstract original: Function;

  constructor(
    protected readonly property: K,
    protected readonly descriptor: TypedPropertyDescriptor<T[K]>,
    readonly options: OptionsContainer,
  ) {}

  /**
   * The member is applied rather than asked to apply itself, for the reason
   * {@link catchReturn} gives: `original.apply(...)` looks `apply` up on the
   * member, which can carry its own or, with no `Function.prototype` in its
   * chain, none at all — a hijacked call, or a fabricated `TypeError` reported
   * as the member failing.
   */
  catchError(receiver: T, ...args: any[]): T[K] {
    return this.attempt(receiver, args, () =>
      Reflect.apply(this.original, receiver, args),
    );
  }

  /**
   * The one try block every catcher runs through: `run` is what differs, and
   * whatever it throws or returns meets the same options.
   *
   * What {@link onError} throws is the caller's: an error `catchIf` declined,
   * or one the predicate or `runOnError` threw itself. A `catch` that calls its
   * handler at once throws it back into this block, where handling it again
   * would offer the predicate its own error.
   *
   * @param receiver - the object the member was reached on
   * @param args - the arguments it was called with
   * @param run - produces the member's value
   */
  protected attempt(receiver: T, args: any[], run: () => any): any {
    const escaped: unknown[] = [];

    const handler = (error: Error) => {
      try {
        return this.onError(error, receiver, args);
      } catch (thrown) {
        escaped.push(thrown);

        throw thrown;
      }
    };

    try {
      return this.catchReturn(run(), handler);
    } catch (error: any) {
      if (escaped.includes(error)) {
        throw error;
      }

      return unwrapHandled(this.onError(error as Error, receiver, args));
    }
  }

  /**
   * A rejected promise is caught by attaching to the promise the member
   * returned, so an async member resolves the same options a synchronous one
   * does.
   *
   * `catch` is confirmed callable rather than merely present. Optional call
   * syntax guards `null` and `undefined` alone, so an ordinary object carrying
   * a `catch` key threw a `TypeError` from inside this method — which the try
   * block above then caught and reported as though the member had failed. A
   * successful call came back as the fallback, with `runOnError` fired on a
   * fabricated error. `JSON.parse('{"catch": 1}')` is enough to do it, and
   * nothing about the returned data is under the caller's control.
   *
   * It is read once, and what that read produced is what gets called, against
   * the value that carried it. Reading it again to make the call lets an
   * accessor pass the check and then answer the call with something else —
   * the same fabricated error by another road — and runs a getter's side
   * effects twice. Promise resolution reads `then` once for the same reason.
   *
   * It is applied rather than asked to call itself. `attach.call(...)` looks
   * `call` up on the function, and a function can carry its own, which puts
   * the fabricated error back within reach. Calling it as a method looks
   * nothing up, and neither does applying it.
   *
   * A `catch` that answers with nothing leaves the member's own return value
   * in place. A promise's `catch` always hands back a promise; one answering
   * `undefined` or `null` belongs to something else, and the caller is owed
   * what the member returned rather than nothing.
   *
   * The handler unwraps {@link asIs}. A promise waits for whatever its handler
   * returns, so there any promise or thenable can be waited for first: the
   * caller gets the member's promise either way. Anything else might hand the
   * handler's result straight to the caller, as a synchronous throw does.
   */
  private catchReturn(returnValue: any, handler: (error: Error) => any): any {
    const attach = returnValue?.catch;

    if (!isFunction(attach)) {
      return returnValue;
    }

    const unwrapping =
      returnValue instanceof Promise
        ? async (error: Error) => unwrapAsIs(await handler(error))
        : (error: Error) => unwrapHandled(handler(error));

    return Reflect.apply(attach, returnValue, [unwrapping]) ?? returnValue;
  }

  get alwaysCatch(): boolean {
    return this.options.alwaysCatch;
  }

  /**
   * The member name is converted rather than cast. A symbol-named member
   * arrives here as a symbol, and `TryError.property` promises a string —
   * handing the symbol over behind a cast leaves the handler holding one while
   * TypeScript reports a string.
   *
   * That mismatch surfaces in the first thing anyone does with the field:
   * `${property}` throws on a symbol, so the documented way to log a failure
   * would itself throw, inside the callback written to handle failures.
   *
   * `instance` is defined rather than listed with the rest, which leaves it
   * non-enumerable. A handler that logs the whole `TryError` would otherwise
   * print the object with it, and whatever that object holds.
   *
   * An error `catchIf` declines is thrown again before anything else runs. From
   * the `catch` block that reaches the caller, and from a rejection handler it
   * rejects the promise with the same error.
   *
   * What comes back may still be wrapped in {@link asIs}. How it is unwrapped
   * depends on what the caller is waiting on, so that is left to whoever called.
   */
  protected onError(error: Error, receiver: T, args: any[]): any {
    if (!this.options.catchIf(error)) {
      throw error;
    }

    const tryError = {
      error,
      arguments: args,
      property: String(this.property),
      returnOnError: this.options.returnOnError,
    } as TryError;

    Object.defineProperty(tryError, 'instance', { value: receiver });

    const runOnResult = this.options.runOnError(tryError);

    return runOnResult ?? this.options.returnOnError ?? null;
  }

  /**
   * The wrapper to install on the descriptor, routing the call through the
   * catcher.
   *
   * Only ever reached for a member that always catches: the descriptor is
   * rewritten for those alone, so there is no opt-in case to fall through to.
   *
   * The wrapper is a plain function rather than a bound one so that `this` is
   * the object the member was called on, which is what the catcher runs the
   * original against.
   *
   * It carries no mark saying a catcher installed it. A second catching
   * decorator is rejected by the claim the first one recorded against the
   * prototype, which survives an unrelated decorator replacing this wrapper —
   * a mark carried here would not.
   */
  protected binding(): TryCatchBinding<T, K> {
    const run = this.catchError.bind(this);

    return this.impersonate(function (this: T, ...args: any[]): T[K] {
      return run(this, ...args);
    } as TryCatchBinding<T, K>);
  }

  /**
   * Gives the wrapper the original's `name` and `length`, and what other
   * decorators stored on it.
   *
   * A rest-parameter function reports an arity of zero and no name, and the
   * wrapper stands in for the original everywhere the prototype is read — so
   * without this, decorating a member silently rewrites what anything
   * introspecting it sees.
   *
   * A decorator below this one stored its metadata and plain properties on the
   * original, and nothing reads the original once it is replaced.
   */
  private impersonate(binding: TryCatchBinding<T, K>): TryCatchBinding<T, K> {
    copyMetadata(this.original, binding);
    copyOwnProperties(this.original, binding);

    return Object.defineProperties(binding, {
      name: { value: this.original.name, configurable: true },
      length: { value: this.original.length, configurable: true },
    });
  }

  abstract prepareRun(receiver: T): TryCatchPrepare<T, K>;
  abstract modifyDescriptor(): TypedPropertyDescriptor<T[K]>;
}
