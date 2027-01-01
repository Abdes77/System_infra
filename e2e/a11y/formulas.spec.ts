// The way of a formula from the builder to the values in a list and on a board (track TUI05), on
// globex, whose seed has the feature `records.formulas`: one journey with one sign-in and one
// publish in the builder, scanned as it goes (`scanState`). A record type of the test's own, its
// fields and a page with a list and a board are published through the API; the calculated field, the
// rule and the list's condition are made in the builder. Then a record is made in a form with a
// default, a live value, a field that appears and a rule, and its page shows what was saved and its
// number; meanwhile the jobs calculate what the list and the board show at the end.
// Afterwards globex is back at the version it had.
// The last test opens the builder on acme, which has none of the track's features.
// To save time each person's app loads once, and what need not wait for each other goes side by side.
import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { setComputedState, tenantIdOf } from '../db';
import { api, signIn, tenantHost, unique } from '../helpers';
import { DESKTOP, scanState } from './state';

const ACME = tenantHost('acme');
const GLOBEX = tenantHost('globex');

test.use({ viewport: DESKTOP });

type ConfigObject = { id: string; kind: string; key: string; body?: Record<string, unknown> };
type Draft = { open: boolean; rev: number; doc: { objects: ConfigObject[] } };
type Row = { id: string; values: Record<string, unknown> };

const section = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true });

/** The app loads on the sign-in page while its person signs in: its one load of this file. */
const load = (on: Page, host: string) => on.goto(`http://${host}/login`, { waitUntil: 'commit' });
const loaded = (on: Page) => on.locator('main, form').first().waitFor();
/** Goes on without a second load, as a link of the app does: its router follows the history. */
const open = (on: Page, path: string) => on.evaluate((to) => history.pushState(null, '', to), path);

/** Leaves for the first page. `/` sends on to it, and a step taken before that would be undone. */
async function goHome(on: Page) {
  await open(on, '/');
  await on.waitForURL('**/p/*');
}

/** The requests for the code of the formula editor (requirement KU5c), from now on. */
function editorRequests(page: Page): string[] {
  const asked: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).pathname.includes('/formula-editor/')) asked.push(r.url());
  });
  return asked;
}

/** acme's administrator with the builder open, and the requests of that page for the editor's code. */
let acme: Promise<{ page: Page; editorCode: string[] }> | undefined;
/** Begun while the journey on globex waits for the server; its test begins it when nobody has. */
function openAcme(browser: Browser) {
  acme ??= (async () => {
    const on = await (await browser.newContext()).newPage();
    const editorCode = editorRequests(on);
    await load(on, ACME);
    await signIn(on, 'admin@acme.test', ACME);
    await loaded(on);
    await open(on, '/builder');
    return { page: on, editorCode };
  })();
  // A failure is told by the test that awaits it.
  acme.catch(() => undefined);
  return acme;
}

/** Waits until all of it is over, also when a part fails: nothing may write while globex is put back. */
async function together(...work: Promise<unknown>[]): Promise<void> {
  const failed = (await Promise.allSettled(work)).find((w) => w.status === 'rejected');
  if (failed) throw failed.reason;
}

test.describe('formulas on globex', () => {
  test.describe.configure({ mode: 'serial', timeout: 90_000 });

  const suffix = unique('f').replace('-', '');
  const TYPE = randomUUID();
  const typeKey = `x_job_${suffix}`;
  const PAGE = randomUUID();
  /** The page with the form for a new record, and the page of one record. */
  const NEW_PAGE = randomUUID();
  const RECORD_PAGE = randomUUID();
  const field = {
    name: randomUUID(),
    stage: randomUUID(),
    qty: randomUUID(),
    rate: randomUUID(),
    price: randomUUID(),
    parent: randomUUID(),
    age: randomUUID(),
    parentAge: randomUUID(),
    parts: randomUUID(),
    reason: randomUUID(),
    number: randomUUID(),
  };
  const eur = (amount: number) => ({ amount, currency: 'EUR' });

  let page: Page;
  /** The session cookie of the administrator who is signed in on `page`. */
  let cookie = '';
  let editorCode: string[];
  let publishedBefore = 0;
  /** The field "Total", made in the builder. */
  let total = '';

  /** "Yard" is part of "House", "Door" of "Yard" and "Bin" of "Door". */
  let house: Row;
  let yard: Row;
  let door: Row;

  /** The values of a record; `parent` is the record it is part of. */
  const values = (
    name: string,
    qty: number,
    rate: number,
    price: number,
    parent?: Row,
    stage = parent ? 'done' : 'open',
  ) => ({
    [field.name]: name,
    [field.stage]: stage,
    [field.qty]: qty,
    [field.rate]: rate,
    [field.price]: eur(price),
    ...(parent ? { [field.parent]: parent.id } : {}),
  });

  /**
   * Calls the API as the signed-in administrator, from Node: a page that crashed must not keep
   * the workspace from going back to its old version.
   */
  // biome-ignore lint/suspicious/noExplicitAny: the shape of the answer depends on the procedure
  async function ask(procedure: string, input: unknown): Promise<{ status: number; data: any }> {
    const res = await api(GLOBEX, `/api/rpc/${procedure.replaceAll('.', '/')}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ json: input }),
    });
    return { status: res.status, data: JSON.parse((await res.text()) || '{}').json };
  }
  // biome-ignore lint/suspicious/noExplicitAny: the shape of the answer depends on the procedure
  async function ok(procedure: string, input: unknown = {}): Promise<any> {
    const res = await ask(procedure, input);
    expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data;
  }
  const discard = async () => {
    const { draft } = (await ok('builder.draftGet')) as { draft: Draft };
    if (draft.open) await ok('builder.draftDiscard', { expectedRev: draft.rev });
  };
  const version = async (): Promise<number> => (await ok('builder.versions')).versions[0].version;

  /** Puts "Total" on the form, the record page and the cards of the board, and publishes that. */
  async function showTotal() {
    const { draft, layers } = (await ok('builder.draftGet')) as {
      draft: Draft;
      layers: Pick<Draft, 'doc'>[];
    };
    const objects = [draft, ...layers].flatMap((l) => l.doc.objects);
    const { id } = objects.find(
      (o) => o.kind === 'field' && o.key === 'x_total' && o.body?.typeId === TYPE,
    ) as ConfigObject;
    total = id;
    // biome-ignore lint/suspicious/noExplicitAny: the pages are those of `beforeAll`
    const root = (pageId: string): any => objects.find((o) => o.id === pageId)?.body?.root;
    for (const pageId of [NEW_PAGE, RECORD_PAGE]) root(pageId).settings.sections[0].fields.push(id);
    const [, board] = root(PAGE).children;
    board.settings.cardFieldIds.push(id);
    const made = await ok('builder.draftApply', {
      expectedRev: draft.rev,
      ops: [NEW_PAGE, RECORD_PAGE, PAGE].map((pageId) => ({
        op: 'update',
        id: pageId,
        body: objects.find((o) => o.id === pageId)?.body,
      })),
    });
    await ok('builder.publish', { baseVersion: made.baseVersion, expectedRev: made.rev });
  }

  test.beforeAll(async ({ browser }) => {
    page = await (await browser.newContext()).newPage();
    editorCode = editorRequests(page);
    await load(page, GLOBEX);
    await signIn(page, 'admin@globex.test', GLOBEX);
    cookie = (await page.context().cookies(`http://${GLOBEX}`))
      .map((c) => `${c.name}=${c.value}`)
      .join('; ');
    // A fresh server compiles the builder's code when it is first asked for: it does so while the
    // workspace is made ready. The first test opens the builder anew.
    await together(
      prepare(),
      loaded(page).then(() => open(page, '/builder')),
    );
  });

  async function prepare() {
    await discard();
    publishedBefore = await version();

    const { draft, layers } = (await ok('builder.draftGet')) as {
      draft: Draft;
      layers: Pick<Draft, 'doc'>[];
    };
    const admin = [draft, ...layers]
      .flatMap((l) => l.doc.objects)
      .find((o) => o.kind === 'role' && o.key === 'admin' && o.body) as ConfigObject;
    const allow = { allow: true };
    let order = 0;
    const add = (id: string, key: string, en: string, body: Record<string, unknown>) => {
      order += 10;
      return {
        op: 'add',
        object: { id, kind: 'field', key, body: { typeId: TYPE, name: { en }, order, ...body } },
      };
    };
    const made = await ok('builder.draftApply', {
      expectedRev: draft.rev,
      ops: [
        {
          op: 'add',
          object: {
            id: TYPE,
            kind: 'record_type',
            key: typeKey,
            body: {
              name: { en: `Job ${suffix}` },
              pluralName: { en: `Jobs ${suffix}` },
              storage: 'json',
              labelFieldId: field.name,
            },
          },
        },
        add(field.name, 'x_name', 'Name', { type: 'text' }),
        add(field.stage, 'x_stage', 'Stage', {
          type: 'choice',
          defaultValue: { formula: '"open"' },
          options: [
            { id: 'open', label: { en: 'Open' } },
            { id: 'done', label: { en: 'Done' } },
            // On a phone this column is out of sight: its marks must not widen the page.
            { id: 'later', label: { en: 'Later' } },
          ],
        }),
        add(field.qty, 'x_qty', 'Quantity', { type: 'number' }),
        add(field.rate, 'x_rate', 'Rate', { type: 'number', defaultValue: { formula: '40' } }),
        add(field.price, 'x_price', 'Price', { type: 'money' }),
        add(field.parent, 'x_parent', 'Part of', {
          type: 'reference',
          targetTypeId: TYPE,
          indexed: true,
        }),
        // Both are calculated when shown; the second one reads another record's, so it is partial.
        add(field.age, 'x_age', 'Age in days', {
          type: 'number',
          computed: { formula: 'DAYS(TODAY() - DATE(created_at))' },
        }),
        add(field.parentAge, 'x_parent_age', 'Age of the whole', {
          type: 'number',
          computed: { formula: 'x_parent.x_age' },
        }),
        // Stored: a job calculates it from the records that are part of this one.
        add(field.parts, 'x_parts', 'Price of the parts', {
          type: 'money',
          computed: { formula: `SUM(${typeKey}.x_price)`, stored: true },
        }),
        add(field.reason, 'x_reason', 'Why so many', {
          type: 'text',
          showWhen: { formula: 'x_qty > 10' },
        }),
        add(field.number, 'x_number', 'Job number', {
          type: 'text',
          autoNumber: { pattern: 'JOB-{YYYY}-{seq:4}' },
        }),
        {
          op: 'update',
          id: admin.id,
          body: {
            ...admin.body,
            rules: {
              ...(admin.body?.rules as object),
              [TYPE]: { read: allow, create: allow, update: allow, delete: allow },
            },
          },
        },
        // Without an item of the navigation the page does not open.
        {
          op: 'add',
          object: {
            id: randomUUID(),
            kind: 'nav_item',
            key: `x_nav_${suffix}`,
            body: { label: { en: `Jobs ${suffix}` }, order: 900, pageId: PAGE },
          },
        },
        {
          op: 'add',
          object: {
            id: randomUUID(),
            kind: 'nav_item',
            key: `x_nav_new_${suffix}`,
            body: { label: { en: `New job ${suffix}` }, order: 901, pageId: NEW_PAGE },
          },
        },
        // "Total" comes onto these pages later: it is made in the builder.
        {
          op: 'add',
          object: {
            id: NEW_PAGE,
            kind: 'page',
            key: `x_new_${suffix}`,
            body: {
              title: { en: `New job ${suffix}` },
              params: [],
              vars: [],
              root: {
                id: randomUUID(),
                type: 'form',
                v: 1,
                settings: {
                  typeId: TYPE,
                  mode: 'create',
                  sections: [
                    {
                      title: { en: 'Job' },
                      fields: [
                        field.name,
                        field.stage,
                        field.qty,
                        field.rate,
                        field.reason,
                        field.age,
                      ],
                    },
                  ],
                },
                on: {
                  saved: { do: 'openPage', pageId: RECORD_PAGE, params: { job: { field: 'id' } } },
                },
              },
            },
          },
        },
        {
          op: 'add',
          object: {
            id: RECORD_PAGE,
            kind: 'page',
            key: `x_record_${suffix}`,
            body: {
              title: { en: `Job ${suffix}` },
              params: [{ name: 'job', type: 'id' }],
              vars: [],
              root: {
                id: randomUUID(),
                type: 'detail',
                v: 1,
                settings: {
                  typeId: TYPE,
                  recordId: { var: 'page.job' },
                  sections: [
                    {
                      title: { en: 'Job' },
                      fields: [
                        field.number,
                        field.name,
                        field.stage,
                        field.qty,
                        field.rate,
                        field.reason,
                        field.age,
                      ],
                    },
                  ],
                },
              },
            },
          },
        },
        {
          op: 'add',
          object: {
            id: PAGE,
            kind: 'page',
            key: `x_jobs_${suffix}`,
            body: {
              title: { en: `Jobs ${suffix}` },
              params: [],
              vars: [],
              root: {
                id: randomUUID(),
                type: 'text',
                v: 1,
                settings: { text: { en: 'All jobs' } },
                children: [
                  {
                    id: randomUUID(),
                    type: 'list',
                    v: 1,
                    settings: {
                      typeId: TYPE,
                      columns: [
                        { field: field.name },
                        { field: field.parentAge },
                        { field: field.parts, total: 'sum' },
                      ],
                    },
                  },
                  {
                    id: randomUUID(),
                    type: 'board',
                    v: 1,
                    settings: {
                      typeId: TYPE,
                      columnFieldId: field.stage,
                      titleFieldId: field.name,
                      cardFieldIds: [field.parentAge, field.parts],
                      sumFieldId: field.parts,
                    },
                  },
                ],
              },
            },
          },
        },
      ],
    });
    // The API checks a formula with the caller's published rights, so `formulas.check` does not
    // know a record type that only the draft has.
    await ok('builder.publish', { baseVersion: made.baseVersion, expectedRev: made.rev });

    // Made now, so that the job that adds up the prices of the parts runs while the builder is
    // used. "Total" comes later, so its values are calculated for records that are there already.
    const create = async (...of: Parameters<typeof values>): Promise<Row> =>
      ok('records.create', { typeId: TYPE, values: values(...of) });
    house = await create('House', 2, 3, 100);
    yard = await create('Yard', 4, 5, 3000, house);
    door = await create('Door', 1, 1, 500, yard);
    await create('Bin', 0, 9, 700, door, 'later');
  }

  // Also after a failure: no open draft, and the version from before.
  test.afterAll(async () => {
    if (publishedBefore > 0) {
      await discard();
      if ((await version()) > publishedBefore) {
        await ok('builder.rollback', { toVersion: publishedBefore });
      }
    }
    await page?.context().close();
  });

  test('QU05.35 and .38: a calculated field, a rule and a condition are written as formulas in the builder', async ({
    browser,
  }) => {
    // The builder reads the draft when it is opened: it was, before the test's type was there.
    await section(page, 'Data').waitFor();
    await goHome(page);
    await section(page, 'Data').waitFor({ state: 'detached' });
    await open(page, '/builder');
    await section(page, 'Data').click();
    const openType = page.locator(`[data-slot="type-list"] [data-type-key="${typeKey}"]`);
    await openType.click();

    // --- The field "Total", calculated from two others.
    await page.getByRole('button', { name: 'Add a field' }).click();
    const form = page.locator('[data-slot="field-form"]');
    await form.getByLabel('Text in en').fill('Total');
    await form.getByLabel('Type', { exact: true }).selectOption('number');
    const part = (name: string) => form.locator(`[data-section="${name}"]`);
    const showWhen = part('showWhen');
    const computed = part('computed');
    await showWhen.getByRole('button', { name: 'Show when' }).click();
    // The code of the editor is asked for with the first formula, not with the builder or the form.
    await expect(showWhen.getByRole('switch')).toBeVisible();
    expect(editorCode).toEqual([]);
    await showWhen.getByRole('switch').click();
    await showWhen.locator('textarea').fill('x_qty >');
    expect(editorCode.length).toBeGreaterThan(0);

    // The server judges that text while the next formula is begun.
    await computed.getByRole('button', { name: 'Computed value' }).click();
    await computed.getByRole('switch').click();
    const formula = computed.locator('textarea');
    await formula.pressSequentially('x_q');
    const suggestion = computed.getByRole('option');
    await expect(suggestion).toContainText(['Quantity']);
    await expect(showWhen).toContainText('The text is not a valid formula.');
    await scanState(page, 'field form with suggestions and an error', async () => {
      await formula.press('Control+Space');
      await expect(suggestion).not.toHaveCount(0);
    });

    // A refused formula keeps the field from being saved.
    const addField = form.getByRole('button', { name: 'Add field' });
    await expect(addField).toBeDisabled();
    await showWhen.locator('textarea').fill('x_qty > 0');

    // The rest by the keys alone.
    await formula.press('Control+Space');
    await expect(suggestion).toContainText(['Quantity']);
    await formula.press('Enter');
    await formula.pressSequentially(' * x_ra');
    await expect(suggestion).toContainText(['Rate']);
    await formula.press('Enter');
    await expect(formula).toHaveValue('x_qty * x_rate');
    await computed.getByText('Correct. Result: Number').waitFor();
    await expect(computed.locator('[data-slot="formula-mode"]')).toHaveText(
      'Calculated when a record is saved.',
    );
    await addField.click();
    await expect(page.locator('[data-slot="field-row"][data-field-key="x_total"]')).toBeVisible();

    // --- A rule. Its form opens under the list, so its heading takes the focus and is in view.
    const rules = page.locator('[data-slot="rules-editor"]');
    await rules.getByRole('button', { name: 'Add a rule' }).click();
    const rule = page.locator('[data-slot="rule-form"]');
    const heading = rule.getByRole('heading', { level: 4, name: 'Add a rule' });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    await rule.locator('textarea').fill('x_total >= 0');
    await rule.getByLabel('Text in en').fill('The total may not be negative');
    await rule.getByLabel('Show the message at').selectOption({ label: 'Quantity' });
    await rule.getByText('Correct. Result: Yes or no').waitFor();
    await rule.getByRole('button', { name: 'Save rule' }).click();
    await rules.locator('[data-slot="rule"]').first().waitFor();
    await expect(rules.locator('[data-slot="rule"]')).toHaveCount(1);
    await expect(rules.getByRole('button', { name: 'Add a rule' })).toBeFocused();

    // --- The list: a column for "Total", and its condition as a formula.
    await section(page, 'Pages').click();
    const openPage = (key: string) =>
      page.locator(`[data-slot="page-list"] [data-page-key="${key}_${suffix}"]`).click();
    const panel = page.locator('[data-slot="block-panel"]');
    const select = (type: string) =>
      page.locator(`[data-block-type="${type}"] [data-slot="block-select"]`).click();
    await openPage('x_jobs');
    await select('list');
    // The new field is offered as a column.
    const columns = panel
      .locator('fieldset')
      .filter({ has: page.locator('legend', { hasText: 'Columns' }) })
      .first();
    await columns.getByRole('button', { name: 'Add', exact: true }).press('Enter');
    await columns.getByLabel('Field', { exact: true }).last().selectOption({ label: 'Total' });
    await panel.getByRole('tab', { name: 'Formula' }).click();
    await panel.locator('[data-slot="expr-formula"] textarea').fill('x_qty > 0');
    await panel.getByText('A correct formula replaces the condition').waitFor();
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('[data-slot="draft-state"]')).toHaveText('No unpublished changes');

    // Two states are scanned after publishing. Meanwhile the jobs calculate the new field, it is put
    // on the pages, and acme's app loads.
    void openAcme(browser);
    await together(showTotal(), scanState(page, 'condition with its formula tab'));
    await panel.getByRole('tab', { name: 'Rules' }).click();
    await expect(panel.locator('select.rule-fields')).toHaveValue(field.qty);
    await section(page, 'Data').click();
    await openType.click();
    await rules.getByRole('button', { name: 'Change rule 1' }).click();
    await expect(rule.getByRole('heading', { level: 4, name: 'Change rule 1' })).toBeFocused();
    await rule.getByText('Correct. Result: Yes or no').waitFor();
    await scanState(page, 'rules editor');
    // Choosing a language does not close the form: it was open in both scans.
    await expect(rule).toBeVisible();
  });

  test('QU05.35, .36 and .38: a form shows its default, a live value, a field that appears and a rule, and the record page shows what was saved and its number', async () => {
    const sent: { values: Record<string, unknown> }[] = [];
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.endsWith('/records/create')) sent.push(r.postDataJSON().json);
    });
    // The jobs have stored the prices of the parts and the totals. They are read by id, and
    // the field is held back before the first page of this type: for a list, a total or the values of
    // a record page the server remembers for its process that a field was ready, as long as the
    // workspace has the same published version (where a type has tags and formulas, as in the CRM
    // template). The next test looks at the field that is held back.
    const parts = async (row: Row) =>
      (await ok('records.get', { typeId: TYPE, id: row.id })).values[field.parts]?.amount;
    const states = async () =>
      (await ok('formulas.status', { typeId: TYPE })).fields.map((f: { state: string }) => f.state);
    await expect
      .poll(
        async () => [await parts(house), await parts(yard), await parts(door), ...(await states())],
        { timeout: 30_000, intervals: [200] },
      )
      .toEqual([3000, 500, 700, 'ready', 'ready']);

    await setComputedState(await tenantIdOf('globex'), field.parts, 'filling');

    // The app reads the published version again when what it has is 30 s old.
    await page.clock.install({ time: Date.now() + 31_000 });
    await goHome(page);
    // The rule made in the builder holds for a save.
    const refused = await ask('records.create', {
      typeId: TYPE,
      values: values('Hole', -1, 2, 0),
    });
    expect(refused.status, JSON.stringify(refused.data)).toBe(422);

    await page.getByRole('link', { name: `New job ${suffix}`, exact: true }).click();
    const form = page.getByRole('main').locator('[data-slot="form-block"]');
    const at = (id: string) => form.locator(`[data-field="${id}"]`);
    const input = (id: string) => at(id).locator('input, select');
    const live = at(total).locator('output');

    // The defaults stand there, a value only the store can know says so, and two fields wait for a
    // quantity: "Total" and "Why so many".
    await expect(input(field.rate)).toHaveValue('40');
    await expect(input(field.stage)).toHaveValue('open');
    await expect(at(field.age)).toContainText('Calculated after saving');
    await expect(at(total)).toHaveCount(0);
    await expect(at(field.reason)).toHaveCount(0);
    await input(field.name).fill('Shed');
    await input(field.qty).fill('12');
    await expect(live).toHaveText('480');
    await input(field.reason).fill('One for each garden');

    // The rule made in the builder: its message stands at its field, and nothing is sent.
    await input(field.rate).fill('-5');
    await expect(live).toHaveText('-60');
    const save = form.getByRole('button', { name: 'Save' });
    const message = at(field.qty).locator('[data-slot="field-rule"]');
    await save.click();
    await expect(message).toHaveText('The total may not be negative');
    await expect(input(field.qty)).toBeFocused();
    await scanState(page, 'form with a rule message');
    await expect(message).toHaveText('The total may not be negative');
    expect(sent).toEqual([]);

    // Corrected: the message goes and the value follows.
    await input(field.rate).fill('30');
    await expect(message).toHaveCount(0);
    await expect(live).toHaveText('360');
    const shown = {
      [field.name]: await input(field.name).inputValue(),
      [field.qty]: Number(await input(field.qty).inputValue()),
      [field.rate]: Number(await input(field.rate).inputValue()),
      [field.reason]: await input(field.reason).inputValue(),
      [total]: Number(await live.textContent()),
    };
    const stage = await input(field.stage).inputValue();
    await save.click();

    // Its own page: what the form showed, and the number the store gave.
    const record = page.getByRole('main').locator('[data-slot="detail-block"]');
    const value = (id: string) => record.locator(`[data-field="${id}"] dd`);
    await expect(value(field.number)).toHaveText(/^JOB-\d{4}-\d{4}$/);
    for (const [id, was] of Object.entries(shown)) await expect(value(id)).toHaveText(String(was));
    await expect(value(field.stage)).toHaveText('Open');
    await expect(value(field.age)).toHaveText(/^\d+$/);

    // The same as the store has. The calculated value was not part of what was sent.
    const { [total]: _calculated, ...typed } = shown;
    expect(sent.map((s) => s.values)).toEqual([{ ...typed, [field.stage]: stage }]);
    const id = await record.getAttribute('data-record-id');
    const stored = await ok('records.get', { typeId: TYPE, id });
    // The fifth record of its type, after the four of `beforeAll`; a refused one takes no number.
    const number = `JOB-${stored.createdAt.slice(0, 4)}-0005`;
    expect(stored.values).toEqual({ ...shown, [field.stage]: stage, [field.number]: number });
    await expect(value(field.number)).toHaveText(number);
    await scanState(page, 'record page');
    // The list and the board of the next test show the four records of `beforeAll`.
    await ok('records.remove', { typeId: TYPE, id, expectedVersion: stored.version });
  });

  const list = () => page.getByRole('main').locator('[data-slot="list-block"]');
  const board = () => page.getByRole('main').locator('[data-slot="board-block"]');
  const cells = (fieldId: string) => list().locator(`tbody td[data-column="${fieldId}"]`);
  const marks = (kind: string) => page.locator(`[data-slot="computed-mark"][data-kind="${kind}"]`);

  test('QU05.35 and .38: the list and the board show the calculated values and their marks', async () => {
    await open(page, `/p/${PAGE}`);
    await board().locator('[data-card-id]').nth(3).waitFor();
    // The condition leaves "Bin" out of the list; the board has none.
    await expect(cells(field.name)).toHaveCount(3);
    await expect(board().locator('[data-card-id]')).toHaveCount(4);
    const row = (r: Row) => list().locator(`tr[data-row-id="${r.id}"]`);
    await expect(row(house).locator(`td[data-column="${total}"]`)).toHaveText('6');
    await expect(row(yard).locator(`td[data-column="${total}"]`)).toHaveText('20');
    await expect(
      board().locator(`[data-card-id="${yard.id}"] [data-field-id="${total}"]`),
    ).toContainText('20');
    await expect(row(house).locator(`td[data-column="${field.parts}"]`)).toContainText('30.00');
    // Three rows and four cards, each with both marks; each block explains them once.
    await marks('partial').nth(6).waitFor();
    await expect(marks('stale')).toHaveCount(7);
    await expect(marks('partial')).toHaveCount(7);
    await expect(page.locator('[data-slot="computed-notes"]')).toHaveCount(2);
    await expect(list().locator('tfoot')).toContainText('Being calculated');
    await expect(board().locator('[data-slot="board-column-total"]')).toHaveText([
      'Being calculated',
      'Being calculated',
      'Being calculated',
    ]);
    await scanState(page, 'list and board with marks');
  });

  test('QU05.37: a list sorted by a field that is being calculated says so, then shows its rows without a reload', async () => {
    let loads = 0;
    page.on('load', () => {
      loads += 1;
    });
    await list().getByRole('button', { name: 'Price of the parts' }).click();
    const filling = list().locator('[data-slot="list-filling"]');
    await expect(filling).toContainText('This field is being calculated.');
    await expect(filling.getByRole('button', { name: 'Show without sorting' })).toBeVisible();
    await expect(cells(field.name)).toHaveCount(0);

    await setComputedState(await tenantIdOf('globex'), field.parts, 'ready');
    await page.clock.fastForward(5_000);
    await expect(cells(field.name)).toHaveText(['Yard', 'Door', 'House']);
    await expect(filling).toHaveCount(0);
    await expect(list().locator(`th[data-column="${field.parts}"]`)).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
    // The totals and the marks follow by themselves too.
    await expect(list().locator('tfoot')).toContainText('42.00');
    await expect(board().locator('[data-slot="board-column-total"]').first()).toContainText(
      '30.00',
    );
    expect(loads).toBe(0);
  });
});

test('QU05.28: without the feature the builder on acme has no formula section', async ({
  browser,
}) => {
  const { page, editorCode } = await openAcme(browser);
  // This section needs a feature too: once it is there, the builder knows acme's features.
  await expect(section(page, 'Theme')).toBeVisible();
  // Nor is there a way into the AI help.
  await expect(page.locator('[data-slot="assist-open"]')).toHaveCount(0);
  // Nor a tab for saved views.
  await expect(section(page, 'Views')).toHaveCount(0);
  await section(page, 'Data').click();
  // A rule that is stored stays in sight without the feature: the template gives `company` one.
  await page.locator('[data-slot="type-list"] [data-type-key="company"]').click();
  const stored = page.locator('[data-slot="rules-editor"]');
  await expect(stored.locator('[data-slot="rule"]')).toHaveCount(1);
  // It is only shown: no button to add, edit or remove one.
  await expect(stored.getByRole('button')).toHaveCount(0);
  // A type without a rule has nothing to show.
  await page.locator('[data-slot="type-list"] [data-type-key="contact"]').click();
  await page.getByRole('button', { name: 'Add a field' }).click();
  const form = page.locator('[data-slot="field-form"]');
  await expect(form.getByLabel('Type', { exact: true })).toBeVisible();
  await expect(form.locator('[data-slot="formula-section"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="rules-editor"]')).toHaveCount(0);
  expect(editorCode).toEqual([]);
  await page.context().close();
});
