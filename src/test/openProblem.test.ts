import { describe, expect, spyOn, test } from 'bun:test';
import * as vscode from 'vscode';
import { changeLanguage } from '../commands/changeLanguage';
import { pickProblem } from '../commands/openProblem';
import type { Api } from '../leetcode/api';
import type { Catalogue } from '../leetcode/catalogue';
import { memoryFs } from './memoryFs';

/** The command palette passes no problem, which used to do nothing at all. */
describe('pickProblem', () => {
  const problem = { number: '1', title: 'Two Sum', slug: 'two-sum', difficulty: 'Easy' };

  test('offers the cached problems and answers with the slug', async () => {
    const pick = spyOn(vscode.window, 'showQuickPick').mockImplementation(
      (async (items: unknown[]) => items[0]) as never,
    );
    try {
      const catalogue = { size: 1, busy: false, search: () => [problem] } as unknown as Catalogue;
      expect(await pickProblem(catalogue)).toBe('two-sum');
    } finally {
      pick.mockRestore();
    }
  });

  test('says why when there is nothing to offer yet', async () => {
    const warned = spyOn(vscode.window, 'showWarningMessage');
    try {
      const catalogue = { size: 0, busy: true, search: () => [] } as unknown as Catalogue;
      expect(await pickProblem(catalogue)).toBeUndefined();
      expect(warned.mock.calls[0]?.[0]).toContain('still loading');
    } finally {
      warned.mockRestore();
    }
  });
});

/**
 * An archived problem is not where a problem opened today would go. The new
 * file used to turn up there anyway, beside an empty copy of the folder.
 */
test('changeLanguage writes beside the open file, wherever that is', async () => {
  const fs = memoryFs();
  const editorWindow = vscode.window as unknown as { activeTextEditor: unknown };
  const detail = {
    id: '1',
    number: '1',
    title: 'Two Sum',
    slug: 'two-sum',
    difficulty: 'Easy',
    exampleTestcases: '',
    linesPerCase: 2,
    snippets: [{ lang: 'Rust', langSlug: 'rust', code: 'impl Solution {}' }],
  };
  const pick = spyOn(vscode.window, 'showQuickPick').mockImplementation(
    (async (items: unknown[]) => items[0]) as never,
  );
  try {
    fs.write(
      '/archive/1-two-sum/.metadata.json',
      JSON.stringify({ titleSlug: 'two-sum', lang: 'python3', files: { 'main.py': 'python3' } }),
    );
    editorWindow.activeTextEditor = {
      document: { uri: vscode.Uri.file('/archive/1-two-sum/main.py') },
    };

    await changeLanguage(
      { globalStorageUri: vscode.Uri.file('/storage') } as unknown as vscode.ExtensionContext,
      { questionDetail: async () => detail } as unknown as Api,
    );

    expect(fs.read('/archive/1-two-sum/main.rs')).toBe('impl Solution {}\n');
    expect(fs.read('/storage/solutions/1-two-sum/main.rs')).toBeUndefined();
    const metadata = JSON.parse(fs.read('/archive/1-two-sum/.metadata.json') ?? '{}');
    expect(metadata.files).toEqual({ 'main.py': 'python3', 'main.rs': 'rust' });
  } finally {
    pick.mockRestore();
    editorWindow.activeTextEditor = undefined;
    fs.restore();
  }
});
