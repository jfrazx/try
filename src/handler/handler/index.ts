import type { Tryable, TryProperties, TryReceiver } from '../../interfaces';
import type { TryManager } from '../../manager';
import { HandlerRuleRunner } from '../rules';
import { handledNames } from '../rules/interfaces';
import { markWrapper } from '../wrapped';
import { copyMetadata } from '../../metadata';
import { upChain } from '../../helpers';

/**
 * Proxy around each instance: intercepts `.try` and `getTryManager`, and passes
 * everything else through.
 *
 * Which object the catchers behind `.try` run against is settled by the
 * {@link TryReceiver} the wrapper was built with. This handler is the `proxy`
 * one a decorated class gets, and hands the receiver on as it arrived; the
 * `raw` one {@link tryWrap} gets extends it.
 */
export class TryHandler<
  T extends object,
  K extends keyof T,
> implements ProxyHandler<T> {
  private readonly tryMaps = new WeakMap<object, TryProperties<T, K>>();

  /**
   * The proxy this handler stands behind, known once {@link TryHandler.wrap}
   * has built it.
   */
  protected wrapper?: Tryable<T, K>;

  constructor(private readonly manager: TryManager<T, K>) {}

  get(target: T, property: string, receiver: Tryable<T, K>): T[K] {
    return HandlerRuleRunner.fetchRule(this, target, property, receiver).handle();
  }

  getTryManager(): TryManager<T, K> {
    return this.manager;
  }

  /**
   * The `.try` map for one object, built once and memoized against it.
   *
   * Both candidates are handed over rather than one resolved by the rule,
   * because which of them the catchers should run against is a property of the
   * wrapper and not of the access: a decorated class wants the receiver, and a
   * wrapped object wants the target it stands in front of.
   *
   * Memoizing keeps `.try` from allocating a proxy per access, but it has to be
   * keyed on whichever of the two won. A handler usually serves one instance,
   * yet the receiver is whatever the property was read through, so an object
   * inheriting from the instance arrives here too. A single slot would hand
   * that object's map back to the instance itself, which is the stale receiver
   * this whole seam exists to avoid.
   */
  getTryMap(target: T, receiver: T): TryProperties<T, K> {
    const against = this.against(target, receiver);
    const cached = this.tryMaps.get(against);

    if (cached) {
      return cached;
    }

    const tryMap = this.manager.getTryMap(against);

    this.tryMaps.set(against, tryMap);

    return tryMap;
  }

  /**
   * An ordinary read of a property, forwarded to the target with the receiver
   * {@link TryHandler.forwarded} settles. Here the value comes back as it is.
   */
  read(target: T, property: string | symbol, receiver: T): unknown {
    return Reflect.get(target, property, this.forwarded(target, receiver));
  }

  /**
   * The receiver an ordinary read is forwarded with, for anything the wrapper
   * does not answer itself: here, the receiver as it arrived, which is what a
   * proxy with no traps would forward.
   */
  forwarded(_target: T, receiver: T): T {
    return receiver;
  }

  /**
   * Which of the two the catchers behind `.try` run against: here, the
   * receiver, so `this` inside a decorated member stays proxy-transparent and
   * a derived object reading `.try` runs against itself.
   */
  protected against(_target: T, receiver: T): T {
    return receiver;
  }

  static wrap<T extends object, K extends keyof T>(
    instance: T,
    manager: TryManager<T, K>,
    receiverMode: TryReceiver = 'proxy',
    swapCalls = true,
  ): Tryable<T, K> {
    const handler =
      receiverMode === 'raw'
        ? new RawTryHandler(manager, swapCalls)
        : new TryHandler(manager);
    const wrapper = new Proxy(instance, handler) as Tryable<T, K>;

    handler.wrapper = wrapper;
    markWrapper(wrapper);

    return wrapper;
  }
}

/**
 * The handler {@link tryWrap} builds, for an object somebody else declared.
 *
 * The target, not the receiver, is what the catchers run against and what an
 * ordinary access is forwarded with, and the two names the wrapper answers
 * cannot be written behind it.
 *
 * The write traps live here rather than on every handler. A trap on writes puts
 * a JavaScript call in front of every assignment through the wrapper. That is
 * worth paying for a foreign object other code shares, and not for a decorated
 * instance, where `this.count++` inside a member runs through the wrapper too —
 * measured at about five times the cost of an untrapped write.
 */
class RawTryHandler<T extends object, K extends keyof T> extends TryHandler<T, K> {
  /**
   * The stand-in for each function read, per receiver and then per function, so
   * the same read hands back the same stand-in. Weak on both sides, so neither
   * a receiver nor a function is kept alive by having been read.
   */
  private readonly calls = new WeakMap<object, WeakMap<Function, Function>>();

  constructor(
    manager: TryManager<T, K>,
    private readonly swapCalls: boolean,
  ) {
    super(manager);
  }

  /**
   * An ordinary read, with a function-valued result handed back behind a proxy
   * whose call runs against the target when `this` is the object it was read
   * through. This is what lets `map.get('a')` and a `#private` method work on
   * a wrapper: `this` there is the wrapper, which a builtin or a private field
   * rejects, and the swap puts the target in its place.
   *
   * Only this handler swaps. The decorator's members need `this` to stay the
   * proxy, so a call from inside one is caught too, and its handler is left
   * alone. A `tryClass` front built for a subclass opts out through
   * `swapCalls`, since its private state is split across two objects and no
   * single receiver satisfies both (issue #78).
   *
   * A call the stand-in swapped that hands back the target, as a method
   * returning `this` does, hands back the receiver instead, so a fluent chain
   * stays on the wrapper as it did before the swap. Constructing the stand-in
   * constructs the original, with the original as `new.target` in place of the
   * stand-in.
   *
   * Six things are left alone:
   *
   * - `constructor`, so `wrapped.constructor === Map` holds.
   * - A `class`, which cannot be called, so its statics keep the class as
   *   `this` (and with it any static `#private`) and `new.target` stays the
   *   class. It is memoized as itself.
   * - A read the wrapper did not forward to the target, which is an object
   *   inheriting from the wrapper. A call on that object is left as JavaScript
   *   would leave it.
   * - An own property that is non-writable and non-configurable, as on a frozen
   *   object. A proxy's `get` must report such a property's real value or
   *   throw, so a stand-in cannot be handed back; its function comes back as it
   *   is, and a direct call on it keeps whatever `this` it is made with. A
   *   prototype method read through the same object is not own, and swaps.
   * - A receiver that is not an object, as `Reflect.get(wrapper, 'get', 42)`
   *   passes, which has nothing to memoize against and nothing to swap for.
   * - A call with any other `this`, so `wrapped.get.call(other, k)` runs
   *   against `other`.
   *
   * The stand-in is memoized against the receiver rather than the wrapper, the
   * receiver being what `this` is compared with, and the same reason
   * {@link RawTryHandler.forwarded} looks at the receiver: a proxy standing in
   * front of the wrapper is a different receiver with its own stand-ins. The
   * memo is what keeps `map.get === map.get` true, for a dependency array that
   * compares them.
   */
  override read(target: T, property: string | symbol, receiver: T): unknown {
    const forwarded = this.forwarded(target, receiver);
    const value = Reflect.get(target, property, forwarded);

    if (
      !this.swapCalls ||
      property === 'constructor' ||
      typeof value !== 'function' ||
      forwarded !== target ||
      !isObject(receiver) ||
      isFixed(target, property)
    ) {
      return value;
    }

    const standIns = this.calls.get(receiver) ?? new WeakMap<Function, Function>();
    const cached = standIns.get(value);

    if (cached) {
      return cached;
    }

    const standIn: Function = isClass(value)
      ? value
      : new Proxy(value, {
          apply: (fn, thisArg, args) => {
            const swapped = thisArg === receiver;
            const result = Reflect.apply(fn, swapped ? target : thisArg, args);

            return swapped && result === target ? receiver : result;
          },
          construct: (fn, args, newTarget) =>
            Reflect.construct(fn, args, newTarget === standIn ? fn : newTarget),
        });

    // A stand-in is a proxy, which `reflect-metadata` looks up as an object of
    // its own. A class is handed back as itself and still has its metadata.
    if (standIn !== value) {
      copyMetadata(value, standIn);
    }

    this.calls.set(receiver, standIns.set(value, standIn));

    return standIn;
  }

  /**
   * Writes pass through to the object behind the wrapper, save for the two
   * names the wrapper answers itself.
   *
   * A proxy carrying only a `get` trap still forwards writes, so
   * `wrapper.try = x` defined a real `try` property on the object being stood
   * in front of — unreadable through the wrapper, which resolves that name
   * before the target is reached, visible to everything else holding the same
   * reference, and enough to make a later {@link tryWrap} of it refuse a name
   * this library planted. Reads of those names are intercepted, so writes of
   * them have to be too, or the two directions disagree.
   *
   * The refusal covers a write that would land behind the wrapper: one made on
   * the wrapper itself, or through a proxy standing in front of it. An object
   * inheriting from the wrapper is let through, since the write lands on that
   * object and is read back from there before the wrapper is reached.
   *
   * Everything else is forwarded as an ordinary write, with the receiver
   * `forwarded` settles.
   *
   * @throws if the property is one the wrapper answers, and the write would
   * land behind it
   */
  set(
    target: T,
    property: string,
    value: unknown,
    receiver: Tryable<T, K>,
  ): boolean {
    if (handledNames.includes(property) && !this.inheritsFromWrapper(receiver)) {
      throw refusal(property);
    }

    return Reflect.set(target, property, value, this.forwarded(target, receiver));
  }

  /**
   * Definitions are refused for the same two names, and pass through otherwise.
   *
   * `Object.defineProperty(wrapper, 'try', …)` never reaches the `set` trap,
   * and a definition made on the wrapper always lands on the object behind it —
   * so without this, a name `set` refuses could still be planted by the other
   * route. An object inheriting from the wrapper defines on itself and never
   * arrives here.
   *
   * @throws if the property is one the wrapper answers
   */
  defineProperty(
    target: T,
    property: string | symbol,
    descriptor: PropertyDescriptor,
  ): boolean {
    if (handledNames.includes(property)) {
      throw refusal(String(property));
    }

    return Reflect.defineProperty(target, property, descriptor);
  }

  /**
   * The target, so a builtin's getter or setter sees the object it insists on
   * and `map.size` reads the `Map` — whether the access was made on the wrapper
   * or through a proxy standing in front of it.
   *
   * An object inheriting from the wrapper is the exception, and is left as
   * JavaScript would leave it: a write lands on that object rather than on the
   * target everyone else holding the reference shares, and an inherited getter
   * reads that object. This is where `.try` and an ordinary access part ways.
   * Both use the target for the wrapper itself; only `.try` does for an object
   * inheriting from it.
   */
  override forwarded(target: T, receiver: T): T {
    return this.inheritsFromWrapper(receiver) ? receiver : target;
  }

  /**
   * The target, whatever the access came through. A catcher run against an
   * object that merely inherits from the wrapper would hand a builtin an object
   * it rejects, and every call would come back as the fallback.
   */
  protected override against(target: T): T {
    return target;
  }

  /**
   * Whether the receiver inherits from this wrapper, rather than being the
   * wrapper or something standing in front of it.
   *
   * Asked of the chain rather than by identity. A proxy placed around the
   * wrapper arrives as the receiver as well, and an identity check takes it for
   * an heir; its chain runs through the target's, never through the wrapper.
   */
  private inheritsFromWrapper(receiver: object): boolean {
    return (
      receiver !== this.wrapper &&
      upChain(Object.getPrototypeOf(receiver), (owner) => owner === this.wrapper) !==
        undefined
    );
  }
}

/**
 * Whether a value can be a WeakMap key.
 */
const isObject = (value: unknown): value is object =>
  (typeof value === 'object' && value !== null) || typeof value === 'function';

/**
 * Whether a function is a `class`, which cannot be called and so has nothing a
 * stand-in's `apply` could give it. A class seen through a proxy or a `bind`
 * reads as native code and is not caught here; it gets a stand-in like any
 * other function.
 */
const isClass = (fn: Function): boolean =>
  /^class\b/.test(Function.prototype.toString.call(fn));

/**
 * Whether the target holds the property itself, as a data property that can
 * neither be written nor reconfigured — the one kind a proxy's `get` has to
 * answer with the target's own value.
 */
const isFixed = (target: object, property: string | symbol): boolean => {
  const descriptor = Reflect.getOwnPropertyDescriptor(target, property);

  return (
    descriptor !== undefined &&
    'value' in descriptor &&
    descriptor.writable === false &&
    descriptor.configurable === false
  );
};

/**
 * The refusal both write traps raise for a name the wrapper answers itself.
 *
 * @param property - the name being written
 */
const refusal = (property: string): Error =>
  new Error(
    `[TryError]: The wrapper answers 'try' and 'getTryManager' itself and cannot pass a write of either through. Property '${property}' would be set on the target where nothing could read it back — assign it on the target directly if that is what you mean`,
  );
