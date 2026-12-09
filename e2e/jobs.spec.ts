// The job system on the stack's own workers (track T02A): a company created in the browser on
// acme writes the outbox row `record.created` and its pointer in `jobs.due`; the client worker of
// the stack (`pnpm worker`, started by tools/dev/stack.mjs) dispatches the pointer and settles
// the event, so within 10 seconds the row has `processed_at` and no pointer of it is left. Both
// workers of the stack show a heartbeat younger than 30 seconds. The reads go through e2e/db.ts.
import { expect, type Page, test } from '@playwright/test';
import { pointerCount, recordEventOf, tenantIdOf, workerHeartbeats } from './db';
import { call, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const drawer = (page: Page) => page.getByRole('dialog');

type Config = {
  pages: { id: string; key: string }[];
  recordTypes: { id: string; key: string; fields: { id: string; key: string }[] }[];
};

/** The page of the company list, the company type and its name field, for the signed-in user. */
async function companies(page: Page) {
  const { data } = await call(page, ACME, 'config.resolved');
  const config = data.config as Config;
  const type = config.recordTypes.find((t) => t.key === 'company');
  const listPage = config.pages.find((p) => p.key === 'company_list')?.id;
  const nameField = type?.fields.find((f) => f.key === 'name')?.id;
  if (!type || !listPage || !nameField) throw new Error('jobs.spec: acme has no company list');
  return { typeId: type.id, listPage, nameField };
}

/** The stored companies with this name. */
async function named(page: Page, typeId: string, nameField: string, name: string) {
  const found = await call(page, ACME, 'records.list', {
    typeId,
    filter: { v: 1, root: { op: 'eq', left: { field: nameField }, right: { value: name } } },
  });
  return (found.data?.rows ?? []) as { id: string; version: number }[];
}

test('jobs: a record created in the browser is dispatched and settled by the worker of the stack', async ({
  page,
}) => {
  await signIn(page, 'sales@acme.test', ACME);
  const c = await companies(page);
  const name = unique('Jobs company');
  try {
    // The change, made in the browser: a company created in the drawer of its list.
    await page.goto(`http://${ACME}/p/${c.listPage}`);
    await page.getByRole('button', { name: 'New record' }).click();
    await drawer(page).locator(`[data-field="${c.nameField}"]`).locator('input').fill(name);
    await drawer(page).getByRole('button', { name: 'Save' }).click();
    await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText(name);
    const [record] = await named(page, c.typeId, c.nameField, name);
    expect(record).toBeDefined();

    // Its outbox row exists in the tenant ...
    const tenantId = await tenantIdOf('acme');
    const written = await recordEventOf(tenantId, 'record.created', String(record?.id));
    expect(written).not.toBeNull();
    const eventId = String(written?.id);

    // ... and within 10 seconds the worker has taken its pointer and settled the event.
    await expect
      .poll(
        async () => {
          const event = await recordEventOf(tenantId, 'record.created', String(record?.id));
          return { processed: event?.processedAt != null, pointers: await pointerCount(eventId) };
        },
        { timeout: 10_000, intervals: [250] },
      )
      .toEqual({ processed: true, pointers: 0 });
    const done = await recordEventOf(tenantId, 'record.created', String(record?.id));
    const took = Number(done?.processedAt) - Number(done?.createdAt);
    expect(took).toBeGreaterThanOrEqual(0);
    expect(took).toBeLessThan(10_000);

    // Both workers of the stack beat: one of kind `worker`, one of kind `staff`.
    const beats = await workerHeartbeats();
    const fresh = (kind: string) => beats.some((b) => b.kind === kind && b.ageSeconds < 30);
    expect(fresh('worker')).toBe(true);
    expect(fresh('staff')).toBe(true);
  } finally {
    // Ten companies per workspace again, as the other tests expect.
    for (const row of await named(page, c.typeId, c.nameField, name)) {
      await call(page, ACME, 'records.remove', {
        typeId: c.typeId,
        id: row.id,
        expectedVersion: row.version,
      });
    }
  }
});
