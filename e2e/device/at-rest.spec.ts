// Nothing readable at rest (T13AS08; docs/design/part-13.md 5.2 cases 8 and 10; Q13.13), on acme
// with `device.copy` switched on for this file: after a visit the raw IndexedDB holds no marker
// string of the shown data, no record id and no address, and its profile row only the profile,
// the store id, the format, the branding, sizes and times; an entry of a session that ended on
// the server does not open with the next session's key and is gone after the next start.
import { expect, test } from '@playwright/test';
import { call, signIn, unique } from '../helpers';
import {
  ACME,
  configOf,
  endSessionOnServer,
  type RawEntry,
  readDevice,
  setDeviceCopy,
  visitWithCopy,
  waitForEntries,
} from './helpers';

const drawer = (page: import('@playwright/test').Page) => page.getByRole('dialog');

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], true);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME], false);
});

/** How many of `entries` open with the raw key `key` (AES-GCM, each bound to its place). */
async function openWith(
  page: import('@playwright/test').Page,
  key: string,
  entries: RawEntry[],
): Promise<number> {
  return page.evaluate(
    async ({ key, entries }) => {
      const bytes = (text: string) =>
        Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      const cryptoKey = await crypto.subtle.importKey(
        'raw',
        bytes(key),
        { name: 'AES-GCM' },
        false,
        ['decrypt'],
      );
      let opened = 0;
      for (const entry of entries) {
        try {
          await crypto.subtle.decrypt(
            {
              name: 'AES-GCM',
              iv: bytes(entry.sealed.iv),
              additionalData: new TextEncoder().encode(
                `erp-device-entry-v1|${entry.profile}|${entry.key}`,
              ),
              tagLength: 128,
            },
            cryptoKey,
            bytes(entry.sealed.data),
          );
          opened++;
        } catch {
          // does not open
        }
      }
      return opened;
    },
    { key, entries },
  );
}

test('T13A 8: after a visit the raw IndexedDB holds no marker, no shown name and no record id', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin@acme.test', ACME);
  const s = await configOf(page, ACME);
  const typeId = s.typeId('company');
  const nameField = s.fieldId('company', 'name');
  const marker = unique('AtRestMarker');
  const made = await call(page, ACME, 'records.create', {
    typeId,
    values: { [nameField]: marker },
  });
  expect(made.status).toBe(200);
  const markerId = made.data.id as string;
  try {
    const me = (await call(page, ACME, 'me.get')).data;
    await visitWithCopy(page, ACME, `/p/${s.pageId('company_list')}`, ['list']);
    const list = page.getByRole('main').locator('[data-slot="list-block"]');
    await expect(list).toContainText(marker);

    // A record drawer: the record of the marker.
    await list.getByRole('row', { name: new RegExp(marker) }).click();
    await expect(drawer(page).locator('[data-slot="detail-block"]')).toContainText(marker);
    const raw = await waitForEntries(page, ['list', 'record', 'me']);

    // What those pages showed: every company of the list, by name and id.
    const shown = (await call(page, ACME, 'records.list', { typeId, limit: 100 })).data.rows as {
      id: string;
      values: Record<string, unknown>;
    }[];
    const names = shown.map((r) => String(r.values[nameField] ?? '')).filter((n) => n !== '');
    expect(names).toContain(marker);
    expect(names.length).toBeGreaterThan(5);
    const ids = shown.map((r) => r.id);
    expect(ids).toContain(markerId);

    for (const value of [marker, ...names, ...ids, me.user.email as string]) {
      expect(raw.text, `the raw copy names ${value}`).not.toContain(value);
    }

    // The profile row: profile, store id, format, branding, sizes and times; the index and the
    // last screen only sealed.
    expect(raw.profiles).toHaveLength(1);
    const profile = raw.profiles[0] as unknown as Record<string, unknown>;
    expect(Object.keys(profile).sort()).toEqual([
      'branding',
      'bytes',
      'createdAt',
      'format',
      'index',
      'lastScreen',
      'profile',
      'storeId',
      'usedAt',
    ]);
    expect(profile.profile).toBe(`${me.tenant.id}:${me.user.id}`);
    for (const sealed of [profile.index, profile.lastScreen]) {
      expect(Object.keys(sealed as object).sort()).toEqual(['data', 'iv']);
    }
    // Each entry: an opaque handle, its kind and type, sizes, times and versions; the rest sealed.
    for (const entry of raw.entries) {
      expect(Object.keys(entry).sort()).toEqual([
        'bytes',
        'configVersion',
        'key',
        'kind',
        'permissionsVersion',
        'profile',
        'sealed',
        'storedAt',
        'typeId',
        'usedAt',
      ]);
      expect(Object.keys(entry.sealed).sort()).toEqual(['data', 'iv']);
      expect(entry.key).toMatch(/^[A-Za-z0-9_-]{22}$/);
    }
  } finally {
    const gone = await call(page, ACME, 'records.get', { typeId, id: markerId });
    if (gone.status === 200 && gone.data) {
      await call(page, ACME, 'records.remove', {
        typeId,
        id: markerId,
        expectedVersion: gone.data.version,
      });
    }
  }
});

test("T13A 10: an entry of an ended session does not open with the next session's key and is deleted", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin@acme.test', ACME);
  const s = await configOf(page, ACME);
  const listPath = `/p/${s.pageId('company_list')}`;
  const before = await visitWithCopy(page, ACME, listPath, ['list']);
  const oldHandles = new Set(before.entries.map((e) => e.key));
  const oldStoreId = before.profiles[0]?.storeId;

  // Nothing of the app runs while the session ends on the server and a new one begins.
  await page.goto(`http://${ACME}/api/health`);
  await endSessionOnServer(context, ACME);
  expect((await call(page, ACME, 'me.get')).status).toBe(401);
  await signIn(page, 'admin@acme.test', ACME);

  // The next start: the key `device.open` hands to the new session.
  const opened = page.waitForResponse(
    (r) => new URL(r.url()).pathname === '/api/rpc/device/open' && r.status() === 200,
  );
  await page.goto(`http://${ACME}${listPath}`);
  const answer = ((await (await opened).json()) as { json: { key: string; fresh: boolean } }).json;
  expect(answer.fresh).toBe(true);
  expect(answer.key).toMatch(/^[A-Za-z0-9_-]{43}$/);

  // The old entries are gone after the start; the new session writes its own.
  const after = await waitForEntries(page, ['list']);
  await expect
    .poll(async () => (await readDevice(page)).entries.filter((e) => oldHandles.has(e.key)).length)
    .toBe(0);
  expect(after.profiles).toHaveLength(1);
  expect(after.profiles[0]?.storeId).not.toBe(oldStoreId);

  // None of the old entries opens with the new key; the new entries do.
  expect(await openWith(page, answer.key, before.entries)).toBe(0);
  const fresh = (await readDevice(page)).entries;
  expect(fresh.length).toBeGreaterThan(0);
  expect(await openWith(page, answer.key, fresh)).toBe(fresh.length);
});
