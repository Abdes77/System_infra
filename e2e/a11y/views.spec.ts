// The way of a saved view from the builder to the blocks of a page (track TUI05), on globex, whose
// seed has the feature `views.core`: one journey with one sign-in in the builder and one publish,
// scanned as it goes (`scanState`). An administrator builds "Open deals" in the tab "Views" and
// sees it in the preview. A second view, with a field hidden from viewers, and a page of the test's
// own come through the API. On that page the rows and numbers of the list, the board, the chart and
// the figure are those of the API, and a viewer learns nothing of the hidden field.
// Afterwards globex is back at the version it had. That acme has no tab "Views" is seen in
// formulas.spec.ts.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { api, signIn, tenantHost, unique } from '../helpers';
import { DESKTOP, scanState } from './state';

const GLOBEX = tenantHost('globex');
const DEAL = '0190f200-0000-7000-8000-000000000103';
const NAME = '0190f200-0000-7000-8000-000000011301';
/** The money field `amount`, hidden from the role `viewer`. */
const AMOUNT = '0190f200-0000-7000-8000-000000011304';
const STAGE = '0190f200-0000-7000-8000-000000011305';
const OPEN = ['lead', 'qualified'];

test.use({ viewport: DESKTOP });
test.describe.configure({ mode: 'serial', timeout: 60_000 });

type ConfigObject = { id: string; kind: string; key: string; body?: Record<string, unknown> };
type Draft = { open: boolean; rev: number; baseVersion: number; doc: { objects: ConfigObject[] } };
type Money = { amount: number; currency: string };
type Row = { id: string; version: number; values: Record<string, unknown> };
type Group = { key: string; values: (number | Money[])[] };
type Session = (procedure: string, input?: unknown) => ReturnType<typeof ask>;

const openDeals = unique('Open deals');
const amounts = { id: randomUUID(), name: unique('Amounts'), key: `x_${unique('v').slice(2)}` };
const PAGE = randomUUID();
/** The blocks of the page: the first four show "Open deals", the last one the second view. */
const block = {
  list: randomUUID(),
  board: randomUUID(),
  chart: randomUUID(),
  figure: randomUUID(),
  amounts: randomUUID(),
};
/** Two amounts that nothing else on globex has. */
const money = [7_654_321, 8_765_432].map((amount) => ({ amount, currency: 'EUR' }));
const euros = (m: Money) =>
  new Intl.NumberFormat('en', { style: 'currency', currency: m.currency }).format(m.amount / 100);
/** What tells a person of the hidden field: the view that names it, the field, and its values. */
const secrets = [
  amounts.name,
  amounts.key,
  AMOUNT,
  ...money.flatMap((m) => [String(m.amount), euros(m)]),
];

/** The administrator's app, first the builder and then the page, and the viewer's. */
let page: Page;
let viewer: Page;
/** The API as the two people signed in on the pages see it, from Node. */
let admin: Session | undefined;
let asViewer: Session;
/** The requests for the code of the view editor (requirement KU5c). */
const code: string[] = [];
let publishedBefore = 0;
/** The records of the test. */
const made: Row[] = [];
/** "Open deals", made in the builder. */
let view: ConfigObject;
/** What the calls to the API said, both ways, by page. */
const wire = new Map<Page, Promise<string>[]>();

async function ask(
  cookie: string,
  procedure: string,
  input: unknown = {},
  // biome-ignore lint/suspicious/noExplicitAny: the shape of the answer depends on the procedure
): Promise<any> {
  const res = await api(GLOBEX, `/api/rpc/${procedure.replaceAll('.', '/')}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ json: input }),
  });
  const text = await res.text();
  expect(res.status, `${procedure} ${text}`).toBe(200);
  return JSON.parse(text).json;
}

/** Signs in on a page of its own, and calls the API with the same session. */
async function session(on: Page, email: string): Promise<Session> {
  await signIn(on, email, GLOBEX);
  const cookie = (await on.context().cookies(`http://${GLOBEX}`))
    .map((c) => `${c.name}=${c.value}`)
    .join('; ');
  return (procedure, input) => ask(cookie, procedure, input);
}

/** Keeps every request to the API and its whole answer, from now on. */
function listen(on: Page) {
  const heard: Promise<string>[] = [];
  wire.set(on, heard);
  on.on('requestfinished', (r) => {
    if (!new URL(r.url()).pathname.startsWith('/api/')) return;
    const answer = async () => (await r.response())?.text();
    heard.push(answer().then((text) => [r.url(), r.postData(), text].join('\n')));
  });
}
/** Which of the secrets the page itself or its calls to the API hold. */
async function told(on: Page): Promise<string[]> {
  const all = [await on.content(), ...(await Promise.all(wire.get(on) ?? []))].join('\n');
  return secrets.filter((s) => all.includes(s));
}

/**
 * Waits until all of it is over, also when a part fails: nothing may still write to the workspace
 * while it is put back.
 */
async function together(...work: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(work)).find((w) => w.status === 'rejected');
  if (failed) throw failed.reason;
}

const discard = async (call: Session) => {
  const { draft } = (await call('builder.draftGet')) as { draft: Draft };
  if (draft.open) await call('builder.draftDiscard', { expectedRev: draft.rev });
};
const version = async (call: Session): Promise<number> =>
  (await call('builder.versions')).versions[0].version;

/** The records and totals of "Open deals" as the API gives them to this person. */
async function expected(call: Session) {
  const query = { typeId: DEAL, filter: view.body?.filter };
  const [list, byStage, all] = await Promise.all([
    call('records.list', { ...query, sort: view.body?.sort, limit: 100 }),
    call('records.totals', { ...query, groupBy: { field: STAGE }, measures: [{ fn: 'count' }] }),
    call('records.totals', { ...query, measures: [{ fn: 'count' }] }),
  ]);
  return {
    rows: list.rows as Row[],
    byStage: byStage.groups as Group[],
    count: String(all.groups[0].values[0]),
  };
}

const at = (on: Page, id: string) => on.locator(`[data-block-id="${id}"]`);
const cells = (on: Page, id: string, field: string) =>
  at(on, id).locator(`tbody td[data-column="${field}"]`);
const columns = (heads: ReturnType<Page['locator']>) =>
  heads.evaluateAll((all) => all.map((th) => th.getAttribute('data-column')));
const texts = (rows: readonly Row[], field: string) => rows.map((r) => String(r.values[field]));
const label = (stage: string) => stage.charAt(0).toUpperCase() + stage.slice(1);

/** The app loads on the sign-in page while its person signs in: its one load of this journey. */
const load = (on: Page) => on.goto(`http://${GLOBEX}/login`, { waitUntil: 'commit' });
const loaded = (on: Page) => on.locator('main, form').first().waitFor();
/** Goes on without a second load, as a link of the app does: its router follows the history. */
const open = (on: Page, path: string) => on.evaluate((to) => history.pushState(null, '', to), path);

// What need not wait for each other goes side by side, here and in the tests: the viewer's app loads
// while the view is built, and one page is scanned while the API is asked.
test.beforeAll(async ({ browser }) => {
  const newPage = async () => (await browser.newContext()).newPage();
  [page, viewer] = await Promise.all([newPage(), newPage()]);
  code.length = 0;
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.includes('/views-editor/')) code.push(r.url());
  });
  await load(page);
  const call = await session(page, 'admin@globex.test');
  admin = call;
  await discard(call);
  await loaded(page);
  // A fresh server compiles the builder's code when it is first asked for: meanwhile the rest is
  // made ready.
  await open(page, '/builder');
  await load(viewer);
  const create = async (amount: Money, i: number) => {
    const values = { [NAME]: unique('A deal'), [STAGE]: OPEN[i], [AMOUNT]: amount };
    made.push(await call('records.create', { typeId: DEAL, values }));
  };
  const before = async () => {
    publishedBefore = await version(call);
  };
  await together(before(), ...money.map(create));
});

// Also after a failure: no open draft, the version from before, and no record of the test.
test.afterAll(async () => {
  // The pages first: a write of their own that is still on its way must not come after the discard.
  await Promise.all([page?.context().close(), viewer?.context().close()]);
  if (!admin) return;
  const call = admin;
  await discard(call);
  if (publishedBefore > 0 && (await version(call)) > publishedBefore) {
    await call('builder.rollback', { toVersion: publishedBefore });
  }
  await Promise.all(
    made
      .splice(0)
      .map((row) =>
        call('records.remove', { typeId: DEAL, id: row.id, expectedVersion: row.version }),
      ),
  );
});

test('QU05.66: a view is built in its tab, a column moved by keys, and the preview shows its records and totals', async () => {
  const call = admin as Session;
  const tab = page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Views', exact: true });
  await tab.waitFor();
  expect(code).toEqual([]);
  await tab.click();
  await page.getByRole('button', { name: 'New view' }).press('Enter');
  expect(code.length).toBeGreaterThan(0);

  const form = page.locator('[data-slot="view-form"]');
  await form.getByLabel('Text in en').fill(openDeals);
  await form.getByLabel('Record type').selectOption(DEAL);
  await form.getByRole('button', { name: 'Create view' }).press('Enter');
  const work = page.locator('[data-slot="view-work"]');
  await work.waitFor();
  await expect(work.getByRole('heading', { level: 3, name: openDeals })).toBeFocused();
  const part = (name: string) => work.locator(`[data-part="${name}"]`);

  // Stage, then name; the name is moved up by keys.
  const list = part('columns');
  const field = list.getByRole('combobox');
  await list.getByRole('button', { name: 'Add' }).press('Enter');
  await field.selectOption(STAGE);
  await list.getByRole('button', { name: 'Add' }).press('Enter');
  await field.last().selectOption(NAME);
  await list.getByRole('button', { name: 'Move item 2 up' }).press('Enter');
  await expect(field.first()).toHaveValue(NAME);

  const filter = part('filter');
  await filter.getByRole('button', { name: 'Add condition' }).press('Enter');
  await filter.getByLabel('Field').selectOption(STAGE);
  await filter.getByLabel('Operator').selectOption('in');
  for (const stage of OPEN) await filter.getByRole('checkbox', { name: label(stage) }).press(' ');
  await part('sort').getByRole('button', { name: 'Add' }).press('Enter');
  await part('sort').getByLabel('Field').selectOption(NAME);
  await part('groupBy').getByRole('combobox', { name: 'Group by' }).selectOption(STAGE);
  await expect(part('measures').getByLabel('Measure', { exact: true })).toHaveValue('count');

  // By keys, which need not wait until the page has scrolled there.
  await work.getByRole('button', { name: 'Save' }).press('Enter');
  await work.locator('[data-slot="view-status"]', { hasText: /^Saved$/ }).waitFor();
  const { draft } = (await call('builder.draftGet')) as { draft: Draft };
  view = draft.doc.objects.find(
    (o) => o.kind === 'view' && (o.body?.name as { en?: string })?.en === openDeals,
  ) as ConfigObject;
  expect(view.body).toEqual({
    name: { en: openDeals },
    typeId: DEAL,
    columns: [NAME, STAGE],
    filter: {
      v: 1,
      root: { op: 'in', left: { field: STAGE }, right: OPEN.map((value) => ({ value })) },
    },
    sort: [{ field: NAME, dir: 'asc' }],
    groupBy: { field: STAGE },
    measures: [{ fn: 'count' }],
  });

  const preview = work.locator('[data-slot="view-preview"]');
  const { rows, byStage } = await expected(call);
  const records = preview.locator('[data-slot="view-preview-records"]');
  await records.locator('tbody td').nth(1).waitFor();
  await expect(records.locator(`tbody td[data-column="${NAME}"]`)).toHaveText(
    texts(rows.slice(0, 10), NAME),
  );
  expect(await columns(records.locator('thead th'))).toEqual([NAME, STAGE]);
  // Narrower than its table, the preview scrolls until the end of the last column is in sight: the
  // card of the list, which cuts what is wider than itself, is as wide as the table.
  const [cell, card, region] = await records.evaluate((el) => {
    el.style.width = '6rem';
    el.scrollLeft = el.scrollWidth;
    const right = (sel: string) => el.querySelector(sel)?.getBoundingClientRect().right ?? 0;
    const ends = [right('thead th:last-child'), right('[data-slot="list-card"]')];
    const scrolls = el.scrollWidth > el.clientWidth;
    const end = scrolls ? el.getBoundingClientRect().right : 0;
    el.style.width = '';
    return [...ends, end] as [number, number, number];
  });
  expect(card).toBeGreaterThanOrEqual(cell);
  expect(region).toBeGreaterThanOrEqual(cell - 1);
  await expect(preview.locator('[data-slot="view-totals"] tbody tr')).toHaveText(
    byStage.map((g) => `${label(g.key)}${g.values[0]}`),
  );
});

/** Publishes the second view and the page with the blocks. */
async function publishPage(call: Session): Promise<void> {
  const { draft } = (await call('builder.draftGet')) as { draft: Draft };
  const node = (id: string, type: string, settings: Record<string, unknown>) => ({
    id,
    type,
    v: 2,
    settings: { typeId: DEAL, viewId: view.id, ...settings },
  });
  const added = (id: string, kind: string, key: string, body: Record<string, unknown>) => ({
    op: 'add',
    object: { id, kind, key, body },
  });
  const now = await call('builder.draftApply', {
    expectedRev: draft.rev,
    ops: [
      added(amounts.id, 'view', amounts.key, {
        name: { en: amounts.name },
        typeId: DEAL,
        columns: [NAME, AMOUNT],
        filter: view.body?.filter,
        sort: view.body?.sort,
      }),
      added(PAGE, 'page', `x_page_${amounts.key.slice(2)}`, {
        title: { en: openDeals },
        params: [],
        vars: [],
        root: {
          id: randomUUID(),
          type: 'text',
          v: 1,
          settings: { text: { en: 'Deals that are open' } },
          children: [
            node(block.list, 'list', {}),
            node(block.board, 'board', {
              columnFieldId: STAGE,
              titleFieldId: NAME,
              sumFieldId: AMOUNT,
            }),
            node(block.chart, 'chart', {}),
            node(block.figure, 'figure', {}),
            node(block.amounts, 'list', { viewId: amounts.id }),
          ],
        },
      }),
      // Without an item of the navigation the page does not open.
      added(randomUUID(), 'nav_item', `x_nav_${amounts.key.slice(2)}`, {
        label: { en: openDeals },
        order: 900,
        pageId: PAGE,
      }),
    ],
  });
  await call('builder.publish', { baseVersion: now.baseVersion, expectedRev: now.rev });
}

/** The rows and numbers of the blocks are those the API gives, the hidden field's values too. */
async function administratorSees(call: Session): Promise<void> {
  listen(page);
  // An open app asks for the configuration again when it is 30 seconds old: the clock of the page
  // goes on, nobody waits.
  await page.clock.setSystemTime(Date.now() + 31_000);
  await open(page, `/p/${PAGE}`);
  const { rows, byStage, count } = await expected(call);
  // The first rows: a list shows 25, and other spec files may have made more deals.
  const first = rows.slice(0, 25);
  await cells(page, block.list, NAME).first().waitFor();
  await expect(cells(page, block.list, NAME)).toHaveText(texts(first, NAME));
  await expect(cells(page, block.list, STAGE)).toHaveText(texts(first, STAGE).map(label));
  expect(await columns(at(page, block.list).locator('thead th'))).toEqual([NAME, STAGE]);

  const board = at(page, block.board);
  const sums = await call('records.totals', {
    typeId: DEAL,
    filter: view.body?.filter,
    groupBy: { field: STAGE },
    measures: [{ fn: 'sum', field: AMOUNT }],
  });
  for (const { key, values } of sums.groups as Group[]) {
    const column = board.locator(`[data-column-id="${key}"]`);
    await expect(column.locator('[data-slot="board-card-title"]')).toHaveText(
      texts(
        rows.filter((r) => r.values[STAGE] === key),
        NAME,
      ),
    );
    await expect(column.locator('[data-slot="board-column-total"]')).toHaveText(
      (values[0] as Money[]).map(euros).join(', '),
    );
  }
  await expect(board.locator('[data-slot="board-card"]')).toHaveCount(rows.length);
  await expect(at(page, block.chart).locator('[data-slot="chart-table"] tbody tr')).toHaveText(
    byStage.map((g) => `${label(g.key)}${g.values[0]}`),
  );
  await expect(at(page, block.figure).locator('[data-slot="figure-value"]')).toHaveText(count);

  // The second view gives the amounts to somebody who may see them.
  await expect(cells(page, block.amounts, NAME)).toHaveText(texts(first, NAME));
  await expect(cells(page, block.amounts, AMOUNT)).toHaveText(
    first.map((r) => (r.values[AMOUNT] ? euros(r.values[AMOUNT] as Money) : '—')),
  );
  // So `told` looks for the right words, in the right places.
  expect(await told(page)).toEqual(secrets);
}

/** The first view with its rows and numbers, and of the second one only that it is not available. */
async function viewerSees(): Promise<void> {
  await open(viewer, `/p/${PAGE}`);
  const { rows, byStage, count } = await expected(asViewer);
  const first = rows.slice(0, 25);
  await cells(viewer, block.list, NAME).first().waitFor();
  await expect(cells(viewer, block.list, NAME)).toHaveText(texts(first, NAME));
  const gone = at(viewer, block.amounts);
  await expect(gone).toHaveText('This view is not available to you');
  await expect(gone).toHaveAttribute('data-view-state', 'unavailable');
  await expect(at(viewer, block.chart).locator('[data-slot="chart-table"] tbody tr')).toHaveText(
    byStage.map((g) => `${label(g.key)}${g.values[0]}`),
  );
  await expect(at(viewer, block.figure).locator('[data-slot="figure-value"]')).toHaveText(count);
  // The two deals with an amount are among the rows: only the amount is missing.
  expect(rows.map((r) => r.id)).toEqual(expect.arrayContaining(made.map((r) => r.id)));

  const { config } = await asViewer('config.resolved');
  const ids = config.views.map((v: { id: string }) => v.id);
  expect(ids).toContain(view.id);
  expect(ids).not.toContain(amounts.id);
  await scanState(viewer, 'page with a view that is not available');
  await expect(viewer.locator('body')).not.toContainText('Amount');
  expect(await told(viewer)).toEqual([]);
}

test('QU05.65, .66 and .67: on a page the four blocks show what the API gives, and a viewer is told that the view with the hidden field is not available, and nothing of the field', async () => {
  const call = admin as Session;
  // Signed in only now, so all the viewer's app ever hears of the workspace is heard here too.
  const viewerSignsIn = async () => {
    await loaded(viewer);
    listen(viewer);
    asViewer = await session(viewer, 'viewer@globex.test');
  };
  const published = together(publishPage(call), viewerSignsIn());
  await together(
    Promise.all([scanState(page, 'full view with grouping, measures and preview'), published]).then(
      () => test.step('what an administrator sees', () => administratorSees(call)),
    ),
    published.then(() => test.step('what a viewer sees', viewerSees)),
  );
});
