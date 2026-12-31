import type { TryCatchExtension, TryOptions } from '../src';
import { TryCatch, Try, Catch, tryClass, tryWrap } from '../src';

/**
 * A getter that caches its result by redefining itself on the object. After the
 * first run the object holds a plain value, which is what a direct read hands
 * back, so `.try` has to hand it back too rather than run the getter again.
 */
const cache = <V>(owner: object, value: V): V => {
  Object.defineProperty(owner, 'users', { value });

  return value;
};

interface Reader {
  try: { readonly users: unknown };
}

const paths: [string, (load: () => unknown, options: TryOptions) => Reader][] = [
  [
    '@Try',
    (load, options) => {
      interface Store extends TryCatchExtension<Store, 'users'> {}

      @TryCatch<Store>()
      class Store {
        @Try(options)
        get users(): unknown {
          return cache(this, load());
        }
      }

      return new Store();
    },
  ],
  [
    'tryWrap',
    (load, options) => {
      class Store {
        get users(): unknown {
          return cache(this, load());
        }
      }

      return tryWrap(new Store(), { users: options });
    },
  ],
  [
    'tryClass',
    (load, options) => {
      class Store {
        get users(): unknown {
          return cache(this, load());
        }
      }

      return new (tryClass(Store, { users: options }))();
    },
  ],
];

describe('a getter that replaced itself', () => {
  describe.each(paths)('through .try with %s', (_path, build) => {
    it('should hand back the stored value', () => {
      const load = jest.fn(() => ['ada']);
      const runOnError = jest.fn();
      const store = build(load, { runOnError });
      const first = store.try.users;

      expect(store.try.users).toBe(first);
      expect(first).toEqual(['ada']);
      expect(load).toHaveBeenCalledTimes(1);
      expect(runOnError).not.toHaveBeenCalled();
    });

    it('should hand back a stored undefined', () => {
      const load = jest.fn(() => undefined);
      const runOnError = jest.fn();
      const store = build(load, { runOnError });

      expect(store.try.users).toBeUndefined();
      expect(store.try.users).toBeUndefined();
      expect(load).toHaveBeenCalledTimes(1);
      expect(runOnError).not.toHaveBeenCalled();
    });

    it('should still catch a stored promise that rejects', async () => {
      const load = jest.fn(() => {
        const users = Promise.reject(new Error('unreachable'));

        // a second run would fail to store its promise and drop it, which
        // ends the whole test run rather than failing this test
        users.catch(() => {});

        return users;
      });
      const runOnError = jest.fn();
      const store = build(load, { runOnError });

      await expect(store.try.users).resolves.toBeNull();
      await expect(store.try.users).resolves.toBeNull();
      expect(runOnError).toHaveBeenCalledTimes(2);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('should still catch a getter that throws, on every read', () => {
      const runOnError = jest.fn();
      const store = build(
        () => {
          throw new Error('unreachable');
        },
        { runOnError },
      );

      expect(store.try.users).toBeNull();
      expect(store.try.users).toBeNull();
      expect(runOnError).toHaveBeenCalledTimes(2);
    });
  });

  it('should do the same for a @Catch getter', () => {
    const load = jest.fn(() => ['ada']);

    interface Store extends TryCatchExtension<Store, 'users'> {}

    @TryCatch<Store>()
    class Store {
      @Catch()
      get users(): string[] {
        return cache(this, load());
      }
    }

    const store = new Store();
    const first = store.try.users;

    expect(store.try.users).toBe(first);
    expect(first).toEqual(['ada']);
    expect(load).toHaveBeenCalledTimes(1);
  });

  // an own property is there before the first read too, holding the getter
  it("should run a getter that is the object's own", () => {
    const load = jest.fn(() => ['ada']);
    const store = tryWrap(
      {
        get users(): string[] {
          return cache(this, load());
        },
      },
      { users: {} },
    );
    const first = store.try.users;

    expect(first).toEqual(['ada']);
    expect(store.try.users).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });
});
