// The everyday work of a sales person on the CRM pages of acme, against the real server (TUI09S16,
// QU09.13 to 21): a call logged from a deal, a quote with its lines, sum, total and PDF, a meeting
// made from an empty day of the calendar and moved by keyboard; and what the viewer sees of a quote.
// The same walk scans each surface it passes (axe, and where windows stand). The sales person has
// two windows side by side: one at desktop width in English does the work, the other at 390 px in
// the right-to-left test language opens what the first has made. So every surface is scanned in
// those two settings. The quote page and the calendar are scanned in all four: there a
// window also changes its width or its language. The timeline has its own journey (`timeline.spec.ts`).
// The calendar comes first. In a run that begins with this file the jobs of the whole seed are still
// waiting then, and the job that writes a quote's total stands behind them.
// Not walked, because it needs no browser: every Cancel, the rights on buttons, a workspace without
// the feature keys, hidden fields, refusals and the delete of an interaction are held by
// packages/server/test/crm-pages.test.ts, packages/config/test/templates and the tests of the
// blocks (packages/blocks/test/{form,detail,list,calendar,timeline,print-button}).
import {
  type Browser,
  expect as baseExpect,
  type Locator,
  type Page,
  test,
} from '@playwright/test';
import { signIn, tenantHost, unique } from '../helpers';
import { goTo } from '../journey';
import { comparable, readPdf } from '../print/pdf';
import {
  askerOf,
  DESKTOP,
  expectNoSidewaysScroll,
  LANG,
  PHONE,
  scanNow,
  settled,
  sideBySide,
  useLanguage,
} from './walk';

const ACME = tenantHost('acme');
/** Nine hours ahead of UTC all year: a day here begins at 15:00 UTC of the day before. */
const ZONE = 'Asia/Tokyo';

// How long the journeys may take is measured here on this file as a whole (`tui09-checks.mjs
// journeys`). A slower machine gets the time it needs: these limits only end a walk that hangs.
const WALK_MS = 120_000;
const JOB_MS = 60_000;
/** Also for a slow machine, and well under the 30 s after which a page asks again by itself. */
const expect = baseExpect.configure({ timeout: 15_000 });

type Ask = Awaited<ReturnType<typeof askerOf>>;
type Row = { id: string; version: number; values: Record<string, unknown> };

const sheet = (page: Page) => page.locator('[data-slot="sheet-content"]');
const inDrawer = (page: Page) => page.locator('[data-slot="drawer-page"]');
const inPage = (page: Page) => page.locator('main');
const submit = (page: Page) => inDrawer(page).locator('form button[type="submit"]');
const slot = (scope: Page | Locator, name: string) => scope.locator(`[data-slot="${name}"]`);
/** The main button of the page, where the shell puts it: in the title row or a phone's bar. */
const mainButton = (page: Page) =>
  page.locator('[data-action-place] button').filter({ visible: true });
const windowOf = (page: Page) => page.locator('[role="dialog"]:not([data-slot="sheet-content"])');

/** Ids by key, and the addresses of pages, from the configuration of the person who asks. */
async function crmOf(ask: Ask) {
  const { config } = await ask('config.resolved');
  type Keyed = { id: string; key: string };
  const page = (key: string) => config.pages.find((p: Keyed) => p.key === key).id as string;
  const typeOf = (key: string) => config.recordTypes.find((t: Keyed) => t.key === key);
  const type = (key: string) => typeOf(key).id as string;
  const field = (typeKey: string, key: string) =>
    typeOf(typeKey).fields.find((f: Keyed) => f.key === key).id as string;
  const inQuery = (params: Record<string, string>, prefix = '') =>
    Object.entries(params).map(([name, value]) => `${prefix}${name}=${encodeURIComponent(value)}`);
  return {
    page,
    type,
    field,
    /** The field of a type, in a form, a detail or a cell's place. */
    fieldIn: (scope: Locator, typeKey: string, key: string) =>
      scope.locator(`[data-field="${field(typeKey, key)}"]`),
    /** `/p/<page>` with its parameters, and the drawer over it. */
    path: (
      key: string,
      params: Record<string, string> = {},
      drawer?: { key: string; params: Record<string, string> },
    ) => {
      const query = [
        ...inQuery(params),
        ...(drawer ? [`drawer=${page(drawer.key)}`, ...inQuery(drawer.params, 'drawer.')] : []),
      ];
      return `/p/${page(key)}${query.length ? `?${query.join('&')}` : ''}`;
    },
    create: (typeKey: string, values: Record<string, unknown>): Promise<Row> =>
      ask('records.create', {
        typeId: type(typeKey),
        values: Object.fromEntries(Object.entries(values).map(([k, v]) => [field(typeKey, k), v])),
      }),
    /** The records of a type whose field has this value. */
    where: async (typeKey: string, key: string, value: string): Promise<Row[]> => {
      const root = { op: 'eq', left: { field: field(typeKey, key) }, right: { value } };
      return (await ask('records.list', { typeId: type(typeKey), filter: { v: 1, root } })).rows;
    },
    /** Takes records out again: acme keeps the ten of each type other files count on. */
    remove: (typeKey: string, rows: readonly { id: string }[]) =>
      Promise.all(
        rows.map(async ({ id }) => {
          const typeId = type(typeKey);
          const now: Row | null = await ask('records.get', { typeId, id });
          if (now) await ask('records.remove', { typeId, id, expectedVersion: now.version });
        }),
      ),
  };
}

/**
 * The two windows of the sales person: the desk in English, the phone in the test language. The app
 * is loaded once in each: at the desk on the page `start`, on the phone on the list of deals, so that
 * it asks for what a journey makes after it is made. `deskReady` ends when the desk has its page,
 * `phoneReady` when the phone has it and its language is turned.
 */
async function openSales(browser: Browser, start: string) {
  const settings = { reducedMotion: 'reduce', timezoneId: ZONE } as const;
  const context = await browser.newContext({ ...settings, viewport: DESKTOP });
  const desk = await context.newPage();
  await signIn(desk, 'sales@acme.test', ACME);
  const storageState = await context.storageState();
  const phone = await (
    await browser.newContext({ ...settings, viewport: PHONE, storageState })
  ).newPage();
  const ask = await askerOf(desk, ACME);
  const crm = await crmOf(ask);
  const address = (key: string) => `http://${ACME}${crm.path(key)}`;
  const deskReady = desk.goto(address(start)).then(() => {});
  const phoneReady = phone.goto(address('deal_list')).then(() => useLanguage(phone, LANG));
  // Whoever waits for them meets their fault; a journey that ends before that has a fault of its own.
  for (const ready of [deskReady, phoneReady]) ready.catch(() => {});
  return { desk, phone, ask, crm, deskReady, phoneReady };
}

/**
 * Opened by the first journey that asks, so that each runs alone too, and kept for the next one: one
 * sign-in and one load of the app for the file. After a failed test Playwright starts a new worker,
 * which opens new ones.
 */
let sales: Awaited<ReturnType<typeof openSales>> | undefined;
async function salesWindows(browser: Browser, start: string) {
  if (sales) {
    await Promise.all([sales.deskReady, sales.phoneReady]);
    await useLanguage(sales.phone, LANG);
  }
  sales ??= await openSales(browser, start);
  return sales;
}
test.afterAll(async () => {
  await sales?.desk.context().close();
  await sales?.phone.context().close();
});

/** Scans the phone's surface: the page stays as wide as the screen, and axe finds nothing. */
async function scanPhone(page: Page, surface: string, placed = false): Promise<void> {
  await expectNoSidewaysScroll(page);
  await scanNow(page, `${surface} (${LANG}, 390 px)`, placed);
}
const scanDesk = (page: Page, surface: string, placed = false): Promise<void> =>
  scanNow(page, `${surface} (en, desktop)`, placed);

/**
 * Presses a button of a drawer that has just opened, once the drawer stands still. Playwright alone
 * meets it sliding in, tries again after 20, 100, 100 and then 500 ms, and so loses most of a second.
 */
async function press(button: Locator): Promise<void> {
  await expect(button).toBeVisible();
  await settled(button.page());
  await button.click();
}

/** Closes the drawer, as a person at a keyboard does. */
async function closeDrawer(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
}

const printButton = (page: Page) => slot(inPage(page), 'print-button-block').locator('button');

test('sales: a meeting made from an empty day of the calendar and moved by keyboard', async ({
  browser,
}) => {
  test.setTimeout(WALK_MS);
  const { desk, phone, ask, crm, deskReady, phoneReady } = await salesWindows(browser, 'calendar');
  const subject = unique('depth-meeting');
  const phoneSubject = unique('depth-phone');
  const cell = (page: Page, day: string) =>
    slot(inPage(page), 'calendar-month').locator(`[role="gridcell"][data-day="${day}"]`);
  /** The first moment of a day in `ZONE`, as the server stores it. */
  const startOf = (day: string) => new Date(`${day}T00:00:00+09:00`).toISOString();
  try {
    const everything = async (type: string) =>
      (await ask('records.list', { typeId: crm.type(type), limit: 200 })).rows as Row[];
    const [tasks, interactions] = await Promise.all([
      everything('task'),
      everything('interaction'),
    ]);
    const inZone = (at: string | number) =>
      new Date(new Date(at).getTime() + 9 * 3_600_000).toISOString().slice(0, 10);
    const taken = new Set([
      ...tasks.map((r) => r.values[crm.field('task', 'due')] as string),
      ...interactions.map((r) =>
        inZone(r.values[crm.field('interaction', 'happened_at')] as string),
      ),
    ]);
    // Three days of this month, the one a calendar opens on, on which nothing stands: the meeting's,
    // the one it moves to, and one with a meeting for the phone, so that neither window waits.
    const month = inZone(Date.now()).slice(0, 8);
    const [from, to, there] = Array.from(
      { length: 28 },
      (_, i) => `${month}${String(i + 1).padStart(2, '0')}`,
    ).filter((day) => !taken.has(day)) as [string, string, string];
    const entry = (page: Page, day: string, id: string) =>
      cell(page, day).locator(`[data-entry-key="1:${id}"]`);
    const drawerOf = (page: Page) => crm.fieldIn(inDrawer(page), 'interaction', 'subject');

    const work = async () => {
      await deskReady;
      await goTo(desk, crm.path('calendar'));
      // A press on the empty day opens the form with that day and the kind of a meeting.
      await cell(desk, from).click();
      const field = (key: string) => crm.fieldIn(inDrawer(desk), 'interaction', key);
      await expect(field('kind').locator('select')).toHaveValue('meeting');
      await expect(field('happened_at').locator('input')).toHaveValue(`${from}T00:00`);
      await field('subject').locator('input').fill(subject);
      await press(submit(desk));
      await expect(slot(inDrawer(desk), 'detail-block')).toContainText(subject);
      await closeDrawer(desk);
      const [meeting] = await crm.where('interaction', 'subject', subject);
      const id = meeting?.id as string;
      await expect(entry(desk, from, id)).toContainText(subject);
      await scanDesk(desk, 'calendar');
      await entry(desk, from, id).click();
      await expect(drawerOf(desk)).toContainText(subject);
      await scanDesk(desk, 'calendar entry');
      await closeDrawer(desk);

      // By keyboard alone: the entry's menu, its second item, the day in the date's place, Enter.
      await entry(desk, from, id).focus();
      await desk.keyboard.press('Enter');
      await expect(slot(desk, 'calendar-menu-open')).toBeFocused();
      await desk.keyboard.press('ArrowDown');
      await desk.keyboard.press('Enter');
      const input = slot(desk, 'calendar-move-input');
      await expect(input).toBeFocused();
      await desk.keyboard.press('ArrowRight');
      await desk.keyboard.type(to.slice(-2));
      await expect(input).toHaveValue(`${to}T00:00`);
      await desk.keyboard.press('Enter');
      await expect(entry(desk, to, id)).toBeVisible();
      await expect(entry(desk, from, id)).toHaveCount(0);
      // The focus is still on the entry, at its new day.
      await expect(entry(desk, to, id)).toBeFocused();
      // The page shows the move at once; the server has it a moment later.
      const stored = async () =>
        (await crm.where('interaction', 'subject', subject))[0]?.values[
          crm.field('interaction', 'happened_at')
        ];
      await expect.poll(stored, { intervals: [50, 100, 250] }).toBe(startOf(to));
    };
    const look = async () => {
      const [{ id }] = await Promise.all([
        crm.create('interaction', {
          kind: 'meeting',
          subject: phoneSubject,
          happened_at: startOf(there),
        }),
        phoneReady,
      ]);
      await goTo(phone, crm.path('calendar'));
      // A phone's month shows how many entries a day has.
      const count = slot(cell(phone, there), 'calendar-more');
      await expect(count).toBeVisible();
      await scanPhone(phone, 'calendar');
      const params = { item: id, type: crm.type('interaction') };
      await goTo(phone, crm.path('calendar', {}, { key: 'tasks_meetings_entry', params }));
      await expect(drawerOf(phone)).toContainText(phoneSubject);
      await scanPhone(phone, 'calendar entry');
      await closeDrawer(phone);
      await phone.setViewportSize(DESKTOP);
      await expect(entry(phone, there, id)).toContainText(phoneSubject);
      await scanNow(phone, `calendar (${LANG}, desktop)`);
      await phone.setViewportSize(PHONE);
      await useLanguage(phone, 'en');
      await expect(count).toBeVisible();
      await expectNoSidewaysScroll(phone);
      await scanNow(phone, 'calendar (en, 390 px)');
    };
    await sideBySide(work(), look());
  } finally {
    const both = [subject, phoneSubject].map(async (value) =>
      crm.remove('interaction', await crm.where('interaction', 'subject', value)),
    );
    await Promise.all(both);
  }
});

test('sales: a call logged from a deal; a quote with lines, total and PDF; no amount for the viewer', async ({
  browser,
}) => {
  test.setTimeout(WALK_MS);
  const { desk, phone, ask, crm, deskReady, phoneReady } = await salesWindows(browser, 'deal_list');
  const viewer = await (
    await browser.newContext({ reducedMotion: 'reduce', viewport: DESKTOP })
  ).newPage();
  const name = unique('depth');
  const names = { company: `${name}-company`, contact: `${name}-contact`, deal: `${name}-deal` };
  const subject = `${name}-call`;
  const products = [`${name}-first`, `${name}-second`] as const;
  /** Company and contact of the deal stand in the open form, chosen by nobody. */
  const expectFilled = async (page: Page, type: 'interaction' | 'quote') => {
    const chosen = (key: string) =>
      slot(crm.fieldIn(inDrawer(page), type, key), 'reference-selected');
    await expect(chosen('company')).toHaveText(names.company);
    await expect(chosen('contact')).toHaveText(names.contact);
    await expect(chosen('deal')).toHaveText(names.deal);
  };
  const callIn = (scope: Locator) => slot(scope, 'timeline-open').filter({ hasText: subject });
  const row = (scope: Locator, id: string) => scope.locator(`tr[data-row-id="${id}"]`);
  const editButton = (scope: Locator) => slot(scope, 'detail-block').locator('button').first();
  try {
    const makeDeal = async () => {
      const company = await crm.create('company', { name: names.company });
      const contact = await crm.create('contact', {
        last_name: names.contact,
        company: company.id,
      });
      return crm.create('deal', {
        name: names.deal,
        company: company.id,
        contact: contact.id,
        stage: 'lead',
      });
    };
    const quotesInMenu = slot(desk, 'sidebar')
      .locator(`a[href="${crm.path('quote_list')}"]`)
      .first();
    // The menu opens the group of the page it is drawn on, and leaves it open.
    const menuDrawn = deskReady.then(() => expect(quotesInMenu).toBeVisible());
    const [deal] = await Promise.all([makeDeal(), menuDrawn]);

    /** Three acts, and the call stands in "Latest activity" of a page that was never loaded anew. */
    const logCall = async () => {
      await goTo(desk, crm.path('deal_detail', { item: deal.id }));
      const add = slot(inPage(desk), 'timeline-add').locator('button');
      await expect(add).toHaveCount(3);
      // The page itself counts what is done on it: each press, and each field that is typed in. A page
      // loaded anew would have lost the count.
      await desk.evaluate(() => {
        const acts: string[] = [];
        (window as unknown as { acts: string[] }).acts = acts;
        const typedIn = new Set<EventTarget | null>();
        const note = (what: string) => () => void acts.push(what);
        window.addEventListener('click', note('press'), true);
        window.addEventListener('keydown', note('key'), true);
        window.addEventListener(
          'input',
          (e) => {
            if (!typedIn.has(e.target)) acts.push('type');
            typedIn.add(e.target);
          },
          true,
        );
      });
      await add.first().click();
      await expectFilled(desk, 'interaction');
      await scanDesk(desk, 'new interaction');
      await crm.fieldIn(inDrawer(desk), 'interaction', 'subject').locator('input').fill(subject);
      await press(submit(desk));
      // The deal stands in the drawer now, and once that is closed on the page behind it.
      await expect(callIn(inDrawer(desk))).toBeVisible();
      const acts = () => desk.evaluate(() => (window as unknown as { acts?: string[] }).acts);
      expect(await acts(), 'acts to log a call').toEqual(['press', 'type', 'press']);
      await closeDrawer(desk);
      await expect(callIn(inPage(desk))).toBeVisible();
      expect(await acts(), 'the page was not loaded anew').toEqual(expect.arrayContaining(['key']));
      const [call] = await crm.where('interaction', 'subject', subject);
      expect(call?.values[crm.field('interaction', 'kind')]).toBe('call');
      return call as Row;
    };

    /** From the deal: its call opened and its form, then a new quote. */
    const makeQuote = async () => {
      await scanDesk(desk, 'deal with its latest activity');
      await callIn(inPage(desk)).click();
      await expect(crm.fieldIn(inDrawer(desk), 'interaction', 'subject')).toContainText(subject);
      await scanDesk(desk, 'interaction');
      await press(editButton(inDrawer(desk)));
      await expect(
        crm.fieldIn(inDrawer(desk), 'interaction', 'subject').locator('input'),
      ).toHaveValue(subject);
      await scanDesk(desk, 'edit interaction');
      await closeDrawer(desk);

      await inPage(desk).locator('[role="tab"]').nth(2).click();
      await expect(slot(inPage(desk), 'list-block')).toBeVisible();
      await mainButton(desk).click();
      await expectFilled(desk, 'quote');
      await scanDesk(desk, 'new quote');
      await press(submit(desk));
      await expect(sheet(desk)).toHaveCount(0);
      await expect(desk).toHaveURL(new RegExp(`/p/${crm.page('quote_detail')}\\?item=`));
      return new URL(desk.url()).searchParams.get('item') as string;
    };
    const lineField = (page: Page, key: string) => crm.fieldIn(inDrawer(page), 'quote_line', key);
    /** Two lines by "Add line", on the page of the new quote. */
    const addLines = async () => {
      const addLine = async (values: Record<string, string>, look?: () => Promise<void>) => {
        await mainButton(desk).click();
        await expect(lineField(desk, 'product').locator('input')).toHaveValue('');
        await look?.();
        for (const [key, value] of Object.entries(values)) {
          await lineField(desk, key).locator('input').fill(value);
        }
        await press(submit(desk));
        await expect(sheet(desk)).toHaveCount(0);
        const line = slot(inPage(desk), 'list-block')
          .locator('tr[data-row-id]')
          .filter({ hasText: values.product });
        await expect(line).toBeVisible();
        return (await line.getAttribute('data-row-id')) as string;
      };
      // 2 x 150.50 less a tenth is 270.90; 3 x 99.99 is 299.97.
      return [
        await addLine(
          { product: products[0], quantity: '2', unit_price: '150.50', discount_pct: '10' },
          () => scanDesk(desk, 'new quote line'),
        ),
        await addLine({ product: products[1], quantity: '3', unit_price: '99.99' }),
      ] as const;
    };
    type Lines = Awaited<ReturnType<typeof addLines>>;

    const sum = (page: Page) =>
      slot(inPage(page), 'list-totals').locator(
        `[data-column="${crm.field('quote_line', 'amount')}"]`,
      );
    const openLine = async (lines: Lines, at: 0 | 1) => {
      await row(inPage(desk), lines[at]).click();
      await expect(lineField(desk, 'product')).toContainText(products[at]);
    };
    /** On the quote's page: a line opened, changed, one deleted, and the sum after each. */
    const changeLines = async (lines: Lines) => {
      const quantity = lineField(desk, 'quantity').locator('input');
      await expect(sum(desk)).toHaveText('$570.87');
      await openLine(lines, 0);
      await scanDesk(desk, 'quote line');
      await press(editButton(inDrawer(desk)));
      await expect(quantity).toHaveValue('2');
      await scanDesk(desk, 'edit quote line');
      await quantity.fill('4');
      await press(submit(desk));
      await expect(sheet(desk)).toHaveCount(0);
      await expect(sum(desk)).toHaveText('$841.77');

      await openLine(lines, 1);
      await press(slot(inDrawer(desk), 'detail-delete'));
      const question = slot(desk, 'detail-delete-dialog');
      await expect(question).toContainText(products[1]);
      await scanDesk(desk, 'delete dialog', true);
      await press(slot(question, 'detail-delete-confirm'));
      await expect(sheet(desk)).toHaveCount(0);
      await expect(row(inPage(desk), lines[1])).toHaveCount(0);
      await expect(sum(desk)).toHaveText('$541.80');
    };
    /**
     * Meanwhile a job writes the total: asked for at the server, never waited for on a page. Resolves
     * to the number of the quote.
     */
    const waitForTotal = async (id: string) => {
      let values: Row['values'] = {};
      const total = async () => {
        values = ((await ask('records.get', { typeId: crm.type('quote'), id })) as Row).values;
        return values[crm.field('quote', 'total')];
      };
      await expect
        .poll(total, { intervals: [100, 250], timeout: JOB_MS })
        .toEqual({ amount: 54_180, currency: 'USD' });
      return values[crm.field('quote', 'number')] as string;
    };
    /** The form of the quote, and the list of quotes, opened from the menu. */
    const scanFormAndList = async (id: string) => {
      await editButton(inPage(desk)).click();
      await expectFilled(desk, 'quote');
      await scanDesk(desk, 'edit quote');
      await closeDrawer(desk);
      await quotesInMenu.click();
      await expect(row(inPage(desk), id)).toContainText(names.deal);
      await scanDesk(desk, 'quotes');
    };
    /** The quote opened again from the list shows its total; then the print dialog as it opens. */
    const seeTotal = async (id: string, lines: Lines, number: string) => {
      await expect(row(inPage(desk), id)).toContainText(number);
      await row(inPage(desk), id).click();
      await expect(crm.fieldIn(inPage(desk), 'quote', 'total')).toContainText('$541.80');
      await expectQuotePage(desk, lines[0]);
      await scanDesk(desk, 'quote');
      // Closed before the file is ready, nothing is downloaded.
      await printButton(desk).click();
      await expect(windowOf(desk).locator('[role="status"]')).not.toBeEmpty();
      await scanDesk(desk, 'print dialog', true);
      await desk.keyboard.press('Escape');
      await expect(windowOf(desk)).toHaveCount(0);
      // The phone still waits for its file: this window takes the page's fourth setting.
      await desk.setViewportSize(PHONE);
      await expectQuotePage(desk, lines[0]);
      await expectNoSidewaysScroll(desk);
      await scanNow(desk, 'quote (en, 390 px)');
      await desk.setViewportSize(DESKTOP);
    };
    /** The PDF, asked for on the phone once the server has the total: it holds number and total. */
    const printQuote = async (number: string) => {
      const [file] = await Promise.all([
        phone.waitForEvent('download', { timeout: JOB_MS }),
        printButton(phone).click(),
      ]);
      // The file is ready and the browser has it without a second press: beside "Close" there is
      // "Download again" now.
      await expect(windowOf(phone).locator('button')).toHaveCount(2);
      await scanPhone(phone, 'print dialog, ready', true);
      const chunks: Buffer[] = [];
      for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
      const text = comparable((await readPdf(Buffer.concat(chunks))).text.join(' '));
      expect(text).toContain(comparable(number));
      // The test language writes the currency as US$; the text of the PDF has its parts as drawn.
      expect(text).toContain('Total$US541.80');
      await phone.keyboard.press('Escape');
      await expect(windowOf(phone)).toHaveCount(0);
    };
    /** Details, print button, lines with their sum and "Latest activity" are all there. */
    const expectQuotePage = async (page: Page, line: string) => {
      await expect(crm.fieldIn(inPage(page), 'quote', 'number')).toContainText('Q-');
      await expect(slot(inPage(page), 'print-button-block')).toBeVisible();
      await expect(row(inPage(page), line)).toBeVisible();
      await expect(sum(page)).toHaveText(/\d/);
      await expect(slot(inPage(page), 'timeline-entry').first()).toBeVisible();
    };

    /** The phone, before the call is there: the two forms a deal opens, over another page. */
    const phoneForms = async () => {
      const over = (key: string, params: Record<string, string>) =>
        goTo(phone, crm.path('deal_list', {}, { key, params: { deal: deal.id, ...params } }));
      await over('interaction_new', { kind: 'call' });
      await expectFilled(phone, 'interaction');
      await scanPhone(phone, 'new interaction');
      await over('quote_new', {});
      await expectFilled(phone, 'quote');
      await scanPhone(phone, 'new quote');
    };
    const phoneDeal = async (call: Row) => {
      const item = { item: deal.id };
      await goTo(phone, crm.path('deal_detail', item));
      await expect(callIn(inPage(phone))).toBeVisible();
      await scanPhone(phone, 'deal with its latest activity');
      const over = (key: string) =>
        goTo(phone, crm.path('deal_detail', item, { key, params: { item: call.id } }));
      await over('interaction_detail');
      const field = crm.fieldIn(inDrawer(phone), 'interaction', 'subject');
      await expect(field).toContainText(subject);
      await scanPhone(phone, 'interaction');
      await over('interaction_form');
      await expect(field.locator('input')).toHaveValue(subject);
      await scanPhone(phone, 'edit interaction');
    };
    const phoneList = async (id: string) => {
      await goTo(phone, crm.path('quote_list'));
      await expect(row(inPage(phone), id)).toBeVisible();
      await scanPhone(phone, 'quotes');
    };
    const phoneQuote = async (id: string, [line]: Lines) => {
      await goTo(phone, crm.path('quote_detail', { item: id }));
      await expectQuotePage(phone, line);
      await scanPhone(phone, 'quote');
      const over = (key: string, params: Record<string, string>) =>
        goTo(phone, crm.path('quote_detail', { item: id }, { key, params }));
      const field = lineField(phone, 'product');
      await over('quote_line_new', { quote: id });
      await expect(field.locator('input')).toHaveValue('');
      await scanPhone(phone, 'new quote line');
      await over('quote_line_detail', { item: line, quote: id });
      await expect(field).toContainText(products[0]);
      await scanPhone(phone, 'quote line');
      await press(slot(inDrawer(phone), 'detail-delete'));
      const question = slot(phone, 'detail-delete-dialog');
      await expect(question).toContainText(products[0]);
      await scanPhone(phone, 'delete dialog', true);
      await press(slot(question, 'detail-delete-cancel'));
      await expect(question).toHaveCount(0);
      await over('quote_line_form', { item: line, quote: id });
      await expect(field.locator('input')).toHaveValue(products[0]);
      await scanPhone(phone, 'edit quote line');
      await over('quote_form', { item: id });
      await expectFilled(phone, 'quote');
      await scanPhone(phone, 'edit quote');
      await closeDrawer(phone);
      await phone.setViewportSize(DESKTOP);
      await expectQuotePage(phone, line);
      await scanNow(phone, `quote (${LANG}, desktop)`);
      await phone.setViewportSize(PHONE);
    };
    /**
     * The viewer opens the quote by its typed address, once its total is stored: they see the quote
     * and its line, but no price, amount or total.
     */
    const viewerLooks = async (id: string, [line]: Lines, number: string) => {
      await viewer.goto(`http://${ACME}${crm.path('quote_detail', { item: id })}`);
      const page = inPage(viewer);
      const list = slot(page, 'list-block');
      await expect(row(list, line)).toContainText(products[0]);
      await expect(crm.fieldIn(page, 'quote', 'number')).toContainText(number);
      await expect(crm.fieldIn(page, 'quote', 'total')).toHaveCount(0);
      await expect(list.locator('thead th')).toHaveCount(3);
      await expect(slot(list, 'list-totals')).toHaveCount(0);
      // The price is 150.50 and the total 541.80; no currency sign or code stands anywhere either.
      await expect(page).not.toContainText(/150\.50|541\.80|\$|USD/);
    };

    // Each goes on as soon as what they need of the others is there.
    const logged = logCall();
    const made = logged.then(makeQuote);
    const lined = made.then(addLines);
    const changed = lined.then(changeLines);
    const totalled = changed.then(async () => waitForTotal(await made));
    const atDesk = async () => {
      await changed;
      await scanFormAndList(await made);
      await seeTotal(await made, await lined, await totalled);
    };
    const atPhone = async () => {
      await phoneReady;
      await phoneForms();
      await phoneDeal(await logged);
      await phoneList(await made);
      await phoneQuote(await made, await lined);
      await printQuote(await totalled);
    };
    const atViewer = async () => {
      await signIn(viewer, 'viewer@acme.test', ACME);
      await viewerLooks(await made, await lined, await totalled);
    };
    await sideBySide(atDesk(), atPhone(), atViewer());
  } finally {
    const [calls, [company], deals, contacts] = await Promise.all([
      crm.where('interaction', 'subject', subject),
      crm.where('company', 'name', names.company),
      crm.where('deal', 'name', names.deal),
      crm.where('contact', 'last_name', names.contact),
    ]);
    // The lines go with their quote.
    const quotes = company ? await crm.where('quote', 'company', company.id) : [];
    await Promise.all([crm.remove('interaction', calls), crm.remove('quote', quotes)]);
    await crm.remove('deal', deals);
    await crm.remove('contact', contacts);
    if (company) await crm.remove('company', [company]);
    await viewer.context().close();
  }
});
