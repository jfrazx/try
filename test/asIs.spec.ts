import { runInNewContext } from 'node:vm';
import {
  asIs,
  CatchError,
  Try,
  TryCatch,
  tryClass,
  tryFn,
  tryWrap,
  type AsIs,
  type TryCatchExtension,
  type TryError,
} from '../src';

const fail = (): unknown => {
  throw new Error('nope');
};

const reject = async (): Promise<unknown> => {
  throw new Error('nope');
};

/** What a failed call hands back under a fallback of `[]` and this handler. */
const handled = (runOnError: (tryError: TryError) => unknown): unknown =>
  tryFn(fail, { returnOnError: [], runOnError }).try();

describe('asIs', () => {
  it.each([undefined, null, 0])(
    'should hand back %s from a handler in place of returnOnError',
    (value) => {
      expect(handled(() => asIs(value))).toBe(value);
    },
  );

  it.each([undefined, null])(
    'should still fall through when the handler returns %s itself',
    (value) => {
      expect(handled(() => value)).toEqual([]);
    },
  );

  it('should work on every entry point, and class-wide', async () => {
    const options = { returnOnError: [], runOnError: () => asIs(undefined) };
    const runOnError = () => asIs(undefined);

    interface Loader extends TryCatchExtension<Loader, 'load'> {}

    @TryCatch<Loader>({ runOnError })
    class Loader {
      @Try({ returnOnError: [] })
      load(): unknown {
        return fail();
      }
    }

    class Plain {
      load(): unknown {
        return fail();
      }
    }

    class Async {
      @CatchError(options)
      load(): Promise<unknown> {
        return reject();
      }
    }

    expect(new Loader().try.load()).toBeUndefined();
    expect(tryWrap(new Plain(), { load: options }).try.load()).toBeUndefined();
    expect(new (tryClass(Plain, { load: options }))().try.load()).toBeUndefined();
    await expect(new Async().load()).resolves.toBeUndefined();
  });

  it('should be typed as an opaque AsIs', () => {
    const absent: AsIs<undefined> = asIs(undefined);

    // @ts-expect-error what it wraps is not the caller's to read
    expect(absent.value).toBeUndefined();
  });

  it('should not unwrap an object that only inherits from a wrapper', () => {
    const heir = Object.create(asIs(1));

    expect(handled(() => heir)).toBe(heir);
  });

  describe('as returnOnError', () => {
    it('should give undefined with no handler', () => {
      expect(tryFn(fail, { returnOnError: asIs(undefined) }).try()).toBeUndefined();
    });

    it('should reach the handler wrapped, and unwrap if handed back', () => {
      const wrapper = asIs(undefined);
      const runOnError = jest.fn(({ returnOnError }: TryError) => returnOnError);

      expect(
        tryFn(fail, { returnOnError: wrapper, runOnError }).try(),
      ).toBeUndefined();
      expect(runOnError.mock.results[0].value).toBe(wrapper);
    });

    it('should leave a plain undefined giving null', () => {
      expect(tryFn(fail, { returnOnError: undefined }).try()).toBeNull();
    });
  });

  describe('with an async handler', () => {
    it.each([undefined, null])(
      'should unwrap what it resolves to, %s, on either kind of member',
      async (value) => {
        const options = {
          returnOnError: [],
          runOnError: async () => asIs(value),
        };

        await expect(tryFn(fail, options).try()).resolves.toBe(value);
        await expect(tryFn(reject, options).try()).resolves.toBe(value);
      },
    );

    it('should leave a resolved nothing as it is', async () => {
      await expect(handled(async () => {})).resolves.toBeUndefined();
    });

    it('should leave a rejection as it is', async () => {
      const broken = new Error('handler');

      await expect(
        handled(async () => {
          throw broken;
        }),
      ).rejects.toBe(broken);
    });

    it('should not call then on a thenable that is not a promise', () => {
      // a lazy query builder runs when `then` is called
      const thenable = { then: jest.fn() };

      expect(handled(() => thenable)).toBe(thenable);
      expect(thenable.then).not.toHaveBeenCalled();
    });

    it('should hand back a promise with members of its own as it is', () => {
      const cancelable = Object.assign(Promise.resolve(1), { cancel() {} });

      expect(handled(() => cancelable)).toBe(cancelable);
    });

    it('should not call then on a Promise subclass, which may be lazy', () => {
      const then = jest.fn();

      class Lazy extends Promise<unknown> {
        override then(...args: any[]): any {
          then(...args);
        }
      }

      const lazy = new Lazy(() => {});

      expect(handled(() => lazy)).toBe(lazy);
      expect(then).not.toHaveBeenCalled();
    });

    it('should unwrap from a promise the runtime has marked', async () => {
      // under `async_hooks`, which tracing tools turn on, Node gives every
      // promise symbol properties
      const marked = Object.assign(Promise.resolve(asIs(undefined)), {
        [Symbol('async_id_symbol')]: 1,
      });

      await expect(handled(() => marked)).resolves.toBeUndefined();
    });

    it.each<[string, () => unknown]>([
      [
        'another realm',
        () => runInNewContext('(v) => Promise.resolve(v)')(asIs(null)),
      ],
      ['a subclass', () => class extends Promise<unknown> {}.resolve(asIs(null))],
      [
        'another library',
        () => ({ then: (done: (value: unknown) => void) => done(asIs(null)) }),
      ],
    ])(
      'should unwrap from a promise of %s, on an async member',
      async (_from, runOnError) => {
        await expect(tryFn(reject, { runOnError }).try()).resolves.toBeNull();
      },
    );

    it('should unwrap once, on either kind of member', async () => {
      const inner = asIs(1);
      const runOnError = async () => asIs(inner);

      await expect(tryFn(fail, { runOnError }).try()).resolves.toBe(inner);
      await expect(tryFn(reject, { runOnError }).try()).resolves.toBe(inner);
    });
  });
});
