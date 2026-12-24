import { describe, expect, mock, spyOn, test } from 'bun:test';
import type * as vscode from 'vscode';
import { type AuthContext, applyCookieString } from '../commands/signIn';
import { Api } from '../leetcode/api';
import { Session } from '../leetcode/session';
import type { Credentials, UserStatus } from '../leetcode/types';

const working: Credentials = { session: 'working', csrfToken: 'working' };
const pasted = 'LEETCODE_SESSION=pasted; csrftoken=pasted';

/** A window already signed in, where LeetCode answers a pasted cookie as told. */
async function signedIn(answer: (candidate?: Credentials) => Promise<UserStatus>) {
  const store = new Map<string, string>();
  const secrets = {
    get: async (key: string) => store.get(key),
    store: async (key: string, value: string) => void store.set(key, value),
    delete: async (key: string) => void store.delete(key),
  } as unknown as vscode.SecretStorage;
  const session = new Session(secrets);
  await session.write(working);

  const render = mock((_status: UserStatus | undefined) => undefined);
  const onAccountChanged = mock(() => undefined);
  const context = {
    api: { userStatus: answer },
    session,
    statusBar: { render },
    onAccountChanged,
  } as unknown as AuthContext;
  // Read back through a second session, so it is storage that is being checked.
  return { context, render, onAccountChanged, stored: () => new Session(secrets).read() };
}

/**
 * Trying out a new session.
 *
 * It used to be stored first and checked second, and cleared again when the
 * check failed for any reason at all. A stale paste, or a network that dropped
 * for a moment, signed out an account that had been working.
 */
describe('applyCookieString', () => {
  test('a network failure leaves the working session alone', async () => {
    const { context, onAccountChanged, stored } = await signedIn(async () => {
      throw new Error('fetch failed');
    });

    expect(await applyCookieString(context, pasted)).toBe(false);
    expect(await stored()).toEqual(working);
    expect(onAccountChanged).not.toHaveBeenCalled();
  });

  test('so does a cookie LeetCode turns down', async () => {
    const { context, render, stored } = await signedIn(async () => ({
      signedIn: false,
      username: '',
      premium: false,
    }));

    expect(await applyCookieString(context, pasted)).toBe(false);
    expect(await stored()).toEqual(working);
    // Still signed in as before, so the status bar has nothing new to say.
    expect(render).not.toHaveBeenCalled();
  });

  test('a cookie that works replaces the session, once it has been checked', async () => {
    const asked: (Credentials | undefined)[] = [];
    const { context, onAccountChanged, stored } = await signedIn(async (candidate) => {
      asked.push(candidate);
      return { signedIn: true, username: 'someone', premium: false };
    });

    expect(await applyCookieString(context, pasted)).toBe(true);
    expect(asked).toEqual([{ session: 'pasted', csrfToken: 'pasted' }]);
    expect(await stored()).toEqual({ session: 'pasted', csrfToken: 'pasted' });
    expect(onAccountChanged).toHaveBeenCalledTimes(1);
  });
});

describe('Api.userStatus', () => {
  test('asks about the candidate rather than the stored session', async () => {
    const sent: (string | null)[] = [];
    const fetched = spyOn(globalThis, 'fetch').mockImplementation((async (
      _url: string,
      init: RequestInit,
    ) => {
      sent.push(new Headers(init.headers).get('x-csrftoken'));
      return Response.json({
        data: { userStatus: { isSignedIn: true, isPremium: false, username: 'someone' } },
      });
    }) as unknown as typeof fetch);
    try {
      const api = new Api({ read: async () => working } as unknown as Session);
      await api.userStatus();
      await api.userStatus({ session: 'pasted', csrfToken: 'pasted' });
      expect(sent).toEqual(['working', 'pasted']);
    } finally {
      fetched.mockRestore();
    }
  });
});
