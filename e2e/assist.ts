// The AI's words in a browser test (track TUI05): only the answer of the two procedures that ask the
// model is scripted, with Playwright's `page.route`; everything else is the real server.
import type { Page } from '@playwright/test';
import { newId } from '../packages/db/src/id';

type ConfigObject = { id: string; kind: string; key: string; body?: Record<string, unknown> };
type Doc = { objects: ConfigObject[] } & Record<string, unknown>;
type Issue = { path: string; code: string; message?: string };

export interface ProposeAnswer {
  ops: { op: string; id?: string; object?: ConfigObject; body?: unknown }[];
  summary: string;
  issues: Issue[];
  doc: Doc;
}
export interface ProposeRefusal {
  code: string;
  status: number;
  message: string;
  data: unknown;
}

/** Answers every question to `procedure` with `answer`, until it is called again with another one. */
export async function answerPropose(
  page: Page,
  procedure: 'aiBuilder.propose' | 'templates.aiPropose',
  answer: ProposeAnswer | ProposeRefusal,
): Promise<void> {
  const url = `**/api/rpc/${procedure.replace('.', '/')}`;
  const refused = 'code' in answer;
  await page.unroute(url);
  await page.route(url, (route) =>
    route.fulfill({
      status: refused ? answer.status : 200,
      contentType: 'application/json',
      body: JSON.stringify({ json: refused ? { defined: true, ...answer } : answer }),
    }),
  );
}

/** The proposal of one new page on `draft`; `root` is its block, a text with the title without it. */
export function addPageAnswer(
  draft: { doc: Doc },
  title: string,
  root: Record<string, unknown> = { type: 'text', v: 1, settings: { text: { en: title } } },
): ProposeAnswer & { pageId: string } {
  const pageId = newId();
  const object = {
    id: pageId,
    kind: 'page',
    key: `x_p_${pageId.replaceAll('-', '').slice(-10)}`,
    body: { title: { en: title }, params: [], vars: [], root: { id: newId(), ...root } },
  };
  return {
    pageId,
    ops: [{ op: 'add', object }],
    summary: `A new page "${title}".`,
    issues: [],
    doc: { ...draft.doc, objects: [...draft.doc.objects, { ...object, rev: 1 } as ConfigObject] },
  };
}
