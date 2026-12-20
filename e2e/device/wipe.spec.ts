// The wipes of the device copy (T13AS08; docs/design/part-13.md 2.9, 5.2 case 9; Q13.12), one test
// per trigger, on acme and the gallery with `device.copy` switched on for this file: a sign-out, a
// session refused by the server, a changed role, a published configuration, the tenant's setting
// `memory` set from another session while the page is open (wiped without a reload), the feature
// switched off and a support sign-in on the same browser. Afterwards the profile holds no entry of
// before (or no profile row exists). Each test sets back what it changed.
import { expect, type Page, test } from '@playwright/test';
import { type ApiSession, apiSignIn, call, signIn } from '../helpers';
import {
  ACME,
  configOf,
  endSessionOnServer,
  GALLERY,
  readDevice,
  setDeviceCopy,
  supportLink,
  visitWithCopy,
  waitForEmpty,
} from './helpers';

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME, GALLERY], true);
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  await setDeviceCopy([ACME, GALLERY], false);
});

/** Signs `email` in on acme and visits the company list until its answers are in the profile. */
async function visitCompanies(page: Page, email: string): Promise<string> {
  await signIn(page, email, ACME);
  const s = await configOf(page, ACME);
  const path = `/p/${s.pageId('company_list')}`;
  await visitWithCopy(page, ACME, path, ['list']);
  await expect(page.getByRole('main').locator('[data-slot="list-block"]')).toBeVisible();
  return path;
}

/** Marks the open document, so a test can tell that it was not loaded again. */
async function markDocument(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as { __sameDocument: boolean }).__sameDocument = true;
  });
}

async function sameDocument(page: Page): Promise<boolean> {
  return page.evaluate(
    () => (window as unknown as { __sameDocument?: boolean }).__sameDocument === true,
  );
}

/** Stages a profile of another user in the page's database, as an earlier sign-in left it. */
async function stageOtherProfile(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const opening = indexedDB.open('erp-device');
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          const tx = database.transaction(['profiles'], 'readwrite');
          const at = new Date().toISOString();
          tx.objectStore('profiles').put({
            profile: 'other-tenant:other-user',
            storeId: 'CCCCCCCCCCCCCCCCCCCCCC',
            format: 1,
            createdAt: at,
            usedAt: at,
            bytes: 0,
            index: null,
            lastScreen: null,
            branding: null,
          });
          tx.oncomplete = () => {
            database.close();
            resolve();
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
  );
}

/** The handles and versions of the entries stored now. */
async function storedNow(page: Page) {
  const { entries } = await readDevice(page);
  expect(entries.length).toBeGreaterThan(0);
  return {
    handles: new Set(entries.map((e) => e.key)),
    permissionsVersion: entries[0]?.permissionsVersion as number,
    configVersion: entries[0]?.configVersion as number,
  };
}

/** Waits until none of the entries stored before is left, and none under the old version. */
async function waitForOldGone(
  page: Page,
  before: { handles: Set<string> },
  old: (e: { permissionsVersion: number; configVersion: number }) => boolean,
): Promise<void> {
  await expect
    .poll(
      async () =>
        (await readDevice(page)).entries.filter((e) => before.handles.has(e.key) || old(e)).length,
      { timeout: 80_000, intervals: [1000], message: 'the entries stored before the change' },
    )
    .toBe(0);
}

test('T13A 9: signing out wipes every profile of the address', async ({ page }) => {
  await visitCompanies(page, 'admin@acme.test');
  await stageOtherProfile(page);
  expect((await readDevice(page)).profiles).toHaveLength(2);

  await page.locator('[data-slot="user-menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(`http://${ACME}/login`);
  await waitForEmpty(page);
});

test('T13A 9: a session refused by the server wipes the copy at the next request', async ({
  page,
  context,
}) => {
  await visitCompanies(page, 'admin@acme.test');
  await markDocument(page);
  await endSessionOnServer(context, ACME);

  // The next request of the app answers UNAUTHENTICATED.
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page).toHaveURL(`http://${ACME}/login`, { timeout: 45_000 });
  await waitForEmpty(page);
  expect(await sameDocument(page)).toBe(true);
});

test('T13A 9: a changed role drops the entries stored under the old permissions', async ({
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
  expect(viewer).toBeTruthy();

  await visitCompanies(page, 'sales2@acme.test');
  await markDocument(page);
  const before = await storedNow(page);
  try {
    const changed = await admin.call('members.setRoles', {
      userId: sales2.userId,
      roleIds: [viewer],
    });
    expect(changed.status).toBe(200);
    // The server reads roles with a delay of up to 30 s and the app asks `me` every 30 s.
    await waitForOldGone(page, before, (e) => e.permissionsVersion === before.permissionsVersion);
    expect(await sameDocument(page)).toBe(true);
  } finally {
    await admin.call('members.setRoles', sales2);
  }
});

test('T13A 9: a published configuration drops the entries stored under the old one', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const admin = await apiSignIn('admin@acme.test', ACME);
  const start = (await admin.call('builder.draftGet')).data as {
    draft: { open: boolean; rev: number; baseVersion: number };
    layers: { doc: { objects: { id: string; kind: string; key: string; body: object }[] } }[];
  };
  if (start.draft.open) await admin.call('builder.draftDiscard', { expectedRev: start.draft.rev });
  const publishedBefore = (
    (await admin.call('builder.versions')).data.versions as { version: number }[]
  )[0]?.version as number;
  expect(publishedBefore).toBeGreaterThan(0);

  await visitCompanies(page, 'admin@acme.test');
  await markDocument(page);
  const before = await storedNow(page);
  let published = false;
  try {
    const draft = (await admin.call('builder.draftGet')).data as typeof start;
    const dashboard = draft.layers
      .flatMap((l) => l.doc.objects)
      .find((o) => o.kind === 'page' && o.key === 'dashboard');
    expect(dashboard).toBeTruthy();
    const applied = await admin.call('builder.draftApply', {
      expectedRev: draft.draft.rev,
      ops: [
        {
          op: 'update',
          id: dashboard?.id,
          body: { ...dashboard?.body, title: { en: 'Dashboard (device copy test)' } },
        },
      ],
    });
    expect(applied.status, JSON.stringify(applied.data)).toBe(200);
    const done = await admin.call('builder.publish', {
      baseVersion: draft.draft.baseVersion,
      expectedRev: applied.data.rev,
    });
    expect(done.status, JSON.stringify(done.data)).toBe(200);
    published = true;
    // The server reads the configuration with a delay of up to 30 s and the app asks every 30 s.
    await waitForOldGone(page, before, (e) => e.configVersion === before.configVersion);
    expect(await sameDocument(page)).toBe(true);
  } finally {
    const now = (await admin.call('builder.draftGet')).data as typeof start;
    if (now.draft.open) await admin.call('builder.draftDiscard', { expectedRev: now.draft.rev });
    if (published) {
      const back = await admin.call('builder.rollback', { toVersion: publishedBefore });
      expect(back.status).toBe(200);
    }
  }
});

test("T13A 9: the tenant's setting memory wipes the open page's copy when it is shown again", async ({
  page,
}) => {
  const admin: ApiSession = await apiSignIn('admin@acme.test', ACME);
  expect((await admin.call('device.settingsGet')).data.mode).toBe('device');
  await visitCompanies(page, 'admin@acme.test');
  await markDocument(page);
  expect((await readDevice(page)).profiles).toHaveLength(1);
  try {
    const set = await admin.call('device.settingsSet', { mode: 'memory' });
    expect(set.status).toBe(200);

    // The page is hidden and shown again: the app asks for the mode, and wipes.
    const asked = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/rpc/device/open');
    await page.evaluate(() => {
      for (const state of ['hidden', 'visible']) {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => state,
        });
        document.dispatchEvent(new Event('visibilitychange'));
      }
    });
    expect((await (await asked).json()).json.mode).toBe('memory');
    await waitForEmpty(page);
    expect(await sameDocument(page)).toBe(true);

    // Nothing is written afterwards.
    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.locator('[data-slot="figure-block"]').first()).toBeVisible();
    await page.waitForTimeout(3000);
    expect(await readDevice(page)).toMatchObject({ profiles: [], entries: [] });
  } finally {
    await admin.call('device.settingsSet', { mode: 'device' });
  }
});

test('T13A 9: device.copy switched off wipes the copy at the next start', async ({ page }) => {
  test.setTimeout(180_000);
  const path = await visitCompanies(page, 'admin@acme.test');
  // Nothing of the app runs while the feature goes.
  await page.goto(`http://${ACME}/api/health`);
  try {
    await setDeviceCopy([ACME], false);
    const asked = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/rpc/device/open');
    await page.goto(`http://${ACME}${path}`);
    const answer = await asked;
    expect(answer.status()).toBe(404);
    expect((await answer.json()).json.code).toBe('NOT_FOUND');
    await waitForEmpty(page);
  } finally {
    await setDeviceCopy([ACME], true);
  }
});

test('T13A 9: a support sign-in on the same browser wipes the copy of the user', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, 'admin@gallery.test', GALLERY);
  const s = await configOf(page, GALLERY);
  await visitWithCopy(page, GALLERY, `/p/${s.pageId('x_list')}`, ['list']);
  const me = (await call(page, GALLERY, 'me.get')).data;
  expect(me.support).toBeNull();

  const url = await supportLink(me.tenant.id, me.user.id);
  await page.goto(url);
  await expect(page).toHaveURL(`http://${GALLERY}/`);
  const banner = page.locator('[data-slot="support-banner"]');
  await expect(banner).toBeVisible();
  await waitForEmpty(page);

  // The support session ends; the browser is signed out.
  await banner.getByRole('button', { name: 'End session' }).click();
  await expect(page).toHaveURL(`http://${GALLERY}/login`);
});
