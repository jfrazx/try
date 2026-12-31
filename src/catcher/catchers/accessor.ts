import type { TryCatchPrepare } from '../interfaces';
import { ErrorCatcher } from '../base';

/** Catcher for getters, wrapping `descriptor.get`. */
export class AccessorCatcher<
  T extends object,
  K extends keyof T,
> extends ErrorCatcher<T, K> {
  protected readonly original = this.descriptor.get!;

  modifyDescriptor(): TypedPropertyDescriptor<T[K]> {
    const { descriptor } = this;

    descriptor.get = this.binding();

    return descriptor;
  }

  /**
   * A getter can cache its result by redefining itself on the object, and the
   * one registered here would then run again where a direct read no longer
   * does — and fail, redefining what it already fixed. So a value the object
   * holds as its own is handed back instead, a stored `undefined` included.
   *
   * It is read off the descriptor rather than by an ordinary read, which on a
   * `@Catch` member would reach the wrapper on the prototype and enter the
   * catcher a second time.
   */
  prepareRun(receiver: T): TryCatchPrepare<T, K> {
    return this.attempt(receiver, [], () => {
      const own = Reflect.getOwnPropertyDescriptor(receiver, this.property);

      return own && 'value' in own
        ? own.value
        : Reflect.apply(this.original, receiver, []);
    });
  }
}
