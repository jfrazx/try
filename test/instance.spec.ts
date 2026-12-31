import type { TryCatchExtension, TryError, Tryable } from '../src';
import { TryCatch, Try, Catch, CatchError, tryWrap, tryClass, tryFn } from '../src';
import { inspect } from 'node:util';

/** A handler that keeps the `instance` of everything it is called with. */
const recorder = () => {
  const seen: unknown[] = [];

  return {
    seen,
    runOnError: ({ instance }: TryError) => {
      seen.push(instance);
    },
  };
};

const boom = (): never => {
  throw new Error('nope');
};

describe('TryError.instance', () => {
  it('should give each instance its own, for a rejected promise too', async () => {
    class Notifier {
      readonly log: string[] = [];

      constructor(private readonly name: string) {}

      @CatchError({
        runOnError: ({ instance, error }: TryError) => {
          instance.log.push(error.message);
        },
      })
      async notify(): Promise<void> {
        await Promise.resolve();

        throw new Error(`${this.name} failed`);
      }
    }

    const first = new Notifier('first');
    const second = new Notifier('second');

    await Promise.all([first.notify(), second.notify()]);

    expect(first.log).toEqual(['first failed']);
    expect(second.log).toEqual(['second failed']);
  });

  const onDecorators: [string, () => { instance: unknown; seen: unknown[] }][] = [
    [
      '@Try through .try',
      () => {
        const { seen, runOnError } = recorder();

        interface Loader extends TryCatchExtension<Loader, 'load'> {}

        @TryCatch<Loader>()
        class Loader {
          @Try({ runOnError })
          load(): void {
            boom();
          }
        }

        const instance = new Loader();

        instance.try.load();

        return { instance, seen };
      },
    ],
    [
      '@Catch directly',
      () => {
        const { seen, runOnError } = recorder();

        @TryCatch()
        class Loader {
          @Catch({ runOnError })
          load(): void {
            boom();
          }
        }

        const instance = new Loader();

        instance.load();

        return { instance, seen };
      },
    ],
    [
      '@Catch through .try',
      () => {
        const { seen, runOnError } = recorder();

        interface Loader extends TryCatchExtension<Loader, 'load'> {}

        @TryCatch<Loader>()
        class Loader {
          @Catch({ runOnError })
          load(): void {
            boom();
          }
        }

        const instance = new Loader();

        instance.try.load();

        return { instance, seen };
      },
    ],
    [
      '@CatchError',
      () => {
        const { seen, runOnError } = recorder();

        class Loader {
          @CatchError({ runOnError })
          load(): void {
            boom();
          }
        }

        const instance = new Loader();

        instance.load();

        return { instance, seen };
      },
    ],
    [
      'a class-wide handler',
      () => {
        const { seen, runOnError } = recorder();

        interface Loader extends TryCatchExtension<Loader, 'load'> {}

        @TryCatch<Loader>({ runOnError })
        class Loader {
          @Try()
          load(): void {
            boom();
          }
        }

        const instance = new Loader();

        instance.try.load();

        return { instance, seen };
      },
    ],
  ];

  it.each(onDecorators)(
    'should be the object the member was called on with %s',
    (_path, call) => {
      const { instance, seen } = call();

      expect(seen).toHaveLength(1);
      expect(seen[0]).toBe(instance);
    },
  );

  it('should be the object the getter was read on', () => {
    const { seen, runOnError } = recorder();

    class Loader {
      @CatchError({ runOnError })
      get users(): string[] {
        return boom();
      }
    }

    const loader = new Loader();

    expect(loader.users).toBeNull();
    expect(seen[0]).toBe(loader);
  });

  it('should be the class for a static', () => {
    const { seen, runOnError } = recorder();

    class Loader {
      @CatchError({ runOnError })
      static load(): void {
        boom();
      }
    }

    Loader.load();

    expect(seen[0]).toBe(Loader);
  });

  it('should be the raw target for tryWrap', () => {
    const { seen, runOnError } = recorder();
    const target = { load: boom };
    const wrapper = tryWrap(target, { load: { runOnError } });

    wrapper.try.load();

    expect(seen[0]).toBe(target);
    expect(seen[0]).not.toBe(wrapper);
  });

  it('should be the instance for tryClass', () => {
    const { seen, runOnError } = recorder();

    class Loader {
      load(): void {
        boom();
      }
    }

    const Safe = tryClass(Loader, { load: { runOnError } });
    const loader = new Safe();

    loader.try.load();

    expect(seen[0]).toBe(loader);
  });

  it('should reach a class-wide handler of tryWrap and tryClass', () => {
    const { seen, runOnError } = recorder();

    class Loader {
      load(): void {
        boom();
      }
    }

    const target = new Loader();
    const built = new (tryClass(Loader, { load: {} }, { runOnError }))();

    tryWrap(target, { load: {} }, { runOnError }).try.load();
    built.try.load();

    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(target);
    expect(seen[1]).toBe(built);
  });

  it('should be the built object, not the proxy, when tryClass hands one out', () => {
    const { seen, runOnError } = recorder();
    const built: object[] = [];

    class Loader {
      constructor() {
        built.push(this);
        Object.freeze(this);
      }

      load(): void {
        boom();
      }
    }

    const Safe = tryClass(Loader, { load: { runOnError } });
    const loader = new Safe();

    loader.try.load();

    expect(seen[0]).toBe(built[0]);
    expect(seen[0]).not.toBe(loader);
  });

  it("should be the call's this for tryFn", () => {
    const { seen, runOnError } = recorder();
    const load = tryFn(boom, { runOnError });
    const owner = {};

    load.try();
    load.try.call(owner);

    expect(seen).toHaveLength(2);
    expect(seen[0]).toBeUndefined();
    expect(seen[1]).toBe(owner);
  });

  it('should be the unfinished instance inside a constructor', () => {
    const seen: { instance: unknown; ready: unknown }[] = [];
    const building: object[] = [];

    @TryCatch()
    class Loader {
      readonly ready: boolean;

      constructor() {
        building.push(this);
        this.load();
        this.ready = true;
      }

      @Catch({
        runOnError: ({ instance }: TryError) => {
          seen.push({ instance, ready: instance.ready });
        },
      })
      load(): void {
        boom();
      }
    }

    const loader = new Loader() as Tryable<Loader, 'load'>;

    expect(seen).toHaveLength(1);
    expect(seen[0].instance).toBeInstanceOf(Loader);
    expect(seen[0].instance).toBe(building[0]);
    // the proxy is put around it once the constructor returns
    expect(seen[0].instance).not.toBe(loader);
    expect(seen[0].ready).toBeUndefined();
  });

  it('should stay out of logs and copies', () => {
    const errors: TryError[] = [];

    interface Loader extends TryCatchExtension<Loader, 'load'> {}

    @TryCatch<Loader>({
      runOnError: (tryError: TryError) => {
        errors.push(tryError);
      },
    })
    class Loader {
      readonly secret = 'hunter2';

      @Try()
      load(): void {
        boom();
      }
    }

    const loader = new Loader();

    loader.try.load();

    const [tryError] = errors;
    const { instance } = tryError;

    expect(instance).toBe(loader);
    expect('instance' in tryError).toBe(true);
    expect(Object.keys(tryError)).not.toContain('instance');
    expect({ ...tryError }).not.toHaveProperty('instance');
    expect(inspect(tryError)).not.toContain('hunter2');
    expect(JSON.stringify(tryError)).not.toContain('hunter2');
  });
});
