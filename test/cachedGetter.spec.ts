import { Try, TryCatch, tryWrap, type TryCatchExtension } from '../src';

describe('a getter that replaces itself with a data property', () => {
  it('should read the cached value through @Try without running the getter again', () => {
    const runOnError = jest.fn();

    interface Client extends TryCatchExtension<Client, 'users'> {}

    @TryCatch<Client>()
    class Client {
      @Try<Client>({ runOnError })
      get users() {
        const value = { list: 'users' };

        Object.defineProperty(this, 'users', { value });

        return value;
      }
    }

    const client = new Client();
    const users = client.try.users;

    expect(users).toEqual({ list: 'users' });
    expect(client.try.users).toBe(users);
    expect(client.users).toBe(users);
    expect(runOnError).not.toHaveBeenCalled();
  });

  it('should respect a cached undefined even when a direct read populated it', () => {
    const runOnError = jest.fn();
    const read = jest.fn();
    const client = tryWrap(
      {
        get users() {
          read();
          Object.defineProperty(this, 'users', { value: undefined });

          return undefined;
        },
      },
      { users: { runOnError } },
    );

    expect(client.users).toBeUndefined();
    expect(client.try.users).toBeUndefined();
    expect(read).toHaveBeenCalledTimes(1);
    expect(runOnError).not.toHaveBeenCalled();
  });

  it('should still catch a rejected promise on subsequent reads', async () => {
    const runOnError = jest.fn();
    const read = jest.fn();
    const client = tryWrap(
      {
        get users() {
          read();
          const value = Promise.reject(new Error('offline'));

          Object.defineProperty(this, 'users', { value, configurable: true });

          return value;
        },
      },
      { users: { runOnError } },
    );

    await expect(client.try.users).resolves.toBeNull();
    await expect(client.try.users).resolves.toBeNull();
    expect(runOnError).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('should catch a failed descriptor lookup on a revoked receiver', () => {
    const { proxy, revoke } = Proxy.revocable(
      {
        get users() {
          return 'online';
        },
      },
      {},
    );
    const client = tryWrap(proxy, { users: { returnOnError: 'offline' } });
    const map = client.try;

    revoke();

    expect(map.users).toBe('offline');
  });

  it('should catch a throwing getter on every read', () => {
    const runOnError = jest.fn();
    const client = tryWrap(
      {
        get users(): string {
          throw new Error('offline');
        },
      },
      { users: { runOnError } },
    );

    expect(client.try.users).toBeNull();
    expect(client.try.users).toBeNull();
    expect(runOnError).toHaveBeenCalledTimes(2);
  });
});
