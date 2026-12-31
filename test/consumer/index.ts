import {
  asIs,
  Catch,
  CatchError,
  Try,
  TryCatch,
  tryClass,
  tryFn,
  tryWrap,
  type Tryable,
  type TryCatchExtension,
  type TryClass,
  type TryError,
  type TryFn,
  type TryManager,
  type TryMembers,
} from '@status/try';

/**
 * Uses the published typings the way a project would. Nothing runs this:
 * `npm run typecheck:consumer` compiles it against `dist/`, so build first.
 */
export interface Loader extends TryCatchExtension<Loader, 'load' | 'list'> {}

@TryCatch<Loader>({
  runOnError: ({ property, instance }) => {
    instance.log(property.trim());
  },
})
export class Loader {
  static readonly label = 'loader';

  static from(name: string): Loader {
    return new this(name);
  }

  constructor(readonly name: string) {}

  log(_message: string): void {}

  @Try<Loader, 'load'>({
    runOnError: ({ arguments: [id], instance }) => instance.name + id.toFixed(),
  })
  load(id: number): string {
    return `${this.name} ${id}`;
  }

  @Catch({ returnOnError: [] })
  list(): string[] {
    return [];
  }

  @CatchError({ runOnError: (_tryError: TryError<[path: string]>) => {} })
  read(_path: string): void {}

  @CatchError({
    catchIf: (error): error is RangeError => error instanceof RangeError,
    runOnError: ({ error }) => {
      const narrowed: RangeError = error;

      return narrowed.message;
    },
  })
  narrowed(): void {}
}

const loader = Loader.from(Loader.label);

export const loaded: string = loader.try.load(1);
export const manager: TryManager<Loader, 'load' | 'list'> = loader.getTryManager();

@TryCatch()
export abstract class Shape {
  static readonly sides: number = 0;

  abstract area(): number;

  @Try()
  describe(): string {
    return `${this.area()}`;
  }
}

export class Square extends Shape {
  area(): number {
    return Square.sides;
  }
}

export const described: string = (
  new Square() as Tryable<Square, 'describe'>
).try.describe();

const parse: TryFn<typeof JSON.parse> = tryFn(JSON.parse, {
  returnOnError: asIs(undefined),
});

parse.try('nope');

export const kept: string = tryFn(<T>(value: T): T => value).try('a');

const members = { parse: { returnOnError: {} } } satisfies TryMembers<JSON>;

tryWrap(JSON, members).try.parse('nope');

tryWrap(new Map<string, number>(), {
  get: {
    runOnError: ({ arguments: [key], instance }) => instance.has(key.trim()),
  },
}).try.get('a');

// @ts-expect-error a misspelled member
tryWrap(JSON, { prase: {} });

/** A map forwarded as it was given, which fails if its type is inferred. */
export const forward = <T extends object>(target: T, map: TryMembers<T>) =>
  tryWrap(target, map);

class Client {
  static readonly label = 'client';

  connect(_host: string): void {}
}

const Safe: TryClass<typeof Client, 'connect'> = tryClass(Client, {
  connect: { runOnError: ({ arguments: [host] }) => host.trim() },
});

new Safe().try.connect(Safe.label);
