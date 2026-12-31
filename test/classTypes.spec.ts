import { TryCatch, Try, type Tryable, type TryCatchExtension } from '../src';

/**
 * What a class keeps once `@TryCatch` has decorated it. That these declarations
 * compile is half of each assertion, checked by `npm run typecheck`; the other
 * half is that the types tell the truth when run.
 */
interface Config extends TryCatchExtension<Config, 'parse'> {}

@TryCatch<Config>({
  runOnError: ({ instance }) => {
    instance.raw.trim();
    // @ts-expect-error a Config has no such member
    return instance.missing;
  },
})
class Config {
  static readonly fallback = '{}';
  static built = 0;

  static from(raw: string): Config {
    this.built++;

    return new this(raw);
  }

  constructor(readonly raw: string) {}

  @Try()
  parse(): string {
    return JSON.parse(this.raw);
  }
}

@TryCatch()
class Box<V> {
  static of<V>(value: V): Box<V> {
    return new Box(value);
  }

  constructor(readonly value: V) {}
}

interface Shape extends TryCatchExtension<Shape, 'area'> {}

@TryCatch<Shape>()
abstract class Shape {
  static readonly sides: number = 0;

  abstract readonly name: string;

  @Try()
  area(): number {
    throw new Error(`${this.name} has no area`);
  }
}

@TryCatch()
abstract class WithoutStatics {
  abstract go(): void;
}

class Line extends Shape {
  readonly name = 'line';
}

class Other {
  other = 1;
}

describe('the type of a decorated class', () => {
  it('should keep static methods and fields', () => {
    const before: number = Config.built;
    const config: Config = Config.from(Config.fallback);

    expect(Config.built).toBe(before + 1);
    expect(config).toBeInstanceOf(Config);
    expect(config.try.parse()).toEqual({});
  });

  it('should keep the type parameters of a generic class', () => {
    const text: string = Box.of('a').value;

    expect(text).toBe('a');
  });

  it('should pass statics on to a subclass', () => {
    class Sub extends Config {}

    expect(Sub.fallback).toBe('{}');
    expect(Sub.from('nope').try.parse()).toBeNull();
  });

  it('should accept an abstract class', () => {
    const line = new Line();

    expect(Line.sides).toBe(0);
    expect(() => line.area()).toThrow('line has no area');
    expect(line.try.area()).toBeNull();
    expect(typeof WithoutStatics).toBe('function');
  });

  it('should keep an abstract class abstract', () => {
    // @ts-expect-error an abstract class cannot be constructed
    const build = () => new Shape();

    expect(build).not.toThrow();
  });

  it('should hand back the class it was called on', () => {
    class Plain {
      static readonly label = 'plain';

      constructor(readonly size: number) {}

      @Try()
      fail(): string {
        throw new Error('nope');
      }
    }

    const Wrapped = TryCatch()(Plain);
    const plain = new Wrapped(1) as Tryable<Plain, 'fail'>;

    // @ts-expect-error the constructor takes a number
    void (() => new Wrapped('1'));

    expect(Wrapped.label).toBe('plain');
    expect(plain.size).toBe(1);
    expect(plain.try.fail()).toBeNull();
  });

  it('should refuse a class other than the one it names', () => {
    // @ts-expect-error a Wrong is not an Other
    @TryCatch<Other>()
    class Wrong {}

    expect(typeof Wrong).toBe('function');
  });

  it('should refuse a class with a private constructor', () => {
    // @ts-expect-error a private constructor is not assignable to TryConstruct
    @TryCatch()
    class Private {
      private constructor() {}
    }

    expect(typeof Private).toBe('function');
  });
});

/**
 * Pinned rather than wanted. A static initializer and a static block run while
 * the class is being defined, before `@TryCatch` has a class to wrap, so the
 * type promises a `.try` that what they build does not have.
 *
 * The statics that work construct through `this`. One naming the class depends
 * on the compiler: swc, which runs this suite, leaves the name inside the body
 * on the undecorated class, where TypeScript points it at the decorated one.
 */
describe('an instance a decorated class builds in a static', () => {
  interface Single extends TryCatchExtension<Single, 'fail'> {}

  @TryCatch<Single>()
  class Single {
    static readonly eager = new Single();
    static fromBlock: Single;
    private static shared?: Single;

    static {
      this.fromBlock = new this();
    }

    static get lazy(): Single {
      return (this.shared ??= new this());
    }

    static create(): Single {
      return new this();
    }

    @Try()
    fail(): string {
      throw new Error('nope');
    }
  }

  it('should be bare from an initializer or a static block', () => {
    expect(Single.eager).toBeInstanceOf(Single);
    expect(Single.eager.try).toBeUndefined();
    expect(Single.fromBlock).toBeInstanceOf(Single);
    expect(Single.fromBlock.try).toBeUndefined();
  });

  it('should be covered from a lazy getter constructing through this', () => {
    expect(Single.lazy.try.fail()).toBeNull();
    expect(Single.lazy).toBe(Single.lazy);
  });

  it('should be covered from a factory constructing through this', () => {
    expect(Single.create().try.fail()).toBeNull();
  });
});
