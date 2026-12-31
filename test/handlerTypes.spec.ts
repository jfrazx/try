import type { TryCatchOptions, TryError, TryMembers, TryOptions } from '../src';
import { TryCatch, Try, Catch, CatchError, tryWrap, tryClass, tryFn } from '../src';

/**
 * What a handler is typed with. The directives are the assertions:
 * `npm run typecheck` fails when a line under one compiles, or when any other
 * line does not. Running the declarations proves nothing further.
 */
interface NotifyEvent {
  id: string;
}

const key = Symbol('key');

/** A handler written for a first parameter of `string`. */
const takesString = (_tryError: TryError<[a: string]>): void => {};

/** Handlers written for every argument, rather than the first few. */
const takesStrings = (_tryError: TryError<string[]>): void => {};
const takesStringThenNumbers = (
  _tryError: TryError<[a: string, ...rest: number[]]>,
): void => {};

const decorators = () => {
  class Notifier {
    private readonly log: Pick<Console, 'warn'> = console;

    @CatchError<Notifier, 'one'>({
      runOnError: ({ arguments: [event], instance }) => {
        instance.log.warn(event.id);
      },
    })
    one(_event: NotifyEvent): void {}

    @CatchError<Notifier, 'misspelled'>({
      runOnError: ({ arguments: [event] }) => {
        // @ts-expect-error a NotifyEvent has no idd
        console.warn(event.idd);
      },
    })
    misspelled(_event: NotifyEvent): void {}

    @CatchError<Notifier>({
      runOnError: ({ instance }) => {
        instance.log.warn('failed');
      },
    })
    private quiet(): void {}

    // the same signature as `one`, so the name is all that is wrong
    // @ts-expect-error the options are for `one`
    @CatchError<Notifier, 'one'>({})
    two(_event: NotifyEvent): void {}

    // @ts-expect-error the options are for `tried`
    @Try<Notifier, 'tried'>({})
    notTried(_event: NotifyEvent): void {}

    // @ts-expect-error the options are for `caught`
    @Catch<Notifier, 'caught'>({})
    notCaught(_event: NotifyEvent): void {}

    @Try<Notifier, 'tried'>({
      runOnError: ({ arguments: [event], instance }) => {
        instance.log.warn(event.id);
      },
    })
    tried(_event: NotifyEvent): void {}

    @Catch<Notifier, 'caught'>({
      runOnError: ({ arguments: [event], instance }) => {
        instance.log.warn(event.id);
      },
    })
    caught(_event: NotifyEvent): void {}

    @CatchError<Notifier, 'users'>({
      runOnError: ({ arguments: args, instance }) => {
        const none: 0 = args.length;

        instance.log.warn(String(none));
      },
    })
    get users(): string[] {
      return [];
    }

    @CatchError<typeof Notifier, 'create'>({
      runOnError: ({ arguments: [name], instance }) => {
        instance.create(name.trim());
      },
    })
    static create(_name: string): void {}

    @CatchError<Notifier, typeof key>({
      runOnError: ({ arguments: [name] }) => {
        console.warn(name.trim());
      },
    })
    [key](_name: string): void {}

    @CatchError<Notifier, 'pick'>({
      runOnError: ({ arguments: [value] }) => {
        console.warn(value);
      },
    })
    pick<V>(value: V): V {
      return value;
    }

    @CatchError({ runOnError: (_tryError: TryError<[value: unknown]>) => {} })
    pickAnnotated<V>(value: V): V {
      return value;
    }

    @CatchError({ runOnError: takesString })
    [Symbol.for('annotated')](_a: string): void {}

    @CatchError({ runOnError: (_tryError: TryError<[], Notifier>) => {} })
    own(): void {}

    run(): void {
      this.quiet();
    }
  }

  class Fitting {
    @Try({ runOnError: takesString })
    tried(_a: string, _b: number): void {}

    @Catch({ runOnError: takesString })
    caught(_a: string, _b: number): void {}

    @CatchError({ runOnError: takesString })
    alone(_a: string, _b: number): void {}

    // a method that may be missing has the arguments it takes when it is there
    @CatchError({ runOnError: takesString })
    maybe?(_a: string): void {}

    @CatchError({
      runOnError: (tryError: TryError) => {
        console.warn(tryError.arguments[0].anything);
      },
    })
    unannotated(_a: string): void {}

    @CatchError({ runOnError: takesStrings })
    everyArgument(_a: string, _b: string): void {}

    @CatchError({ runOnError: takesStrings })
    everyRest(..._a: string[]): void {}

    @CatchError({ runOnError: takesStrings })
    noArgument(): void {}

    @CatchError({ runOnError: takesStringThenNumbers })
    firstThenRest(_a: string, _b: number, _c: number): void {}

    @CatchError({ runOnError: (_tryError: TryError<any>) => {} })
    anyArguments(_a: string): void {}
  }

  class Mismatched {
    // @ts-expect-error the member takes a number
    @Try({ runOnError: takesString })
    tried(_a: number): void {}

    // @ts-expect-error the member takes a number
    @Catch({ runOnError: takesString })
    caught(_a: number): void {}

    // @ts-expect-error the member takes a number
    @CatchError({ runOnError: takesString })
    alone(_a: number): void {}

    // @ts-expect-error the argument may be left out
    @CatchError({ runOnError: takesString })
    optional(_a?: string): void {}

    // @ts-expect-error there is no argument
    @CatchError({ runOnError: takesString })
    none(): void {}

    // @ts-expect-error it may be called with none
    @CatchError({ runOnError: takesString })
    rest(..._a: string[]): void {}

    // @ts-expect-error the member takes a number
    @Try({ runOnError: takesStrings })
    everyTried(_a: number): void {}

    // @ts-expect-error the member takes a number
    @Catch({ runOnError: takesStrings })
    everyCaught(_a: number): void {}

    // @ts-expect-error the member takes a number
    @CatchError({ runOnError: takesStrings })
    everyAlone(_a: number): void {}

    // @ts-expect-error the second may be undefined
    @CatchError({ runOnError: takesStrings })
    everyOptional(_a: string, _b?: string): void {}

    // @ts-expect-error the second is not a string
    @CatchError({ runOnError: takesStrings })
    everySecond(_a: string, _b: number): void {}

    // @ts-expect-error the second is not a number
    @CatchError({ runOnError: takesStringThenNumbers })
    firstThenRest(_a: string, _b: string): void {}

    // @ts-expect-error the first is not a string
    @CatchError({ runOnError: (_tryError: TryError<[string, ...any[]]>) => {} })
    firstThenAny(_a: number): void {}

    // @ts-expect-error a getter has no arguments
    @CatchError({ runOnError: (_tryError: TryError<[string]>) => {} })
    get users(): string[] {
      return [];
    }

    // @ts-expect-error the handler is for a Notifier
    @CatchError({ runOnError: (_tryError: TryError<[], Notifier>) => {} })
    own(): void {}

    // @ts-expect-error the handler is for a Notifier
    @Try({ runOnError: (_tryError: TryError<[], Notifier>) => {} })
    ownTried(): void {}

    // @ts-expect-error the handler is for a Notifier
    @Catch({ runOnError: (_tryError: TryError<[], Notifier>) => {} })
    ownCaught(): void {}
  }

  class Unreported {
    // the documented exception: with the class named alone, the arguments are
    // not inferred and a wrong annotation goes unreported
    @CatchError<Unreported>({ runOnError: (_tryError: TryError<[number]>) => {} })
    alone(_a: string): void {}
  }

  return [Notifier, Fitting, Mismatched, Unreported];
};

/**
 * A member returning `this` is typed by the class it is on, which is not the
 * type its name reads back as.
 */
const fluent = () => {
  class Chain {
    @Try<Chain, 'tried'>({
      runOnError: ({ arguments: [step], instance }) => {
        instance.tried(step.trim());
      },
    })
    tried(_step: string): this {
      return this;
    }

    @Catch<Chain, 'caught'>({
      runOnError: ({ arguments: [step], instance }) => {
        instance.caught(step.trim());
      },
    })
    caught(_step: string): this {
      return this;
    }

    @CatchError<Chain, 'alone'>({
      runOnError: ({ arguments: [step], instance }) => {
        instance.alone(step.trim());
      },
    })
    alone(_step: string): this {
      return this;
    }
  }

  return Chain;
};

/**
 * A method whose parameters are its class's type parameter. Nothing can be
 * checked against it, and a handler that names no arguments asks for nothing.
 */
const generic = () => {
  class Emitter<A extends any[]> {
    @Try()
    tried(..._args: A): void {}

    @Catch({ returnOnError: 1 })
    caught(..._args: A): void {}

    @CatchError({ runOnError: ({ arguments: [first] }) => first })
    alone(..._args: A): void {}

    @CatchError<Emitter<any>>()
    classNamed(_name: string, ..._args: A): void {}

    @CatchError({ runOnError: (_tryError: TryError<unknown[]>) => {} })
    unknowns(..._args: A): void {}

    @CatchError<Emitter<any>, 'named'>({
      runOnError: ({ arguments: [name] }) => {
        console.warn(name.trim());
        // @ts-expect-error a string has no idd
        console.warn(name.idd);
      },
    })
    named(_name: string, ..._args: A): void {}
  }

  return Emitter;
};

interface Overloads {
  get(a: string, b: string): void;
  get(a: string): void;
  /** The same arguments every time, which leaves nothing in doubt. */
  same(url: string): string;
  same<V>(url: string): V;
}

/**
 * TypeScript reads the last overload alone, so an overloaded member's arguments
 * stay `any` rather than claim to be that one's.
 */
const overloaded = (
  target: Overloads,
  fn: Overloads['get'] & { cancel(): void },
) => {
  tryWrap(target, {
    get: {
      runOnError: ({ arguments: [a, b] }) => console.warn(a.anything, b.anything),
    },
    same: {
      runOnError: ({ arguments: [url] }) => {
        // @ts-expect-error a string has no idd
        console.warn(url.idd);
      },
    },
  });

  tryFn(fn, {
    runOnError: ({ arguments: [a, b] }) => console.warn(a.anything, b.anything),
  });

  class Overloaded {
    named(a: string): void;
    named(a: number): void;
    @CatchError<Overloaded, 'named'>({
      runOnError: ({ arguments: [a] }) => console.warn(a.anything),
    })
    named(_a: string | number): void {}

    annotated(a: string): void;
    annotated(a: number): void;
    @CatchError({ runOnError: takesString })
    annotated(_a: string | number): void {}
  }

  return Overloaded;
};

/**
 * Decorators handed on with options of their own, typed from the library's.
 * `ReturnType` and `Parameters` read the last signature a function declares.
 */
const reexported = () => {
  const loggedTry = (options: TryOptions = {}): ReturnType<typeof Try> =>
    Try(options);
  const loggedCatch = (options: TryOptions = {}): ReturnType<typeof Catch> =>
    Catch(options);
  const loggedCatchError = (
    options: TryOptions = {},
  ): ReturnType<typeof CatchError> => CatchError(options);
  const passTry = (...args: Parameters<typeof Try>) => Try(...args);
  const passCatch = (...args: Parameters<typeof Catch>) => Catch(...args);
  const passCatchError = (...args: Parameters<typeof CatchError>) =>
    CatchError(...args);

  class Reexported {
    @loggedTry()
    tried(_step: string): void {}

    @loggedCatch()
    caught(_step: string): void {}

    @loggedCatchError()
    alone(_step: string): void {}

    @passTry({ runOnError: ({ arguments: [step] }) => step })
    passedTry(_step: string): void {}

    @passCatch({ runOnError: ({ arguments: [step] }) => step })
    passedCatch(_step: string): void {}

    @passCatchError({ runOnError: ({ arguments: [step] }) => step })
    get passed(): string {
      return '';
    }
  }

  return Reexported;
};

/**
 * A decorator built ahead of use has no class to read, so `instance` is `any`
 * rather than `object`.
 */
const builtAhead = () => {
  const tried = Try({
    runOnError: ({ instance }) => console.warn(instance.anything),
  });
  const caught = Catch({
    runOnError: ({ instance }) => console.warn(instance.anything),
  });
  const alone = CatchError({
    runOnError: ({ instance }) => console.warn(instance.anything),
  });
  const onClass = TryCatch({
    runOnError: ({ instance }) => console.warn(instance.anything),
  });

  return [tried, caught, alone, onClass];
};

/** The class-wide handler's `instance` is the class named to `@TryCatch`. */
const classWide = () => {
  @TryCatch<Typed>({
    runOnError: ({ instance }) => {
      console.warn(instance.name);
      // @ts-expect-error a Typed has no nope
      console.warn(instance.nope);
    },
  })
  class Typed {
    readonly name = 'typed';
  }

  return Typed;
};

class Client {
  readonly x = 1;

  send(event: NotifyEvent): string {
    return event.id;
  }
}

const functions = () => {
  tryFn((event: NotifyEvent) => event.id, {
    runOnError: ({ arguments: [event] }) => {
      console.warn(event.id);
      // @ts-expect-error a NotifyEvent has no idd
      console.warn(event.idd);
    },
  });

  tryWrap(
    new Client(),
    {
      send: {
        runOnError: ({ arguments: [event], instance }) => {
          instance.send(event);
          // @ts-expect-error a NotifyEvent has no idd
          console.warn(event.idd);
          // @ts-expect-error a Client has no nope
          console.warn(instance.nope);
        },
      },
    },
    {
      runOnError: ({ instance }) => {
        instance.send({ id: 'a' });
        // @ts-expect-error a Client has no nope
        console.warn(instance.nope);
      },
    },
  );

  tryClass(
    Client,
    {
      send: {
        runOnError: ({ arguments: [event], instance }) => {
          instance.send(event);
          // @ts-expect-error a NotifyEvent has no idd
          console.warn(event.idd);
          // @ts-expect-error a Client has no nope
          console.warn(instance.nope);
        },
      },
    },
    {
      runOnError: ({ instance }) => {
        instance.send({ id: 'a' });
        // @ts-expect-error a Client has no nope
        console.warn(instance.nope);
      },
    },
  );

  tryFn(
    function (this: { id: number }) {
      return this.id;
    },
    {
      runOnError: ({ instance }) => {
        console.warn(instance.id);
        // @ts-expect-error the declared `this` has no nope
        console.warn(instance.nope);
      },
    },
  );

  tryFn(() => 1, {
    runOnError: ({ instance }) => {
      // @ts-expect-error nothing is known of an undeclared `this`
      console.warn(instance.id);
    },
  });
};

/**
 * A handler written for less than the target, in the class-wide argument,
 * leaves the target's own type deciding what `.try` holds. Were the handler to
 * take part in inferring it, the target would widen to the handler's type and
 * the member map would name nothing on it.
 */
const otherTarget = (): [number, number] => {
  const options = {
    runOnError: (_tryError: TryError<any[], { x: number }>) => {},
  };
  const wrapped = tryWrap({ x: 1, count: () => 1 }, { count: {} }, options);
  const Wrapped = tryClass(Client, { send: {} }, options);
  const sent: string = new Wrapped().try.send({ id: 'a' });

  // @ts-expect-error `.try` still knows that count returns a number
  void wrapped.try.count().trim;

  return [wrapped.try.count(), sent.length];
};

/**
 * Members that are not plainly a method: one that may be missing, and ones typed
 * too loosely to have parameters to read, whose arguments stay `any`.
 */
interface Loose {
  maybe?(url: string): void;
  anything: any;
  opaque: unknown;
  bare: Function;
}

const looseMembers = (loose: Loose, fn: any) => {
  tryWrap(loose, {
    maybe: {
      runOnError: ({ arguments: [url] }) => {
        console.warn(url.trim());
        // @ts-expect-error a string has no idd
        console.warn(url.idd);
      },
    },
    anything: {
      runOnError: ({ arguments: [first] }) => console.warn(first.anything),
    },
    bare: {
      runOnError: ({ arguments: [first] }) => console.warn(first.anything),
    },
    opaque: {
      runOnError: ({ arguments: [first] }) => console.warn(first.anything),
    },
  });

  tryFn(fn, {
    runOnError: ({ arguments: [first] }) => console.warn(first.anything),
  });
};

/** Options a generic function was given are passed on as they are. */
const forwardWrap = <T extends object>(
  target: T,
  members: TryMembers<T>,
  options: TryCatchOptions,
) => tryWrap(target, members, options);

const forwardFn = <F extends (...args: any[]) => any>(
  fn: F,
  options: TryOptions<Parameters<F>, ThisParameterType<F>>,
) => tryFn(fn, options);

const forwardClass = <C extends new () => object>(
  klass: C,
  members: TryMembers<InstanceType<C>>,
  options: TryCatchOptions,
) => tryClass(klass, members, options);

/** An error with a field of its own: `RangeError` and `TypeError` are `Error`. */
class Missing extends Error {
  table!: string;
}

type Code = { code: string };

const isMissing = (error: unknown): error is Missing => error instanceof Missing;
const isCode = (error: unknown): error is Code => !!error;
const isAnything = (error: unknown): boolean => !!error;

/** Handlers written for an error no predicate has promised them. */
const takesCode = (_tryError: TryError<any[], any, Code>): void => {};
const takesCodeFor = (_tryError: TryError<[x: string], any, Code>): void => {};
const takesMissing = (tryError: TryError<[limit: number], any, Missing>): string =>
  tryError.error.table;

/** What `catchIf` accepts decides the `error` a handler reads. */
const predicates = () => {
  class Loader {
    @Try({ catchIf: isMissing, runOnError: ({ error }) => error.table.trim() })
    tried(): void {}

    @Catch({ catchIf: isMissing, runOnError: ({ error }) => error.table.trim() })
    caught(): void {}

    @CatchError({
      catchIf: isMissing,
      runOnError: ({ error }) => error.table.trim(),
    })
    standalone(): void {}

    @CatchError({
      catchIf: (error): error is Missing => error instanceof Missing,
      runOnError: ({ error }) => error.table.trim(),
    })
    inline(): void {}

    @CatchError({ catchIf: isCode, runOnError: ({ error }) => error.code.trim() })
    coded(): void {}

    @CatchError({
      catchIf: isAnything,
      // @ts-expect-error a yes-or-no predicate leaves it an Error
      runOnError: ({ error }) => [error.message, error.table],
    })
    plain(): void {}

    @CatchError<Loader, 'named', Missing>({
      catchIf: isMissing,
      runOnError: ({ error }) => error.table.trim(),
    })
    named(): void {}

    @CatchError<Loader, 'unnamed'>({
      catchIf: isMissing,
      // @ts-expect-error without the third type argument it reads Error
      runOnError: ({ error }) => error.table,
    })
    unnamed(): void {}

    // @ts-expect-error the annotation alone does not decide the error type
    @CatchError({ runOnError: takesCode })
    annotated(): void {}

    // @ts-expect-error a promise is truthy, and would catch everything
    @CatchError({ catchIf: async () => true })
    promised(): void {}
  }

  @TryCatch({
    catchIf: isMissing,
    // @ts-expect-error a member's own predicate can send it other errors
    runOnError: ({ error }) => error.table,
  })
  class ClassWide {}

  tryFn((x: string) => x, {
    catchIf: isMissing,
    runOnError: ({ error, arguments: [x] }) => error.table + x.trim(),
  });

  // @ts-expect-error the annotation alone does not decide the error type
  tryFn((x: string) => x, { runOnError: takesCodeFor });

  return [Loader, ClassWide];
};

/**
 * A member map narrows each member by its own predicate, on both entry points
 * that take one.
 */
const mappedPredicates = () => {
  class Store {
    read(table: string): string {
      return table;
    }

    count(limit: number): number {
      return limit;
    }

    ping(x: string): string {
      return x;
    }
  }

  const members = {
    read: {
      catchIf: isMissing,
      runOnError: ({ error, arguments: [table] }: any) => [error, table],
    },
  };

  const wrapped = tryWrap(new Store(), {
    read: {
      catchIf: isMissing,
      runOnError: ({ error, arguments: [table] }) => error.table + table.trim(),
    },
    count: {
      catchIf: isCode,
      runOnError: ({ error, arguments: [limit] }) => error.code + limit.toFixed(),
    },
    ping: {
      // @ts-expect-error without a predicate it reads Error
      runOnError: ({ error }) => error.table,
    },
  });
  const Wrapped = tryClass(Store, {
    read: {
      catchIf: isMissing,
      runOnError: ({ error, arguments: [table] }) => error.table + table.trim(),
    },
    count: {
      catchIf: isCode,
      runOnError: ({ error, arguments: [limit] }) => error.code + limit.toFixed(),
    },
    ping: {
      // @ts-expect-error without a predicate it reads Error
      runOnError: ({ error }) => error.table,
    },
  });

  wrapped.try.read('a').trim();
  new Wrapped().try.count(1).toFixed();

  tryWrap(new Store(), {
    read: {
      catchIf: (error: unknown): error is Missing => error instanceof Missing,
      runOnError: ({ error }) => error.table.trim(),
    },
    count: {
      catchIf: isAnything,
      // @ts-expect-error a yes-or-no predicate leaves it an Error
      runOnError: ({ error }) => [error.message, error.table],
    },
    ping: {
      catchIf: (error): error is Missing => error instanceof Missing,
      // @ts-expect-error in a map, an inline guard's parameter needs annotating
      runOnError: ({ error }) => error.table,
    },
  });

  // a handler annotated with a narrower error leaves its siblings narrowed
  tryWrap(new Store(), {
    read: { catchIf: isMissing, runOnError: ({ error }) => error.table.trim() },
    count: { runOnError: takesMissing },
  });

  tryClass(Store, {
    read: {
      catchIf: (error: unknown): error is Missing => error instanceof Missing,
      runOnError: ({ error }) => error.table.trim(),
    },
    count: {
      catchIf: isAnything,
      // @ts-expect-error a yes-or-no predicate leaves it an Error
      runOnError: ({ error }) => [error.message, error.table],
    },
    ping: {
      catchIf: (error): error is Missing => error instanceof Missing,
      // @ts-expect-error in a map, an inline guard's parameter needs annotating
      runOnError: ({ error }) => error.table,
    },
  });

  // a handler annotated with a narrower error leaves its siblings narrowed
  tryClass(Store, {
    read: { catchIf: isMissing, runOnError: ({ error }) => error.table.trim() },
    count: { runOnError: takesMissing },
  });

  // type arguments given by hand name the target and the map
  tryWrap<Store, { read: TryOptions }>(new Store(), {
    read: { runOnError: ({ error }) => error.message },
  });
  tryWrap<Store, TryMembers<Store>>(new Store(), {
    read: { runOnError: ({ error }) => error.message },
  });
  tryClass<typeof Store, { read: TryOptions }>(Store, {
    read: { runOnError: ({ error }) => error.message },
  });
  tryClass<typeof Store, TryMembers<Store>>(Store, {
    read: { runOnError: ({ error }) => error.message },
  });

  // never called: each of these is refused at runtime too
  const refused = () => {
    // @ts-expect-error count is not in the map
    void tryWrap(new Store(), members).try.count;
    // @ts-expect-error count is not in the map
    void new (tryClass(Store, members))().try.count;

    // @ts-expect-error Store has no reed
    tryWrap(new Store(), { read: {}, reed: {} });
    // @ts-expect-error Store has no reed
    tryClass(Store, { read: {}, reed: {} });

    // @ts-expect-error the annotation alone does not decide the error type
    tryWrap(new Store(), { read: { runOnError: takesCodeFor } });
    // @ts-expect-error the annotation alone does not decide the error type
    tryClass(Store, { read: { runOnError: takesCodeFor } });
  };

  return refused;
};

describe('handler types', () => {
  // Jest refuses a spec with no test; the compiler does the asserting
  it('should declare what the compiler checks', () => {
    expect(decorators()).toHaveLength(4);
    expect(builtAhead()).toHaveLength(4);
    expect(() =>
      [fluent, reexported, generic, classWide].map((use) => use()),
    ).not.toThrow();
    expect(functions).not.toThrow();
    expect(() =>
      overloaded(
        { get() {}, same: () => '' } as Overloads,
        Object.assign(() => {}, { cancel() {} }),
      ),
    ).not.toThrow();
    expect(otherTarget()).toEqual([1, 1]);
    expect(predicates).not.toThrow();
    expect(mappedPredicates).not.toThrow();
    expect(() =>
      looseMembers({ maybe() {}, anything() {}, opaque() {}, bare() {} }, () => {}),
    ).not.toThrow();
    expect(forwardFn(() => 1, {}).try()).toBe(1);
    expect(forwardWrap(new Client(), { send: {} }, {})).toBeInstanceOf(Client);
    expect(forwardClass(Client, { send: {} }, {})).not.toBe(Client);
  });
});
