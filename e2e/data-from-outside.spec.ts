// Data from outside, on `gallery`: from a connection to a data source that is tried in the
// builder, to a published page that shows its rows. One journey, lengthened leg by leg; the
// outside answers come from the file fake, under a path of this run.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { removeAnswers, setAnswers } from './egress';
import { call, tenantHost, unique } from './helpers';
import { adminOfGallery, scanState } from './journey';

const GALLERY = tenantHost('gallery');

interface Draft {
  open: boolean;
  rev: number;
  baseVersion: number;
  doc: { objects: { id: string; kind: string; key: string }[] };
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

test('a data source is tried in the builder and its rows are on a published page', async ({
  browser,
}) => {
  const run = unique('outside').replace('-', '_');
  const connection = { id: randomUUID(), key: run, name: run };
  const sourceKey = `x_${run}`;
  const pageId = randomUUID();
  const navId = randomUUID();
  const answers = [`api.example.com/${run}/rates/oslo`, `api.example.com/${run}/rates/nowhere`];
  setAnswers({
    [answers[0] as string]: { body: { items: [{ code: 'NOK', rate: 11.5 }] } },
    [answers[1] as string]: { status: 404, body: {} },
  });

  const page = await adminOfGallery(browser);
  const left = await draftOf(page);
  if (left.open) await ok(page, 'builder.draftDiscard', { expectedRev: left.rev });
  const published = await pageIds(page);
  const panel = page.locator('[data-slot="data-source-try"]');
  const city = panel.locator('[data-place="try.city"] input');
  const rows = panel.locator('tbody tr');
  const old = page.locator('[data-slot="data-source-try-old"]');
  let sourceId: string | undefined;

  try {
    await test.step('a connection, and a new source with a parameter and two columns', async () => {
      await ok(page, 'connections.create', {
        ...connection,
        connector: 'http',
        settings: { baseUrl: `https://api.example.com/${run}`, auth: 'none' },
      });
      await page.goto(`http://${GALLERY}/builder`);
      await page.getByRole('button', { name: 'Data sources', exact: true }).click();
      await page.getByRole('button', { name: 'Add data source' }).first().click();
      const form = page.locator('[data-slot="data-source-form"]');
      await form.locator('[data-place="name"] input').first().fill(run);
      await form.locator('[data-place="connectionKey"] select').selectOption(connection.key);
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
      await scanState(page, 'try it: the reason');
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
      await scanState(page, 'try it: rows from before a change, with a mistake');
      await from.fill('/rate');
      await expect(old).toHaveCount(0);
    });

    await test.step('a page with the block, published, shows the rows', async () => {
      sourceId = (await draftOf(page)).doc.objects.find((o) => o.key === sourceKey)?.id;
      expect(sourceId).toBeDefined();
      await publish(page, [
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
      await scanState(page, 'the published page with the block');
    });
  } finally {
    const draft = await draftOf(page);
    if (draft.open) await ok(page, 'builder.draftDiscard', { expectedRev: draft.rev });
    // The navigation item and the page first: each names the one after it.
    const objects = (await draftOf(page)).doc.objects;
    const made = [navId, pageId, sourceId].flatMap((id) => objects.filter((o) => o.id === id));
    // A source that was only saved in the draft went with the discard.
    if (made.length > 0) {
      await publish(
        page,
        made.map((o) => ({ op: 'remove', id: o.id })),
      );
    }
    const listed = (await ok(page, 'connections.list')).items as { id: string }[];
    if (listed.some((c) => c.id === connection.id)) {
      await ok(page, 'connections.remove', { id: connection.id });
    }
    removeAnswers(answers);
    expect(await pageIds(page)).toEqual(published);
    await page.context().close();
  }
});
