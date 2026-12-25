// Data from outside, on `gallery`, in four tests that need nothing of each other: a data source is
// built and tried in the builder; that same source, published, shows its rows on a page; a
// scheduled import writes records of a connection; and what the connections page says when a vendor
// sends the browser back. Each has a connection of its own; the outside answers come from the file
// fake, under a path of its run.
import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { scan } from './a11y/scan';
import { removeRecordsStarting } from './db';
import { removeAnswers, setAnswers } from './egress';
import { call, tenantHost, unique } from './helpers';
import { adminOfGallery } from './journey';

const GALLERY = tenantHost('gallery');

interface Draft {
  open: boolean;
  rev: number;
  baseVersion: number;
  doc: { objects: { id: string; kind: string; key: string; body: unknown }[] };
}

async function ok(page: Page, procedure: string, input: unknown = {}) {
  const res = await call(page, GALLERY, procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
}
const draftOf = async (page: Page): Promise<Draft> => (await ok(page, 'builder.draftGet')).draft;

/** Puts the operations in the draft and publishes it. */
async function publish(page: Page, ops: unknown[]): Promise<void> {
  const { rev } = await draftOf(page);
  const next: Draft = await ok(page, 'builder.draftApply', { expectedRev: rev, ops });
  await ok(page, 'builder.publish', { baseVersion: next.baseVersion, expectedRev: next.rev });
}

const pageIds = async (page: Page): Promise<string[]> =>
  ((await ok(page, 'config.resolved')).config.pages as { id: string }[]).map((p) => p.id).sort();

/** What a test works with: its name in this run, its connection and the page it is signed in on. */
interface Outside {
  page: Page;
  run: string;
  connection: { id: string; key: string; name: string };
  notes: string[];
  /** Ids of config objects the test publishes; each goes before the ones after it. */
  made: string[];
  /** The record type an import writes, and its text field. */
  note?: { typeId: string; body: string };
}

/** Runs `work` with a new connection and its answers, and puts the workspace back as it was. */
async function withOutside(browser: Browser, work: (outside: Outside) => Promise<void>) {
  const run = unique('outside').replace('-', '_');
  const connection = { id: randomUUID(), key: run, name: run };
  const notes = [`${run} first`, `${run} second`];
  const answers = [
    `api.example.com/${run}/rates/oslo`,
    `api.example.com/${run}/rates/nowhere`,
    `api.example.com/${run}/notes`,
  ];
  setAnswers({
    [answers[0] as string]: { body: { items: [{ code: 'NOK', rate: 11.5 }] } },
    [answers[1] as string]: { status: 404, body: {} },
    [answers[2] as string]: { body: { items: notes.map((title) => ({ title })) } },
  });

  const page = await adminOfGallery(browser);
  const left = await draftOf(page);
  if (left.open) await ok(page, 'builder.draftDiscard', { expectedRev: left.rev });
  const published = await pageIds(page);
  const outside: Outside = { page, run, connection, notes, made: [] };
  try {
    await ok(page, 'connections.create', {
      ...connection,
      connector: 'http',
      settings: { baseUrl: `https://api.example.com/${run}`, auth: 'none' },
    });
    await work(outside);
  } finally {
    const draft = await draftOf(page);
    if (draft.open) await ok(page, 'builder.draftDiscard', { expectedRev: draft.rev });
    const objects = (await draftOf(page)).doc.objects;
    const made = outside.made.flatMap((id) => objects.filter((o) => o.id === id));
    if (made.length > 0) {
      await publish(
        page,
        made.map((o) => ({ op: 'remove', id: o.id })),
      );
    }
    // The schedule and its records go before the connection it names.
    const schedules = (await ok(page, 'importSchedules.list')).items as {
      id: string;
      name: string;
    }[];
    for (const s of schedules.filter((s) => s.name === run)) {
      await ok(page, 'importSchedules.remove', { id: s.id });
    }
    const { note } = outside;
    if (note) await removeRecordsStarting('gallery', note.typeId, note.body, run);
    const listed = (await ok(page, 'connections.list')).items as { id: string }[];
    if (listed.some((c) => c.id === connection.id)) {
      await ok(page, 'connections.remove', { id: connection.id });
    }
    removeAnswers(answers);
    expect(await pageIds(page)).toEqual(published);
    await page.context().close();
  }
}

/** The parameter and the columns of the source below. */
const PARAM = { name: 'city', type: 'text' };
const COLUMNS = [
  { key: 'code', name: { en: 'Code' }, type: 'text', from: '/code' },
  { key: 'rate', name: { en: 'Rate' }, type: 'text', from: '/rate' },
];
/** The source the first test builds by hand and the second one shows on a page. */
const sourceOf = (run: string) => ({
  name: { en: run },
  kind: 'connector',
  connectionKey: run,
  operation: 'request',
  input: { method: 'GET', path: '/rates/{{param:city}}' },
  rows: { format: 'json', pointer: '/items' },
  params: [PARAM],
  columns: COLUMNS,
  cacheSeconds: 0,
});

test('a data source is built and tried in the builder', async ({ browser }) => {
  await withOutside(browser, async ({ page, run }) => {
    const panel = page.locator('[data-slot="data-source-try"]');
    const city = panel.locator('[data-place="try.city"] input');
    const rows = panel.locator('tbody tr');
    const old = page.locator('[data-slot="data-source-try-old"]');

    await test.step('a new source with a parameter and two columns', async () => {
      await page.goto(`http://${GALLERY}/builder`);
      await page.getByRole('button', { name: 'Data sources', exact: true }).click();
      await page.getByRole('button', { name: 'Add data source' }).first().click();
      const form = page.locator('[data-slot="data-source-form"]');
      await form.locator('[data-place="name"] input').first().fill(run);
      await form.locator('[data-place="connectionKey"] select').selectOption(run);
      await form.locator('[data-input="method"] select').selectOption('GET');
      await form.getByRole('region', { name: 'Parameters' }).getByRole('button').last().click();
      const param = form.locator('[data-slot="data-source-param-row"]');
      await param.locator('[data-place$=".name"] input').fill('city');
      await form.locator('[data-input="path"] input').fill('/rates/{{param:city}}');
      await form.locator('[data-place="rows.pointer"] input').fill('/items');
      const columns = form.locator('[data-slot="data-source-column-row"]');
      await form
        .locator('[data-place="columns"]')
        .getByRole('button', { name: 'Add', exact: true })
        .click();
      await expect(columns).toHaveCount(2);
      for (const [n, key, name] of [
        [0, 'code', 'Code'],
        [1, 'rate', 'Rate'],
      ] as const) {
        const column = columns.nth(n);
        await column.locator('[data-place$=".key"] input').fill(key);
        await column.locator('[data-place$=".name"] input').first().fill(name);
        await column.locator('[data-place$=".from"] input').fill(`/${key}`);
      }
      await form.locator('[data-place="cacheSeconds"] select').selectOption('0');
    });

    await test.step('"Try it" with an answer that gives a reason, then with rows', async () => {
      await city.fill('nowhere');
      await panel.getByRole('button', { name: 'Try it' }).click();
      await expect(panel.locator('[data-slot="data-source-try-reason"]')).toContainText(
        'error status instead of rows',
      );
      await scan(page, 'try it: the reason');
      await city.fill('oslo');
      await panel.getByRole('button', { name: 'Try again' }).click();
      await expect(rows).toHaveCount(1);
      await expect(rows.first()).toContainText('NOK');
      await expect(old).toHaveCount(0);
    });

    await test.step('a mistake at its field, the older rows marked; repaired', async () => {
      const column = page.locator('[data-slot="data-source-column-row"]').nth(1);
      const from = column.locator('[data-place$=".from"] input');
      await from.fill('rate');
      await from.blur();
      await expect(column.locator('[data-slot="field-errors"]')).toContainText('slash');
      await expect(old).toBeVisible();
      await expect(rows).toHaveCount(1);
      await scan(page, 'try it: rows from before a change, with a mistake');
      await from.fill('/rate');
      await expect(old).toHaveCount(0);
    });

    await test.step('the draft holds the source the next test publishes', async () => {
      const made = async () => (await draftOf(page)).doc.objects.find((o) => o.key === `x_${run}`);
      expect((await made())?.id).toBeDefined();
      await expect.poll(async () => (await made())?.body).toMatchObject(sourceOf(run));
    });
  });
});

test('a published page with the block shows the rows of its source', async ({ browser }) => {
  await withOutside(browser, async ({ page, run, made }) => {
    const sourceKey = `x_${run}`;
    const [navId, pageId, sourceId] = [randomUUID(), randomUUID(), randomUUID()];
    made.push(navId, pageId, sourceId);
    await publish(page, [
      {
        op: 'add',
        object: {
          id: sourceId,
          kind: 'data_source',
          key: sourceKey,
          body: sourceOf(run),
        },
      },
      {
        op: 'add',
        object: {
          id: pageId,
          kind: 'page',
          key: `${sourceKey}_page`,
          body: {
            title: { en: run },
            params: [],
            vars: [],
            root: {
              id: randomUUID(),
              type: 'datasource.table',
              v: 1,
              settings: { dataSourceId: sourceId, params: { city: { value: 'oslo' } } },
            },
          },
        },
      },
      // A page opens when the navigation or another page leads to it.
      {
        op: 'add',
        object: {
          id: navId,
          kind: 'nav_item',
          key: `${sourceKey}_nav`,
          body: { label: { en: run }, order: 2000, pageId },
        },
      },
    ]);
    await page.goto(`http://${GALLERY}/p/${pageId}`);
    await expect(page.getByRole('cell', { name: 'NOK' })).toBeVisible();
    await scan(page, 'the published page with the block');
  });
});

test('a scheduled import: previewed, saved, run now; the records are there', async ({
  browser,
}) => {
  await withOutside(browser, async (outside) => {
    const { page, run, connection, notes } = outside;
    const types = (await ok(page, 'config.resolved')).config.recordTypes as {
      id: string;
      key: string;
      fields: { id: string; key: string }[];
    }[];
    // No other test counts notes.
    const type = types.find((t) => t.key === 'note');
    const body = type?.fields.find((f) => f.key === 'body')?.id;
    expect(body).toBeDefined();
    const note = { typeId: type?.id as string, body: body as string };
    outside.note = note;
    await page.goto(`http://${GALLERY}/settings/imports`);
    await page.getByRole('button', { name: 'Add an import' }).first().click();
    const drawer = page.getByRole('dialog', { name: 'New import' });
    await drawer.getByLabel('Name', { exact: true }).fill(run);
    await drawer.getByLabel('Connection', { exact: true }).selectOption(connection.id);
    await drawer.locator('[data-input="method"] select').selectOption('GET');
    await drawer.locator('[data-input="path"] input').fill('/notes');
    await drawer.getByLabel('Place of the rows').fill('/items');
    await drawer.getByLabel('Record type').selectOption(note.typeId);
    await drawer.getByLabel('From, entry 1').fill('/title');
    await drawer.getByLabel('Field, entry 1').selectOption(note.body);
    await drawer.getByRole('button', { name: 'Preview' }).click();
    const preview = drawer.getByRole('table', { name: 'Preview of the rows' });
    await expect(preview.getByRole('cell')).toHaveText(notes);
    await expect(preview.getByRole('columnheader')).toHaveText(['Body']);
    await scan(page, 'the drawer of an import with its preview');
    await drawer.getByRole('button', { name: 'Save' }).click();
    await expect(drawer).toBeHidden();

    const schedule = page.locator('[data-slot="schedule"]').filter({ hasText: run });
    await schedule.getByRole('button', { name: run, exact: true }).click();
    await page.getByRole('button', { name: `Run now: ${run}` }).click();
    // Nothing polls: the list is read again as a person would do it, until the job is done.
    await expect(async () => {
      await page.getByRole('button', { name: 'Refresh', exact: true }).click();
      await expect(schedule).toContainText('2 created, 0 updated, 0 failed', { timeout: 200 });
    }).toPass({ intervals: [200], timeout: 30_000 });
    await expect(page.locator('[data-slot="schedule-details"]')).toContainText('Done');
    await scan(page, 'the imports table with an opened row');

    const written = await ok(page, 'records.list', {
      typeId: note.typeId,
      filter: {
        v: 1,
        root: { op: 'startsWith', left: { field: note.body }, right: { value: run } },
      },
      limit: 10,
    });
    expect(
      (written.rows as { values: Record<string, string> }[]).map((r) => r.values[note.body]).sort(),
    ).toEqual(notes);
  });
});

test('back from a vendor with a failure: said once, the address cleaned', async ({ browser }) => {
  await withOutside(browser, async ({ page, connection }) => {
    // `connectors.oauth` is off here: what the address says is shown all the same.
    const connections = `http://${GALLERY}/settings/connections`;
    await page.goto(`${connections}?oauth=failed&code=oauth_wrong_user`);
    const returned = page.locator('[data-slot="oauth-return"]');
    const row = page.locator(`[data-connection="${connection.key}"]`);
    await expect(returned).toHaveText('Another person started this sign-in. Start it yourself.');
    await expect(page).toHaveURL(connections);
    await expect(row).toBeVisible();
    await scan(page, 'connections: back from a vendor with a failure');
    await page.reload();
    await expect(row).toBeVisible();
    await expect(returned).toHaveCount(0);
  });
});
