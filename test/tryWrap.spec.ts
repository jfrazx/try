import type { TryManager as TryManagerType } from '../src';
import { TryManager } from '../src/manager';
import { tryWrap, TryCatch, Try, CatchError } from '../src';
import type { TryCatchExtension, TryMembers } from '../src';

const boom = Symbol('boom');

describe('tryWrap', () => {
  describe('a namespace object', () => {
    const json = () => tryWrap(JSON, { parse: { returnOnError: {} } });

    it('should leave a direct call throwing', () => {
      expect(() => json().parse('nope')).toThrow(SyntaxError);
    });

    it('should catch through .try', () => {
      expect(json().try.parse('nope')).toEqual({});
    });

    it('should hand back the real value on a successful call', () => {
      expect(json().try.parse('{"a":"b"}')).toEqual({ a: 'b' });
    });

    it('should not hand back the target itself', () => {
      expect(json()).not.toBe(JSON);
    });

    it('should leave the target untouched', () => {
      json();

      expect(() => JSON.parse('nope')).toThrow(SyntaxError);
    });
  });

  /**
   * A builtin with internal slots rejects a Proxy as `this`, and the catcher
   * catches that rejection — so a wrapped `Map` whose catcher ran against the
   * proxy would report every key as a failure, including the ones that are
   * there. The successful call is the guard, not the caught one.
   */
  describe('a builtin with internal slots', () => {
    const wrapped = () =>
      tryWrap(new Map([['a', 1]]), { get: { returnOnError: 'FALLBACK' } });

    it('should hand back the real value on a successful get', () => {
      expect(wrapped().try.get('a')).toBe(1);
    });

    it('should resolve an inherited member off the prototype chain', () => {
      expect(wrapped().try.get('missing')).toBeUndefined();
    });
  });
});

describe('tryWrap on an instance you did not declare', () => {
  class Client {
    constructor(private readonly host: string) {}

    get url(): string {
      if (!this.host) {
        throw new Error('no host configured');
      }

      return `https://${this.host}`;
    }

    fetchUser(id: string): string {
      throw new Error(`no user ${id}`);
    }

    listUsers(): string[] {
      throw new Error('unreachable');
    }
  }

  describe('an inherited accessor', () => {
    it('should resolve off the prototype chain and run against the instance', () => {
      const client = tryWrap(new Client('example.com'), { url: {} });

      expect(client.try.url).toBe('https://example.com');
    });

    it('should catch what the accessor throws', () => {
      const client = tryWrap(new Client(''), {
        url: { returnOnError: 'about:blank' },
      });

      expect(client.try.url).toBe('about:blank');
    });

    it('should leave a direct read throwing', () => {
      const client = tryWrap(new Client(''), { url: {} });

      expect(() => client.url).toThrow('no host configured');
    });
  });

  describe('options', () => {
    it('should keep each member independent', () => {
      const client = tryWrap(new Client('example.com'), {
        fetchUser: { returnOnError: null },
        listUsers: { returnOnError: [] },
      });

      expect(client.try.fetchUser('7')).toBeNull();
      expect(client.try.listUsers()).toEqual([]);
    });

    it('should apply the third argument to every member', () => {
      const seen: string[] = [];

      const client = tryWrap(
        new Client('example.com'),
        { fetchUser: {}, listUsers: {} },
        { runOnError: ({ property }) => void seen.push(property) },
      );

      client.try.fetchUser('7');
      client.try.listUsers();

      expect(seen).toEqual(['fetchUser', 'listUsers']);
    });

    it('should let a member override the third argument', () => {
      const client = tryWrap(
        new Client('example.com'),
        { fetchUser: { runOnError: () => 'member' } },
        { runOnError: () => 'class-wide' },
      );

      expect(client.try.fetchUser('7')).toBe('member');
    });

    /**
     * `runOnError?:` accepts `undefined`, so `runOnError: verbose ? log :
     * undefined` type-checks. Spread as given, it replaced the no-op default —
     * or the third argument's handler — with something the catcher then
     * called, and `.try` threw a `TypeError` while handling the error.
     */
    it('should let an undefined runOnError fall back to the third argument', () => {
      const seen: string[] = [];

      const client = tryWrap(
        new Client('example.com'),
        { fetchUser: { returnOnError: null, runOnError: undefined } },
        { runOnError: ({ property }) => void seen.push(property) },
      );

      expect(client.try.fetchUser('7')).toBeNull();
      expect(seen).toEqual(['fetchUser']);
    });
  });

  describe('a rejected promise', () => {
    class Remote {
      async load(): Promise<string> {
        throw new Error('offline');
      }
    }

    it('should catch the rejection, matching the decorators', async () => {
      const remote = tryWrap(new Remote(), { load: { returnOnError: 'cached' } });

      await expect(remote.try.load()).resolves.toBe('cached');
    });
  });

  describe('two independent wraps of one target', () => {
    it('should give each its own map without either observing the other', () => {
      const client = new Client('example.com');

      const first = tryWrap(client, { fetchUser: { returnOnError: 'first' } });
      const second = tryWrap(client, { listUsers: { returnOnError: ['second'] } });

      expect(first.try.fetchUser('1')).toBe('first');
      expect(second.try.listUsers()).toEqual(['second']);
      expect(first).not.toBe(second);
    });

    it('should leave a member wrapped by the other call off this map', () => {
      const client = new Client('example.com');

      const first = tryWrap(client, { fetchUser: {} });

      tryWrap(client, { listUsers: {} });

      expect(() => (first.try as any).listUsers()).toThrow(
        `[TryError]: Property 'listUsers' does not exist in TryMap`,
      );
    });
  });
});

describe('tryWrap and a target that cannot be written to', () => {
  const build = () =>
    Object.freeze({
      load(): string {
        throw new Error('nope');
      },
    });

  it('should wrap a frozen target', () => {
    const frozen = build();

    expect(tryWrap(frozen, { load: { returnOnError: 'fallback' } }).try.load()).toBe(
      'fallback',
    );
  });

  it('should wrap a sealed target', () => {
    const sealed = Object.seal({
      load(): string {
        throw new Error('nope');
      },
    });

    expect(tryWrap(sealed, { load: { returnOnError: 'fallback' } }).try.load()).toBe(
      'fallback',
    );
  });

  it('should leave the member on the target as it found it', () => {
    const frozen = build();
    const original = frozen.load;

    tryWrap(frozen, { load: {} });

    expect(frozen.load).toBe(original);
    expect(() => frozen.load()).toThrow('nope');
  });
});

describe('tryWrap and the members it exposes', () => {
  it('should reject a key that was never mapped', () => {
    const json = tryWrap(JSON, { parse: {} });

    // the directive is half the assertion: it only compiles while `.try`
    // leaves a member out of its type when the map left it out. The message
    // is what the same access does at runtime.
    expect(() =>
      // @ts-expect-error 'stringify' was never mapped
      json.try.stringify('{}'),
    ).toThrow(`[TryError]: Property 'stringify' does not exist in TryMap`);
  });

  it('should reject an unknown key at compile time', () => {
    // the directive is half the assertion: it only compiles while a key
    // outside `keyof T` is an error. The message is what the same call does
    // at runtime, for anyone reaching this from JavaScript.
    expect(() =>
      // @ts-expect-error 'nope' is not a member of JSON
      tryWrap(JSON, { nope: {} }),
    ).toThrow(
      `[TryError]: Only methods and accessors can be captured. Property 'nope' not supported`,
    );
  });

  it('should reject an unknown key beside a known one at compile time', () => {
    // the map above shares no key with `TryMembers<JSON>`, which the
    // constraint refuses on its own. One real key beside the typo is what
    // gets past it, so this is the case the signature has to answer for.
    expect(() =>
      // @ts-expect-error 'nope' is not a member of JSON
      tryWrap(JSON, { parse: {}, nope: {} }),
    ).toThrow(
      `[TryError]: Only methods and accessors can be captured. Property 'nope' not supported`,
    );
  });

  it('should accept a member map forwarded by a generic caller', () => {
    // compiling is the assertion: the guard against a stray key hands back
    // `unknown` for a map typed `TryMembers<T>`, whose keys provably belong,
    // where a bare `Record` of an `Exclude` over a generic never simplifies
    const forward = <T extends object>(target: T, members: TryMembers<T>) =>
      tryWrap(target, members);

    expect(
      forward(JSON, { parse: { returnOnError: {} } }).try.parse('nope'),
    ).toEqual({});
  });

  it('should keep a map checked with satisfies to the members it names', () => {
    // an annotation would widen the map to every member of JSON; the directive
    // only compiles while `satisfies` leaves it as written
    const members = { parse: { returnOnError: {} } } satisfies TryMembers<JSON>;
    const json = tryWrap(JSON, members);

    expect(json.try.parse('nope')).toEqual({});
    expect(() =>
      // @ts-expect-error 'stringify' was never mapped
      json.try.stringify({}),
    ).toThrow(`Property 'stringify' does not exist in TryMap`);
  });

  it('should expose getTryManager on the wrapped object', () => {
    const json = tryWrap(JSON, { parse: {} });

    const manager: TryManagerType<JSON, 'parse'> = json.getTryManager();

    expect(manager).toBeInstanceOf(TryManager);
  });
});

/**
 * The member map only takes keys the type of the target names. When the type is
 * wrong about what is there — an under-declared `.d.ts`, an untyped object —
 * the caller widens the target to say what is, and the map and `.try` follow
 * the widened type with every check intact. Issue #43.
 */
describe('tryWrap and a member the type does not declare', () => {
  // cspell:ignore recnnect
  class Sdk {
    connect(): string {
      return 'connected';
    }
  }

  // what a hand-written `.d.ts` might leave out: the member is there at
  // runtime, but `Sdk` does not declare it
  const sdk = Object.assign(new Sdk(), {
    reconnect(delay: number): string {
      throw new Error(`no route after ${delay}ms`);
    },
  }) as Sdk;

  type ActualSdk = Sdk & { reconnect(delay: number): string };

  it('should refuse the member against the declared type', () => {
    // the directive only compiles while the boundary holds: the widened
    // target below is the way past it, not a looser map
    expect(() =>
      // @ts-expect-error `reconnect` is not declared on Sdk
      tryWrap(sdk, { reconnect: {} }),
    ).not.toThrow();
  });

  it('should reach the member through a widened target, typed from the widening', () => {
    const client = tryWrap(sdk as ActualSdk, {
      reconnect: { returnOnError: 'offline' },
    });

    const result: string = client.try.reconnect(100);

    expect(result).toBe('offline');
    expect(() => client.reconnect(100)).toThrow('no route after 100ms');
    expect(client.connect()).toBe('connected');
  });

  it('should still refuse a typo beside the widened member', () => {
    expect(() =>
      // @ts-expect-error `recnnect` is a typo
      tryWrap(sdk as ActualSdk, { reconnect: {}, recnnect: {} }),
    ).toThrow(`Property 'recnnect' not supported`);
  });

  it('should still leave an unmapped member out of .try', () => {
    const client = tryWrap(sdk as ActualSdk, { reconnect: {} });

    expect(() =>
      // @ts-expect-error `connect` was not mapped
      client.try.connect(),
    ).toThrow(`Property 'connect' does not exist in TryMap`);
  });

  it('should reach a member of an object typed only as object', () => {
    const untyped: object = {
      parse(raw: string): unknown {
        return JSON.parse(raw);
      },
    };

    const parser = tryWrap(untyped as { parse(raw: string): unknown }, {
      parse: { returnOnError: null },
    });

    expect(parser.try.parse('nope')).toBeNull();
    expect(parser.try.parse('[1]')).toEqual([1]);
  });

  it('should leave a private member unreachable from the types', () => {
    class Guarded {
      private secret(): string {
        throw new Error('secret');
      }

      open(): string {
        return this.secret();
      }
    }

    // an intersection naming the private member does not make it public:
    // TypeScript reduces the whole type to never, so widening is no way to it
    type Widened = Guarded & { secret(): string };
    const collapsed: [Widened] extends [never] ? true : false = true;

    // only the types are pinned: the call is compiled but never run, since
    // what the runtime makes of a map naming the member is not promised
    const unreachable = () =>
      // @ts-expect-error `secret` is private
      tryWrap(new Guarded(), { secret: {} });
    void unreachable;

    expect(collapsed).toBe(true);
    expect(() => new Guarded().open()).toThrow('secret');
  });

  it('should reach a protected member through an intersection that redeclares it', () => {
    class Guarded {
      protected secret(): string {
        return 'open';
      }
    }

    const wrapped = tryWrap(new Guarded() as Guarded & { secret(): string }, {
      secret: {},
    });

    expect(wrapped.try.secret()).toBe('open');
  });
});

/**
 * Classification is a runtime matter: a getter and a data property have the
 * same type, so the member map cannot exclude one. All three rejections are
 * pinned together because the messages differ by what the descriptor turned out
 * to be, and only one of the three can arrive through a decorator.
 */
describe('tryWrap and a member that cannot be wrapped', () => {
  it('should reject a data property for holding a value it cannot wrap', () => {
    const target = { config: 1 };

    expect(() => tryWrap(target, { config: {} })).toThrow(
      `[TryError]: Only methods and getters can be captured. Property 'config' holds a value that is not a function`,
    );
  });

  it('should reject a setter with no getter', () => {
    const target = {
      set thing(_value: string) {},
    };

    expect(() => tryWrap(target, { thing: {} })).toThrow(
      `[TryError]: Only methods and getters can be captured. Property 'thing' has no value or getter to wrap`,
    );
  });

  it('should reject a member the target does not actually have', () => {
    const target = {} as { load(): string };

    expect(() => tryWrap(target, { load: {} })).toThrow(
      `[TryError]: Only methods and accessors can be captured. Property 'load' not supported`,
    );
  });
});

/**
 * A type declaring `toString`, as `Date`, `URL` and many a class do, put that
 * key in the member map's type, and TypeScript checks an object literal against
 * it with the literal's own inherited `toString` — which is not an options
 * object. No map for such a type compiled, whatever member it named.
 */
describe('tryWrap and a type declaring a member Object also has', () => {
  it('should wrap a member of a type that declares toString', () => {
    const date = tryWrap(new Date(0), { getTime: {} });

    expect(date.try.getTime()).toBe(0);
  });

  it('should reject the shared member beside a real one at compile time', () => {
    // one real key is what gets a literal past the constraint, so this is the
    // case the signature's guard has to answer for, as with a typo
    expect(() =>
      // @ts-expect-error the .try map answers toString itself
      tryWrap(new Date(0), { getTime: {}, toString: {} }),
    ).toThrow(`Property 'toString' shares a name with one and would never catch`);
  });
});

/**
 * `try` and `getTryManager` are resolved by the wrapper before anything is
 * forwarded to the target, so a target declaring either one has that member
 * quietly replaced. The author of a decorated class can rename theirs; whoever
 * was handed an SDK client cannot, which is why this is refused rather than
 * documented.
 */
describe('tryWrap and a target that already uses the names it needs', () => {
  const load = () => {
    throw new Error('nope');
  };

  it('should reject a target with its own try member', () => {
    const target = { load, try: () => 'mine' };

    expect(() => tryWrap(target, { load: {} })).toThrow(
      `[TryError]: tryWrap resolves 'try' and 'getTryManager' before the target sees them. Property 'try' is declared on the target and would be unreachable through the wrapper — reach it on the target itself, or wrap an object that does not declare it`,
    );
  });

  it('should reject a target with its own getTryManager member', () => {
    const target = { load, getTryManager: () => 'mine' };

    expect(() => tryWrap(target, { load: {} })).toThrow(
      `Property 'getTryManager' is declared on the target`,
    );
  });

  it('should reject a target that inherits the name rather than owning it', () => {
    class Base {
      try(): string {
        return 'mine';
      }
    }

    class Client extends Base {
      load(): string {
        throw new Error('nope');
      }
    }

    expect(() => tryWrap(new Client(), { load: {} })).toThrow(
      `Property 'try' is declared on the target`,
    );
  });
});

/**
 * Two wraps of the same raw target are fine — nothing is written to it, so
 * neither can affect the other. Wrapping a wrapper is not: the outer catchers
 * would run against the inner proxy, which is the incompatible-receiver failure
 * the raw-receiver decision exists to prevent, arriving silently and only for
 * builtins.
 */
describe('tryWrap on something already wrapped', () => {
  it('should reject a target it wrapped itself', () => {
    const wrapped = tryWrap(
      {
        load(): string {
          throw new Error('nope');
        },
      },
      { load: {} },
    );

    expect(() => tryWrap(wrapped, { load: {} })).toThrow(
      `[TryError]: tryWrap cannot wrap an object that is already wrapped, or one that inherits from a wrapper. The outer catchers would run against the inner wrapper rather than the target, which a builtin rejects as an incompatible receiver — wrap the original target once, with every member it needs`,
    );
  });

  it('should reject a decorated instance, which is already wrapped', () => {
    @TryCatch<Decorated>()
    class Decorated {
      @Try<Decorated>()
      load(): string {
        throw new Error('nope');
      }
    }

    expect(() => tryWrap(new Decorated(), { load: {} })).toThrow(
      `[TryError]: tryWrap cannot wrap an object that is already wrapped, or one that inherits from a wrapper.`,
    );
  });

  /**
   * The member is found by walking up from the target, so an inner wrapper
   * standing in the chain is walked straight through: registration lands on
   * whatever declared the member, and the catcher then runs it against an
   * object that is not the one the inner wrapper stands in front of. Checking
   * the target alone let that through.
   */
  it('should reject a target that inherits from a wrapper', () => {
    const inner = tryWrap(new Map<string, number>([['a', 1]]), { get: {} });

    expect(() =>
      tryWrap(Object.create(inner) as Map<string, number>, {
        get: { returnOnError: 'FALLBACK' },
      }),
    ).toThrow(`or one that inherits from a wrapper`);
  });

  /**
   * Documents a limitation, not a guarantee. A proxy placed in front of a
   * wrapper is neither the wrapper nor anything inheriting from it, and nothing
   * portable tells it from any other proxy, so it is accepted. The catchers
   * then run against that proxy, which fails because of the proxy rather than
   * the nesting: one in front of a bare `Map` comes back the same way.
   */
  it('should not see through a proxy placed in front of a wrapper', () => {
    const inner = tryWrap(new Map([['a', 1]]), { get: {} });
    const nested = tryWrap(new Proxy(inner, {}), {
      get: { returnOnError: 'FALLBACK' },
    });
    const bare = tryWrap(new Proxy(new Map([['a', 1]]), {}), {
      get: { returnOnError: 'FALLBACK' },
    });

    expect(nested.try.get('a')).toBe('FALLBACK');
    expect(bare.try.get('a')).toBe('FALLBACK');
  });
});

/**
 * `.try` resolves its own members before any catcher, so a member sharing a
 * name with one is answered by the map and never catches. The decorators leave
 * this documented — issue #34 — because a class can rename its member and
 * refusing would reject classes that work today. Nothing can be renamed on
 * somebody else's object, and the whole member list is here before anything has
 * run, so it is refused instead of returning a plausible wrong answer.
 */
describe('tryWrap and a member the try map answers itself', () => {
  it('should reject a member named after one of Object.prototype', () => {
    const target = {
      toString(): string {
        throw new Error('boom');
      },
    };

    // the directive is half the assertion: the map's type leaves out the names
    // `Object` declares, so this is refused before it runs as well as when it
    // does. The message is what JavaScript gets.
    expect(() =>
      // @ts-expect-error the .try map answers toString itself
      tryWrap(target, { toString: { returnOnError: 'caught' } }),
    ).toThrow(
      `[TryError]: The try map answers its own members before any catcher. Property 'toString' shares a name with one and would never catch — reach it on the target itself`,
    );
  });

  it("should reject a member named after one of the map's own", () => {
    const target = {
      getTryCatcher(): string {
        throw new Error('boom');
      },
    };

    expect(() => tryWrap(target, { getTryCatcher: {} })).toThrow(
      `Property 'getTryCatcher' shares a name with one and would never catch`,
    );
  });

  /**
   * The contrast that says why the refusal above lives here and not in the
   * registration every path shares. A decorated class reaches the same
   * shadowing and is left with it: the author can rename the member, and
   * refusing would reject classes that work today, however oddly. Pinned so
   * that closing issue #34 has to come past this test.
   */
  it('should leave a decorated class shadowed rather than refuse it', () => {
    interface Shadowed extends TryCatchExtension<Shadowed, 'toString'> {}

    @TryCatch<Shadowed>()
    class Shadowed {
      @Try<Shadowed>({ returnOnError: 'caught' })
      toString(): string {
        throw new Error('boom');
      }
    }

    expect(new Shadowed().try.toString()).toBe('[object Object]');
  });

  it('should leave an ordinary member alone', () => {
    const target = {
      load(): string {
        throw new Error('nope');
      },
    };

    expect(tryWrap(target, { load: { returnOnError: 'caught' } }).try.load()).toBe(
      'caught',
    );
  });
});

/**
 * A member `@CatchError` already catches answers every call itself and yields
 * its own fallback, so nothing ever reaches a catcher built around it. The
 * registration refuses it either way; this is about the message, which
 * otherwise names decorators the caller never applied.
 */
describe('tryWrap and a member already caught by @CatchError', () => {
  it('should refuse it in its own terms', () => {
    class Service {
      @CatchError({ returnOnError: 'inner' })
      load(): string {
        throw new Error('nope');
      }
    }

    expect(() =>
      tryWrap(new Service(), { load: { returnOnError: 'outer' } }),
    ).toThrow(
      `[TryError]: tryWrap cannot wrap a member @CatchError already catches. Property 'load' catches on its own, so it never throws and the options given here would never be reached`,
    );
  });
});

/**
 * A proxy carrying only a `get` trap still forwards writes, so assigning `try`
 * through the wrapper defined a real `try` property on the target: unreadable
 * through the wrapper, visible to everything else holding the reference, and
 * enough to make a later wrap refuse a name this library planted.
 */
describe('tryWrap and a write through the wrapper', () => {
  const build = () => {
    const target: Record<string, any> = {
      load(): string {
        throw new Error('nope');
      },
    };

    return { target, wrapped: tryWrap(target, { load: {} }) as any };
  };

  it('should refuse a write to try and leave the target alone', () => {
    const { target, wrapped } = build();

    expect(() => {
      wrapped.try = 'clobber';
    }).toThrow(
      `[TryError]: The wrapper answers 'try' and 'getTryManager' itself and cannot pass a write of either through. Property 'try' would be set on the target where nothing could read it back — assign it on the target directly if that is what you mean`,
    );

    expect('try' in target).toBe(false);
  });

  it('should refuse a write to getTryManager', () => {
    const { target, wrapped } = build();

    expect(() => {
      wrapped.getTryManager = 'clobber';
    }).toThrow(`Property 'getTryManager' would be set on the target`);

    expect('getTryManager' in target).toBe(false);
  });

  it('should pass an ordinary write through to the target', () => {
    const { target, wrapped } = build();

    wrapped.label = 'set through the wrapper';

    expect(target.label).toBe('set through the wrapper');
    expect(wrapped.label).toBe('set through the wrapper');
  });

  /**
   * An object inheriting from the wrapper reaches the `set` trap for any name
   * it does not own yet. Forwarding that with the target as receiver put the
   * write on the target, where everything else holding the reference could see
   * it, which is the leak this trap exists to prevent.
   */
  it('should leave a write through an inheriting object on that object', () => {
    const { target, wrapped } = build();
    const heir = Object.create(wrapped);

    heir.label = 'set on the heir';

    expect(Object.hasOwn(heir, 'label')).toBe(true);
    expect('label' in target).toBe(false);
  });

  it('should let an inheriting object own a try of its own', () => {
    const { target, wrapped } = build();
    const heir = Object.create(wrapped);

    // it lands on the heir and is read back from there, before the wrapper is
    // ever reached, so nothing about it is unreadable or shared
    heir.try = 'the heir owns this';

    expect(heir.try).toBe('the heir owns this');
    expect('try' in target).toBe(false);
  });

  /**
   * A definition never reaches the `set` trap, and one made on the wrapper
   * always lands on the target — so without a trap of its own, the name `set`
   * refuses could be planted by the other route.
   */
  it('should refuse to define try through the wrapper', () => {
    const { target, wrapped } = build();

    expect(() =>
      Object.defineProperty(wrapped, 'try', { value: 'x', configurable: true }),
    ).toThrow(`Property 'try' would be set on the target`);

    expect('try' in target).toBe(false);
  });

  it('should pass an ordinary definition through to the target', () => {
    const { target, wrapped } = build();

    Object.defineProperty(wrapped, 'label', { value: 'defined', enumerable: true });

    expect(target.label).toBe('defined');
  });

  it('should read an inherited getter against the object reading it', () => {
    const target = {
      name: 'target',
      get label(): string {
        return this.name;
      },
    };
    const heir = Object.create(tryWrap(target, { label: {} }), {
      name: { value: 'heir' },
    });

    expect(heir.label).toBe('heir');
  });

  /**
   * Where `.try` and an ordinary access part ways. Both use the target for the
   * wrapper itself; only `.try` does for an object inheriting from it, since a
   * catcher run against that object would hand a builtin the one it rejects.
   */
  it('should run .try on an inheriting object against the target', () => {
    const target = {
      name: 'target',
      ident(): string {
        return this.name;
      },
    };
    const heir = Object.create(tryWrap(target, { ident: {} }), {
      name: { value: 'heir' },
    });

    expect(heir.try.ident()).toBe('target');
    expect(heir.ident()).toBe('heir');
  });
});

/**
 * Optional call syntax guards `null` and `undefined` alone, so an ordinary
 * object carrying a `catch` key threw a `TypeError` from inside the catcher,
 * which the catcher's own try block then caught: a successful call came back as
 * the fallback, with `runOnError` fired on an error nothing raised. Nothing
 * about parsed data is under the caller's control, which is what makes it
 * reachable here rather than merely possible.
 */
describe('tryWrap and a returned value carrying a catch key', () => {
  it('should hand back the value rather than catch it', () => {
    const errors: string[] = [];

    const wrapped = tryWrap(
      {
        load(): unknown {
          return { catch: 'not a function', data: 7 };
        },
      },
      {
        load: {
          returnOnError: 'FALLBACK',
          runOnError: ({ error }) => void errors.push(error.message),
        },
      },
    );

    expect(wrapped.try.load()).toEqual({ catch: 'not a function', data: 7 });
    expect(errors).toEqual([]);
  });

  it('should parse a payload with a catch key', () => {
    const json = tryWrap(JSON, { parse: { returnOnError: 'FALLBACK' } });

    expect(json.try.parse('{"catch":1,"a":2}')).toEqual({ catch: 1, a: 2 });
  });

  it('should still catch a rejected promise', async () => {
    const wrapped = tryWrap(
      {
        load(): Promise<string> {
          return Promise.reject(new Error('nope'));
        },
      },
      { load: { returnOnError: 'caught' } },
    );

    await expect(wrapped.try.load()).resolves.toBe('caught');
  });
});

describe('tryWrap and a symbol-named member', () => {
  it('should register it like any other', () => {
    const target = {
      [boom](): string {
        throw new Error('boom');
      },
    };

    const wrapped = tryWrap(target, { [boom]: { returnOnError: 'caught' } });

    expect(wrapped.try[boom]()).toBe('caught');
  });
});

/**
 * A read or write made on the wrapper itself is forwarded with the target as
 * its receiver, so a builtin's own getter or setter sees the object it insists
 * on. Forwarding the wrapper instead threw `incompatible receiver` on a plain
 * `map.size`, with nothing there to catch it, though `size` was never mapped.
 */
describe('a read or write through a wrapped builtin', () => {
  it('should read an accessor against the target', () => {
    const map = tryWrap(new Map([['a', 1]]), { get: {} });

    expect(map.size).toBe(1);
  });

  /**
   * A proxy placed around the wrapper — a logging proxy, a reactive store —
   * arrives as the receiver too. It stands in front of the wrapper rather than
   * inheriting from it, so it is forwarded the same way the wrapper is.
   */
  it('should read an accessor through a proxy standing in front of the wrapper', () => {
    const outer = new Proxy(tryWrap(new Map([['a', 1]]), { get: {} }), {});

    expect(outer.size).toBe(1);
  });

  it('should catch through a proxy standing in front of the wrapper', () => {
    const outer = new Proxy(tryWrap(new Map([['a', 1]]), { get: {} }), {});

    expect(outer.try.get('a')).toBe(1);
  });

  it('should write through an accessor against the target', () => {
    const url = tryWrap(new URL('https://example.com/a'), { toJSON: {} });

    url.pathname = '/b';

    expect(url.pathname).toBe('/b');
    expect(url.try.toJSON()).toBe('https://example.com/b');
  });
});

/**
 * A direct call runs against the target, so `map.get('a')` works where it
 * threw on the receiver before — issue #57.
 *
 * `this` inside a direct call is the wrapper, whatever the access handed back,
 * and a builtin or a `#private` field rejects that. The raw-mode handler hands
 * a function back behind a proxy whose call swaps the wrapper for the target.
 * Only this handler can: the decorator's members need `this` to stay the proxy
 * so that a call inside one is caught too, which is why that path is untouched.
 *
 * The swap is narrow on purpose. A receiver other than the wrapper is honoured,
 * and a method returning `this` hands back the target, so chain off the wrapper
 * rather than off a result.
 */
describe('a direct call through a wrapped builtin', () => {
  it('should run a mapped method against the target', () => {
    const map = tryWrap(new Map([['a', 1]]), { get: {} });

    expect(map.get('a')).toBe(1);
    expect(map.try.get('a')).toBe(1);
  });

  it('should run an unmapped method against the target', () => {
    expect(tryWrap(new Map([['a', 1]]), { get: {} }).has('a')).toBe(true);
  });

  it('should still throw what the original throws from a mapped member', () => {
    const date = tryWrap(new Date(NaN), { toISOString: {} });

    expect(() => date.toISOString()).toThrow(RangeError);
  });

  it('should run a method using #private fields', () => {
    class Sdk {
      #key = 'key';

      send(): string {
        return this.#key;
      }
    }

    const sdk = tryWrap(new Sdk(), { send: {} });

    expect(sdk.send()).toBe('key');
    expect(sdk.try.send()).toBe('key');
  });

  it('should resolve await on a wrapped promise', async () => {
    const promise = tryWrap(Promise.resolve(7), { then: {} } as any);

    await expect(promise).resolves.toBe(7);
    await expect(promise.then((value: number) => value + 1)).resolves.toBe(8);
  });

  it('should honour an explicit receiver', () => {
    const map = tryWrap(new Map([['a', 1]]), { get: {} });

    expect(map.get.call(new Map([['a', 9]]), 'a')).toBe(9);
  });

  it('should run a call made through a proxy in front of the wrapper against the target', () => {
    const store = new Proxy(tryWrap(new Map([['a', 1]]), { get: {} }), {});

    expect(store.get('a')).toBe(1);
  });

  it('should leave an object inheriting from the wrapper as the receiver', () => {
    const heir = Object.create(tryWrap(new Map([['a', 1]]), { get: {} }));

    expect(() => heir.get('a')).toThrow('incompatible receiver');
  });

  it('should hand back the same function on every read, keeping name and length', () => {
    const map = tryWrap(new Map(), { get: {} });

    expect(map.get).toBe(map.get);
    expect(map.get).not.toBe(Map.prototype.get);
    expect([map.get.name, map.get.length]).toEqual(['get', 1]);
  });

  it('should leave constructor as the original', () => {
    expect(tryWrap(new Map(), { get: {} }).constructor).toBe(Map);
  });

  it('should iterate', () => {
    expect([...tryWrap(new Map([['a', 1]]), { get: {} })]).toEqual([['a', 1]]);
  });

  /**
   * A proxy's `get` has to report a non-writable, non-configurable own property
   * as it is, so a frozen object's own function cannot be swapped.
   */
  it("should read a frozen object's own method as the original, mapped or not", () => {
    const method = function () {
      return 1;
    };
    const frozen = tryWrap(Object.freeze({ f: method, g: method }), { f: {} });

    expect(frozen.f).toBe(method);
    expect(frozen.g).toBe(method);
    expect(frozen.f()).toBe(1);
    expect(frozen.g()).toBe(1);
  });

  it('should still swap a prototype method of a frozen object', () => {
    const map = tryWrap(Object.freeze(new Map([['a', 1]])), { get: {} });

    expect(map.get('a')).toBe(1);
  });

  it('should read through a receiver that is not an object', () => {
    const map = tryWrap(new Map([['a', 1]]), { get: {} });

    expect(Reflect.get(map, 'get', 42)).toBe(Map.prototype.get);
  });

  /**
   * Before the swap, `this` on a direct call was the wrapper, so a method
   * returning `this` handed the wrapper back. The swap keeps that, so a fluent
   * chain stays on the wrapper.
   */
  it('should hand back the wrapper from a method returning this', () => {
    const map = tryWrap(new Map(), { get: {} });

    expect(map.set('a', 1)).toBe(map);
    expect(map.set('b', 2).try.get('b')).toBe(2);
  });

  it('should hand back the wrapper from a plain class method returning this', () => {
    class Counter {
      n = 0;

      inc(): this {
        this.n++;

        return this;
      }
    }

    const counter = tryWrap(new Counter(), { inc: {} });

    expect(counter.inc()).toBe(counter);
    expect(counter.inc().try.inc().n).toBe(3);
  });

  it('should hand back the proxy in front of the wrapper from a method returning this', () => {
    const store = new Proxy(tryWrap(new Map(), { get: {} }), {});

    expect(store.set('a', 1)).toBe(store);
  });

  /**
   * A class cannot be called, so a stand-in would give it nothing, and would
   * cost it `this` in its statics and `new.target` on construction.
   */
  it('should hand back a class read through the wrapper as the original', () => {
    class Keyed {
      static #n = 1;

      static get(): number {
        return this.#n;
      }
    }

    const ns = tryWrap({ Keyed }, {});

    expect(ns.Keyed).toBe(Keyed);
    expect(ns.Keyed.get()).toBe(1);
  });

  it('should construct a plain constructor function read through the wrapper with itself as new.target', () => {
    function Plain(this: object) {
      if (new.target !== Plain) {
        throw new TypeError('new.target');
      }
    }

    const ns = tryWrap({ Plain }, {});

    expect(new (ns.Plain as any)()).toBeInstanceOf(Plain);
  });

  it('should keep a subclass as new.target when extending a constructor read through the wrapper', () => {
    function Plain(this: { seen?: unknown }) {
      this.seen = new.target;
    }

    const Base = tryWrap({ Plain }, {}).Plain as any;

    class Sub extends Base {}

    expect(new Sub().seen).toBe(Sub);
  });
});

/**
 * A bound function has no `prototype`, so the original's `instanceof` answers
 * through `Function.prototype[Symbol.hasInstance]`, a method that checks its
 * receiver. Read through the wrapper that call used to fail — issue #86.
 */
describe('instanceof against a tryWrap wrapper', () => {
  it('should answer for a bound function as the original does', () => {
    function F() {}

    const B = F.bind(null);
    const x = new (B as any)();

    expect(x instanceof (tryWrap(B, {}) as any)).toBe(x instanceof B);
  });

  it("should keep a class's own static Symbol.hasInstance", () => {
    class H {
      static [Symbol.hasInstance](value: unknown) {
        return value === 42;
      }
    }

    expect((42 as any) instanceof (tryWrap(H, {}) as any)).toBe(true);
    expect({} instanceof (tryWrap(H, {}) as any)).toBe(false);
  });

  it('should leave an unbound class as it is', () => {
    class C {}

    expect(new C() instanceof (tryWrap(C, {}) as any)).toBe(true);
  });
});

/**
 * The class form of a wrap is `tryClass`. `tryWrap` on a class keeps doing what
 * it did before that existed: it wraps the class object, whose own members are
 * its statics.
 */
describe("tryWrap on a class's statics", () => {
  class WithStatic {
    static make(): WithStatic {
      throw new Error('static');
    }
  }

  it('should catch a static through .try', () => {
    expect(tryWrap(WithStatic, { make: {} }).try.make()).toBeNull();
  });

  it('should leave the result constructible as the original', () => {
    const Wrapped = tryWrap(WithStatic, { make: {} });

    expect(new Wrapped()).toBeInstanceOf(WithStatic);
  });

  it('should construct with the wrapper as new.target, its .try included', () => {
    let seen: any;

    class Recording {
      static make(): Recording {
        throw new Error('static');
      }

      constructor() {
        seen = new.target;
      }
    }

    const Wrapped = tryWrap(Recording, { make: {} });

    void new Wrapped();

    expect(seen).toBe(Wrapped);
    expect(seen.try.make()).toBeNull();
  });
});
