import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import * as vscode from 'vscode';
import { runSolution } from '../commands/runSolution';
import { wait } from '../leetcode/http';
import type { JudgeApi } from '../leetcode/rest';
import type { ResultView } from '../webview/resultView';
import { memoryFs } from './memoryFs';

const metadata = {
  questionId: '1',
  questionFrontendId: '1',
  titleSlug: 'two-sum',
  title: 'Two Sum',
  difficulty: 'Easy',
  lang: 'python3',
  files: { 'main.py': 'python3' },
  linesPerCase: 2,
  openedAt: '2026-01-01T00:00:00.000Z',
};

const accepted = { state: 'SUCCESS', status_msg: 'Accepted', run_success: true };

/** A notification the reader leaves alone, which never answers. */
const ignored = () => new Promise<undefined>(() => undefined);

function resultView() {
  const view = {
    waiting: mock(() => undefined),
    show: mock(() => undefined),
    failed: mock((_heading: string, _message: string) => undefined),
    unknown: mock((_heading: string, _message: string) => undefined),
  };
  return { ...view, asView: view as unknown as ResultView };
}

function judge(overrides: Partial<Record<keyof JudgeApi, unknown>>): JudgeApi {
  return { hasCredentials: async () => true, ...overrides } as unknown as JudgeApi;
}

describe('runSolution', () => {
  let fs: ReturnType<typeof memoryFs>;
  let restore: { mockRestore(): void }[];
  const editorWindow = vscode.window as unknown as { activeTextEditor: unknown };

  beforeEach(() => {
    fs = memoryFs();
    fs.write('/s/1-two-sum/.metadata.json', JSON.stringify(metadata));
    editorWindow.activeTextEditor = {
      document: {
        uri: vscode.Uri.file('/s/1-two-sum/main.py'),
        getText: () => 'class Solution: pass',
        save: async () => true,
      },
    };
    // Whatever asks for a confirmation gets it.
    restore = [spyOn(vscode.window, 'showInformationMessage').mockResolvedValue('Submit' as never)];
  });
  afterEach(() => {
    fs.restore();
    editorWindow.activeTextEditor = undefined;
    for (const spy of restore) {
      spy.mockRestore();
    }
  });

  /**
   * An error notification with a button stays until somebody deals with it.
   * Runs used to wait for that, so after one 429 every further press answered
   * "still judging the previous run" with nothing being judged.
   */
  test('a failed run lets the next one start while its notification is still up', async () => {
    restore.push(spyOn(vscode.window, 'showErrorMessage').mockImplementation(ignored));
    const interpret = mock(async () => {
      throw new Error('rate limited');
    });
    const api = judge({ interpret });

    await runSolution(api, resultView().asView, 'test');
    await runSolution(api, resultView().asView, 'test');

    expect(interpret).toHaveBeenCalledTimes(2);
  });

  test('so does the offer to sign in', async () => {
    const offers = spyOn(vscode.window, 'showWarningMessage').mockImplementation(ignored);
    restore.push(offers);
    const api = judge({ hasCredentials: async () => false });

    await runSolution(api, resultView().asView, 'test');
    await runSolution(api, resultView().asView, 'test');

    expect(offers).toHaveBeenCalledTimes(2);
  });

  test('a second press while the judge is working is still refused', async () => {
    let release: (id: string) => void = () => undefined;
    const interpret = mock(
      () =>
        new Promise<string>((resolve) => {
          release = resolve;
        }),
    );
    const api = judge({ interpret, check: async () => accepted });

    const first = runSolution(api, resultView().asView, 'test');
    await wait(5);
    await runSolution(api, resultView().asView, 'test');
    release('1');
    await first;

    expect(interpret).toHaveBeenCalledTimes(1);
  });

  /**
   * By the time polling starts the submission is on the account, so one dropped
   * poll must not throw the result away, nor may anything claim there is none.
   */
  test('a poll that fails is tried again, and the submission still counts', async () => {
    let polls = 0;
    const api = judge({
      submit: async () => '9',
      check: async () => {
        polls++;
        if (polls === 1) {
          throw new Error('ECONNRESET');
        }
        return accepted;
      },
    });
    const view = resultView();
    const marked = mock((_slug: string, _accepted: boolean) => undefined);

    await runSolution(api, view.asView, 'submit', marked, 0);

    expect(view.show).toHaveBeenCalledTimes(1);
    expect(marked).toHaveBeenCalledWith('two-sum', true);
  });

  test('a submission whose result cannot be read is not reported as unmade', async () => {
    const submit = mock(async () => '9');
    const check = mock(async () => {
      throw new Error('ECONNRESET');
    });
    const view = resultView();

    await runSolution(judge({ submit, check }), view.asView, 'submit', undefined, 0);

    expect(submit).toHaveBeenCalledTimes(1);
    expect(check).toHaveBeenCalledTimes(5);
    expect(view.failed).not.toHaveBeenCalled();
    expect(view.unknown).toHaveBeenCalledTimes(1);
  });

  test('cancelling says a submission was made, and that a test was not judged', async () => {
    restore.push(
      spyOn(vscode.window, 'withProgress').mockImplementation(((
        _options: unknown,
        task: (progress: unknown, token: unknown) => unknown,
      ) => task({ report: () => undefined }, { isCancellationRequested: true })) as never),
    );
    const api = judge({ submit: async () => '9', interpret: async () => '9' });

    const submitted = resultView();
    await runSolution(api, submitted.asView, 'submit', undefined, 0);
    expect(submitted.unknown).toHaveBeenCalledTimes(1);
    expect(submitted.failed).not.toHaveBeenCalled();

    const tested = resultView();
    await runSolution(api, tested.asView, 'test', undefined, 0);
    expect(tested.failed).toHaveBeenCalledTimes(1);
    expect(tested.unknown).not.toHaveBeenCalled();
  });

  test('a submission LeetCode never took is reported as failed', async () => {
    const api = judge({
      submit: async () => {
        throw new Error('HTTP 403');
      },
    });
    const view = resultView();

    await runSolution(api, view.asView, 'submit', undefined, 0);

    expect(view.failed).toHaveBeenCalledTimes(1);
    expect(view.unknown).not.toHaveBeenCalled();
  });
});
