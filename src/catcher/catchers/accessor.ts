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

  prepareRun(receiver: T): TryCatchPrepare<T, K> {
    // A lazy getter can replace itself with an own data property. Check the
    // receiver on each read, including when the cached value is undefined.
    // Reading the member itself here could re-enter the @Catch wrapper.
    try {
      const own = Object.getOwnPropertyDescriptor(receiver, this.property);

      if (own && Object.hasOwn(own, 'value')) {
        return this.catchReturn(own.value, []);
      }
    } catch (error) {
      return this.onError(error as Error, []);
    }

    return this.catchError(receiver);
  }
}
