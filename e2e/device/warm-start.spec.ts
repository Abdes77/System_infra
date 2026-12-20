// The warm start (T13AS08; docs/design/part-13.md 2.5, 2.11, 2.12; Q13.9, Q13.10), on acme with
// `device.copy` switched on for this file: after a visit, a reload with `records.list` held back
// shows the stored rows of the last screen before `me.get` or `config.resolved` is asked; it shows
// only what the server confirmed: a row changed since shows its new value, a deleted row and the
// rows of a user whose role changed are absent.
import { expect, type Page, type Route, test } from '@playwright/test';
import { apiSignIn, call, signIn, unique } from '../helpers';
import { ACME, configOf, readDevice, setDeviceCopy, visitWithCopy } from './helpers';

const LIST_RPC = '**/api/rpc/records/list';
const ME_RPC = '**/api/rpc/me/get';
const CONFIG_RPC = '**/api/rpc/config/resolved';
const list = (page: Page) => page.getByRole('main').locator('[data-slot="list-block"]');

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], true);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], false);
});

/** Holds back every request of `page` to `patterns` until the returned function lets them go. */
async function hold(
  page: Page,
  patterns: string[],
): Promise<{ held: Route[]; release: () => Promise<void> }> {
  const held: Route[] = [];
  for (const pattern of patterns) {
    await page.route(pattern, (route) => {
      held.push(route);
    });
  }
  return {
    held,
    release: async () => {
      for (const pattern of patterns) await page.unroute(pattern);
      for (const route of held) await route.continue().catch(() => undefined);
    },
  };
}

/** Holds back every `records.list` request of `page`. */
const holdLists = (page: Page) => hold(page, [LIST_RPC]);

/** Waits until the profile has its sealed last screen (written once the page has settled). */
async function waitForLastScreen(page: Page): Promise<void> {
  await expect
    .poll(async () => (await readDevice(page)).profiles[0]?.lastScreen ?? null, {
      timeout: 15_000,
    })
    .not.toBeNull();
  // The screen of this very path, after the page settled (one second without a request).
  await page.waitForTimeout(2500);
}

test('T13A start: a reload shows the stored rows before me.get and config.resolved are asked', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin@acme.test', ACME);
  const s = await configOf(page, ACME);
  const typeId = s.typeId('company');
  const nameField = s.fieldId('company', 'name');
  const path = `/p/${s.pageId('company_list')}`;
  const raw = await visitWithCopy(page, ACME, path, ['list', 'me', 'config']);
  await waitForLastScreen(page);

  // The last screen's entries are in the profile: `me`, the configuration and the company list.
  const now = await readDevice(page);
  expect(now.entries.some((e) => e.kind === 'list' && e.typeId === typeId)).toBe(true);
  expect(now.entries.some((e) => e.kind === 'me')).toBe(true);
  expect(now.entries.some((e) => e.kind === 'config')).toBe(true);
  expect(raw.profiles[0]?.lastScreen).not.toBeNull();
  const firstName = ((await list(page).locator('tbody tr').first().textContent()) ?? '').trim();
  const shown = (await call(page, ACME, 'records.list', { typeId, limit: 100 })).data.rows as {
    values: Record<string, unknown>;
  }[];
  const name = shown
    .map((r) => String(r.values[nameField] ?? ''))
    .find((n) => n !== '' && firstName.includes(n));
  expect(name, `a company name in the first row "${firstName}"`).toBeTruthy();

  // Every request of the next document, each with whether the stored row was already drawn
  // when it was made (the app's own requests go through `fetch`).
  await page.addInitScript((wanted: string) => {
    const w = window as unknown as { __requests: { url: string; rowShown: boolean }[] };
    w.__requests = [];
    const rowShown = () =>
      document
        .querySelector('main [data-slot="list-block"] tbody tr')
        ?.textContent?.includes(wanted) === true;
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input);
      w.__requests.push({ url, rowShown: rowShown() });
      return original(input, init);
    };
  }, name as string);
  // The list, `me` and the configuration are all held back: the first screen needs none of them.
  const lists = await holdLists(page);
  const others = await hold(page, [ME_RPC, CONFIG_RPC]);
  try {
    await page.reload();
    await expect(list(page).locator('tbody tr').first()).toContainText(name as string);
    const requests = await page.evaluate(
      () => (window as unknown as { __requests: { url: string; rowShown: boolean }[] }).__requests,
    );
    const pathOf = (url: string) => new URL(url, `http://${ACME}`).pathname;
    const early = requests
      .filter((r) => /^\/api\/rpc\/(me\/get|config\/resolved)$/.test(pathOf(r.url)))
      .filter((r) => !r.rowShown);
    expect(early, JSON.stringify(requests.map((r) => [pathOf(r.url), r.rowShown]))).toEqual([]);
    // The start asked `device.open` before the row; the list itself was asked and held back.
    expect(requests.some((r) => pathOf(r.url) === '/api/rpc/device/open' && !r.rowShown)).toBe(
      true,
    );
    expect(lists.held.length).toBeGreaterThan(0);
  } finally {
    await others.release();
    await lists.release();
  }
});

test('T13A start: a row changed on the server shows its new value; a deleted row is absent', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin@acme.test', ACME);
  const s = await configOf(page, ACME);
  const typeId = s.typeId('company');
  const nameField = s.fieldId('company', 'name');
  const admin = await apiSignIn('admin@acme.test', ACME);
  const names = { kept: unique('Kept'), changed: unique('Before'), gone: unique('Gone') };
  const renamed = unique('After');
  const ids: string[] = [];
  try {
    for (const name of Object.values(names)) {
      const made = await admin.call('records.create', { typeId, values: { [nameField]: name } });
      expect(made.status).toBe(200);
      ids.push(made.data.id as string);
    }
    const path = `/p/${s.pageId('company_list')}`;
    await visitWithCopy(page, ACME, path, ['list', 'me', 'config']);
    for (const name of Object.values(names)) await expect(list(page)).toContainText(name);
    await waitForLastScreen(page);

    // Since the visit, on the server: one row renamed, one deleted.
    const [, changedId, goneId] = ids;
    const changed = await admin.call('records.get', { typeId, id: changedId });
    const updated = await admin.call('records.update', {
      typeId,
      id: changedId,
      expectedVersion: changed.data.version,
      values: { [nameField]: renamed },
    });
    expect(updated.status).toBe(200);
    const gone = await admin.call('records.get', { typeId, id: goneId });
    const removed = await admin.call('records.remove', {
      typeId,
      id: goneId,
      expectedVersion: gone.data.version,
    });
    expect(removed.status).toBe(200);

    const lists = await holdLists(page);
    try {
      await page.reload();
      await expect(list(page)).toContainText(names.kept);
      await expect(list(page)).toContainText(renamed);
      await expect(list(page)).not.toContainText(names.changed);
      await expect(list(page)).not.toContainText(names.gone);
      expect(lists.held.length).toBeGreaterThan(0);
    } finally {
      await lists.release();
    }
  } finally {
    for (const id of ids) {
      const row = await admin.call('records.get', { typeId, id });
      if (row.status === 200 && row.data) {
        await admin.call('records.remove', { typeId, id, expectedVersion: row.data.version });
      }
    }
  }
});

test('T13A start: after a role change the rows stored under the old role are not shown', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const admin = await apiSignIn('admin@acme.test', ACME);
  const members = (await admin.call('members.list')).data.members as {
    userId: string;
    email: string;
    roleIds: string[];
  }[];
  const person = members.find((m) => m.email === 'sales2@acme.test');
  expect(person).toBeTruthy();
  const sales2 = { userId: person?.userId as string, roleIds: person?.roleIds as string[] };
  const roles = (await admin.call('config.resolved')).data.config.roles as {
    id: string;
    key: string;
  }[];
  const viewer = roles.find((r) => r.key === 'viewer')?.id as string;

  await signIn(page, 'sales2@acme.test', ACME);
  const s = await configOf(page, ACME);
  const typeId = s.typeId('company');
  const nameField = s.fieldId('company', 'name');
  const path = `/p/${s.pageId('company_list')}`;
  await visitWithCopy(page, ACME, path, ['list', 'me', 'config']);
  await waitForLastScreen(page);
  const before = (await readDevice(page)).entries;
  const oldVersion = before[0]?.permissionsVersion;
  const names = (
    (await call(page, ACME, 'records.list', { typeId, limit: 100 })).data.rows as {
      values: Record<string, unknown>;
    }[]
  )
    .map((r) => String(r.values[nameField] ?? ''))
    .filter((n) => n !== '');
  expect(names.length).toBeGreaterThan(0);

  // Nothing of the app runs while the role changes.
  await page.goto(`http://${ACME}/api/health`);
  try {
    expect(
      (await admin.call('members.setRoles', { userId: sales2.userId, roleIds: [viewer] })).status,
    ).toBe(200);
    await expect
      .poll(async () => (await call(page, ACME, 'me.get')).data.permissionsVersion, {
        timeout: 45_000,
        intervals: [1000],
      })
      .not.toBe(oldVersion);

    const lists = await holdLists(page);
    try {
      await page.goto(`http://${ACME}${path}`);
      await expect(list(page)).toBeVisible();
      await page.waitForTimeout(1500);
      const text = (await list(page).textContent()) ?? '';
      for (const name of names) expect(text, `the stored row ${name}`).not.toContain(name);
      // And they are gone from the profile.
      await expect
        .poll(
          async () =>
            (await readDevice(page)).entries.filter((e) => e.permissionsVersion === oldVersion)
              .length,
        )
        .toBe(0);
    } finally {
      await lists.release();
    }
  } finally {
    await admin.call('members.setRoles', sales2);
  }
});
