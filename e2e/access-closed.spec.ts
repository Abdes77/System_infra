// What a person without the right learns of the access screens of track TUI02 (KU2c): nothing, by
// address or by call. A member without rights; an admin whose workspace has none of the keys; an
// admin whose role hides a field; and the two screens that are not there yet, for whom has every
// right. The members of `nordic` are kept by the server for 30 s after a request of theirs: the
// lesser admin is `viewer@`, and what depends on new roles is asked for with `expect.poll`.
import { randomUUID } from 'node:crypto';
import { expect, type Page, test } from '@playwright/test';
import { call, settingsNames, signIn, tenantHost, unique } from './helpers';
import {
  adminSession,
  COMPANY_PHONE,
  COMPANY_TYPE,
  NORDIC,
  ok,
  putBack,
  signInAdmin,
} from './unit-field';

const GLOBEX = tenantHost('globex');
/** The name of a company, in the template, and the page of one. */
const COMPANY_NAME = '0190f200-0000-7000-8000-000000011101';
const COMPANY_PAGE = '0190f200-0000-7000-8000-000000003005';
const DAY = new Date().toISOString().slice(0, 10);
const EXPORT = `/api/audit/export?from=${DAY}&to=${DAY}T23:59:59.999Z&format=csv`;

// biome-ignore lint/suspicious/noExplicitAny: configuration objects and answers are plain JSON
type Json = any;

/** What a test has to put back, last first. */
const undo: (() => Promise<unknown>)[] = [];
test.afterEach(() => putBack(undo));

const main = (page: Page) => page.getByRole('main');

/**
 * The page at `path` says that there is none, and nothing else. Whoever may open settings has the
 * way back to them above it, as at an address below `/settings` that never was.
 */
async function expectNotFound(page: Page, host: string, path: string): Promise<void> {
  const textAt = async (address: string) => {
    await page.goto(`http://${host}${address}`);
    await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Page not found');
    return main(page).innerText();
  };
  const said = await textAt(path);
  expect(said, path).toMatch(
    /^(Settings\s+)?Page not found\s+This page does not exist, or you cannot open it\.$/,
  );
  expect(said, path).toBe(await textAt('/settings/never-was'));
}

/** The texts of the user menu, which is closed again. */
async function userMenu(page: Page): Promise<string[]> {
  await page.locator('[data-slot="user-menu"]').click();
  const items = page.getByRole('menu').getByRole('menuitem');
  await expect(items.filter({ hasText: 'Sign out' })).toBeVisible();
  const texts = await items.allInnerTexts();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  return texts;
}

/** The answer of a path outside the procedures, as text. */
const read = (page: Page, path: string) =>
  page.evaluate(async (url) => {
    const answer = await fetch(url);
    return { status: answer.status, text: await answer.text() };
  }, path);

/** A refusal that says its code and nothing of what was asked for. */
async function expectRefused(page: Page, host: string, procedure: string, input: Json = {}) {
  const answer = await call(page, host, procedure, input);
  expect([401, 403, 404], `${procedure}: ${JSON.stringify(answer)}`).toContain(answer.status);
  expect(answer.data, procedure).toEqual({
    defined: true,
    code: expect.stringMatching(/^(UNAUTHORIZED|FORBIDDEN|NOT_FOUND)$/),
    status: answer.status,
    message: expect.not.stringMatching(/\d|@/),
  });
  return answer;
}

/** A member of `nordic` and a company, by the ids an admin sees. */
async function realIds() {
  const admin = await adminSession();
  const { members } = await ok(admin, 'members.list');
  const { rows } = await ok(admin, 'records.list', { typeId: COMPANY_TYPE });
  const person = (email: string) => members.find((m: Json) => m.email === email);
  return { admin, person, recordId: rows[0].id as string };
}

test('a member without the right finds no page and gets no answer', async ({ page }) => {
  const { person, recordId } = await realIds();
  await signIn(page, 'sales@nordic.test', NORDIC);
  const asked: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/^\/api\/(rpc\/(signin|audit|access|members|builder|people)\/|audit\/)/.test(path)) {
      asked.push(path);
    }
  });
  await expectNotFound(page, NORDIC, `/settings/${unique('nowhere')}`);
  for (const path of ['/settings/network', '/settings/audit-log', '/settings/members']) {
    await expectNotFound(page, NORDIC, path);
  }
  await expectNotFound(page, NORDIC, '/builder');
  const names = /members|network|audit|customize|builder/i;
  expect((await settingsNames(page, NORDIC)).filter((n) => names.test(n))).toEqual([]);
  await page.goto(`http://${NORDIC}/`);
  expect((await userMenu(page)).filter((n) => names.test(n))).toEqual([]);
  expect(asked).toEqual([]);

  // --- The calls themselves: the same for what is there and for what never was.
  const userId = person('branch@nordic.test').userId;
  const roleIds = person('admin@nordic.test').roleIds;
  const pairs: [string, Json, Json][] = [
    [
      'access.explain',
      { userId, typeId: COMPANY_TYPE, recordId },
      { userId: randomUUID(), typeId: randomUUID(), recordId: randomUUID() },
    ],
    [
      'access.viewers',
      { typeId: COMPANY_TYPE, recordId },
      { typeId: randomUUID(), recordId: randomUUID() },
    ],
    ['members.setRoles', { userId, roleIds }, { userId: randomUUID(), roleIds: [randomUUID()] }],
    [
      'builder.draftApply',
      { expectedRev: 0, ops: [{ op: 'remove', id: COMPANY_TYPE }] },
      { expectedRev: 9, ops: [{ op: 'remove', id: randomUUID() }] },
    ],
    ['signin.networkSet', { cidrs: [] }, { cidrs: ['192.0.2.0/24'], version: 7 }],
    ['audit.list', {}, { actorUserId: randomUUID() }],
  ];
  for (const [procedure, real, madeUp] of pairs) {
    const answer = await expectRefused(page, NORDIC, procedure, real);
    expect(answer).toEqual(await expectRefused(page, NORDIC, procedure, madeUp));
  }
  await expectRefused(page, NORDIC, 'signin.networkGet');
  const file = await read(page, EXPORT);
  expect(file.status).toBe(403);
  expect(JSON.parse(file.text).json).toEqual({
    defined: true,
    code: 'FORBIDDEN',
    status: 403,
    message: expect.not.stringMatching(/\d|@/),
  });
});

test('an admin of a workspace without the features finds neither page', async ({ page }) => {
  await signIn(page, 'admin@globex.test', GLOBEX);
  await expectNotFound(page, GLOBEX, '/settings/network');
  await expectNotFound(page, GLOBEX, '/settings/audit-log');
  const names = await settingsNames(page, GLOBEX);
  expect(names).toContain('Members');
  expect(names).not.toContain('Network');
  expect(names).not.toContain('Audit log');

  const { members } = (await call(page, GLOBEX, 'members.list')).data;
  const { rows } = (await call(page, GLOBEX, 'records.list', { typeId: COMPANY_TYPE })).data;
  const about = { typeId: COMPANY_TYPE, recordId: rows[0].id };
  for (const [procedure, input] of [
    ['access.explain', { ...about, userId: members[0].userId }],
    ['access.viewers', about],
    ['signin.networkGet', {}],
    ['signin.networkSet', { cidrs: [] }],
    ['audit.list', {}],
  ] as const) {
    const { data } = await expectRefused(page, GLOBEX, procedure, input);
    expect(data.code, procedure).toBe('NOT_FOUND');
  }
  expect((await read(page, EXPORT)).status).toBe(404);
});

test('an admin whose role hides a field meets neither its name nor its value', async ({ page }) => {
  test.setTimeout(180_000);
  const { admin, person } = await realIds();
  let start = await ok(admin, 'builder.draftGet');
  if (start.draft.open) {
    await ok(admin, 'builder.draftDiscard', { expectedRev: start.draft.rev });
    start = await ok(admin, 'builder.draftGet');
  }
  const latest = async () => (await ok(admin, 'builder.versions')).versions[0]?.version as number;
  const before = await latest();
  undo.push(async () => {
    if ((await latest()) > before) await ok(admin, 'builder.rollback', { toVersion: before });
  });

  // --- A lesser admin without the phone, and a role that reads a company by its phone.
  const phone = `+468${Math.floor(1e7 + Math.random() * 9e7)}`;
  const role = (name: string, grants: object, rule: object) => ({
    op: 'add',
    object: {
      id: randomUUID(),
      kind: 'role',
      key: `x_${unique(name).replaceAll('-', '_').toLowerCase()}`,
      body: { name: { en: unique(name) }, grants, rules: { [COMPANY_TYPE]: rule } },
    },
  });
  const lesser = role(
    'Lesser',
    { manageMembers: true },
    { read: { allow: true }, fields: { [COMPANY_PHONE]: 'hidden' } },
  );
  const caller = role(
    'Caller',
    {},
    {
      read: {
        allow: true,
        when: {
          v: 1,
          root: { op: 'eq', left: { field: COMPANY_PHONE }, right: { value: phone } },
        },
      },
    },
  );
  const { rev } = await ok(admin, 'builder.draftApply', {
    expectedRev: start.draft.rev,
    ops: [lesser, caller],
  });
  await ok(admin, 'builder.publish', { baseVersion: start.draft.baseVersion, expectedRev: rev });
  const give = async (email: string, roleId: string) => {
    const { userId, roleIds } = person(email);
    await ok(admin, 'members.setRoles', { userId, roleIds: [roleId] });
    undo.push(() => ok(admin, 'members.setRoles', { userId, roleIds }));
    return userId as string;
  };
  await give('viewer@nordic.test', lesser.object.id);
  const branch = await give('branch@nordic.test', caller.object.id);

  const made = await ok(admin, 'records.create', {
    typeId: COMPANY_TYPE,
    values: { [COMPANY_NAME]: unique('Called') },
  });
  const changed = await ok(admin, 'records.update', {
    typeId: COMPANY_TYPE,
    id: made.id,
    expectedVersion: made.version,
    values: { [COMPANY_PHONE]: phone },
  });
  undo.push(() =>
    ok(admin, 'records.remove', {
      typeId: COMPANY_TYPE,
      id: made.id,
      expectedVersion: changed.version,
    }),
  );
  await signIn(page, 'viewer@nordic.test', NORDIC);
  await expect
    .poll(
      async () => (await call(page, NORDIC, 'me.get')).data.roles?.map((r: { id: string }) => r.id),
      { timeout: 35_000 },
    )
    .toEqual([lesser.object.id]);

  // --- Who can see it, and why. The full admin is told of the phone, so the question is about it.
  const about = { typeId: COMPANY_TYPE, recordId: made.id };
  const of = (answer: Json) => answer.members.find((m: Json) => m.userId === branch);
  await expect
    .poll(async () => of(await ok(admin, 'access.viewers', about)), { timeout: 35_000 })
    .toMatchObject({ visible: true, roleIds: [caller.object.id] });
  const known = JSON.stringify(await ok(admin, 'access.explain', { ...about, userId: branch }));
  expect(known).toContain(COMPANY_PHONE);
  expect(known).toContain(phone);

  const says = async (procedure: string, input: Json) => {
    const { status, data } = await call(page, NORDIC, procedure, input);
    expect(status, `${procedure}: ${JSON.stringify(data)}`).toBe(200);
    return data;
  };
  const hidden = (text: string) => {
    expect(text).not.toContain(COMPANY_PHONE);
    expect(text).not.toContain(phone.slice(1));
    expect(text).not.toMatch(/\bphone\b/i);
  };
  const viewers = await says('access.viewers', about);
  expect(of(viewers)).toMatchObject({ visible: null, roleIds: [] });
  hidden(JSON.stringify(viewers));
  const why = await says('access.explain', { ...about, userId: branch });
  expect(why.record.visible).toBeNull();
  hidden(JSON.stringify(why));
  await expectRefused(page, NORDIC, 'access.explain', {
    ...about,
    userId: branch,
    fieldId: COMPANY_PHONE,
  });

  // --- The audit log, on the page and in the file: the change is there, the phone is not.
  await page.goto(`http://${NORDIC}/settings/audit-log?action=record.update`);
  const top = main(page).locator('tbody tr[data-audit]').first();
  await top.getByRole('button', { name: /^Details/ }).click();
  await expect(main(page).locator('tbody tr[data-audit] + tr:not([data-audit])')).toBeVisible();
  hidden(await main(page).innerText());
  const file = await read(page, `${EXPORT}&action=record.update`);
  expect(file.status).toBe(200);
  expect(file.text).toContain(made.id);
  hidden(file.text);
});

test('the screens of the second part are not there', async ({ page }) => {
  const { person, recordId } = await realIds();
  await signInAdmin(page);
  expect((await call(page, NORDIC, 'me.get')).data.features).toContain('access.explain');
  /** Nothing drawn, and no name or address of a control, speaks of the two screens. */
  const nothingLeadsThere = async () => {
    const said = await page.locator('body').evaluate((body) => {
      const of = (name: string) =>
        [...body.querySelectorAll(`[${name}]`)].map((e) => e.getAttribute(name));
      return [body.innerText, ...['aria-label', 'title', 'href', 'placeholder'].flatMap(of)];
    });
    expect(said.join('\n')).not.toMatch(/check access|who can see|access-explain/i);
  };

  const ids = new URLSearchParams({
    member: person('branch@nordic.test').userId,
    type: COMPANY_TYPE,
    record: recordId,
  });
  await expectNotFound(page, NORDIC, '/settings/access-explain');
  await expectNotFound(page, NORDIC, `/settings/access-explain?${ids}`);

  const names = await settingsNames(page, NORDIC);
  expect(names).toEqual(expect.arrayContaining(['Members', 'Network', 'Audit log']));
  await nothingLeadsThere();
  await page.locator('[data-slot="user-menu"]').click();
  await expect(page.getByRole('menu')).toBeVisible();
  await nothingLeadsThere();

  // --- A member: the row and each of its dialogs.
  await page.goto(`http://${NORDIC}/settings/members`);
  const row = page.locator('[data-member="branch@nordic.test"]');
  await expect(row).toBeVisible();
  await nothingLeadsThere();
  const buttons = row.getByRole('button');
  const more = row.locator('[aria-haspopup="menu"]');
  // Three buttons that open a dialog each, and the menu of TUI01 with the sign-out alone.
  await expect(buttons).toHaveCount(4);
  await expect(more).toHaveCount(1);
  const dialogs = row.locator('button:not([aria-haspopup="menu"])');
  await expect(dialogs).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    await dialogs.nth(i).click();
    await expect(page.getByRole('dialog').getByRole('button').first()).toBeVisible();
    await nothingLeadsThere();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await more.click();
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await nothingLeadsThere();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);

  // --- A record: its page has these buttons and no menu.
  await page.goto(`http://${NORDIC}/p/${COMPANY_PAGE}?item=${recordId}`);
  const detail = main(page).locator('[data-slot="detail-block"]');
  await expect(detail.locator('[data-slot="detail-section"]').first()).toBeVisible();
  await expect(detail.locator('[data-slot="detail-pdf"]')).toBeVisible();
  await expect(main(page).locator('[aria-haspopup="menu"]')).toHaveCount(0);
  await nothingLeadsThere();
});
