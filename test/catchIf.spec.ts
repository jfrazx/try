import {
  Catch,
  CatchError,
  Try,
  TryCatch,
  tryClass,
  tryFn,
  tryWrap,
  type TryCatchExtension,
} from '../src';

class Missing extends Error {
  readonly table: string = 'ledger';
}

const isMissing = (error: unknown): error is Missing => error instanceof Missing;
const other = new Error('other');
const missing = new Missing('missing');

/** What the call threw, so identity can be asserted rather than the message. */
const thrownBy = (call: () => unknown): unknown => {
  try {
    call();
  } catch (error) {
    return error;
  }

  throw new Error('nothing was thrown');
};

const fail = (error: unknown): string => {
  throw error;
};

const reject = async (error: unknown): Promise<string> => {
  throw error;
};

describe('catchIf', () => {
  describe('an error the predicate declines', () => {
    it('should propagate from a direct call to a @CatchError or @Catch member', () => {
      interface Loader extends TryCatchExtension<Loader, 'caught'> {}

      @TryCatch<Loader>()
      class Loader {
        @CatchError({ catchIf: isMissing, returnOnError: 'fallback' })
        standalone(): string {
          return fail(other);
        }

        @Catch({ catchIf: isMissing, returnOnError: 'fallback' })
        caught(): string {
          return fail(other);
        }
      }

      const loader = new Loader();

      expect(thrownBy(() => loader.standalone())).toBe(other);
      expect(thrownBy(() => loader.caught())).toBe(other);
      expect(thrownBy(() => loader.try.caught())).toBe(other);
    });

    it('should propagate from .try on every entry point', () => {
      interface Tried extends TryCatchExtension<Tried, 'load'> {}

      @TryCatch<Tried>()
      class Tried {
        @Try({ catchIf: isMissing })
        load(): string {
          return fail(other);
        }
      }

      class Plain {
        load(): string {
          return fail(other);
        }
      }

      const options = { load: { catchIf: isMissing } };
      const calls = [
        () => new Tried().try.load(),
        () => tryWrap(new Plain(), options).try.load(),
        () => new (tryClass(Plain, options))().try.load(),
        () => tryFn(() => fail(other), { catchIf: isMissing }).try(),
      ];

      calls.forEach((call) => expect(thrownBy(call)).toBe(other));
    });

    it('should reject a rejected promise with the original error', async () => {
      class Loader {
        @CatchError({ catchIf: isMissing })
        load(): Promise<string> {
          return reject(other);
        }
      }

      await expect(new Loader().load()).rejects.toBe(other);
    });

    it('should not reach a runOnError, per member or class-wide', () => {
      const own = jest.fn();
      const classWide = jest.fn();

      interface Loader extends TryCatchExtension<Loader, 'own' | 'shared'> {}

      @TryCatch<Loader>({ runOnError: classWide })
      class Loader {
        @Try({ catchIf: isMissing, runOnError: own })
        own(): string {
          return fail(other);
        }

        @Try({ catchIf: isMissing })
        shared(): string {
          return fail(other);
        }
      }

      const loader = new Loader();

      expect(() => loader.try.own()).toThrow(other);
      expect(() => loader.try.shared()).toThrow(other);
      expect(own).not.toHaveBeenCalled();
      expect(classWide).not.toHaveBeenCalled();
    });
  });

  it('should treat an accepted error as before', () => {
    const runOnError = jest.fn();

    class Loader {
      @CatchError({ catchIf: isMissing, returnOnError: 'fallback', runOnError })
      load(): string {
        return fail(missing);
      }
    }

    expect(new Loader().load()).toBe('fallback');
    expect(runOnError).toHaveBeenCalledTimes(1);
  });

  describe('a class-wide predicate', () => {
    const options = { catchIf: isMissing };
    const own = { catchIf: (error: unknown) => error === other };

    class Plain {
      own(): string {
        return fail(other);
      }

      shared(): string {
        return fail(other);
      }
    }

    it("should give way to a member's own on @TryCatch", () => {
      interface Loader extends TryCatchExtension<Loader, 'own' | 'shared'> {}

      @TryCatch<Loader>(options)
      class Loader {
        @Try(own)
        own(): string {
          return fail(other);
        }

        @Try()
        shared(): string {
          return fail(other);
        }
      }

      const loader = new Loader();

      expect(loader.try.own()).toBeNull();
      expect(() => loader.try.shared()).toThrow(other);
    });

    it("should give way to a member's own on tryWrap", () => {
      const wrapped = tryWrap(new Plain(), { own, shared: {} }, options);

      expect(wrapped.try.own()).toBeNull();
      expect(() => wrapped.try.shared()).toThrow(other);
    });

    it("should give way to a member's own on tryClass", () => {
      const Wrapped = tryClass(Plain, { own, shared: {} }, options);
      const wrapped = new Wrapped();

      expect(wrapped.try.own()).toBeNull();
      expect(() => wrapped.try.shared()).toThrow(other);
    });

    it('should stay for a member whose own is undefined', () => {
      const wrapped = tryWrap(
        new Plain(),
        { shared: { catchIf: undefined } },
        options,
      );

      expect(() => wrapped.try.shared()).toThrow(other);
    });
  });

  describe('a predicate that throws', () => {
    const broken = new Error('predicate');
    const catchIf = (): boolean => {
      throw broken;
    };

    it('should propagate its own error, synchronously', () => {
      const runOnError = jest.fn();
      const safe = tryFn(() => fail(other), { catchIf, runOnError });

      expect(thrownBy(() => safe.try())).toBe(broken);
      expect(runOnError).not.toHaveBeenCalled();
    });

    it('should reject with its own error', async () => {
      const runOnError = jest.fn();
      const safe = tryFn(() => reject(other), { catchIf, runOnError });

      await expect(safe.try()).rejects.toBe(broken);
      expect(runOnError).not.toHaveBeenCalled();
    });
  });

  describe('a member whose catch calls its handler at once', () => {
    // a synchronous promise library: what the handler throws comes straight
    // back out of `catch`, inside the call that attached it
    const eager = {
      catch: (handler: (error: unknown) => unknown) => handler(other),
    };

    it('should ask once about an error the predicate declines', () => {
      const catchIf = jest.fn(() => false);

      expect(thrownBy(() => tryFn(() => eager, { catchIf }).try())).toBe(other);
      expect(catchIf).toHaveBeenCalledTimes(1);
    });

    it('should not offer the predicate its own error', () => {
      const broken = new TypeError('predicate');
      const catchIf = jest.fn((error: unknown) => {
        if (error === other) throw broken;

        return true;
      });
      const safe = tryFn(() => eager, { catchIf, returnOnError: 'fallback' });

      expect(thrownBy(() => safe.try())).toBe(broken);
      expect(catchIf).toHaveBeenCalledTimes(1);
    });

    it('should not handle again what runOnError throws', () => {
      const broken = new Error('handler');
      const runOnError = jest.fn(() => {
        throw broken;
      });
      const safe = tryFn(() => eager, { runOnError, returnOnError: 'fallback' });

      expect(thrownBy(() => safe.try())).toBe(broken);
      expect(runOnError).toHaveBeenCalledTimes(1);
    });

    it('should still catch what catch itself throws', () => {
      const failing = { catch: () => fail(other) };

      expect(tryFn(() => failing, { returnOnError: 'fallback' }).try()).toBe(
        'fallback',
      );
    });
  });

  it('should hand the predicate a non-Error throw as thrown', () => {
    const catchIf = jest.fn(() => true);
    const thrown = { code: 'ENOENT' };

    tryFn(() => fail('nope'), { catchIf }).try();
    tryFn(() => fail(thrown), { catchIf }).try();

    expect(catchIf).toHaveBeenNthCalledWith(1, 'nope');
    expect(catchIf.mock.calls[1]).toEqual([thrown]);
  });

  it("should let an outer member catch what an inner member's predicate declined", () => {
    class Loader {
      @CatchError({ catchIf: isMissing, returnOnError: 'inner' })
      inner(): string {
        return fail(other);
      }

      @CatchError({ catchIf: (error) => error === other, returnOnError: 'outer' })
      outer(): string {
        return this.inner();
      }

      @CatchError({ catchIf: isMissing, returnOnError: 'outer' })
      declining(): string {
        return this.inner();
      }
    }

    const loader = new Loader();

    expect(loader.outer()).toBe('outer');
    expect(thrownBy(() => loader.declining())).toBe(other);
  });

  it('should apply to a getter, direct and through .try', () => {
    interface Loader extends TryCatchExtension<Loader, 'tried'> {}

    @TryCatch<Loader>()
    class Loader {
      @CatchError({ catchIf: isMissing })
      get caught(): string {
        return fail(other);
      }

      @Try({ catchIf: isMissing })
      get tried(): string {
        return fail(other);
      }
    }

    const loader = new Loader();

    expect(thrownBy(() => loader.caught)).toBe(other);
    expect(thrownBy(() => loader.try.tried)).toBe(other);
  });
});
