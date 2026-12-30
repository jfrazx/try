import { Catch, CatchError, TryCatch, tryClass, tryFn, tryWrap } from '../src';
import 'reflect-metadata';

const Mark =
  (value: unknown = 'kept') =>
  (
    _target: object,
    _property: PropertyKey,
    descriptor: PropertyDescriptor,
  ): void => {
    const fn = descriptor.value ?? descriptor.get;

    Reflect.defineMetadata('mark', value, fn);
    fn.plain = value;
  };

const installed = (klass: Function, property = 'run'): any => {
  const descriptor = Object.getOwnPropertyDescriptor(klass.prototype, property)!;

  return descriptor.value ?? descriptor.get;
};

const refuseKeys = <T extends Function>(fn: T): T =>
  new Proxy(fn, {
    ownKeys: () => {
      throw new Error('no keys');
    },
  });

describe('metadata on a caught member', () => {
  class AboveCatchError {
    @Mark()
    @CatchError()
    run(_x: string) {}
  }

  class BelowCatchError {
    @CatchError()
    @Mark()
    run(_x: string) {}
  }

  @TryCatch()
  class AboveCatch {
    @Mark()
    @Catch()
    run(_x: string) {}
  }

  @TryCatch()
  class BelowCatch {
    @Catch()
    @Mark()
    run(_x: string) {}
  }

  it.each([
    ['@Mark() above @CatchError()', AboveCatchError],
    ['@Mark() below @CatchError()', BelowCatchError],
    ['@Mark() above @Catch()', AboveCatch],
    ['@Mark() below @Catch()', BelowCatch],
  ])('should keep it with %s', (_order, klass) => {
    const wrapper = installed(klass);

    expect(Reflect.getMetadata('mark', wrapper)).toBe('kept');
    expect(wrapper.plain).toBe('kept');
    expect(wrapper.name).toBe('run');
    expect(wrapper.length).toBe(1);
  });

  it('should keep it on a getter', () => {
    class Example {
      @CatchError()
      @Mark()
      get run() {
        return 'ran';
      }
    }

    const wrapper = installed(Example);

    expect(Reflect.getMetadata('mark', wrapper)).toBe('kept');
    expect(wrapper.plain).toBe('kept');
    expect(wrapper.name).toBe('get run');
  });

  it('should let a later decorator win', () => {
    class Example {
      @Mark('above')
      @CatchError()
      @Mark('below')
      run() {}
    }

    expect(Reflect.getMetadata('mark', installed(Example))).toBe('above');
    expect(installed(Example).plain).toBe('above');
  });

  it('should keep a symbol-keyed property', () => {
    const tag = Symbol('tag');
    const Tag = (
      _target: object,
      _property: PropertyKey,
      descriptor: PropertyDescriptor,
    ): void => {
      descriptor.value[tag] = 'kept';
    };

    class Example {
      @CatchError()
      @Tag
      run() {}
    }

    expect(installed(Example)[tag]).toBe('kept');
  });

  it('should leave out what the engine puts on a sloppy function', () => {
    // Not every engine puts these two there, so plant them for the ones that
    // do not. Where they already exist this redefines each as it is.
    const value = Object.defineProperties(new Function(), {
      arguments: { value: null },
      caller: { value: null },
    });
    const descriptor = CatchError<any>()({}, 'run', {
      value,
      configurable: true,
    });
    const names = Object.getOwnPropertyNames(descriptor.value);

    expect(names).not.toContain('arguments');
    expect(names).not.toContain('caller');
  });

  it('should leave the wrapper its own prototype', () => {
    // A method written in a class body has none, so only a `function` shows it.
    const value = function () {};
    const descriptor = CatchError<any>()({}, 'run', {
      value,
      configurable: true,
    });

    expect(descriptor.value.prototype).not.toBe(value.prototype);
  });

  it.each(['call', 'apply', 'bind'])(
    'should not take over a member’s own %s, which would go around the catcher',
    (name) => {
      const value = (): never => {
        throw new Error('nope');
      };

      Object.defineProperty(value, name, { value: () => value() });

      const descriptor = CatchError<any>({ returnOnError: 'fallback' })({}, 'run', {
        value,
        configurable: true,
      });

      expect(descriptor.value[name]).toBe((Function.prototype as any)[name]);
      expect(descriptor.value.call({})).toBe('fallback');
    },
  );

  it('should let a decorator above replace a property locked below', () => {
    const lock = (_target: object, _property: string, { value }: any): void => {
      Object.defineProperty(value, 'data', { value: 'below' });
      Object.defineProperty(value, 'defined', { value: 'below' });
      Object.defineProperty(value, 'accessor', { get: () => 'below' });
    };
    const replace = (_target: object, _property: string, { value }: any): void => {
      expect([value.data, value.defined, value.accessor]).toEqual([
        'below',
        'below',
        'below',
      ]);

      value.data = 'above';
      Object.defineProperty(value, 'defined', { value: 'above' });
      Object.defineProperty(value, 'accessor', { get: () => 'above' });
    };

    class Example {
      @replace
      @CatchError()
      @lock
      run() {}
    }

    expect(installed(Example).data).toBe('above');
    expect(installed(Example).defined).toBe('above');
    expect(installed(Example).accessor).toBe('above');
  });

  it('should pass over a key the member lists but does not have', () => {
    const value = new Proxy(
      Object.assign(() => {}, { plain: 'kept' }),
      {
        ownKeys: (target) => ['ghost', ...Reflect.ownKeys(target)],
      },
    );
    const descriptor = CatchError<any>()({}, 'run', {
      value,
      configurable: true,
    });

    expect(descriptor.value).not.toHaveProperty('ghost');
    expect(descriptor.value.plain).toBe('kept');
  });

  it('should still wrap a member that refuses to list its keys', () => {
    const run = (): never => {
      throw new Error('nope');
    };
    const value = refuseKeys(run);

    Reflect.defineMetadata('mark', 'kept', value);

    const descriptor = CatchError<any>({ returnOnError: 'fallback' })({}, 'run', {
      value,
      configurable: true,
    });

    expect(descriptor.value()).toBe('fallback');
    expect(descriptor.value.name).toBe('run');
    // What is stored on the member itself needs no list of keys.
    expect(Reflect.getMetadata('mark', descriptor.value)).toBe('kept');
  });
});

describe('metadata on a wrapped class or function', () => {
  const marked = () => {
    class Example {}

    Reflect.defineMetadata('mark', 'kept', Example);

    return Example;
  };

  it.each([
    ['@TryCatch', (klass: any): any => TryCatch()(klass)],
    ['tryClass', (klass: any): any => tryClass(klass, {})],
  ])('should keep it on a class wrapped by %s', (_entry, wrap) => {
    const Result = wrap(marked());

    expect(Reflect.getMetadata('mark', Result)).toBe('kept');
    expect(Reflect.getMetadata('mark', class extends Result {})).toBe('kept');
  });

  it('should keep it on a class wrapped by tryWrap', () => {
    expect(Reflect.getMetadata('mark', tryWrap(marked(), {}))).toBe('kept');
  });

  it('should keep metadata stored under a member’s name', () => {
    const tag = Symbol('tag');

    class Example {
      static make() {}
      run() {}
      [tag]() {}
    }

    Reflect.defineMetadata('args', 'run', Example, 'run');
    Reflect.defineMetadata('args', 'make', Example, 'make');
    Reflect.defineMetadata('args', 'tag', Example, tag);

    const Result = TryCatch()(Example);

    expect(Reflect.getMetadata('args', Result, 'run')).toBe('run');
    expect(Reflect.getMetadata('args', Result, 'make')).toBe('make');
    expect(Reflect.getMetadata('args', Result, tag)).toBe('tag');
  });

  it('should not write to the original', () => {
    const Example = marked();
    const Result = TryCatch()(Example);

    Reflect.defineMetadata('mark', 'changed', Result);

    expect(Reflect.getMetadata('mark', Example)).toBe('kept');
  });

  it('should keep it on a tryFn wrapper', () => {
    const fn = () => {};

    Reflect.defineMetadata('mark', 'kept', fn);

    expect(Reflect.getMetadata('mark', tryFn(fn))).toBe('kept');
  });

  it('should keep it on a function read through a tryWrap wrapper', () => {
    const fn = () => {};

    Reflect.defineMetadata('mark', 'kept', fn);

    expect(Reflect.getMetadata('mark', tryWrap({ fn }, {}).fn)).toBe('kept');
  });

  it('should read from the instance’s constructor when @TryCatch is on top', () => {
    const Store = (klass: Function): void => {
      Reflect.defineMetadata('mark', 'kept', klass);
    };

    @TryCatch()
    @Store
    class Example {}

    expect(Reflect.getMetadata('mark', new Example().constructor)).toBe('kept');
  });

  it('should still wrap a function that refuses to list its keys', () => {
    const fn = refuseKeys(() => 'ran');

    Reflect.defineMetadata('mark', 'kept', fn);

    const wrapped = tryFn(fn);

    expect(wrapped()).toBe('ran');
    expect(Reflect.getMetadata('mark', wrapped)).toBe('kept');
  });

  it('should still hand back a revoked function through a tryWrap wrapper', () => {
    const { proxy, revoke } = Proxy.revocable(() => {}, {});

    revoke();

    const wrapped = tryWrap({ fn: proxy }, {});

    expect(() => wrapped.fn).not.toThrow();
  });
});
