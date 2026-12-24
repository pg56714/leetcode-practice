import * as vscode from 'vscode';
import type { Api } from '../leetcode/api';
import type { Catalogue } from '../leetcode/catalogue';
import { isKnownLanguage } from '../leetcode/languages';
import { log } from '../log';
import type { ProblemPanel } from '../webview/problemPanel';
import { createProblemFolder } from '../workspace/problemFiles';
import { reportFailure } from './common';

const FALLBACK_LANGUAGE = 'python3';

/** The configured language, or python3 when the setting is empty or unknown. */
function preferredLanguage(): string {
  const configured = vscode.workspace
    .getConfiguration('leetcodePractice')
    .get<string>('defaultLanguage');

  if (configured !== undefined && isKnownLanguage(configured)) {
    return configured;
  }
  if (configured !== undefined && configured.trim() !== '') {
    log.info(
      `defaultLanguage "${configured}" is not a language I know; using ${FALLBACK_LANGUAGE}`,
    );
  }
  return FALLBACK_LANGUAGE;
}

/**
 * Asks which problem to open, for when the command arrives without one.
 *
 * The sidebar names a problem with every click, but the command palette names
 * none, and used to get nothing back at all.
 */
export async function pickProblem(catalogue: Catalogue): Promise<string | undefined> {
  if (catalogue.size === 0) {
    void vscode.window.showWarningMessage(
      catalogue.busy
        ? 'The problem list is still loading. Try again in a moment.'
        : 'No problems are cached yet. Refresh the Problems view first.',
    );
    return undefined;
  }

  const picked = await vscode.window.showQuickPick(
    catalogue.search('').map((problem) => ({
      label: `${problem.number}. ${problem.title}`,
      description: problem.difficulty,
      slug: problem.slug,
    })),
    { placeHolder: 'Problem number or words from the title' },
  );
  return picked?.slug;
}

/**
 * Opens a problem: fetch it, lay out its folder, show the statement and code.
 *
 * The statement takes the first column and the code the second, matching how
 * leetcode.com reads. The statement never takes focus, so the cursor lands in
 * the editor ready to type.
 */
export async function openProblem(
  context: vscode.ExtensionContext,
  api: Api,
  panel: ProblemPanel,
  slug: string,
): Promise<void> {
  try {
    const detail = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Window, title: `Opening ${slug}` },
      () => api.questionDetail(slug),
    );

    const opened = await createProblemFolder(context, detail, preferredLanguage());
    panel.show(detail);

    const document = await vscode.workspace.openTextDocument(opened.solution);
    await vscode.window.showTextDocument(document, {
      viewColumn: vscode.ViewColumn.Two,
      preview: false,
    });

    log.info(
      `${opened.created ? 'Created' : 'Reopened'} ${opened.folder.fsPath} (${opened.langSlug})`,
    );
  } catch (err) {
    await reportFailure(`Could not open ${slug}`, err);
  }
}
