# Try

Automatically catch errors on object methods and accessors.

`try`/`catch` blocks tend to pile up around the calls most likely to fail, until
the error handling outweighs the work. This library moves that handling onto the
declaration with a decorator, and lets the call site stay a call site. For an
object you did not declare, `tryWrap` does the same without one. For a class you
did not write, `tryClass` does it for every instance, and for a bare function,
`tryFn` does it for the function itself.

## Install

```sh
npm install @status/try
```

```sh
yarn add @status/try
```

The typings need TypeScript 5.4 or later.

Decorators are the legacy (stage 2) kind, so `experimentalDecorators` must be
enabled:

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "experimentalDecorators": true,
  },
}
```

## Two ways to catch

The library offers a choice about **when** a method is allowed to fail.

| Decorator       | Needs `@TryCatch` on the class | Catches                                    |
| --------------- | ------------------------------ | ------------------------------------------ |
| `@Try()`        | yes                            | only when called through `.try`            |
| `@Catch()`      | yes                            | always — direct calls too, not only `.try` |
| `@CatchError()` | no                             | always                                     |

A member takes one of these, not several. Two on the same member is a
contradiction rather than a combination, so it is rejected as the class is
defined.

A caught error produces `null` unless you say otherwise.

### `@TryCatch` + `@Try` — opt in at the call site

`@Try()` marks a method as catchable but does not change it. The method keeps
throwing when called normally. Calling it through the `.try` map is what applies
the catching.

```ts
import { TryCatch, Try, type TryCatchExtension } from '@status/try';

interface Config extends TryCatchExtension<Config, 'parse'> {}

@TryCatch<Config>()
class Config {
  @Try()
  parse(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }
}

const config = new Config();

config.parse('not json'); // throws SyntaxError
config.try.parse('not json'); // null
config.try.parse('{"a":"b"}'); // { a: 'b' }
```

This is the pairing to reach for when the same method has callers that want the
error and callers that do not. One declaration serves both.

The `interface` line is not decoration. `.try` is installed at runtime, so
TypeScript needs to be told it exists — see [TypeScript](#typescript) for what
that line is doing and how it scales past one method.

### `@Catch`

`@Catch()` always catches. Every call to the member is covered — a direct call
just as much as one through `.try`. "Always" is about which calls are covered;
which errors are caught is still [`catchIf`](#catchif)'s to decide.

```ts
import { TryCatch, Catch, type TryCatchExtension } from '@status/try';

interface Config extends TryCatchExtension<Config, 'parse'> {}

@TryCatch<Config>()
class Config {
  @Catch()
  parse(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }
}

const config = new Config();

config.parse('not json'); // null
config.try.parse('not json'); // null
config.try.parse('{"a":"b"}'); // { a: 'b' }
```

It does need `@TryCatch()` on the class: the class decorator is what builds the
registry that installs the catching. `.try` is an additional way to reach the
member, never the gate. Without the class decorator the member is left exactly
as declared, and `@CatchError()` is the decorator for that case — it catches
every call and needs nothing on the class.

Reach for `@Catch()` when every caller wants the fallback and you also want the
member listed on `.try` alongside the rest of the class.

Options resolve identically on both paths: a `runOnError` passed to
`@TryCatch()` applies to a direct call just as it does through `.try`.

Catching is in place from the moment the class is defined, so it applies before
anything has been constructed, to a reference taken off the prototype, and to a
call the constructor itself makes.

### `@CatchError` — standalone

`@CatchError()` needs no class decorator. Use it when one method wants error
handling and the rest of the class does not care.

```ts
import { CatchError } from '@status/try';

class Config {
  @CatchError()
  parse(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }
}

new Config().parse('not json'); // null
```

The tradeoff: no `.try` map, and no `getTryManager()`. It is the lighter tool.

## Objects you did not declare

Every decorator above needs the declaration site. `tryWrap` is for the objects
that do not have one you control — `JSON`, `Math`, an SDK client, a driver, a
factory's object literal, `localStorage`.

It takes the target and a map of the members to make catchable:

```ts
import { tryWrap } from '@status/try';

const json = tryWrap(JSON, {
  parse: { returnOnError: {} },
});

json.parse('nope'); // throws SyntaxError
json.try.parse('nope'); // {}
json.try.parse('{"a":"b"}'); // { a: 'b' }
```

`.try`-map semantics only, matching `@Try`: the member keeps throwing on a
direct call, and the call through `.try` is what catches. That is deliberate
rather than a missing feature — other code holds the same reference and has its
own expectations about whether the member throws.

The target is never written to. Each member is registered as catching through
`.try` alone, so nothing is installed on the object and a frozen or sealed one
wraps as readily as any other. What comes back stands in front of the target and
is not the target, so `tryWrap(JSON, …) !== JSON` and `JSON.parse` keeps
throwing for everyone else.

A third argument supplies defaults for every member, mirroring `@TryCatch()`,
and a member's own options win — the same precedence `@Try()` has over
`@TryCatch()`:

```ts
const client = tryWrap(
  apiClient,
  {
    fetchUser: { returnOnError: null },
    listUsers: { returnOnError: [] },
  },
  {
    runOnError: ({ property, error }) => log.warn(`${property}: ${error.message}`),
  },
);
```

Inherited members are the normal case rather than the exception — `new Map().get`
is declared on `Map.prototype` — so the member is resolved off the prototype
chain.

### Types come for free

A decorator cannot change the type of what it decorates, which is why `.try`
needs declaration merging. A function can, so `tryWrap` needs none of it: the
member map is what types the result.

```ts
const client = tryWrap(apiClient, { fetchUser: {} });

client.try.fetchUser('7'); // typed from apiClient
client.try.listUsers(); // compile error: not in the map
tryWrap(apiClient, { fetchUsr: {} }); // compile error: not a member
```

A map built ahead of the call keeps its own type with `satisfies`. Annotated as
`TryMembers<…>` instead, it widens to every member, and `.try` types all of them
whether they were mapped or not:

```ts
const members = { fetchUser: {} } satisfies TryMembers<typeof apiClient>;

tryWrap(apiClient, members).try.listUsers(); // compile error: not in the map
```

A getter and a data property have the same type, so the map cannot exclude a
data property. That one is rejected at runtime, off the descriptor:

```ts
tryWrap({ config: 1 }, { config: {} });
// [TryError]: Only methods and getters can be captured.
// Property 'config' holds a value that is not a function
```

### Members the type leaves out

The map takes only the members the target's type declares. When the type is
wrong about what is there — a dependency whose `.d.ts` leaves a method out, an
object typed as `object` — correct the type rather than loosening the map. The
map and `.try` then follow the corrected type, and a typo is still an error.

For a dependency, correct it once with a module augmentation, and every call
site sees the member. The file has to be a module — the import is what makes
it one — or the block replaces the package's typings rather than adding to
them:

```ts
import type {} from 'some-sdk';

declare module 'some-sdk' {
  interface Client {
    reconnect(delay: number): Promise<void>;
  }
}

tryWrap(client, { reconnect: {} }).try.reconnect(100); // typed
```

For a single object, widen it at the call:

```ts
const parser = tryWrap(untyped as { parse(raw: string): unknown }, {
  parse: { returnOnError: null },
});

parser.try.parse('nope'); // null
```

Neither reaches a TypeScript `private` member: an augmentation cannot redeclare
it, and an intersection naming it reduces to `never`. A `protected` member is
reachable only by the intersection, which redeclares it public
(`target as Client & { reconnect(): void }`); an augmentation cannot, since
every declaration of a member must share its visibility. The `private` boundary
is deliberate.

### What it refuses

Two cases are rejected as the wrapper is built rather than left to surface later:

- **a target that already has a `try` or `getTryManager` member.** Both names are
  resolved before anything reaches the target, so the member would be left
  unreachable with nothing said. The author of a decorated class can rename
  theirs; whoever was handed an SDK client cannot.
- **a target that is already wrapped**, including a `@TryCatch` instance. The
  outer catchers would run against the inner wrapper rather than the target.

Wrapping the same **raw** target twice is fine. Each call gets its own map and
neither can affect the other, precisely because nothing is written to the target.

### Known limitations

- A TypeScript `private` member cannot be named in the map, and a `protected`
  one only through an intersection that redeclares it public. A member the type
  merely leaves out can be named once the type is corrected — see
  [Members the type leaves out](#members-the-type-leaves-out)
  ([#43](https://github.com/jfrazx/try/issues/43)).
- A member whose name is already `in` the `.try` map — `toString`, `valueOf`,
  `constructor` — is shadowed by the map rather than caught, and a string-named
  protocol probe such as `toJSON` throws like a typo would
  ([#34](https://github.com/jfrazx/try/issues/34)). `tryWrap` refuses such a
  member outright rather than returning a plausible wrong answer; on a decorated
  class it stays as described.
- A direct call runs against the target, so `map.get('a')`, a `#private` method
  and `await` all work. A method read through the wrapper is a stand-in for the
  original, though: `map.get !== Map.prototype.get`, while `constructor` is the
  original, `map.constructor === Map`. A call made with another `this`, as in
  `map.get.call(other, 'a')`, runs against that. A function a frozen target holds
  as its own property comes back as it is, unswapped, because a proxy has to
  report such a property's real value; methods on its prototype still swap:

  ```ts
  const map = tryWrap(new Map([['a', 1]]), { get: {} });

  map.get('a'); // 1
  map.try.get('a'); // 1
  map.size; // 1
  map.set('b', 2) === map; // true — a method returning `this` hands back the wrapper
  ```

  A `class` read through the wrapper comes back as the original, since there
  is no call on it to swap.

  Because `this` is the target on a direct call, a method that reads `this.try`
  finds nothing there and throws. An `async` method returning `this` resolves
  to the target, not the wrapper.

- A target behind a proxy is not seen through, and that includes a proxy in
  front of a wrapper, which is not taken for one. `.try` runs each member
  against the proxy, so a method that checks its receiver fails on every call
  and comes back as the fallback. Put the proxy around the wrapper instead:

  ```ts
  const store = new Proxy(tryWrap(new Map([['a', 1]]), { get: {} }), {});

  store.try.get('a'); // 1
  store.get('a'); // 1
  store.size; // 1
  ```

- A member returning `this` through `.try` returns the target, not the
  wrapper, so `.try` does not chain on a fluent API. A direct call hands back
  the wrapper:

  ```ts
  const map = tryWrap(new Map(), { set: {} });

  map.try.set('a', 1).try; // undefined — set returned the raw Map
  map.set('a', 1).try.set('b', 2); // a direct call hands back the wrapper
  ```

  Keep the wrapper in a variable and start each `.try` call from it.

- What the wrapper covers is fixed when it is built. A member reassigned
  afterwards — a re-initialized SDK client, a `jest.spyOn`, a monkey patch —
  leaves `.try` running the implementation that was there at wrap time while a
  direct call runs the new one. A `try` or `getTryManager` the target gains
  afterwards is shadowed with nothing said, since the wrapper can only refuse
  names the target already had. Wrap again after mutating the target.

  A getter that caches its result is the exception. Once it has stored the value
  as an own property of the object, `.try` reads that value rather than running
  the getter again.

## Classes you did not write

`tryWrap` covers an object you were handed. A class you import and construct
yourself would need wrapping at every construction site. `tryClass` wraps the
class once, and every instance of what comes back carries its own `.try`:

```ts
import { tryClass } from '@status/try';

const Client = tryClass(ThirdPartyClient, {
  connect: {},
  url: { returnOnError: '' },
});

const client = new Client(host);

client.connect(); // throws
client.try.connect(); // null
```

The member map, its options and the third argument work exactly as they do for
`tryWrap`, and the map types `.try` the same way. Members are resolved off the
class's prototype, so one declared on a base class works too.

A member the class's type leaves out is reached as it is for `tryWrap`, by
[correcting the type](#members-the-type-leaves-out). An augmentation of the
class's interface needs nothing more. Widening at the call means widening the
class, and the construct signature you add is the one the result is built
from. Take its parameters from the original, so they cannot drift, and match
its kind: for an abstract class, add `abstract new`, or the result can be
constructed directly.

```ts
type Actual = ThirdPartyClient & { reconnect(delay: number): Promise<void> };
type Args = ConstructorParameters<typeof ThirdPartyClient>;

const Client = tryClass(
  ThirdPartyClient as typeof ThirdPartyClient & (new (...args: Args) => Actual),
  { reconnect: {} },
);
```

What comes back is a new class standing in front of the original. `instanceof`
still holds, but identity does not — `Client !== ThirdPartyClient` — so a
subclass should extend whichever of the two you mean. The original is never
written to, and constructing it directly is unaffected.

`.try` and `getTryManager()` are defined on each instance as it is built, rather
than answered by a proxy standing in front of it. Everything else is the
instance the original class built, so a direct call — one reading a `#private`
field included — runs exactly as it did before. Neither name is enumerable, so
`Object.keys`, spread and `JSON.stringify` see what they saw before, and neither
can be reassigned.

### Subclasses

A subclass of the result is covered too, and its overrides are caught. Each
subclass resolves the member map against its own prototype the first time it
is constructed, so `.try` runs the same implementation a direct call does:

```ts
class LoggedClient extends Client {
  override connect(): void {
    log.info('connecting');
    super.connect();
  }
}

new LoggedClient(host).try.connect(); // logs, then null
```

A subclass decorated with `@TryCatch` composes with it: its `.try` answers for
its own `@Try` and `@Catch` members and for the members mapped on the base, and
so does anything extending it. From there on the subclass is the decorator's,
so an override follows [the decorator's rule](#overrides) — decorate the
override with `@Try` to catch it. Decorate a subclass rather than the result
itself, which `@TryCatch` refuses. Its instances are handed out behind the
decorator's proxy, so the `#private` guarantee above no longer holds for them
— see [Known limitations](#known-limitations-of-tryclass).

An abstract class can be wrapped too. The result stays abstract, and a concrete
subclass extends it as it would the original.

### Statics

The member map addresses the prototype. Statics belong to the class object
itself, which is what `tryWrap` covers, and the two combine:

```ts
const Client = tryWrap(tryClass(ThirdPartyClient, { connect: {} }), {
  create: {},
});

Client.try.create(host); // null on failure
new Client(host).try.connect(); // null
```

A static factory hands back a covered instance only if it constructs through
`this` — `new this()`. One that names the original class constructs the
original, which nothing wraps; wrap what it returns with `tryWrap`.

### What `tryClass` refuses

As the class is wrapped:

- **a target with no prototype** — an arrow function or a bound one. There is
  nothing to resolve the members against.
- **a class that is already wrapped** — decorated with `@TryCatch`, handed back
  by `tryClass`, the `tryWrap` of either, or extending any of them. Its
  instances would be wrapped twice.
- **a prototype declaring `try` or `getTryManager`**, and every member `tryWrap`
  refuses, for the same reasons.

As an instance is built:

- **an instance its constructor gave its own `try` or `getTryManager`.** Defining
  the library's would overwrite it with nothing said.
- **an object the constructor hands back already wrapped** — a `tryWrap` result,
  or a decorated instance. Its wrapper answers `try` itself, so the one defined
  behind it could never be reached.
- **a subclass declaring either name, or one the map cannot be resolved
  against** — an override that is a plain value, say. It is refused the first
  time that subclass is constructed, before the original constructor runs. A
  `@TryCatch` subclass is not refused: the decorator equips what `super()`
  builds, and an object its constructor builds before `super()` is left
  without `.try`.

### Known limitations of `tryClass`

- A constructor that freezes or seals `this` leaves nothing to define `.try` on.
  That instance is handed out behind the proxy `tryWrap` uses instead, and a
  direct call on it still works there, `#private` methods included. A function
  the instance holds as its own property, an arrow field or a bound method,
  comes back as it is, unswapped. A method returning `this` hands back the
  proxy. But `this` inside a member is the instance, which has no `.try`, so a
  member that reads `this.try` throws, whether called directly or through
  `.try`. The exception is an instance built for a subclass. `super()` hands
  the subclass that proxy as `this`, so the subclass's own `#private` field
  lands on the proxy while the base's lands on the instance behind it, and no
  one receiver satisfies both. The subclass's field works on a direct call but not through
  `.try`, which hands back the fallback, and the base's field works through
  `.try` but not on a direct call
  ([#78](https://github.com/jfrazx/try/issues/78)). An object a
  `@TryCatch` subclass builds before `super()` against such a base stays bare
  in the reference the constructor kept.
- An object a `@TryCatch` subclass builds with its own `new.target` before
  `super()` (`Reflect.construct(Base, args, new.target)`) has `.try` defined on
  it once the constructor returns `this`. It answers for the members `tryClass`
  mapped, not for the subclass's own `@Try` members. When the constructor
  returns that object itself, it is handed out behind the decorator's proxy
  instead, and a reference the constructor kept stays bare. When it returns an
  object not built along the way, such as a proxy of `this` or a cached
  instance, nothing is equipped, since the library cannot tell which one
  `super()` built. The same goes for an undecorated class in between whose
  constructor returns one of those, which is then what `this` is.
- A subclass declaring a class field named `try` cannot be constructed. The
  field is defined after `super()` has already defined `.try`, and throws a
  `TypeError`.
- A constructor that hands back an object it built before — a cached client, a
  singleton — still hands back the same object every time. When a second
  `tryClass` of the same class hands it out too, that wrap hands it out behind
  the proxy, as for a frozen instance, and the same proxy every time.
- A member declared as a class field lives on each instance rather than on the
  prototype, which is where the map is resolved. A mapped member is refused if
  it is only a field, but a subclass field overriding a mapped method is not
  seen: a direct call runs the field, and `.try` runs the method. Declare the
  override as a method.
- A subclass decorated with `@TryCatch` hands its instances out behind the
  decorator's proxy, which is `this` on every call. A method reading a
  `#private` field throws on a direct call, and through `.try` hands back the
  fallback — as under `@TryCatch` on any class declaring one.
- The result's type is built from the original's constructor parameters and
  instance type, so an overloaded constructor keeps only its last overload and
  a generic class loses its type parameters. Fix the parameters before
  wrapping: `tryClass(Map<string, number>, { get: {} })`.

## Bare functions

`tryWrap` needs a member to name, and a function standing on its own has none —
`JSON.parse` passed around by itself, a callback, a memoized loader. `tryFn`
wraps the function itself, and its `.try` is that same function with catching:

```ts
import { tryFn } from '@status/try';

const parse = tryFn(JSON.parse, { returnOnError: {} });

parse('nope'); // throws SyntaxError
parse.try('nope'); // {}
parse.try('{"a":"b"}'); // { a: 'b' }
```

The second argument is a single `TryOptions` — `returnOnError`, `runOnError`
and `catchIf` — since there are no members to give options of their own. The semantics are
`.try`'s as everywhere else: a direct call keeps throwing, and the call through
`.try` is what catches.

The function is never written to. What comes back is a proxy standing in front
of it, which answers `.try` itself and reads everything else through, so `name`,
`length`, `prototype`, `new` and the function's own properties all survive the
wrap:

```ts
const load = tryFn(memoize(readConfig));

load.try('./config.json'); // null if readConfig throws
load.cache.clear(); // memoize's own cache, reached through the wrapper
```

The result is typed `TryFn<typeof fn>`: the function, with a `.try` of the same
type. Nothing is rebuilt from its parameters, so an overloaded function such as
`JSON.parse` keeps every overload through `.try`.

`runOnError` receives a `TryError` whose `property` is the function's `name`:
`'anonymous'` for a function without one, such as an arrow passed inline, and
`'bound load'` for `load.bind(obj)`, as `bind` names it.

### `this`

A direct call is untouched, so a wrapper installed as a method still runs
against the object it is called on. `.try` passes on whatever `this` its call
provides, except the wrapper itself, which becomes `undefined` — so
`parse.try(x)` runs exactly as `parse(x)` would:

```ts
function whoAmI(this: unknown) {
  return this;
}

const wrapped = tryFn(whoAmI);
const obj = { whoAmI: wrapped };

wrapped.try(); // undefined, as for whoAmI()
wrapped.try.call(obj); // obj
obj.whoAmI(); // obj — a direct call keeps its receiver
```

A detached `.try` — `const { try: attempt } = wrapped` — runs with `this`
`undefined` too.

What nothing can rescue is `obj.whoAmI.try()`. Reading `.whoAmI` has already
lost `obj` by the time `.try` is looked up, so the function runs with `this`
`undefined`. Pass the receiver explicitly, or bind it before wrapping:

```ts
obj.whoAmI.try.call(obj); // obj
tryFn(whoAmI.bind(obj)).try(); // obj
```

Or leave the function plain on the object and wrap the object instead:
`tryWrap(obj, { whoAmI: {} }).try.whoAmI()` runs against `obj`, as any member
does.

### What `tryFn` refuses

As the function is wrapped:

- **something that is not a function.** From JavaScript, or through `any`, it
  fails here rather than on the first call. An object's members are `tryWrap`'s
  to wrap.
- **a wrapper, in either direction** — a `tryFn` or `tryWrap` result, or anything
  inheriting from one — and `tryWrap` refuses a `tryFn` result in turn. Each
  answers `.try` itself, so the outer one would hide the inner. Wrap the
  original function once.
- **a function that declares `try`**, its own or inherited. The wrapper answers
  `try` before the function sees it, so that member would be unreachable.

Through the wrapper:

- **writing, defining or deleting `try`.** It would land on the function, where
  the wrapper never reads it. Every other write reaches the function.
- **reading `try` once the function fixes its own.** A `try` assigned on the
  function after wrapping is left alone, but once it is non-configurable and
  read-only — `Object.freeze(fn)` afterwards — a proxy must report it as it is,
  so `.try` throws rather than answer.
- **`new` on `.try`.** It catches a call, not a construction; wrap a class with
  `tryClass`.

### Known limitations of `tryFn`

- A class is not a function to call, and the types refuse one. From JavaScript,
  `.try()` on a class catches its "cannot be invoked without 'new'" error, which
  a direct call throws first. Wrap a class with `tryClass`.
- `.try` is typed as the function's call alone, so its properties read as
  `never` through it, but its construct signatures stay: `new` on `.try` still
  type-checks, and throws.
- A `Symbol.hasInstance` the function fixed as non-configurable and read-only —
  `Object.defineProperty` with its defaults, or `Object.freeze(fn)` — must be
  reported as it is, so `instanceof` runs it with the wrapper as `this` rather
  than the function. Any other check runs against the function.
- `String(wrapped)` reads `function () { [native code] }` rather than the
  function's source. That is how a callable proxy stringifies; hold the original
  to read its source.
- `'try' in wrapped` reads `false`, though `wrapped.try` answers
  ([#82](https://github.com/jfrazx/try/issues/82)).

## Accessors and async

Everything above works on getters and on anything returning a promise. A
rejected promise is caught the same way a thrown error is.

```ts
import { CatchError } from '@status/try';

class Remote {
  @CatchError()
  get config(): Promise<string> {
    return Promise.reject(new Error('unreachable'));
  }

  @CatchError()
  async load(): Promise<string> {
    throw new Error('unreachable');
  }
}

const remote = new Remote();

await remote.config; // null
await remote.load(); // null
```

Only methods and getters can be decorated, and anything else is rejected as the
class is defined rather than on the first construction:

```ts
import { TryCatch, Try } from '@status/try';

@TryCatch<Broken>()
class Broken {
  // @ts-expect-error -- properties are not supported
  @Try<Broken>()
  value = 'nope';
}
// [TryError]: Only methods and accessors can be captured.
// Property 'value' not supported
```

A setter with no getter is rejected the same way. Catching replaces what a
member hands back, and a setter hands back nothing.

Members must also be instance members. A static is handed the constructor rather
than the prototype, so it never reaches the registry `@TryCatch()` builds —
`@CatchError()` is the one to reach for there, since it needs no registry.

The class can still have statics of its own, and it can be abstract. The
decorated class is typed as the class you wrote, so both stay as declared.

An instance built while the class is still being defined is not covered, though
its type says it is. `static instance = new Config()` and a `static` block both
run before `@TryCatch()` does, so what they build has no `.try`, and reading
`Config.instance.try.parse` throws a `TypeError`. Build it on first use instead:

```ts
import { TryCatch, Try, type TryCatchExtension } from '@status/try';

interface Config extends TryCatchExtension<Config, 'parse'> {}

@TryCatch<Config>()
class Config {
  private static shared?: Config;

  static get instance(): Config {
    return (this.shared ??= new this());
  }

  @Try()
  parse(): string {
    throw new Error('bad json');
  }
}

Config.instance.try.parse(); // null
```

Construct through `this` there, and in a static factory. Some compilers, swc
among them, leave the class's own name inside its body pointing at the
undecorated class, so `new Config()` in a static would still build an instance
with no `.try`.

## Other decorators

A caught method or getter is replaced by a wrapper, and a wrapped class or
function has a proxy in front of it. Metadata that other decorators stored with
[`reflect-metadata`](https://github.com/microsoft/reflect-metadata) is kept, so
a framework reading it back still finds it, and on a member it doesn't matter
whether the other decorator is above or below the catching one. The library
doesn't need `reflect-metadata` otherwise.

```ts
import 'reflect-metadata';
import { CatchError } from '@status/try';

const Route =
  (path: string) =>
  (_target: object, _property: string, descriptor: PropertyDescriptor): void => {
    Reflect.defineMetadata('route', path, descriptor.value);
  };

class Users {
  @CatchError()
  @Route('/users')
  list(): string[] {
    throw new Error('unreachable');
  }
}

Reflect.getMetadata('route', Users.prototype.list); // '/users'
new Users().list(); // null
```

Plain properties set on a method or getter are kept too, except a `call`,
`apply` or `bind` of its own, which would go around the catcher.

The copy is taken when the wrapper is built, so what is stored on the original
later isn't seen. Metadata stored on a class under a member's name is copied
for the names the class and its prototype declare themselves. The API can't list
the others, so what is stored under an inherited method's name, or an instance
field's, is missed.

Put `@TryCatch()` above other class decorators. One placed above it stores its
metadata on the decorated class only, and a framework that looks it up through
`instance.constructor` won't find it.

## Options

`@Try()`, `@Catch()` and `@CatchError()` all take the same options, and so does
each member of a `tryWrap` or `tryClass` map, and `tryFn`.

### `returnOnError`

The value handed back instead of `null`.

```ts
import { CatchError } from '@status/try';

class Config {
  @CatchError({ returnOnError: {} })
  parse(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }
}

new Config().parse('not json'); // {}
```

`returnOnError: undefined` still hands back `null`. For an `undefined`
fallback, use `returnOnError: asIs(undefined)`, described
[below](#runonerror).

### `catchIf`

A predicate deciding which errors are caught. Without one, everything is.

```ts
import { CatchError } from '@status/try';

const isRangeError = (error: unknown): error is RangeError =>
  error instanceof RangeError;

class Locale {
  @CatchError({ catchIf: isRangeError, returnOnError: false })
  isWellFormed(tag: string): boolean {
    return Intl.getCanonicalLocales(tag).length === 1;
  }
}

new Locale().isWellFormed('not a tag'); // false
```

It runs first, with whatever was thrown, which need not be an `Error`. For an
error it declines, nothing else happens: `runOnError` is not called,
`returnOnError` is not applied, and the error propagates unchanged. A rejected
promise rejects with it. If the predicate itself throws, that error propagates
instead.

It can be set class-wide, on `@TryCatch()` or as the third argument of `tryWrap`
and `tryClass`. A member's own wins, so `catchIf: () => true` opts a member out.

A type guard also types the `error` a member's `runOnError` reads:

```ts
import { tryFn } from '@status/try';

class MissingTableError extends Error {
  constructor(readonly table: string) {
    super(`no table ${table}`);
  }
}

const read = tryFn(
  (table: string): string[] => {
    throw new MissingTableError(table);
  },
  {
    catchIf: (error): error is MissingTableError =>
      error instanceof MissingTableError,
    returnOnError: [],
    runOnError: ({ error }) => {
      console.warn(error.table);
    },
  },
);

read.try('ledger'); // [], after warning "ledger"
```

A plain `boolean` predicate leaves it `Error`. Three other cases need a word:

- In a `tryWrap` or `tryClass` map, a guard written inline needs its parameter
  annotated: `(error: unknown): error is MissingTableError => …`. Without the
  annotation `error` stays `Error`.
- On a decorator given the class and member name, TypeScript can't infer the
  error type, so name it third: `@CatchError<Loader, 'load', MissingTableError>`.
  It isn't checked against `catchIf`.
- A class-wide `runOnError` reads `Error` whatever the class-wide `catchIf` is,
  since a member's own predicate can send it other errors.

As with any handler, TypeScript accepts one annotated with a narrower error type
than it will be given. Let `catchIf` do the typing.

### `runOnError`

A callback invoked with the error and its context. Useful for logging, and for
deciding the return value at the point of failure.

```ts
import { CatchError, type TryError } from '@status/try';

class Config {
  @CatchError({
    returnOnError: {},
    runOnError: (tryError: TryError) => {
      console.error(`${tryError.property} failed:`, tryError.error.message);
      console.error('called with:', tryError.arguments);
    },
  })
  parse(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }
}

new Config().parse('not json'); // {} -- runOnError returned nothing
```

It receives a `TryError`:

| Field           | Type       |                                        |
| --------------- | ---------- | -------------------------------------- |
| `error`         | `E`        | what was thrown                        |
| `property`      | `string`   | the method or accessor that threw      |
| `arguments`     | `Args`     | the arguments it was called with       |
| `returnOnError` | `any`      | the configured fallback, for reference |
| `instance`      | `Instance` | the object the member was called on    |

`Args`, `Instance` and `E` are the type parameters of
`TryError<Args, Instance, E>`: `any[]`, `any` and `Error` unless something types
them. See [Typed `arguments` and `instance`](#typed-arguments-and-instance) for
the first two, and [`catchIf`](#catchif) for the third.

**A value returned from `runOnError` wins.** The resolution order is the
callback's return, then `returnOnError`, then `null` — so returning nothing (or
`null`) falls through to `returnOnError`.

```ts
import { CatchError, type TryError } from '@status/try';

class Config {
  @CatchError({
    returnOnError: 'fallback',
    runOnError: (tryError: TryError) =>
      tryError.error instanceof SyntaxError ? 'malformed' : undefined,
  })
  parse(raw: string): string {
    JSON.parse(raw);
    return 'ok';
  }
}

new Config().parse('not json'); // 'malformed' -- the callback's return wins
```

To choose `null` or `undefined` on purpose, wrap it in `asIs`:

```ts
import { asIs, tryFn } from '@status/try';

const parse = tryFn(JSON.parse, {
  returnOnError: {},
  runOnError: ({ error }) =>
    error instanceof SyntaxError ? asIs(undefined) : undefined,
});

parse.try('nope'); // undefined, not {}
```

`asIs` works in `returnOnError` too, and from an `async` handler, where what the
promise resolves to is unwrapped. On a synchronous member that has to be an
ordinary promise, which an `async` handler's is. A `Promise` subclass, a promise
with properties of its own, and one from another library or realm are handed
back untouched, `cancel()` and all.

Note that an `async` handler's promise already replaces `returnOnError`, even
when it resolves to nothing ([#147](https://github.com/jfrazx/try/issues/147)).

### `instance`

Inside a handler `this` is not the object, so `instance` carries it. That is how
a handler uses an injected logger:

```ts
import { CatchError } from '@status/try';

class Notifier {
  constructor(private readonly logger: Pick<Console, 'warn'>) {}

  @CatchError<Notifier>({
    runOnError: ({ instance, error }) => {
      instance.logger.warn(error.message);
    },
  })
  notify(message: string): void {
    throw new Error(`cannot send ${message}`);
  }
}

new Notifier(console).notify('hello'); // null, after the warning
```

Under `tryWrap` it is the target rather than the wrapper, and under `tryClass`
the object the class built, even when that is handed out behind a proxy. Under
`tryFn` it is the `this` the call provides, so `undefined` for `parse.try(x)`.
For a static it is the class.

It isn't enumerable, so logging or spreading the whole `TryError` leaves it
out. Destructuring still reads it.

A few things to watch for:

- A member called from a constructor may hand over an instance that isn't
  finished. A handler that relies on a field not yet set can throw, and that
  error reaches the caller.
- On a `@TryCatch` class it is the library's proxy, so a `#private` field can't
  be read through it.
- Calling an always-catching member from its own handler recurses, since the
  call is caught and runs the handler again.

### Typed `arguments` and `instance`

`tryFn`, `tryWrap` and `tryClass` type both from what they wrap, with nothing to
annotate:

```ts
const parse = tryFn(JSON.parse, {
  runOnError: ({ arguments: [text] }) => {
    console.warn(`cannot parse ${text.slice(0, 20)}`);
  },
});
```

The class-wide handler in the third argument of `tryWrap` and `tryClass` serves
every member, so `instance` is typed and `arguments` stays `any[]`. Under
`tryFn`, `instance` is the `this` the function declares, and `unknown` when it
declares none.

A decorator can't see the member from inside its own arguments, so there are two
ways to tell it. Name the member, or annotate the handler:

```ts
import { CatchError, type TryError } from '@status/try';

interface NotifyEvent {
  id: string;
}

class Notifier {
  constructor(private readonly logger: Pick<Console, 'warn'>) {}

  // the member is named, so there is nothing to annotate
  @CatchError<Notifier, 'notify'>({
    runOnError: ({ arguments: [event], instance }) => {
      instance.logger.warn(`${event.id} not sent`);
    },
  })
  notify(event: NotifyEvent): void {
    throw new Error(`no route for ${event.id}`);
  }

  resend(event: NotifyEvent): void {
    this.deliver(event);
  }

  // the handler is annotated, and checked against the member
  @CatchError({
    runOnError: ({ arguments: [event] }: TryError<[NotifyEvent]>) => {
      console.warn(`${event.id} not delivered`);
    },
  })
  private deliver(event: NotifyEvent): void {
    throw new Error(`cannot deliver ${event.id}`);
  }
}
```

`@Try()` and `@Catch()` take the same two forms. A `private` method needs the
second, since TypeScript leaves it out of the names the first can take.

- A handler may name only the first few parameters. `TryError<[NotifyEvent]>`
  fits `notify(event: NotifyEvent, urgent: boolean)`. A parameter it does name
  that is removed, made optional or given another type is a compile error. An
  array, such as `TryError<string[]>`, has to fit every parameter.
- Naming the class alone, `@CatchError<Notifier>`, types `instance` but leaves a
  wrongly annotated handler unreported: given one type argument, TypeScript
  doesn't infer the rest.
- A getter's `arguments` are `[]`. A getter that returns a function is the
  exception: it shows that function's parameters, since the types can't tell it
  from a method.
- An overloaded member or function keeps `any[]`, and an annotated handler isn't
  checked against it. TypeScript reads only the last overload, which may not be
  the one that was called.
- Where a method's rest parameter is a type parameter of its class, as in
  `emit(name: string, ...args: A)`, an annotated handler may be refused even
  when it fits. Name the member instead: `@CatchError<Emitter<any>, 'emit'>`.
- The class-wide `runOnError` of `@TryCatch()` keeps `any[]`.

### Class-wide defaults

`@TryCatch()` accepts a `runOnError` and a `catchIf` that apply to every
decorated member of the class. Per-method options take precedence.

```ts
import { TryCatch, Try, type TryError } from '@status/try';

@TryCatch<Config>({
  runOnError: (tryError: TryError) => {
    console.error(`${tryError.property}:`, tryError.error.message);
  },
})
class Config {
  @Try()
  parse(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }

  @Try({ returnOnError: {} })
  parseOrEmpty(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }
}
```

Note that `@TryCatch()` takes **only** `runOnError` and `catchIf`.
`returnOnError` is a per-member decision and has no class-wide form.

## Subclassing

A subclass inherits the catchable members of the class it extends. Decorate the
subclass too and its `.try` answers for both — what it declares, and what it
inherited.

```ts
import { TryCatch, Catch, type TryCatchExtension, type Tryable } from '@status/try';

interface Base extends TryCatchExtension<Base, 'load'> {}

@TryCatch<Base>()
class Base {
  @Catch()
  load(): string {
    throw new Error('nope');
  }
}

@TryCatch<Sub>()
class Sub extends Base {
  @Catch({ returnOnError: 'saved' })
  save(): string {
    throw new Error('nope');
  }
}

const sub = new Sub() as Tryable<Sub, 'load' | 'save'>;

sub.try.load(); // null, inherited from Base
sub.try.save(); // 'saved'
```

An inherited member keeps the options it was declared under, the base class's
`@TryCatch` defaults included. It is the same catcher rather than a rebuilt
one, so extending a class never changes how its members behave.

The class in between need not be decorated. A decorated class inherits from the
nearest decorated class above it, however many undecorated ones stand between.

### Overrides

A member the subclass declares is the subclass's own. Decorate it and it gets
its own catcher, which takes precedence over the inherited one.

Override it **without** a decorator and it is not catchable. `.try` says so
rather than quietly running the implementation you replaced. An override
anywhere along the way counts, including one on an undecorated class in
between:

```ts
@TryCatch<Sub>()
class Sub extends Base {
  load(): string {
    throw new Error('nope');
  }
}

new Sub().load(); // Error: nope

(new Sub() as any).try.load();
// [TryError]: Property 'load' does not exist in TryMap
```

`super` reaches the base's member as the base left it, which differs by
decorator. `@Try` leaves the member alone, so `super` gets the original and it
throws. `@Catch` replaced the member, so `super` gets the catcher:

```ts
@TryCatch<Base>()
class Base {
  @Try({ returnOnError: 'tried' })
  tried(): string {
    throw new Error('nope');
  }

  @Catch({ returnOnError: 'caught' })
  caught(): string {
    throw new Error('nope');
  }
}

@TryCatch<Sub>()
class Sub extends Base {
  tried(): string {
    return super.tried(); // throws Error('nope')
  }

  caught(): string {
    return super.caught(); // 'caught'
  }
}
```

There is no way to reach the undecorated original of a `@Catch` member. Always
catching is what `@Catch` means, and it holds for a subclass calling `super` as
much as for anything else.

### Typing a subclass

A subclass cannot merge an interface of its own. It already inherits the base's
`try`, and a second declaration of a different type is rejected:

```ts
interface Sub extends TryCatchExtension<Sub, 'save'> {}
// TS2320: Interface 'Sub' cannot simultaneously extend types 'Base' and
// 'TryCatchExtension<Sub, "save">'.
```

Use `Tryable<T, K>` instead, listing what the subclass exposes:

```ts
const sub = new Sub() as Tryable<Sub, 'load' | 'save'>;
```

## TypeScript

`.try` and `getTryManager()` are installed at runtime, so the class declaration
alone does not describe them. Declaration merging is how the types are picked
up — declare an interface of the same name extending `TryCatchExtension<T, K>`:

```ts
import { TryCatch, Try, type TryCatchExtension } from '@status/try';

type ConfigMethods = Pick<Config, 'parse' | 'load'>;

interface Config extends TryCatchExtension<Config, keyof ConfigMethods> {}

@TryCatch<Config>()
class Config {
  @Try()
  parse(raw: string): Record<string, string> {
    return JSON.parse(raw);
  }

  @Try()
  async load(path: string): Promise<string> {
    throw new Error(`cannot read ${path}`);
  }
}

const config = new Config();

config.try.parse('not json'); // typed Record<string, string>
await config.try.load('/etc/app'); // typed string

(config.try as any).missing();
// [TryError]: Property 'missing' does not exist in TryMap
```

The `Pick` is what keeps `.try` honest: list the members you decorated, and
`.try` exposes those and nothing else. As the last line shows, reaching for
anything absent from the map throws rather than returning `undefined`.

`Tryable<T, K>` is available as shorthand for `T & TryCatchExtension<T, K>`
where an intersection reads better than a merged interface.

`tryWrap` needs none of this, because a function can change its return type —
see [Objects you did not declare](#objects-you-did-not-declare).

What `runOnError` receives can be typed from the member as well — see
[Typed `arguments` and `instance`](#typed-arguments-and-instance).

## Exports

| Export              |                                                                                 |
| ------------------- | ------------------------------------------------------------------------------- |
| `asIs`              | hands a `null` or `undefined` back on purpose                                   |
| `AsIs`              | what `asIs` returns; `<V>`                                                      |
| `TryCatch`          | class decorator; installs the `.try` map                                        |
| `Try`               | catches only through `.try`                                                     |
| `Catch`             | always catches; registered on the class, so also on `.try`                      |
| `CatchError`        | always catches; standalone                                                      |
| `tryWrap`           | makes members of an object you did not declare catchable                        |
| `tryClass`          | does the same for every instance of a class                                     |
| `tryFn`             | makes a bare function catchable through `.try`                                  |
| `TryOptions`        | `returnOnError`, `runOnError`, `catchIf`; type parameters `<Args, Instance, E>` |
| `TryMembers`        | the member map `tryWrap` and `tryClass` take                                    |
| `TryClass`          | the class `tryClass` returns                                                    |
| `TryFn`             | the function `tryFn` returns                                                    |
| `TryCatchOptions`   | `runOnError`, `catchIf`; `<Instance>`                                           |
| `TryError`          | what `runOnError` receives; `<Args, Instance, E>`                               |
| `TryCatchExtension` | the `.try` + `getTryManager()` shape                                            |
| `Tryable`           | `T & TryCatchExtension<T, K>`                                                   |
| `TryMethods`        | `getTryManager()`                                                               |
| `TryProperties`     | the shape of the `.try` map                                                     |
| `TryManager`        | what `getTryManager()` returns                                                  |

Generated API documentation lives in `docs/api` after `npm run docs`.

## License

MIT
