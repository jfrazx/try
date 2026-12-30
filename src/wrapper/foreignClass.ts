import { rejectReservedNames, rejectWithoutPrototype } from '../foreign';
import type { TryManager } from '../manager';
import { copyMetadata } from '../metadata';
import { TryClassWrapper } from './index';
import { equip } from './equip';

/**
 * Internal. Proxy handler behind {@link tryClass}: the class form of a wrapper,
 * for a class nothing decorated.
 *
 * It stands where {@link TryClassWrapper} stands for `@TryCatch` — a proxy over
 * the class whose `construct` trap equips each instance — but owes nothing to
 * a decorator queue. Its members come from a map resolved against the
 * prototype of the class being constructed, and each instance carries its
 * `.try` itself rather than being handed out behind a proxy.
 */
export class ForeignClassWrapper<T extends Function> implements ProxyHandler<T> {
  /**
   * The manager for each prototype an instance is built on through this proxy:
   * the class's own, filed as the proxy is built, and each subclass's, filed
   * the first time one is constructed.
   *
   * Keyed by the prototype rather than the class, since the prototype is all a
   * manager is resolved against. A class standing in front of another — a
   * `tryWrap` of the result, arriving as `newTarget` — reads the same
   * `prototype` and so finds the same manager, without anything rewriting the
   * `new.target` its constructor sees.
   *
   * Weak, so a subclass created per request, per tenant or per test leaves
   * nothing behind once it is unreachable.
   */
  private readonly managers = new WeakMap<object, TryManager<any, any>>();

  private constructor(
    private readonly buildManager: (prototype: object) => TryManager<any, any>,
  ) {}

  /**
   * Builds the instance and equips it with the manager for the class actually
   * being constructed.
   *
   * Outside a decorated construction, the manager is settled before the
   * constructor runs, so a subclass the map cannot be resolved against is
   * refused without constructing anything.
   *
   * While a decorated class is building an instance for `newTarget`, this
   * cannot know whether the instance is the one `super()` builds, which the
   * decorator equips itself, or one the constructor built before it. It builds
   * the instance bare and hands it to the decorator's construction to equip
   * if it turns out to be the latter. Whether one is constructing is asked of
   * what is running, not read off the chain: the decorator may stand anywhere
   * between `newTarget` and this proxy, and a class merely named as `newTarget`
   * through `Reflect.construct` runs no trap but this one.
   *
   * The manager is resolved only once the decorator's construction returns,
   * not here, and only for an instance left over. A subclass the map cannot be
   * resolved against, which the decorator accepts (one overriding a mapped
   * member with `@CatchError`, say), still constructs: an instance that cannot
   * be equipped is left bare rather than failing a construction whose
   * constructor has already run. The resolved manager answers for what
   * `tryClass` mapped and not the decorator's `@Try` members, as it would
   * without the decorator.
   *
   * A locked instance goes behind the raw-mode proxy as everywhere else, and
   * the reference the constructor kept stays bare.
   *
   * Whether the class being constructed is a subclass is settled by its
   * prototype against the wrapped class's, the same comparison the managers are
   * keyed by, so a `tryWrap` of the result used as the class is not mistaken for
   * one. The wrapped class's is read now rather than kept, since a plain
   * function's `prototype` can be reassigned after the wrap.
   *
   * A front built for a subclass keeps the proxy as `this` on a direct call:
   * its private state is split across two objects, and swapping would trade
   * one failing call for another. See
   * {@link https://github.com/jfrazx/try/issues/78 | issue #78}.
   */
  construct(target: T, args: any[], newTarget: Function): object {
    const swapCalls = newTarget.prototype === target.prototype;

    if (TryClassWrapper.isConstructing(newTarget)) {
      const instance = Reflect.construct(target, args, newTarget);

      TryClassWrapper.defer(instance, () => {
        try {
          void equip(instance, this.resolve(newTarget), swapCalls);
        } catch {
          // Left bare, as it was before deferred equipping: the decorator
          // accepted this subclass, and the constructor has already run.
        }
      });

      return instance;
    }

    const manager = this.resolve(newTarget);

    return equip(Reflect.construct(target, args, newTarget), manager, swapCalls);
  }

  /**
   * The manager for the class being constructed, resolved against its own
   * prototype the first time it is constructed.
   *
   * A subclass has to be resolved for itself. A catcher keeps the member it
   * was built around, so a subclass sharing the base's manager would have
   * `.try.connect()` run the base's `connect` while a direct call ran its own
   * override — the two paths disagreeing about which code a call runs. Resolved
   * against the subclass's prototype, each mapped member is found where that
   * class declares it, which is where a direct call finds it too.
   *
   * `new Wrapped()` passes the proxy as `newTarget`, not the class behind it;
   * both read the same `prototype`, which is why the class's own manager is
   * filed as the proxy is built.
   *
   * @throws if the subclass has no prototype, declares `try` or
   * `getTryManager`, or the map cannot be resolved against its prototype
   */
  private resolve(newTarget: Function): TryManager<any, any> {
    return this.managers.get(newTarget.prototype) ?? this.file(newTarget);
  }

  /**
   * Resolves the member map against a class's prototype and files the result
   * under that prototype.
   *
   * The class is checked for the names `.try` needs as it is resolved. The
   * proxy's check is the wrap's own; a subclass was declared after the wrap,
   * so nothing else has seen it.
   *
   * @throws if the class has no prototype, declares `try` or `getTryManager`,
   * or the map cannot be resolved against its prototype
   */
  private file(klass: Function): TryManager<any, any> {
    rejectWithoutPrototype(klass);
    rejectReservedNames('tryClass', klass.prototype);

    const manager = this.buildManager(klass.prototype);

    this.managers.set(klass.prototype, manager);

    return manager;
  }

  /**
   * Builds the proxy, resolving the member map against the class's own
   * prototype before anything is constructed.
   *
   * Resolving here rather than at first construction is what makes a bad map —
   * a typo the types missed, a member that is a plain value — fail where
   * `tryClass` was called, not at some later `new` far from it.
   *
   * The proxy is recorded as a wrapped class, so `@TryCatch` on a subclass
   * finds the members mapped here, and a second wrap of anything extending it
   * is refused.
   *
   * @param klass - the class to stand in front of
   * @param buildManager - registers the member map against a prototype
   * @returns the proxy standing in for the class
   * @throws if the class has no prototype, declares `try` or `getTryManager`,
   * or the map cannot be resolved against its prototype
   */
  static wrap<T extends Function>(
    klass: T,
    buildManager: (prototype: object) => TryManager<any, any>,
  ): T {
    const handler = new ForeignClassWrapper<T>(buildManager);
    const wrapper = new Proxy(klass, handler);

    copyMetadata(klass, wrapper);
    TryClassWrapper.record(wrapper, handler.file(wrapper));

    return wrapper;
  }
}
