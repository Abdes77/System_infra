// The AI help in the staff's template editor (track TUI05), on a template of its own: one journey
// with one sign-in. The owner opens the "Views" tab with its note, makes a view, describes a change,
// reads the proposal with its page and applies it: the draft holds it, the versions stay as they
// were. Only the AI's words are scripted (`e2e/assist.ts`). Afterwards the template is gone. That
// support has no way to the editor is seen in e2e/admin/templates.spec.ts.
import { expect, type Page, test } from '@playwright/test';
import postgres from 'postgres';
import { newId } from '../../packages/db/src/id';
import { ADMIN, signInStaff } from '../admin/helpers';
import { addPageAnswer, answerPropose } from '../assist';
import { call, unique } from '../helpers';
import { DESKTOP, scanState } from './state';

test.use({ viewport: DESKTOP });
test.describe.configure({ mode: 'serial', timeout: 60_000 });

const key = `t_${unique('a')
  .replace(/[^a-z0-9]/gi, '')
  .toLowerCase()}`.slice(0, 30);
const TYPE = newId();
const NAME = newId();
const title = unique('Things');
const NOTE =
  'A workspace needs the function "Saved views". Without it, a block with a view says that the view is not available.';

let page: Page;
let templateId: string;
/** The stored draft with the new view, which the proposal is made on. */
let before: Parameters<typeof addPageAnswer>[0];

// biome-ignore lint/suspicious/noExplicitAny: the shape of the answer depends on the procedure
async function ok(procedure: string, input: unknown): Promise<any> {
  const res = await call(page, ADMIN, procedure, input);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const stored = () => ok('templates.draftGet', { templateId });

test.beforeAll(async ({ browser }) => {
  page = await (await browser.newContext()).newPage();
  // The staff app loads while the owner signs in: its one load of this journey.
  await page.goto(`http://${ADMIN}/login`, { waitUntil: 'commit' });
  await signInStaff(page, 'owner');
  templateId = (await ok('templates.create', { key, name: `Template ${key}` })).id;
  const allow = { allow: true };
  const add = (id: string, kind: string, objectKey: string, body: unknown) => ({
    op: 'add',
    object: { id, kind, key: objectKey, body },
  });
  // Its one role may not publish: the proposal's new field is drawn all the same.
  await ok('templates.draftApply', {
    templateId,
    draftRev: 0,
    ops: [
      add(TYPE, 'record_type', 'thing', {
        name: { en: 'Thing' },
        pluralName: { en: 'Things' },
        storage: 'json',
      }),
      add(NAME, 'field', 'name', { typeId: TYPE, name: { en: 'Name' }, type: 'text', order: 10 }),
      add(newId(), 'role', 'worker', {
        name: { en: 'Worker' },
        grants: {},
        rules: { [TYPE]: { read: allow, create: allow, update: allow, delete: allow } },
      }),
    ],
  });
});

// Also after a failure: no template of this file. The staff API removes none, and this one is never
// published, so its rows may go.
test.afterAll(async () => {
  // The page first: a write of its own that is still on its way must not come after.
  await page?.context().close();
  const sql = postgres(process.env.MIGRATOR_PLATFORM_DATABASE_URL ?? '', { max: 1 });
  try {
    await sql`delete from platform.template_versions v using platform.templates t
      where t.id = v.template_id and t.key = ${key}`;
    await sql`delete from platform.templates where key = ${key}`;
  } finally {
    await sql.end({ timeout: 5 });
  }
});

test('QU05.66: the Views tab of a template says what a workspace needs, and a new view is made', async () => {
  // The sign-in page, or the first page behind it: the app runs. Then to the editor without a second
  // load, as a link of the app goes there: its router follows the browser's history.
  await page.locator('main, form').first().waitFor();
  await page.evaluate((path) => history.pushState(null, '', path), `/templates/${templateId}/edit`);
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Views', exact: true })
    .press('Enter');
  const editor = page.locator('[data-slot="views-editor"]');
  await expect(editor.locator('[data-slot="views-note"]')).toHaveText(NOTE);
  await scanState(page, 'views tab of a template with its note');

  await editor.getByRole('button', { name: 'New view' }).press('Enter');
  const form = editor.locator('[data-slot="view-form"]');
  await form.getByLabel('Text in en').fill('All things');
  await form.getByLabel('Record type').selectOption(TYPE);
  await form.getByRole('button', { name: 'Create view' }).press('Enter');
  // Level 3: the preview beside it shows the view's name in a heading of its own once it is drawn.
  await expect(editor.getByRole('heading', { name: 'All things', level: 3 })).toBeFocused();
  before = await stored();
  const views = before.doc.objects.filter((o) => o.kind === 'view');
  expect(views.map((v) => v.body?.typeId)).toEqual([TYPE]);
});

test('QU05.93 and .95: staff describe a change, read the proposal with its page and apply it; no version is written', async () => {
  const answer = addPageAnswer(before, title, {
    type: 'list',
    v: 1,
    settings: { typeId: TYPE, columns: [{ field: NAME }] },
  });
  // A template's own keys never start with `x_`: the server refuses them.
  const pageKey = 'ai_things';
  const proposedPage = answer.doc.objects.find((o) => o.id === answer.pageId);
  for (const object of [answer.ops[0]?.object, proposedPage]) {
    if (object) object.key = pageKey;
  }
  const added = newId();
  const field = {
    id: added,
    kind: 'field',
    key: 'priority',
    body: { typeId: TYPE, name: { en: 'Priority' }, type: 'text', order: 20 },
  };
  answer.ops.unshift({ op: 'add', object: field });
  answer.doc.objects.push({ ...field, rev: 1 } as (typeof answer.doc.objects)[number]);
  const list = proposedPage?.body?.root as {
    settings: { columns: { field: string }[] };
  };
  list.settings.columns.push({ field: added });
  await answerPropose(page, 'templates.aiPropose', answer);

  await page.locator('[data-slot="assist-open"]').press('Enter');
  const drawer = page.locator('[data-slot="assist-panel"]');
  await expect(drawer.locator('[data-slot="assist-reads"]')).toHaveText(
    'It reads this template only, never the data of a customer.',
  );
  // The staff may change everything, so every focus is offered.
  await expect(drawer.locator('select option')).toHaveCount(4);
  await drawer.getByLabel('What should be made or changed?').fill('A page that lists the things');
  await drawer.getByRole('button', { name: 'Propose', exact: true }).press('Enter');
  const view = page.locator('[data-slot="assist-proposal"]');
  await expect(view.locator('[data-slot="assist-changes"] > li')).toHaveText([
    'Added: field "Priority"',
    `Added: page "${title}"`,
  ]);
  // The columns of the draft and of the proposal; a template has no records.
  await expect(view.locator('[data-slot="list-block"] th[data-column]')).toHaveText([
    'Name',
    'Priority',
  ]);
  await scanState(page, "a template's proposal with its page");

  await view.getByRole('button', { name: 'Apply to the draft' }).press('Enter');
  await view.waitFor({ state: 'detached' });
  await expect(page.locator('[data-slot="assist-status"]')).toHaveText(
    'Applied to your draft. Nobody else sees it before you publish.',
  );
  const [after, { versions }] = await Promise.all([
    stored(),
    ok('templates.versions', { templateId }),
  ]);
  const ids = after.doc.objects.map((o: { id: string }) => o.id);
  expect(ids).toEqual(expect.arrayContaining([answer.pageId, added]));
  expect(versions).toEqual([]);
});
