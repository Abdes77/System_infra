// The pictures of track TUI09 (QU09.23, TUI09S18): every name of `SHOTS` of
// `autobuild/steps/tui09-checks.mjs` at both widths, as `<name>-desktop.jpg` and `<name>-phone.jpg`
// beside this file, and `quote-lines` with them. Not a test. It stands here and not under `e2e/`,
// where a new file would make the recorded suite readings stale.
//
//   node tools/e2e/reset.mjs
//   pnpm dev:stack --target e2e --no-seed        (in another shell)
//   pnpm exec tsx autobuild/reports/TUI09-screens/shots.ts
//
// It replaces the seeded CRM records of `acme` by a few that read like real ones; the next reset
// brings the seed back. Sizes and the wait for a screen that stands still come from
// `e2e/pictures/pictures.ts`; signing in and calling the API are those of the specs.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { type Browser, chromium, expect, type Page, type Route } from '@playwright/test';
import { browserUse } from '../../../tools/e2e/browser.mjs';

const root = join(import.meta.dirname, '../../..');
Object.assign(process.env, parseEnv(readFileSync(join(root, '.env.e2e'), 'utf8')));
const { signIn, tenantHost } = await import('../../../e2e/helpers');
const { askerOf } = await import('../../../e2e/a11y/walk');
const { picture, SIZES } = await import('../../../e2e/pictures/pictures');
type Size = keyof typeof SIZES;
type Row = { id: string; version: number; values: Record<string, unknown> };

const HOST = tenantHost('acme');
const OUT = import.meta.dirname;
const TMP = join(root, '.tmp/pictures/TUI09');
mkdirSync(TMP, { recursive: true });
const sizes: Size[] = ['desktop', 'phone'];

async function windowFor(browser: Browser, email: string, size: Size) {
  const context = await browser.newContext({
    viewport: SIZES[size],
    reducedMotion: 'reduce',
    timezoneId: 'UTC',
  });
  // tsx names the functions it compiles; the page knows no `__name`.
  await context.addInitScript('globalThis.__name = (f) => f');
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await signIn(page, email, HOST);
  return { page, ask: await askerOf(page, HOST), size };
}
type Win = Awaited<ReturnType<typeof windowFor>>;

/** Waits as the pictures of the tracks do, then saves the window as a small JPEG. */
async function shot(win: Win, name: string): Promise<void> {
  const { page, size } = win;
  await picture(page, TMP, name, size);
  await page.screenshot({
    path: join(OUT, `${name}-${size}.jpg`),
    type: 'jpeg',
    quality: 60,
    animations: 'allow',
  });
  const off = await page.evaluate(() => {
    const { scrollWidth, clientWidth } = document.documentElement;
    return scrollWidth - clientWidth;
  });
  console.log(`${name}-${size}: sideways ${off} px`);
}

const browser = await chromium.launch(browserUse().launchOptions);
try {
  const admin = await windowFor(browser, 'admin@acme.test', 'desktop');
  const { config } = await admin.ask('config.resolved');
  type Keyed = { id: string; key: string };
  const pageId = (key: string) => config.pages.find((p: Keyed) => p.key === key).id as string;
  const typeOf = (key: string) => config.recordTypes.find((t: Keyed) => t.key === key);
  const typeId = (key: string) => typeOf(key).id as string;
  const fieldId = (type: string, key: string) =>
    typeOf(type).fields.find((f: Keyed) => f.key === key).id as string;
  const values = (type: string, of: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(of).map(([k, v]) => [fieldId(type, k), v]));
  const rows = async (type: string): Promise<Row[]> =>
    (await admin.ask('records.list', { typeId: typeId(type), limit: 200 })).rows;

  for (const type of ['quote', 'interaction', 'task', 'deal', 'contact', 'company']) {
    for (const { id } of await rows(type)) {
      const now = await admin.ask('records.get', { typeId: typeId(type), id });
      if (now) {
        await admin.ask('records.remove', {
          typeId: typeId(type),
          id,
          expectedVersion: now.version,
        });
      }
    }
  }

  const sales: Record<Size, Win> = {
    desktop: await windowFor(browser, 'sales@acme.test', 'desktop'),
    phone: await windowFor(browser, 'sales@acme.test', 'phone'),
  };
  const ask = sales.desktop.ask;
  const create = (type: string, of: Record<string, unknown>): Promise<Row> =>
    ask('records.create', { typeId: typeId(type), values: values(type, of) });
  const usd = (major: number) => ({ amount: Math.round(major * 100), currency: 'USD' });

  const northwind = await create('company', { name: 'Northwind Traders' });
  const alder = await create('company', { name: 'Alder & Finch Design' });
  const maria = await create('contact', {
    first_name: 'Maria',
    last_name: 'Lindqvist',
    job_title: 'Head of Operations',
    email: 'maria.lindqvist@northwind.example',
    phone: '+46701234567',
    company: northwind.id,
  });
  const jonas = await create('contact', {
    first_name: 'Jonas',
    last_name: 'Berg',
    job_title: 'Studio lead',
    email: 'jonas.berg@alderfinch.example',
    company: alder.id,
  });
  const deal = await create('deal', {
    name: 'Northwind support renewal',
    company: northwind.id,
    contact: maria.id,
    amount: usd(11_340),
    stage: 'lead',
    expected_close: '2027-01-29',
    description: 'Renewal of the support agreement with an onboarding workshop for the warehouse.',
  });
  const studio = await create('deal', {
    name: 'Studio booking tool',
    company: alder.id,
    contact: jonas.id,
    amount: usd(4_800),
    stage: 'qualified',
    expected_close: '2027-02-12',
  });
  const onDeal = { company: northwind.id, contact: maria.id, deal: deal.id };
  const meet = (kind: string, subject: string, at: string, body?: string) =>
    create('interaction', {
      kind,
      subject,
      happened_at: at,
      direction: 'outbound',
      ...(body ? { body } : {}),
      ...onDeal,
    });
  await meet('meeting', 'Kick-off with operations', '2026-12-08T09:00:00.000Z');
  await meet('meeting', 'Renewal planning', '2026-12-17T13:00:00.000Z');
  const call = await meet(
    'call',
    'Follow-up on the offer',
    '2026-12-28T10:30:00.000Z',
    'Maria wants the workshop before the end of February and asks for a quarterly payment plan.',
  );
  const meeting = await meet(
    'meeting',
    'Walk-through of the offer',
    '2026-12-22T14:00:00.000Z',
    'Go through the offer line by line with Maria and her team.',
  );
  for (const [title, due] of [
    ['Send the revised offer', '2026-12-21'],
    ['Prepare the onboarding plan', '2026-12-14'],
    ['Call Jonas about dates', '2026-12-29'],
  ] as const) {
    await create('task', { title, due, priority: 'medium', deal: deal.id, contact: maria.id });
  }
  const current = await ask('records.get', { typeId: typeId('deal'), id: deal.id });
  await ask('records.update', {
    typeId: typeId('deal'),
    id: deal.id,
    expectedVersion: current.version,
    values: values('deal', { stage: 'qualified' }),
  });
  const about = { typeId: typeId('deal'), recordId: deal.id };
  const first = await ask('comments.create', {
    ...about,
    body: 'Maria asked for a quarterly payment plan. I will add it to the offer.',
  });
  // By the same person: the seed's administrator has no name.
  await ask('comments.create', {
    ...about,
    body: 'Added: three instalments, the first one in February.',
    parentId: first.entry.id,
  });
  await ask('comments.create', { ...about, body: 'Revised offer goes out on Monday.' });

  const goto = async (win: Win, key: string, query = '') => {
    await win.page.goto(`http://${HOST}/p/${pageId(key)}${query}`);
    await expect(win.page.locator('main h1').first()).toBeAttached();
  };
  const over = (key: string, params: Record<string, string>) =>
    `drawer=${pageId(key)}${Object.entries(params)
      .map(([n, v]) => `&drawer.${n}=${encodeURIComponent(v)}`)
      .join('')}`;
  const main = (page: Page) => page.locator('main');
  const drawer = (page: Page) => page.locator('[data-slot="drawer-page"]');
  const slot = (page: Page, name: string) => page.locator(`[data-slot="${name}"]`);
  const tab = (page: Page, n: number) => main(page).locator('[role="tab"]').nth(n);
  const filled = (page: Page) =>
    expect(drawer(page).locator('[data-slot="reference-selected"]').first()).toBeVisible();

  // Before there is any quote.
  for (const size of sizes) {
    const win = sales[size];
    await goto(win, 'quote_list');
    await expect(main(win.page).locator('[data-slot="list-block"]')).toBeVisible();
    await expect(win.page.getByRole('button', { name: 'New quote' }).filter({ visible: true })).toBeVisible();
    await win.page.waitForLoadState('networkidle');
    await shot(win, 'quotes-empty');
  }

  const quoteFor = (of: Record<string, unknown>) =>
    create('quote', { issued_on: '2026-12-29', valid_until: '2027-01-29', ...of });
  await quoteFor({ deal: studio.id, company: alder.id, contact: jonas.id, status: 'draft' });
  const quote = await quoteFor({ ...onDeal, status: 'sent', notes: 'Payable per quarter.' });
  const line = async (position: number, product: string, quantity: number, price: number, off = 0) =>
    create('quote_line', {
      quote: quote.id,
      position,
      product,
      quantity,
      unit_price: usd(price),
      discount_pct: off,
    });
  const workshop = await line(1, 'Onboarding workshop', 2, 1_500);
  await line(2, 'Annual support agreement', 1, 8_400, 10);
  await line(3, 'Additional warehouse seats', 12, 65);
  const total = async () =>
    (await ask('records.get', { typeId: typeId('quote'), id: quote.id })).values[
      fieldId('quote', 'total')
    ];
  await expect.poll(total, { timeout: 60_000 }).toEqual(usd(11_340));

  for (const size of sizes) {
    const win = sales[size];
    const { page } = win;
    const item = (id: string) => `?item=${id}`;

    await goto(win, 'quote_list');
    await expect(main(page).locator('tr[data-row-id]')).toHaveCount(2);
    await expect(main(page)).toContainText('Northwind Traders');
    await shot(win, 'quotes');

    await goto(win, 'deal_detail', item(deal.id));
    const activity = slot(page, 'timeline-block');
    await expect(activity.locator('[data-slot="timeline-entry"]').first()).toBeVisible();
    await activity.evaluate((el) => el.scrollIntoView({ block: 'end' }));
    await shot(win, 'deal-latest-activity');

    await goto(win, 'deal_detail', `${item(deal.id)}&${over('interaction_new', { deal: deal.id, kind: 'call' })}`);
    await filled(page);
    await drawer(page)
      .locator(`[data-field="${fieldId('interaction', 'subject')}"] input`)
      .fill('Follow-up on the offer');
    await shot(win, 'log-a-call');

    await goto(win, 'deal_detail', `${item(deal.id)}&${over('interaction_detail', { item: call.id })}`);
    await expect(drawer(page)).toContainText('quarterly payment plan');
    await shot(win, 'interaction');

    await goto(win, 'deal_detail', item(deal.id));
    await tab(page, 1).click();
    await expect(slot(page, 'timeline-replies').first()).toBeVisible();
    await shot(win, 'timeline');

    const composer = page.locator('[data-compose] textarea');
    await composer.focus();
    await page.keyboard.insertText('Can you check the dates, ');
    await page.keyboard.type('@mar');
    await expect(page.locator('[data-compose] [role="listbox"] [role="option"]').first()).toBeVisible();
    await shot(win, 'timeline-mention');
    await page.keyboard.press('Escape');
    await composer.fill('');

    await slot(page, 'timeline-menu').first().click();
    await page.locator('[role="menuitem"]').nth(1).click();
    await expect(slot(page, 'timeline-delete-dialog')).toBeVisible();
    await shot(win, 'timeline-delete');
    await page.keyboard.press('Escape');

    const fail = (route: Route) => route.abort();
    await page.route('**/api/rpc/comments/list', fail);
    await goto(win, 'deal_detail', item(deal.id));
    await tab(page, 1).click();
    await expect(slot(page, 'timeline-failed')).toBeVisible({ timeout: 30_000 });
    await shot(win, 'timeline-error');
    await page.unroute('**/api/rpc/comments/list', fail);

    // A record from before the history was kept: no entry (as `e2e/a11y/timeline.spec.ts`).
    const none = (route: Route) =>
      route.fulfill({ json: { json: { entries: [], nextCursor: null } } });
    await page.route('**/api/rpc/records/history', none);
    await goto(win, 'contact_detail', item(jonas.id));
    await tab(page, 1).click();
    await expect(slot(page, 'timeline-empty')).toBeVisible();
    await shot(win, 'timeline-empty');
    await page.unroute('**/api/rpc/records/history', none);

    await goto(win, 'contact_detail', item(maria.id));
    await expect(slot(page, 'detail-block')).toContainText('Head of Operations');
    await expect(slot(page, 'timeline-entry').first()).toBeVisible();
    await shot(win, 'detail');

    await goto(win, 'quote_detail', item(quote.id));
    await expect(slot(page, 'detail-block')).toContainText('$11,340.00');
    await expect(main(page).locator('tr[data-row-id]')).toHaveCount(3);
    await expect(slot(page, 'print-button-block')).toBeVisible();
    await expect(slot(page, 'timeline-entry').first()).toBeVisible();
    await shot(win, 'quote');

    await slot(page, 'detail-delete').click();
    await expect(slot(page, 'detail-delete-dialog')).toBeVisible();
    await shot(win, 'detail-delete');
    await slot(page, 'detail-delete-cancel').click();

    const hang = () => {};
    await page.route('**/api/rpc/print/outputGet', hang);
    await slot(page, 'print-button-block').locator('button').click();
    await expect(page.locator('[role="dialog"] [role="status"]')).not.toBeEmpty();
    await shot(win, 'print-progress');
    await page.keyboard.press('Escape');
    await page.unroute('**/api/rpc/print/outputGet', hang);

    // Not in `SHOTS`: the lines with their amounts and their sum stand below the edge of `quote`.
    await goto(win, 'quote_detail', item(quote.id));
    await expect(main(page).locator('tr[data-row-id]')).toHaveCount(3);
    await expect(slot(page, 'list-totals')).toContainText('$11,340.00');
    await expect(slot(page, 'timeline-entry').first()).toBeVisible();
    await slot(page, 'list-block').evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await shot(win, 'quote-lines');

    await goto(
      win,
      'quote_detail',
      `${item(quote.id)}&${over('quote_line_detail', { item: workshop.id, quote: quote.id })}`,
    );
    await expect(drawer(page)).toContainText('Onboarding workshop');
    await shot(win, 'quote-line');

    await goto(win, 'quote_detail', `${item(quote.id)}&${over('quote_line_new', { quote: quote.id })}`);
    const submit = drawer(page).locator('form button[type="submit"]');
    await expect(submit).toBeVisible();
    await submit.click();
    await expect(drawer(page)).toContainText('This field is required.');
    await shot(win, 'form-required');

    await goto(win, 'deal_detail', `${item(deal.id)}&${over('quote_new', { deal: deal.id })}`);
    await filled(page);
    await shot(win, 'quote-new');

    await goto(win, 'calendar');
    const month = slot(page, 'calendar-month');
    await expect(month.locator(size === 'desktop' ? '[data-slot="calendar-entry"], [data-entry-key]' : '[data-slot="calendar-more"]').first()).toBeVisible();
    await shot(win, 'calendar');
    await page.locator('button[data-view="agenda"]').click();
    await expect(slot(page, 'calendar-agenda')).toContainText('Walk-through of the offer');
    await shot(win, 'calendar-agenda');

    await goto(
      win,
      'calendar',
      `?${over('tasks_meetings_entry', { item: meeting.id, type: typeId('interaction') })}`,
    );
    await expect(drawer(page)).toContainText('line by line');
    await shot(win, 'calendar-entry');

    const viewer = await windowFor(browser, 'viewer@acme.test', size);
    await goto(viewer, 'quote_detail', item(quote.id));
    await expect(main(viewer.page)).toContainText('Onboarding workshop');
    await expect(slot(viewer.page, 'timeline-entry').first()).toBeVisible();
    await expect(main(viewer.page)).not.toContainText(/11,340|1,500|\$/);
    await shot(viewer, 'quote-viewer');
    await viewer.page.context().close();
  }
} finally {
  await browser.close();
}
