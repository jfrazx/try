import { isFunction } from '../helpers';

/**
 * Internal. The part of `reflect-metadata` this reads and writes.
 *
 * Declared here rather than imported: the package is not a dependency, and
 * whoever wants the copy has loaded it themselves.
 */
interface MetadataApi {
  getOwnMetadataKeys(target: object, property?: PropertyKey): unknown[];
  getOwnMetadata(key: unknown, target: object, property?: PropertyKey): unknown;
  defineMetadata(
    key: unknown,
    value: unknown,
    target: object,
    property?: PropertyKey,
  ): void;
}

/**
 * What a function has of its own that its stand-in must not take over. The
 * wrapper has its own `name`, `length` and `prototype`, and `arguments` and
 * `caller` are what some engines put on a sloppy-mode function. A function's
 * own `call`, `apply` or `bind` runs the function itself, so on the wrapper it
 * would go around the catcher.
 */
const notCopied: ReadonlySet<PropertyKey> = new Set([
  'name',
  'length',
  'prototype',
  'arguments',
  'caller',
  'call',
  'apply',
  'bind',
]);

/**
 * Internal. Copies the `reflect-metadata` of a function to what stands in for
 * it, which `reflect-metadata` looks up as an object of its own.
 *
 * That is the metadata stored on the function itself, and what is stored on it
 * under a member's name. The API cannot list those names, so each name the
 * function or its prototype has is asked about.
 *
 * Nothing happens without `reflect-metadata`. It is looked up on every call, so
 * it may be loaded after this library.
 *
 * @param from - the function a decorator may have stored metadata on
 * @param to - the wrapper or proxy standing in for it
 */
export const copyMetadata = (from: Function, to: Function): void => {
  const api = Reflect as unknown as MetadataApi;

  if (
    !isFunction(api.getOwnMetadataKeys) ||
    !isFunction(api.getOwnMetadata) ||
    !isFunction(api.defineMetadata)
  ) {
    return;
  }

  const copy = (property?: PropertyKey): void => {
    for (const key of api.getOwnMetadataKeys(from, property)) {
      api.defineMetadata(key, api.getOwnMetadata(key, from, property), to, property);
    }
  };

  bestEffort(() => {
    // First, since it needs nothing asked of the function.
    copy();

    Reflect.ownKeys(from).forEach(copy);
    Reflect.ownKeys(Object(from.prototype)).forEach(copy);
  });
};

/**
 * Internal. Copies the plain properties set on a function to the wrapper that
 * replaces it. A proxy reads these through and needs no copy.
 *
 * Each is left open to change, however it was locked on the original. A
 * decorator above the catching one may set the same property, and a lock
 * carried over would make it throw while the class is being defined.
 *
 * @param from - the function being replaced
 * @param to - the wrapper replacing it
 */
export const copyOwnProperties = (from: Function, to: Function): void =>
  bestEffort(() => {
    for (const property of Reflect.ownKeys(from)) {
      const descriptor = Reflect.getOwnPropertyDescriptor(from, property);

      // A proxy may list a key it then has no descriptor for.
      if (!descriptor || notCopied.has(property)) {
        continue;
      }

      descriptor.configurable = true;

      // An accessor has no `writable`, and is refused if given one.
      if ('writable' in descriptor) {
        descriptor.writable = true;
      }

      Reflect.defineProperty(to, property, descriptor);
    }
  });

/**
 * A copy is an extra, and never a reason for a wrap to fail. The function
 * copied from may be a proxy that refuses to list its keys, or a revoked one,
 * and either could be wrapped before there was anything to copy.
 */
const bestEffort = (copy: () => void): void => {
  try {
    copy();
  } catch {
    // What was copied before the failure stays.
  }
};
