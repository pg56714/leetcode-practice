import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import * as vscode from 'vscode';
import type { Api } from '../leetcode/api';
import { Catalogue } from '../leetcode/catalogue';
import type { ProblemSummary } from '../leetcode/types';
import { StudyListsView } from '../views/studyLists';
import { memoryFs } from './memoryFs';

function summary(number: number, status: string | null = null): ProblemSummary {
  return {
    number: String(number),
    title: `Problem ${number}`,
    slug: `problem-${number}`,
    difficulty: 'Easy',
    paidOnly: false,
    status,
    acRate: null,
  };
}

/** A promise held open until the test says otherwise, to keep a request in flight. */
function gate(): { opened: Promise<void>; open: () => void } {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { opened, open };
}

/**
 * Signing in while a load is still running.
 *
 * Both the problem set and the study lists share an in-flight load between
 * callers, which is right for two refresh clicks and wrong for an account
 * change: the load already running carries the previous account's solved
 * state. The first fetch after installing takes several seconds, which is
 * exactly when someone signs in.
 */
describe('Catalogue.refresh', () => {
  let fs: ReturnType<typeof memoryFs>;
  beforeEach(() => {
    fs = memoryFs();
  });
  afterEach(() => fs.restore());

  test('calls landing together share one fetch', async () => {
    let calls = 0;
    const api = {
      problemPage: async () => {
        calls++;
        return { total: 1, problems: [summary(1)] };
      },
    } as unknown as Api;
    const catalogue = new Catalogue(api, vscode.Uri.file('/storage'));

    await Promise.all([catalogue.refresh({ silent: true }), catalogue.refresh({ silent: true })]);
    expect(calls).toBe(1);
  });

  test("an account change mid-fetch fetches again rather than keep the old account's answer", async () => {
    const held = gate();
    let signedIn = false;
    let calls = 0;
    const api = {
      problemPage: async () => {
        calls++;
        // Decided when the request goes out, as LeetCode decides it.
        const status = signedIn ? 'ac' : null;
        if (calls === 1) {
          await held.opened;
        }
        return { total: 1, problems: [summary(1, status)] };
      },
    } as unknown as Api;
    const catalogue = new Catalogue(api, vscode.Uri.file('/storage'));

    const first = catalogue.refresh({ silent: true });
    signedIn = true;
    const again = catalogue.refresh({ silent: true, restart: true });
    held.open();
    await Promise.all([first, again]);

    expect(calls).toBe(2);
    expect(catalogue.search('')[0]?.status).toBe('ac');
  });

  test('a submission judged mid-fetch survives the answer that was sent before it', async () => {
    const held = gate();
    const api = {
      problemPage: async () => {
        await held.opened;
        return { total: 2, problems: [summary(1), summary(2)] };
      },
    } as unknown as Api;
    const catalogue = new Catalogue(api, vscode.Uri.file('/storage'));

    // Nothing is held yet, as on the first fetch after installing.
    const fetching = catalogue.refresh({ silent: true });
    catalogue.recordSubmission('problem-1', true);
    held.open();
    await fetching;

    expect(catalogue.search('').map((problem) => problem.status)).toEqual(['ac', null]);
    expect(fs.read('/storage/problems.json')).toContain('"ac"');
  });
});

/**
 * Solved marks belong to an account. They used to stay until a refetch replaced
 * them, so one that failed left the previous account's on show, and in a cache
 * that counted as fresh for a week.
 */
describe('Catalogue.accountChanged', () => {
  let fs: ReturnType<typeof memoryFs>;
  beforeEach(() => {
    fs = memoryFs();
    fs.write(
      '/storage/problems.json',
      JSON.stringify({
        version: 1,
        fetchedAt: new Date().toISOString(),
        problems: [summary(1, 'ac')],
      }),
    );
  });
  afterEach(() => fs.restore());

  const storage = vscode.Uri.file('/storage');
  const offline = {
    problemPage: async () => {
      throw new Error('fetch failed');
    },
  } as unknown as Api;

  test('drops the marks even when the refetch fails, and fetches at the next start', async () => {
    const catalogue = new Catalogue(offline, storage, { retryDelayMs: 0 });
    await catalogue.prime();
    expect(catalogue.search('')[0]?.status).toBe('ac');

    await catalogue.accountChanged();
    expect(catalogue.search('')[0]?.status).toBeNull();

    const online = {
      problemPage: async () => ({ total: 1, problems: [summary(1, 'notac')] }),
    } as unknown as Api;
    const next = new Catalogue(online, storage);
    await next.prime();
    expect(next.search('')[0]?.status).toBeNull();
    // Priming leaves the refetch running; this joins it.
    await next.refresh({ silent: true });
    expect(next.search('')[0]?.status).toBe('notac');
    expect(fs.read('/storage/problems.json')).not.toContain('outdated');
  });

  test('discards a fetch still running for the previous account', async () => {
    const held = gate();
    let calls = 0;
    const api = {
      problemPage: async () => {
        calls++;
        if (calls > 1) {
          throw new Error('fetch failed');
        }
        await held.opened;
        return { total: 1, problems: [summary(1, 'ac')] };
      },
    } as unknown as Api;
    const catalogue = new Catalogue(api, storage, { retryDelayMs: 0 });
    await catalogue.prime();

    const before = catalogue.refresh({ silent: true });
    const change = catalogue.accountChanged();
    held.open();
    await Promise.all([before, change]);

    expect(catalogue.search('')[0]?.status).toBeNull();
    expect(fs.read('/storage/problems.json')).not.toContain('"ac"');
  });

  test('holds for a cache that was still being read', async () => {
    const catalogue = new Catalogue(offline, storage, { retryDelayMs: 0 });
    const priming = catalogue.prime();
    await Promise.all([priming, catalogue.accountChanged()]);
    expect(catalogue.search('')[0]?.status).toBeNull();
  });
});

describe('StudyListsView', () => {
  test('a submission judged while a list loads survives the answer sent before it', async () => {
    const held = gate();
    const api = {
      graphql: async (document: string) => {
        if (document.includes('myCreatedFavoriteList')) {
          const favorites = [{ name: 'Mine', slug: 'abc', questionNumber: 1 }];
          return { myCreatedFavoriteList: { favorites }, myCollectedFavoriteList: null };
        }
        await held.opened;
        const { number, title, slug, difficulty, status, paidOnly } = summary(1);
        const question = { questionFrontendId: number, title, titleSlug: slug, difficulty };
        return {
          favoriteQuestionList: { hasMore: false, questions: [{ ...question, status, paidOnly }] },
        };
      },
    } as unknown as Api;
    const view = new StudyListsView(api);
    const [list] = await view.getChildren();

    const loading = view.getChildren(list);
    view.recordSubmission('problem-1', true);
    held.open();

    const [row] = await loading;
    expect((row as { problem?: ProblemSummary } | undefined)?.problem?.status).toBe('ac');
  });

  test('a refresh during a load fetches again instead of keeping the stale answer', async () => {
    const held = gate();
    let account: string | undefined;
    let calls = 0;
    const api = {
      graphql: async (document: string) => {
        calls++;
        const who = account;
        if (calls === 1) {
          await held.opened;
        }
        if (document.includes('myCreatedFavoriteList')) {
          const favorites =
            who === undefined ? [] : [{ name: `${who}'s list`, slug: 'abc', questionNumber: 1 }];
          return {
            myCreatedFavoriteList: { favorites },
            myCollectedFavoriteList: { favorites: [] },
          };
        }
        throw new Error('no study plans in this test');
      },
    } as unknown as Api;
    const view = new StudyListsView(api);

    const before = view.getChildren();
    account = 'someone';
    view.refresh();
    const after = view.getChildren();
    held.open();

    const names = async (nodes: Promise<unknown[]>) =>
      (await nodes).map((node) => (node as { list?: { name: string } }).list?.name);
    expect(await names(after)).toEqual(["someone's list"]);
    // The caller from before the refresh ends up with the fresh answer too.
    expect(await names(before)).toEqual(["someone's list"]);
  });
});
