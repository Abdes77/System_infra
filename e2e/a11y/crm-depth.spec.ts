// The everyday work of a sales person on the CRM pages of acme, against the real server (TUI09S16,
// QU09.13 to 21): a call logged from a deal, a quote with its lines, sum, total and PDF, a meeting
// made from an empty day of the calendar and moved by keyboard; and what the viewer sees of a quote.
// The same walk scans each surface it passes (axe, and where windows stand). The sales person has
// two windows side by side: one at desktop width in English does the work, the other at 390 px in
// the right-to-left test language opens what the first has made. So every surface is scanned in
// those two settings, and the quote page and the calendar, where each window changes once, in all
// four. The timeline has its own journey (`timeline.spec.ts`).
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
 * is loaded in both once `loaded` ends.
 */
async function openSales(browser: Browser) {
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
  const start = `http://${ACME}${crm.path('deal_list')}`;
  const loaded = Promise.all([
    desk.goto(start),
    phone.goto(start).then(() => useLanguage(phone, LANG)),
  ]);
  return { desk, phone, ask, crm, loaded };
}

/**
 * Opened by the first journey that asks, so that each runs alone too, and kept for the next one: one
 * sign-in and one load of the app for the file. After a failed test Playwright starts a new worker,
 * which opens new ones.
 */
let sales: Awaited<ReturnType<typeof openSales>> | undefined;
async function salesWindows(browser: Browser) {
  if (sales) {
    await useLanguage(sales.desk, 'en');
    await useLanguage(sales.phone, LANG);
  }
  sales ??= await openSales(browser);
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

/** Closes the drawer, as a person at a keyboard does. */
async function closeDrawer(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toHaveCount(0);
}

const printButton = (page: Page) => slot(inPage(page), 'print-button-block').locator('button');

test('sales: a call logged from a deal; a quote with its lines, its total and its PDF', async ({
  browser,
}) => {
  test.setTimeout(WALK_MS);
  const { desk, phone, ask, crm, loaded } = await salesWindows(browser);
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
    const [deal] = await Promise.all([makeDeal(), loaded]);

    /** Three acts, and the call stands in "Latest activity" of a page that was never loaded anew. */
    const logCall = async () => {
      let acts = 0;
      const act = async (what: Promise<void>) => {
        acts += 1;
        await what;
      };
      await goTo(desk, crm.path('deal_detail', { item: deal.id }));
      const add = slot(inPage(desk), 'timeline-add').locator('button');
      await expect(add).toHaveCount(3);
      await desk.evaluate(() => {
        (window as unknown as { walkMark: string }).walkMark = 'kept';
      });
      await act(add.first().click());
      await expectFilled(desk, 'interaction');
      await scanDesk(desk, 'new interaction');
      await act(
        crm.fieldIn(inDrawer(desk), 'interaction', 'subject').locator('input').fill(subject),
      );
      await act(submit(desk).click());
      // The deal stands in the drawer now, and once that is closed on the page behind it.
      await expect(callIn(inDrawer(desk))).toBeVisible();
      await closeDrawer(desk);
      await expect(callIn(inPage(desk))).toBeVisible();
      expect(acts, 'acts to log a call').toBe(3);
      const mark = await desk.evaluate(() => (window as unknown as { walkMark: string }).walkMark);
      expect(mark, 'the page was not loaded anew').toBe('kept');
      const [call] = await crm.where('interaction', 'subject', subject);
      expect(call?.values[crm.field('interaction', 'kind')]).toBe('call');
      return call as Row;
    };

    /** From the deal: its call opened and its form, then a new quote with two lines. */
    const makeQuote = async () => {
      await scanDesk(desk, 'deal with its latest activity');
      await callIn(inPage(desk)).click();
      await expect(crm.fieldIn(inDrawer(desk), 'interaction', 'subject')).toContainText(subject);
      await scanDesk(desk, 'interaction');
      await editButton(inDrawer(desk)).click();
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
      await submit(desk).click();
      await expect(sheet(desk)).toHaveCount(0);
      await expect(desk).toHaveURL(new RegExp(`/p/${crm.page('quote_detail')}\\?item=`));
      const id = new URL(desk.url()).searchParams.get('item') as string;

      const addLine = async (values: Record<string, string>) => {
        await mainButton(desk).click();
        const input = (key: string) =>
          crm.fieldIn(inDrawer(desk), 'quote_line', key).locator('input');
        for (const [key, value] of Object.entries(values)) await input(key).fill(value);
        await submit(desk).click();
        await expect(sheet(desk)).toHaveCount(0);
        const line = slot(inPage(desk), 'list-block')
          .locator('tr[data-row-id]')
          .filter({ hasText: values.product });
        await expect(line).toBeVisible();
        return (await line.getAttribute('data-row-id')) as string;
      };
      // 2 x 150.50 less a tenth is 270.90; 3 x 99.99 is 299.97.
      const lines = [
        await addLine({
          product: products[0],
          quantity: '2',
          unit_price: '150.50',
          discount_pct: '10',
        }),
        await addLine({ product: products[1], quantity: '3', unit_price: '99.99' }),
      ] as const;
      return { id, lines };
    };
    type Quote = Awaited<ReturnType<typeof makeQuote>>;

    const sum = (page: Page) =>
      slot(inPage(page), 'list-totals').locator(
        `[data-column="${crm.field('quote_line', 'amount')}"]`,
      );
    /** On the quote's page: a line opened, changed, one deleted; then the sum, the total, the PDF. */
    const finishQuote = async ({ id, lines }: Quote) => {
      const lineField = (key: string) => crm.fieldIn(inDrawer(desk), 'quote_line', key);
      const openLine = async (at: 0 | 1) => {
        await row(inPage(desk), lines[at]).click();
        await expect(lineField('product')).toContainText(products[at]);
      };
      const quantity = lineField('quantity').locator('input');
      await expect(sum(desk)).toHaveText('$570.87');
      await openLine(0);
      await editButton(inDrawer(desk)).click();
      await expect(quantity).toHaveValue('2');
      await quantity.fill('4');
      await submit(desk).click();
      await expect(sheet(desk)).toHaveCount(0);
      await expect(sum(desk)).toHaveText('$841.77');

      await openLine(1);
      await slot(inDrawer(desk), 'detail-delete').click();
      const question = slot(desk, 'detail-delete-dialog');
      await expect(question).toContainText(products[1]);
      await scanDesk(desk, 'delete dialog', true);
      await slot(question, 'detail-delete-confirm').click();
      await expect(sheet(desk)).toHaveCount(0);
      await expect(row(inPage(desk), lines[1])).toHaveCount(0);
      await expect(sum(desk)).toHaveText('$541.80');

      // A job writes the total now: meanwhile the drawers of a line and of the quote are scanned,
      // and the list of quotes, opened from the menu.
      await mainButton(desk).click();
      await expect(lineField('product').locator('input')).toHaveValue('');
      await scanDesk(desk, 'new quote line');
      await closeDrawer(desk);
      await openLine(0);
      await scanDesk(desk, 'quote line');
      await editButton(inDrawer(desk)).click();
      await expect(quantity).toHaveValue('4');
      await scanDesk(desk, 'edit quote line');
      await closeDrawer(desk);
      await editButton(inPage(desk)).click();
      await expectFilled(desk, 'quote');
      await scanDesk(desk, 'edit quote');
      await closeDrawer(desk);
      await slot(desk, 'sidebar')
        .locator(`a[href="${crm.path('quote_list')}"]`)
        .first()
        .click();
      await expect(row(inPage(desk), id)).toContainText(names.deal);
      await scanDesk(desk, 'quotes');

      // Asked for at the server, never waited for on the page; the page opened again shows it.
      const stored = async () => {
        const quote: Row = await ask('records.get', { typeId: crm.type('quote'), id });
        return quote.values;
      };
      await expect
        .poll(async () => (await stored())[crm.field('quote', 'total')], {
          intervals: [100, 250],
          timeout: JOB_MS,
        })
        .toEqual({ amount: 54_180, currency: 'USD' });
      const number = (await stored())[crm.field('quote', 'number')] as string;
      await expect(row(inPage(desk), id)).toContainText(number);
      await row(inPage(desk), id).click();
      await expect(crm.fieldIn(inPage(desk), 'quote', 'total')).toContainText('$541.80');
      await expectQuotePage(desk, lines[0]);
      await scanDesk(desk, 'quote');

      const [file] = await Promise.all([
        desk.waitForEvent('download', { timeout: JOB_MS }),
        printButton(desk).click(),
      ]);
      // The file is ready and the browser has it without a second press: beside "Close" there is
      // "Download again" now.
      await expect(windowOf(desk).locator('button')).toHaveCount(2);
      await scanDesk(desk, 'print dialog, ready', true);
      const chunks: Buffer[] = [];
      for await (const chunk of await file.createReadStream()) chunks.push(chunk as Buffer);
      const text = comparable((await readPdf(Buffer.concat(chunks))).text.join(' '));
      expect(text).toContain(comparable(number));
      expect(text).toContain('$541.80');
      await desk.keyboard.press('Escape');
      await expect(windowOf(desk)).toHaveCount(0);
      await useLanguage(desk, LANG);
      await expectQuotePage(desk, lines[0]);
      await scanNow(desk, `quote (${LANG}, desktop)`);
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
    const phoneQuote = async ({ id, lines }: Quote) => {
      const line = lines[0];
      await goTo(phone, crm.path('quote_list'));
      await expect(row(inPage(phone), id)).toBeVisible();
      await scanPhone(phone, 'quotes');
      await goTo(phone, crm.path('quote_detail', { item: id }));
      await expectQuotePage(phone, line);
      await scanPhone(phone, 'quote');
      const over = (key: string, params: Record<string, string>) =>
        goTo(phone, crm.path('quote_detail', { item: id }, { key, params }));
      const field = crm.fieldIn(inDrawer(phone), 'quote_line', 'product');
      await over('quote_line_new', { quote: id });
      await expect(field.locator('input')).toHaveValue('');
      await scanPhone(phone, 'new quote line');
      await over('quote_line_detail', { item: line, quote: id });
      await expect(field).toContainText(products[0]);
      await scanPhone(phone, 'quote line');
      await slot(inDrawer(phone), 'detail-delete').click();
      const question = slot(phone, 'detail-delete-dialog');
      await expect(question).toContainText(products[0]);
      await scanPhone(phone, 'delete dialog', true);
      await slot(question, 'detail-delete-cancel').click();
      await expect(question).toHaveCount(0);
      await over('quote_line_form', { item: line, quote: id });
      await expect(field.locator('input')).toHaveValue(products[0]);
      await scanPhone(phone, 'edit quote line');
      await over('quote_form', { item: id });
      await expectFilled(phone, 'quote');
      await scanPhone(phone, 'edit quote');
      await closeDrawer(phone);
      // The dialog while the file is being made; closed before it is ready, nothing is downloaded.
      await printButton(phone).click();
      await expect(windowOf(phone).locator('[role="status"]')).not.toBeEmpty();
      await scanPhone(phone, 'print dialog', true);
      await phone.keyboard.press('Escape');
      await expect(windowOf(phone)).toHaveCount(0);
      await useLanguage(phone, 'en');
      await expectQuotePage(phone, line);
      await expectNoSidewaysScroll(phone);
      await scanNow(phone, 'quote (en, 390 px)');
    };

    const logged = logCall();
    const quoted = logged.then(makeQuote);
    await sideBySide(
      quoted.then(finishQuote),
      phoneForms()
        .then(() => logged)
        .then(phoneDeal)
        .then(() => quoted)
        .then(phoneQuote),
    );
  } finally {
    const of = (type: string, key: string, value: string) => crm.where(type, key, value);
    await crm.remove('interaction', await of('interaction', 'subject', subject));
    const [company] = await of('company', 'name', names.company);
    // The lines go with their quote.
    if (company) await crm.remove('quote', await of('quote', 'company', company.id));
    await crm.remove('deal', await of('deal', 'name', names.deal));
    await crm.remove('contact', await of('contact', 'last_name', names.contact));
    if (company) await crm.remove('company', [company]);
  }
});

test('sales: a meeting made from an empty day of the calendar and moved by keyboard', async ({
  browser,
}) => {
  test.setTimeout(WALK_MS);
  const { desk, phone, ask, crm, loaded } = await salesWindows(browser);
  const subject = unique('depth-meeting');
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
      loaded,
    ]);
    await goTo(desk, crm.path('calendar'));
    const inZone = (at: string) =>
      new Date(Date.parse(at) + 9 * 3_600_000).toISOString().slice(0, 10);
    const taken = new Set([
      ...tasks.map((r) => r.values[crm.field('task', 'due')] as string),
      ...interactions.map((r) =>
        inZone(r.values[crm.field('interaction', 'happened_at')] as string),
      ),
    ]);
    // Two days of the month shown on which nothing stands: the meeting's, and the one it moves to.
    const shown = slot(inPage(desk), 'calendar-month').locator(
      '[role="gridcell"]:not([data-outside])',
    );
    await expect(shown.first()).toBeVisible();
    const days = await shown.evaluateAll((all) =>
      all.map((c) => (c as HTMLElement).dataset.day as string),
    );
    const [from, to] = days.filter((day) => !taken.has(day)) as [string, string];

    // A press on the empty day opens the form with that day and the kind of a meeting.
    await cell(desk, from).click();
    const field = (key: string) => crm.fieldIn(inDrawer(desk), 'interaction', key);
    await expect(field('kind').locator('select')).toHaveValue('meeting');
    await expect(field('happened_at').locator('input')).toHaveValue(`${from}T00:00`);
    await field('subject').locator('input').fill(subject);
    await submit(desk).click();
    await expect(slot(inDrawer(desk), 'detail-block')).toContainText(subject);
    await closeDrawer(desk);
    const [meeting] = await crm.where('interaction', 'subject', subject);
    const id = meeting?.id as string;
    const entry = (page: Page, day: string) =>
      cell(page, day).locator(`[data-entry-key="1:${id}"]`);
    await expect(entry(desk, from)).toContainText(subject);

    const drawerOf = (page: Page) => crm.fieldIn(inDrawer(page), 'interaction', 'subject');
    const work = async () => {
      await scanDesk(desk, 'calendar');
      await entry(desk, from).click();
      await expect(drawerOf(desk)).toContainText(subject);
      await scanDesk(desk, 'calendar entry');
      await closeDrawer(desk);

      // By keyboard alone: the entry's menu, its second item, the day in the date's place, Enter.
      await entry(desk, from).focus();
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
      await expect(entry(desk, to)).toBeVisible();
      await expect(entry(desk, from)).toHaveCount(0);
      // The focus is still on the entry, at its new day.
      await expect(entry(desk, to)).toBeFocused();
      // The page shows the move at once; the server has it a moment later.
      const stored = async () =>
        (await crm.where('interaction', 'subject', subject))[0]?.values[
          crm.field('interaction', 'happened_at')
        ];
      await expect.poll(stored, { intervals: [50, 100, 250] }).toBe(startOf(to));
      await useLanguage(desk, LANG);
      await expect(entry(desk, to)).toBeVisible();
      await scanNow(desk, `calendar (${LANG}, desktop)`);
    };
    const look = async () => {
      await goTo(phone, crm.path('calendar'));
      // A phone's month shows how many entries a day has; whichever day it is moved to.
      const count = cell(phone, from).or(cell(phone, to)).locator('[data-slot="calendar-more"]');
      await expect(count).toBeVisible();
      await scanPhone(phone, 'calendar');
      const params = { item: id, type: crm.type('interaction') };
      await goTo(phone, crm.path('calendar', {}, { key: 'calendar_entry', params }));
      await expect(drawerOf(phone)).toContainText(subject);
      await scanPhone(phone, 'calendar entry');
      await closeDrawer(phone);
      await useLanguage(phone, 'en');
      await expect(count).toBeVisible();
      await expectNoSidewaysScroll(phone);
      await scanNow(phone, 'calendar (en, 390 px)');
    };
    await sideBySide(work(), look());
  } finally {
    await crm.remove('interaction', await crm.where('interaction', 'subject', subject));
  }
});

test('viewer: the page of a quote by its typed address shows no price, amount or total', async ({
  browser,
}) => {
  test.setTimeout(WALK_MS);
  const { crm, loaded } = await salesWindows(browser);
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: DESKTOP });
  const viewer = await context.newPage();
  const product = unique('depth-line');
  let quote: Row | undefined;
  try {
    const makeQuote = async () => {
      const made = await crm.create('quote', { status: 'draft', notes: product });
      quote = made;
      const line = await crm.create('quote_line', {
        quote: made.id,
        product,
        quantity: 7,
        unit_price: { amount: 123_45, currency: 'USD' },
      });
      return { made, line };
    };
    const [{ made, line }] = await Promise.all([
      makeQuote(),
      loaded,
      signIn(viewer, 'viewer@acme.test', ACME),
    ]);
    await viewer.goto(`http://${ACME}${crm.path('quote_detail', { item: made.id })}`);
    const page = inPage(viewer);
    const list = slot(page, 'list-block');
    await expect(list.locator(`tr[data-row-id="${line.id}"]`)).toContainText(product);
    await expect(crm.fieldIn(page, 'quote', 'notes')).toContainText(product);
    await expect(crm.fieldIn(page, 'quote', 'total')).toHaveCount(0);
    await expect(list.locator('thead th')).toHaveCount(3);
    await expect(slot(list, 'list-totals')).toHaveCount(0);
    // 7 x 123.45 is 864.15; no currency sign or code of an amount stands anywhere either.
    await expect(page).not.toContainText(/123\.45|864\.15|\$|USD/);
  } finally {
    if (quote) await crm.remove('quote', [quote]);
    await context.close();
  }
});
