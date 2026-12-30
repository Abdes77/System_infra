// The AI help while building, on globex, whose seed has the feature `ai.builder` (track TUI05): one
// journey with one sign-in, scanned as it goes (`scanState`). A person asks, reads the proposal with
// its page, drops it, is told that somebody else changed the draft meanwhile, asks again and applies.
// Only the AI's words are scripted (`e2e/assist.ts`), and the first question not even that: it goes
// to the real procedure. Nothing is published; afterwards globex has no open draft. That there is no
// button without the feature is seen on acme in formulas.spec.ts.
import { expect, type Page, test } from '@playwright/test';
import { addPageAnswer, answerPropose } from '../assist';
import { type ApiSession, apiSignIn, signIn, tenantHost, unique } from '../helpers';
import { DESKTOP, scanState } from './state';

const GLOBEX = tenantHost('globex');

test.use({ viewport: DESKTOP });
test.describe.configure({ mode: 'serial', timeout: 60_000 });

type ConfigObject = { id: string; kind: string; key: string; body?: Record<string, unknown> };
type Draft = { open: boolean; rev: number; doc: { objects: ConfigObject[] } };

const WORDS = 'A page that lists our companies';
const title = unique('Companies');

let page: Page;
/** The same administrator in another session. */
let other: ApiSession;
/** The requests for the code of the drawer and of the proposal view (requirement KU5c). */
const code: string[] = [];
/** The names of the calls that ask for a change of the draft or publish it. */
const writes: string[] = [];

// biome-ignore lint/suspicious/noExplicitAny: the shape of the answer depends on the procedure
async function ok(procedure: string, input: unknown = {}): Promise<any> {
  const res = await other.call(procedure, input);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const stored = async (): Promise<Draft> => (await ok('builder.draftGet')).draft;
const discard = async () => {
  const draft = await stored();
  if (draft.open) await ok('builder.draftDiscard', { expectedRev: draft.rev });
};

const button = () => page.locator('[data-slot="assist-open"]');
const drawer = () => page.locator('[data-slot="assist-panel"]');
const view = () => page.locator('[data-slot="assist-proposal"]');
const heading = () => view().getByRole('heading', { level: 2, name: 'Proposed changes' });
const apply = () => view().getByRole('button', { name: 'Apply to the draft' });
/** By key, which need not wait until the drawer has slid in. */
const propose = () => drawer().getByRole('button', { name: 'Propose', exact: true }).press('Enter');
/** Asks again and waits for the new proposal: `waitFor` sees it at once, `expect` looks ever less often. */
const proposed = async () => {
  await propose();
  await heading().waitFor();
};

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  code.length = 0;
  writes.length = 0;
  page.on('request', (r) => {
    const path = new URL(r.url()).pathname;
    if (/AssistPanel|ProposalView/.test(path)) code.push(path);
    if (/\/rpc\/builder\/(draftApply|draftDiscard|publish|rollback)$/.test(path)) writes.push(path);
  });
  await signIn(page, 'admin@globex.test', GLOBEX);
  // A fresh server compiles the builder's code when it is first asked for: meanwhile the other
  // session is made ready.
  await page.goto(`http://${GLOBEX}/builder`, { waitUntil: 'commit' });
  other = await apiSignIn('admin@globex.test', GLOBEX);
  await discard();
});

// Also after a failure: no open draft.
test.afterAll(async () => {
  // The page first: a write of its own that is still on its way must not come after the discard.
  await page?.context().close();
  if (other) await discard();
});

test('QU05.95: the drawer is loaded when it is opened, and a question the AI has no change for says so', async () => {
  await button().waitFor();
  expect(code).toEqual([]);
  await button().click();
  await drawer().waitFor();
  await expect(drawer().getByLabel('What should be made or changed?')).toBeFocused();
  expect(code.some((path) => path.includes('AssistPanel'))).toBe(true);
  expect(code.filter((path) => path.includes('ProposalView'))).toEqual([]);

  // Not scripted: the real procedure, and the server's stand-in for the model.
  await drawer().getByLabel('What should be made or changed?').fill(WORDS);
  await propose();
  const nothing = drawer().locator('[data-slot="assist-nothing"]');
  await nothing.waitFor();
  await expect(nothing).toContainText('Nothing was proposed.');
  await expect(nothing).toContainText('Thank you for your message.');
  await scanState(page, 'drawer with the refusal');
  // The words are still there for the next question.
  await expect(drawer().getByLabel('What should be made or changed?')).toHaveValue(WORDS);
  expect(code.filter((path) => path.includes('ProposalView'))).toEqual([]);
});

test('QU05.80, .84, .92 and .95: the proposed page shows the real records read-only, nothing else can be used, and Discard leaves the draft as it was', async () => {
  const { draft, layers } = (await ok('builder.draftGet')) as {
    draft: Draft;
    layers: Pick<Draft, 'doc'>[];
  };
  const objects = [draft, ...layers].flatMap((l) => l.doc.objects);
  const type = objects.find((o) => o.kind === 'record_type' && o.key === 'company') as ConfigObject;
  const name = type.body?.labelFieldId as string;
  const answer = addPageAnswer(draft, title, {
    type: 'list',
    v: 1,
    settings: { typeId: type.id, columns: [{ field: name }] },
  });
  answer.issues.push({
    path: 'ops.1',
    code: 'kind_not_allowed',
    message: 'Operation 1 is about a role, which may not be proposed.',
  });
  await answerPropose(page, 'aiBuilder.propose', answer);

  const reads: Record<string, string>[] = [];
  page.on('request', (r) => {
    if (r.url().includes('/api/rpc/records/')) reads.push(r.headers());
  });
  await proposed();
  await expect(heading()).toBeFocused();
  expect(code.some((path) => path.includes('ProposalView'))).toBe(true);
  await expect(view().locator('[data-slot="assist-changes"] > li')).toHaveText([
    `Added: page "${title}"`,
  ]);
  await expect(view().locator('[data-slot="assist-issues"] [data-group="left"]')).toContainText(
    'A change you may not make was left out',
  );

  // The page is drawn with what the server gives this person, through the read-only preview client.
  // Asked as the list does, with its number of rows: other spec files may have made more companies.
  const { rows } = await ok('records.list', { typeId: type.id, limit: 25 });
  const cells = view().locator(`[data-slot="list-block"] tbody td[data-column="${name}"]`);
  await cells.first().waitFor();
  await expect(cells).toHaveCount(rows.length);
  expect((await cells.allInnerTexts()).sort()).toEqual(
    rows.map((r: { values: Record<string, string> }) => r.values[name]).sort(),
  );
  await expect(view().locator('[data-slot="preview-banner"]')).toHaveText(
    'This is a proposal by the AI. It is not in your draft yet.',
  );
  expect(reads.length).toBeGreaterThan(0);
  expect(reads.filter((h) => h['x-config-preview'] !== '1')).toEqual([]);

  // Only the proposal can be used.
  await expect(drawer()).toHaveCount(0);
  const sections = page.locator('nav[aria-label="Sections"]').getByRole('button');
  await expect(sections).not.toHaveCount(0);
  for (const other of [
    ...(await sections.all()),
    ...['Preview', 'Discard draft', 'Publish'].map((n) =>
      page.getByRole('button', { name: n, exact: true }),
    ),
  ]) {
    await expect(other).toBeDisabled();
  }
  await expect(page.locator('[data-slot="builder-section"]')).toHaveAttribute('inert');
  await scanState(page, 'proposal with a problem and its page');

  await view().getByRole('button', { name: 'Discard', exact: true }).click();
  await view().waitFor({ state: 'detached' });
  await expect(button()).toBeFocused();
  await expect(sections.first()).toBeEnabled();
  expect(writes).toEqual([]);
  expect((await stored()).rev).toBe(draft.rev);
});

test('QU05.88 and .90: a draft somebody else changed is not written over; asked again, the proposal is applied and not published', async () => {
  const before = await stored();
  await answerPropose(page, 'aiBuilder.propose', addPageAnswer(before, title));
  await button().click();
  await proposed();
  await expect(apply()).toBeEnabled();

  const theirs = addPageAnswer(before, unique('Theirs'));
  await ok('builder.draftApply', { expectedRev: before.rev, ops: theirs.ops });
  await apply().click();
  const stale = view().locator('[data-slot="assist-stale"]');
  await stale.waitFor();
  await expect(stale).toContainText('The draft was changed after this proposal was made');
  await expect(apply()).toBeDisabled();
  const now = await stored();
  const ids = (d: Draft) => d.doc.objects.map((o) => o.id);
  const added = (d: Draft) => ids(d).filter((id) => !ids(before).includes(id));
  expect(added(now)).toEqual([theirs.pageId]);

  const again = addPageAnswer(now, title);
  await answerPropose(page, 'aiBuilder.propose', again);
  await stale.getByRole('button', { name: 'Ask again' }).click();
  await expect(drawer().getByLabel('What should be made or changed?')).toHaveValue(WORDS);
  await proposed();
  await expect(stale).toHaveCount(0);
  await apply().click();
  await view().waitFor({ state: 'detached' });
  await expect(page.locator('[data-slot="assist-status"]')).toHaveText(
    'Applied to your draft. Nobody else sees it before you publish.',
  );
  await expect(page.locator('[data-slot="draft-state"]')).toHaveText('Unpublished changes');
  expect(added(await stored())).toEqual([theirs.pageId, again.pageId]);
  const { config } = await ok('config.resolved');
  expect(config.pages.map((p: { id: string }) => p.id)).not.toContain(again.pageId);
  // Once for each press on "Apply", and nothing else.
  expect(writes).toEqual(['/api/rpc/builder/draftApply', '/api/rpc/builder/draftApply']);
});
