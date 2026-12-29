// Two people of one workspace in one browser, on acme: a tab shows a list as one person when
// another person signs in in a second tab. The first tab keeps what is on its screen until it
// reads `me.get` again; from then on nothing of the first person may be shown or held in it, not
// for one frame. Last, the same for two staff members in one browser, on the staff console.
//
// What makes the tab learn: the 30 s polls of `me.get` (the shell's and the runtime's own), the
// window's focus (the runtime's only, without the change feed), a page that opens (the runtime's;
// the shell's too when it is older than 30 s), and with the change feed an answer that carries
// another `permissionsVersion`, or else the 300 s poll. Whichever of the two learns it first tells
// the other in the same tick. The tab's clock is Playwright's, so the waits are short.
//
// - Another role: the second person's role reads their own deals only and hides the amount.
// - The same role: `permissionsVersion` is equal, so nothing but the user id tells the two apart.
//
// A browser paints between two tasks, never inside one. So the witness also notes what the tab is
// at the start of the task after each change (`painted`): in every such state in which the tab
// knows the second person, whoever of its two query clients learnt it, nothing of the first person
// is on screen or held, their name in the user menu included.
import { randomUUID } from 'node:crypto';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { ADMIN, STAFF, signInStaff } from './admin/helpers';
import { setFeatureOverride } from './db';
import { type ApiSession, apiSignIn, browserFetch, signIn, tenantHost, unique } from './helpers';

const ACME = tenantHost('acme');
const DEAL = '0190f200-0000-7000-8000-000000000103';
const DEAL_NAME = '0190f200-0000-7000-8000-000000011301';
const DEAL_AMOUNT = '0190f200-0000-7000-8000-000000011304';
const DEAL_STAGE = '0190f200-0000-7000-8000-000000011305';
const FEED = 'changes.feed';
/** The longest the server keeps a member's roles or a tenant's features, with some room. */
const SERVER_DELAY = { timeout: 45_000, intervals: [1000] };

type Draft = { draft: { open: boolean; rev: number } };
type Me = {
  user: { id: string; email: string; name: string };
  roles: { id: string }[];
  features: string[];
  permissionsVersion: number;
};
type Who = 'admin' | 'sales2' | 'guest';
interface Person {
  email: string;
  id: string;
  /** What the user menu shows. */
  label: string;
  session: ApiSession;
}

const mark = unique('two').replaceAll('-', '');
const roleId = randomUUID();
const pages = { first: randomUUID(), second: randomUUID(), detail: randomUUID() };
const dealOf = (who: Who) => `${mark} deal of ${who}`;
/** Minor units per deal, and what the screen and an answer have of each of them. */
const amounts: Record<Who, number> = { admin: 98765401, sales2: 98765402, guest: 98765403 };
const AMOUNT_SHOWN = '987,654.0';
const AMOUNT = [AMOUNT_SHOWN, '9876540'];

let admin: ApiSession | undefined;
let publishedBefore: number | undefined;
let sales2Before: { userId: string; roleIds: string[] } | undefined;
let people: Record<Who, Person>;
const deals: string[] = [];

/** The data of an answer that must be 200. */
function done<T>(answer: { status: number; data: T }): T {
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  return answer.data;
}

const meOf = async (session: ApiSession): Promise<Me> => done(await session.call('me.get'));

async function personOf(session: ApiSession): Promise<Person> {
  const { user } = await meOf(session);
  return { email: user.email, id: user.id, label: user.name || user.email, session };
}

async function newestVersion(session: ApiSession): Promise<number> {
  const { versions } = done(await session.call('builder.versions'));
  return (versions as { version: number }[])[0]?.version ?? 0;
}

async function discardDraft(session: ApiSession): Promise<void> {
  const { draft } = done(await session.call('builder.draftGet')) as Draft;
  if (draft.open) done(await session.call('builder.draftDiscard', { expectedRev: draft.rev }));
}

/** Switches the change feed of acme and waits until the server answers so. */
async function changeFeed(on: boolean): Promise<void> {
  await setFeatureOverride('acme', FEED, on);
  const session = admin as ApiSession;
  await expect
    .poll(async () => (await meOf(session)).features.includes(FEED), SERVER_DELAY)
    .toBe(on);
}

/** A list of this run's deals; two page sizes are two entries of the cache. */
const listOfDeals = (pageSize: number) => ({
  id: randomUUID(),
  type: 'list',
  v: 1,
  settings: {
    typeId: DEAL,
    columns: [{ field: DEAL_NAME }, { field: DEAL_AMOUNT }, { field: DEAL_STAGE }],
    filter: { v: 1, root: { op: 'contains', left: { field: DEAL_NAME }, right: { value: mark } } },
    sort: [{ field: DEAL_NAME, dir: 'asc' }],
    pageSize,
    userFilter: false,
  },
  on: { rowClick: { do: 'openDrawer', pageId: pages.detail, params: { item: { field: 'id' } } } },
});

/** The role, the three pages and two links to them, as operations on the draft. */
function draftOps() {
  const add = (kind: string, id: string, name: string, body: unknown) => ({
    op: 'add',
    object: { id, kind, key: `x_${mark}_${name}`, body },
  });
  const page = (id: string, name: string, root: unknown, params: unknown[] = []) =>
    add('page', id, name, { title: { en: `${name} ${mark}` }, params, vars: [], root });
  const link = (name: string, label: string, order: number, pageId: string) =>
    add('nav_item', randomUUID(), name, { label: { en: label }, order, pageId });
  const own = { v: 1, root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } } };
  const detail = {
    id: randomUUID(),
    type: 'detail',
    v: 1,
    settings: {
      typeId: DEAL,
      recordId: { var: 'page.item' },
      sections: [{ title: { en: 'Main' }, fields: [DEAL_NAME, DEAL_AMOUNT] }],
    },
  };
  return [
    add('role', roleId, 'role', {
      name: { en: `Own deals ${mark}` },
      grants: { 'config.edit.pages': true },
      rules: {
        [DEAL]: {
          read: { allow: true, when: own },
          create: { allow: true },
          fields: { [DEAL_AMOUNT]: 'hidden' },
        },
      },
    }),
    page(pages.first, 'first', listOfDeals(20)),
    page(pages.second, 'second', listOfDeals(21)),
    page(pages.detail, 'detail', detail, [{ name: 'item', type: 'id', required: true }]),
    link('nav_first', 'First deals', 1, pages.first),
    link('nav_second', 'Second deals', 2, pages.second),
  ];
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const boss = await apiSignIn('admin@acme.test', ACME);
  admin = boss;
  await discardDraft(boss);
  publishedBefore = await newestVersion(boss);
  const { draft } = done(await boss.call('builder.draftGet')) as Draft;
  const applied = done(
    await boss.call('builder.draftApply', { expectedRev: draft.rev, ops: draftOps() }),
  );
  done(
    await boss.call('builder.publish', {
      baseVersion: applied.baseVersion,
      expectedRev: applied.rev,
    }),
  );

  // sales2 gets the role instead of its own; an invited person gets the same role.
  const { members } = done(await boss.call('members.list')) as {
    members: { userId: string; email: string; roleIds: string[] }[];
  };
  const member = members.find((m) => m.email === 'sales2@acme.test');
  if (!member) throw new Error('sales2@acme.test is no member of acme');
  sales2Before = { userId: member.userId, roleIds: member.roleIds };
  done(await boss.call('members.setRoles', { userId: member.userId, roleIds: [roleId] }));
  const email = `${unique('two-users')}@example.test`;
  const invitation = done(await boss.call('members.invite', { email, roleIds: [roleId] }));
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email, ACME);
  const accept = '/api/auth/organization/accept-invitation';
  const accepted = await browserFetch(page, ACME, accept, { invitationId: invitation.id });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
  await context.close();

  people = {
    admin: await personOf(boss),
    sales2: await personOf(await apiSignIn(member.email, ACME)),
    guest: await personOf(await apiSignIn(email, ACME)),
  };
  for (const { session } of [people.sales2, people.guest]) {
    await expect
      .poll(async () => (await meOf(session)).roles.map((r) => r.id), SERVER_DELAY)
      .toEqual([roleId]);
  }
  // The two of one role share the version the runtime empties its cache by; the admin's differs.
  const version = async (who: Who) => (await meOf(people[who].session)).permissionsVersion;
  expect(await version('guest')).toBe(await version('sales2'));
  expect(await version('admin')).not.toBe(await version('sales2'));

  // One deal each; the admin fills in the amounts the role hides.
  for (const who of ['admin', 'sales2', 'guest'] as const) {
    const made = done(
      await people[who].session.call('records.create', {
        typeId: DEAL,
        values: { [DEAL_NAME]: dealOf(who), [DEAL_STAGE]: 'proposal' },
      }),
    );
    deals.push(made.id);
    done(
      await boss.call('records.update', {
        typeId: DEAL,
        id: made.id,
        expectedVersion: made.version,
        values: { [DEAL_AMOUNT]: { amount: amounts[who], currency: 'EUR' } },
      }),
    );
  }
});

test.afterAll(async () => {
  test.setTimeout(120_000);
  const boss = admin;
  if (!boss) return;
  for (const id of deals) {
    const { data } = await boss.call('records.get', { typeId: DEAL, id });
    if (!data) continue;
    await boss.call('records.remove', { typeId: DEAL, id, expectedVersion: data.version });
  }
  if (sales2Before) await boss.call('members.setRoles', sales2Before);
  if (people) await boss.call('members.remove', { userId: people.guest.id });
  await discardDraft(boss);
  if (publishedBefore !== undefined && (await newestVersion(boss)) > publishedBefore) {
    done(await boss.call('builder.rollback', { toVersion: publishedBefore }));
  }
});

// ---------- the witness in the first tab ----------

/** What the tab is at one moment. */
interface Seen {
  /** Milliseconds of the tab's clock since the witness started. */
  at: number;
  /** The user menu's text; null while the shell is not drawn. */
  menu: string | null;
  /** Whom the shell's `me` names (by email; staff by role), and the watched runtime's own `me`. */
  shell: string | null;
  runtime: string | null;
  /** The words of the first person in the watched part of the page, and in every cache seen so far. */
  shown: string[];
  held: string[];
}
type Witness = { witness: { now(): Seen; log: Seen[]; painted: Seen[] } };

const SHELL = { inside: ['[data-slot="user-menu"]'], text: 'body' };
const CONSOLE = { inside: ['[data-slot="sidebar"]'], text: 'body' };
/** The builder stands in the shell's runtime, and its preview has a runtime of its own. */
const PREVIEW = {
  inside: ['[data-slot="user-menu"]', '[data-slot="preview-page"] > *'],
  text: '[data-slot="preview-page"]',
};

/**
 * Starts the witness: it notes every state of the tab that differs from the one before, at each
 * change of the page and of the two query caches, so what shows for a moment only is noted too;
 * and, in `painted`, every state at the start of the task after such a change: what a frame shows.
 * A runtime's query client is the nearest one above an element of `inside`; the first is the one
 * whose `me` is noted. What a client holds is watched on after its runtime is gone.
 */
async function watch(page: Page, words: string[], where: typeof SHELL): Promise<void> {
  await page.evaluate(
    async ({ words, where }) => {
      type Query = { queryKey: unknown[]; state: { data: unknown } };
      type Known = { user?: { email: string }; roleKey?: string };
      type Client = {
        getQueryData(key: string[]): Known | undefined;
        getQueryCache(): { getAll(): Query[]; subscribe(listener: () => void): void };
      };
      type Fiber = { return: Fiber | null; memoizedProps: { client?: Client } | null };
      // The app's own module, as the development server serves it.
      const app = '/src/api.ts';
      const { queryClient } = (await import(app)) as { queryClient: Client };
      const clientAbove = (element: Element | null): Client | null => {
        const key = Object.keys(element ?? {}).find((k) => k.startsWith('__reactFiber$'));
        let fiber = key ? (element as unknown as Record<string, Fiber | null>)[key] : null;
        while (fiber) {
          const client = fiber.memoizedProps?.client;
          if (typeof client?.getQueryCache === 'function') return client;
          fiber = fiber.return;
        }
        return null;
      };
      // The app's `me` names a `user`; the staff console's has the role, another for each of the two.
      const nameOf = (client?: Client | null) => {
        const me = client?.getQueryData(['me']);
        return me?.user?.email ?? me?.roleKey ?? null;
      };
      const wordsIn = (text: string) => words.filter((word) => text.includes(word));
      const started = Date.now();
      const watched = new Set<Client>();
      const log: Seen[] = [];
      const painted: Seen[] = [];
      const now = (): Seen => {
        const clients = where.inside.map((at) => clientAbove(document.querySelector(at)));
        for (const client of clients) {
          if (!client || watched.has(client)) continue;
          watched.add(client);
          client.getQueryCache().subscribe(note);
        }
        const rows = [...watched]
          .flatMap((client) => client.getQueryCache().getAll())
          .filter((q) => q.queryKey[0] !== 'me');
        return {
          at: Date.now() - started,
          menu: document.querySelector('[data-slot="user-menu"]')?.textContent ?? null,
          shell: nameOf(queryClient),
          runtime: nameOf(clients[0]),
          shown: wordsIn(document.querySelector(where.text)?.textContent ?? ''),
          held: wordsIn(JSON.stringify(rows.map((q) => q.state.data ?? null))),
        };
      };
      const last = new Map<Seen[], string>();
      const add = (list: Seen[]) => {
        const seen = now();
        const state = JSON.stringify({ ...seen, at: 0 });
        if (state !== last.get(list)) list.push(seen);
        last.set(list, state);
      };
      // A message is a task of its own, and no clock of a test holds it back.
      const nextTask = new MessageChannel();
      let asked = false;
      nextTask.port1.onmessage = () => {
        asked = false;
        add(painted);
      };
      function note(): void {
        add(log);
        if (asked) return;
        asked = true;
        nextTask.port2.postMessage(null);
      }
      (window as unknown as Witness).witness = { now, log, painted };
      queryClient.getQueryCache().subscribe(note);
      new MutationObserver(note).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
      note();
    },
    { words, where },
  );
}

const seenNow = (page: Page): Promise<Seen> =>
  page.evaluate(() => (window as unknown as Witness).witness.now());
/**
 * The states noted since the last call, the one the tab was in at that call first: a state is noted
 * when it differs from the one before, so the last one lasts and belongs to the next call too.
 */
const taken = (page: Page, which: 'log' | 'painted'): Promise<Seen[]> =>
  page.evaluate((which) => {
    const list = (window as unknown as Witness).witness[which];
    const states = [...list];
    list.splice(0, list.length - 1);
    return states;
  }, which);
const noted = (page: Page) => taken(page, 'log');

/** In no frame since the last call (and in the one then on screen) in which the tab knew `second` was anything of the first person. */
async function neverPainted(
  page: Page,
  second = people.sales2.email,
  label = people.sales2.label,
): Promise<void> {
  const frames = await taken(page, 'painted');
  const known = frames.filter((s) => s.runtime === second || s.shell === second);
  expect(known.length, 'frames in which the tab knew the second person').toBeGreaterThan(0);
  expect(known.filter(hasAny)).toEqual([]);
  // Nor one with the first person's name: the shell is the second's in that frame, or not drawn.
  const named = known.filter((s) => s.menu !== null && !s.menu.includes(label));
  expect(named, 'frames under the first person’s name').toEqual([]);
}

/** Lets the tab's clock run until the shell knows sales2, at most `limit` milliseconds. */
async function shellLearns(page: Page, limit: number): Promise<void> {
  for (;;) {
    const seen = await seenNow(page);
    if (seen.shell === people.sales2.email) return;
    expect(seen.at, 'the shell still knows the first person only').toBeLessThanOrEqual(limit);
    await page.clock.runFor(1000);
    // The answers come from the real server, outside the tab's clock.
    await page.waitForTimeout(50);
  }
}

/** The window gets the focus back, as TanStack Query hears it. */
const focusWindow = (page: Page) =>
  page.evaluate(() => {
    window.dispatchEvent(new Event('visibilitychange'));
  });

/**
 * The watched runtime has read sales2's `me` and holds and shows nothing of the first person; the
 * shell has it from the runtime, long before its own poll.
 */
async function runtimeEmptied(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const { shell, runtime, shown, held } = await seenNow(page);
      return { shell, runtime, shown, held };
    })
    .toEqual({
      shell: people.sales2.email,
      runtime: people.sales2.email,
      shown: [],
      held: [],
    });
  await neverPainted(page);
  await noted(page);
}

const hasAny = (seen: Seen) => seen.shown.length > 0 || seen.held.length > 0;

/** Nothing of the first person on screen or held, now and in every state noted meanwhile. */
async function nothingOfTheFirst(page: Page): Promise<void> {
  expect([...(await noted(page)), await seenNow(page)].filter(hasAny)).toEqual([]);
}

// ---------- the two people ----------

const main = (page: Page) => page.getByRole('main');
const menu = (page: Page) => page.locator('[data-slot="user-menu"]');
const row = (page: Page, who: Who) =>
  main(page)
    .getByRole('row')
    .filter({ hasText: dealOf(who) });
const dealRows = (page: Page) => main(page).getByRole('row').filter({ hasText: mark });

async function go(page: Page, which: 'first' | 'second'): Promise<void> {
  const name = which === 'first' ? 'First deals' : 'Second deals';
  await page.locator('[data-slot="sidebar"]').getByRole('link', { name }).click();
  await expect(page).toHaveURL(`http://${ACME}/p/${pages[which]}`);
}

/** What of `who` sales2 may never get: the deals it cannot read, and the amounts. */
const secretsOf = (who: 'admin' | 'guest'): string[] =>
  who === 'admin' ? [dealOf('admin'), dealOf('guest'), ...AMOUNT] : [dealOf('guest')];

/** Opens the deal of `who` in the drawer and closes it again: its record is in the cache. */
async function openDeal(page: Page, who: Who): Promise<void> {
  await row(page, who).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toContainText(dealOf(who));
  await page.keyboard.press('Escape');
  await expect(drawer).toHaveCount(0);
}

/** A tab of `who`, watched, with both lists and their deal read; the first list is open. */
async function openLists(context: BrowserContext, who: 'admin' | 'guest'): Promise<Page> {
  const page = await context.newPage();
  await page.clock.install();
  await signIn(page, people[who].email, ACME);
  await page.goto(`http://${ACME}/p/${pages.second}`);
  await expect(row(page, who)).toBeVisible();
  await go(page, 'first');
  await openDeal(page, who);
  await watch(page, secretsOf(who), SHELL);
  return page;
}

/** sales2 signs in in a second tab; from then on the first tab's record answers are collected. */
async function sales2SignsIn(context: BrowserContext, page: Page): Promise<string[]> {
  await signIn(context, people.sales2.email, ACME);
  const answers: string[] = [];
  page.on('response', async (response) => {
    if (!response.url().includes('/api/rpc/records/')) return;
    const text = await response.text().catch(() => '');
    answers.push(`${new URL(response.url()).pathname} ${text}`);
  });
  return answers;
}

/** The server answered the first tab, after the change of session, with sales2's rows only. */
function onlySales2(answers: string[]): void {
  expect(answers.some((answer) => answer.includes(dealOf('sales2')))).toBe(true);
  const others = secretsOf('admin');
  expect(answers.filter((a) => others.some((word) => a.includes(word)))).toEqual([]);
}

/**
 * The shell knows sales2: both lists and the record are opened as sales2, and in no state noted
 * while the user menu named sales2 was anything of the first person shown or held.
 */
async function tabIsSales2s(page: Page, answers: string[]): Promise<void> {
  await expect(menu(page)).toContainText(people.sales2.label);
  for (const which of ['second', 'first', 'second', 'first'] as const) {
    await go(page, which);
    await expect(row(page, 'sales2')).toBeVisible();
    await expect(dealRows(page)).toHaveCount(1);
  }
  await openDeal(page, 'sales2');
  const asSales2 = (await noted(page)).filter((s) => s.menu?.includes(people.sales2.label));
  expect(asSales2.length).toBeGreaterThan(0);
  expect(asSales2.filter(hasAny)).toEqual([]);
  await neverPainted(page);
  onlySales2(answers);
}

test('another role: the first person’s list stays until the poll of 30 s, then is gone', async ({
  context,
}) => {
  test.setTimeout(120_000);
  const page = await openLists(context, 'admin');
  const answers = await sales2SignsIn(context, page);
  // The tab has not asked yet: it still shows what the admin left open.
  const before = await seenNow(page);
  expect(before).toMatchObject({ shell: people.admin.email, runtime: people.admin.email });
  expect(before.shown).toContain(AMOUNT_SHOWN);
  await shellLearns(page, 31_000);
  await tabIsSales2s(page, answers);
});

test('another role: the focus of the window gives the tab, shell and all, to the second person', async ({
  context,
}) => {
  test.setTimeout(120_000);
  const page = await openLists(context, 'admin');
  const answers = await sales2SignsIn(context, page);
  // The runtime's own `me` is read at once, and its other permissionsVersion empties the cache.
  await focusWindow(page);
  await runtimeEmptied(page);
  // A navigation now: never an entry of the admin's.
  await go(page, 'second');
  await expect(row(page, 'sales2')).toBeVisible();
  await expect(dealRows(page)).toHaveCount(1);
  await nothingOfTheFirst(page);
  await tabIsSales2s(page, answers);
});

test('the same role: the focus of the window gives the tab, shell and all, to the second person', async ({
  context,
}) => {
  test.setTimeout(120_000);
  const page = await openLists(context, 'guest');
  const answers = await sales2SignsIn(context, page);
  // The runtime's own `me` is read at once; only its user id differs.
  await focusWindow(page);
  await runtimeEmptied(page);
  // A navigation now: never an entry of the first person's.
  await go(page, 'second');
  await expect(row(page, 'sales2')).toBeVisible();
  await expect(dealRows(page)).toHaveCount(1);
  await nothingOfTheFirst(page);
  await tabIsSales2s(page, answers);
});

test('the same role: once the shell knows, no entry of the first person is served', async ({
  context,
}) => {
  test.setTimeout(120_000);
  const page = await openLists(context, 'guest');
  const answers = await sales2SignsIn(context, page);
  expect((await seenNow(page)).shown).toEqual([dealOf('guest')]);
  await shellLearns(page, 31_000);
  await tabIsSales2s(page, answers);
});

test('the preview of the builder: another role, then a preview of the second person', async ({
  context,
}) => {
  test.setTimeout(180_000);
  const page = await context.newPage();
  await page.clock.install();
  await signIn(page, people.admin.email, ACME);
  await page.goto(`http://${ACME}/builder`);
  const preview = page.locator('[data-slot="preview-page"]');
  const openPreview = async () => {
    await page.locator(`[data-slot="page-list"] [data-page-key="x_${mark}_first"]`).click();
    await page.getByRole('button', { name: 'Preview' }).click();
  };
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Pages', exact: true })
    .click();
  await openPreview();
  await expect(preview).toContainText(dealOf('admin'));
  await expect(preview).toContainText(AMOUNT_SHOWN);

  await watch(page, secretsOf('admin'), PREVIEW);
  const answers = await sales2SignsIn(context, page);
  const before = await seenNow(page);
  expect(before.shown).toContain(AMOUNT_SHOWN);
  expect(before.held).toContain(dealOf('admin'));
  // The runtimes learn by their own `me`: both are emptied, the shell has it from them, and the
  // builder of the first person, which stands in the shell's, closes with its preview.
  await focusWindow(page);
  await runtimeEmptied(page);
  await expect(preview).toHaveCount(0);
  await nothingOfTheFirst(page);

  // sales2, whose role edits pages only (no row of sections), opens a preview of their own.
  await expect(menu(page)).toContainText(people.sales2.label);
  await expect(preview).toHaveCount(0);
  await openPreview();
  await expect(preview).toContainText(dealOf('sales2'));
  await neverPainted(page);
  await nothingOfTheFirst(page);
  onlySales2(answers);
});

test.describe('with the change feed', () => {
  test.beforeAll(async () => {
    test.setTimeout(60_000);
    await changeFeed(true);
  });
  test.afterAll(async () => {
    test.setTimeout(60_000);
    await changeFeed(false);
  });

  test('another role: an answer of the feed gives the tab to the second person', async ({
    context,
  }) => {
    test.setTimeout(120_000);
    const page = await openLists(context, 'admin');
    const answers = await sales2SignsIn(context, page);
    // The feed asks every 15 s after input, else every 60 s.
    await shellLearns(page, 61_000);
    await tabIsSales2s(page, answers);
  });

  test('the same role: a navigation after 30 s gives the tab to the second person', async ({
    context,
  }) => {
    test.setTimeout(120_000);
    const page = await openLists(context, 'guest');
    const answers = await sales2SignsIn(context, page);
    // The feed's answers name the same versions; the navigation reads the shell's old `me` again.
    await page.clock.runFor(35_000);
    await go(page, 'second');
    await expect.poll(async () => (await seenNow(page)).shell).toBe(people.sales2.email);
    await tabIsSales2s(page, answers);
  });

  test('the same role: a tab left alone learns by the poll of 300 s', async ({ context }) => {
    test.setTimeout(180_000);
    const page = await openLists(context, 'guest');
    const answers = await sales2SignsIn(context, page);
    await shellLearns(page, 301_000);
    await tabIsSales2s(page, answers);
  });
});

test('the staff console: another staff member signs in, and nothing of the first is painted', async ({
  context,
}) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.clock.install();
  await signInStaff(page, 'owner');
  // Only the owner of the two may read the staff users.
  await page.goto(`http://${ADMIN}/staff/users`);
  await expect(page.locator(`[data-user="${STAFF.owner.email}"]`)).toBeVisible();
  await watch(page, [STAFF.owner.email], CONSOLE);

  const second = await context.newPage();
  await signInStaff(second, 'support');
  await second.close();
  expect(await seenNow(page)).toMatchObject({
    shell: 'owner',
    shown: [STAFF.owner.email],
    held: [STAFF.owner.email],
  });

  // The console reads who is signed in when a page opens and its answer is older than 30 s.
  await page.clock.runFor(31_000);
  await page
    .locator('[data-slot="sidebar"]')
    .first()
    .getByRole('link', { name: 'Tenants', exact: true })
    .click();
  await expect.poll(async () => (await seenNow(page)).shell).toBe('support');
  await expect(page.getByRole('heading', { name: 'Tenants' })).toBeVisible();
  await expect(page.locator('[data-slot="sidebar"]').first()).toBeVisible();
  await neverPainted(page, 'support', 'Support');
  expect(await seenNow(page)).toMatchObject({ shown: [], held: [] });
});
