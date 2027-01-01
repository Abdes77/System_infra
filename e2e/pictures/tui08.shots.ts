// The pictures of the plan, trial, billing, limit and module-setting pages (track TUI08): the ten
// screens of autobuild/archive/TUI08/SPEC.md section 3 in their main states, desktop and phone, and
// each once in `ar-XB`. The staff pages show rows this file makes through the staff API; a state
// that needs a payment, a role or a failure is made by answering the call in the browser. Every
// name on them is made up. The PNGs go to `.tmp/pictures/TUI08` as for every track; the JPEGs that
// are committed beside the report of TUI08S16c go to `autobuild/archive/TUI08/reports/TUI08-screens`.
// Each picture prints what is wider than the phone or cut off, for whoever looks at it.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { literal, psql } from '../../tools/db/lib.mjs';
import { ADMIN, signInStaff } from '../admin/helpers';
import { call, signIn, tenantHost } from '../helpers';
import { picture, pictureFolder, SIZES, type Size } from './pictures';

const APP = 'app.localhost:3000';
const GALLERY = tenantHost('gallery');
const BOTH: Size[] = ['desktop', 'phone'];
const COMMITTED = join(import.meta.dirname, '../../autobuild/archive/TUI08/reports/TUI08-screens');
const DAY = 86_400_000;
const db = { db: 'erp_e2e' };

type Json = Record<string, unknown>;

let folder = '';
let context: BrowserContext;
let page: Page;

test.describe.configure({ timeout: 240_000 });

test.beforeAll(async ({ browser }) => {
  folder = pictureFolder('TUI08');
  mkdirSync(COMMITTED, { recursive: true });
  // One pixel per pixel: at two the pictures together are larger than the repository should hold.
  context = await browser.newContext({ deviceScaleFactor: 1, viewport: SIZES.desktop });
  page = await context.newPage();
});

test.afterAll(async () => {
  await context.close();
});

test.afterEach(async () => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

/** What of the page is wider than the window, and texts that end in an ellipsis. */
const findings = () =>
  page.evaluate(() => {
    const found: string[] = [];
    const { scrollWidth } = document.documentElement;
    if (scrollWidth > window.innerWidth) {
      found.push(`the page is ${scrollWidth} px wide in ${window.innerWidth} px`);
    }
    for (const el of document.querySelectorAll('main *, [role="dialog"] *')) {
      const style = getComputedStyle(el);
      if (style.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth + 1) {
        found.push(`cut: ${el.textContent?.trim().slice(0, 60)}`);
      }
    }
    return found;
  });

/** The page as it stands, at each size; it ends at desktop width. */
async function shoot(name: string, sizes: Size[] = BOTH, focus?: string): Promise<void> {
  for (const size of sizes) {
    await page.setViewportSize(SIZES[size]);
    if (focus) {
      const element = page.locator(focus).first();
      await element.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    } else if ((await page.getByRole('dialog').count()) === 0) {
      // An earlier picture may have left the page further down.
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    }
    await picture(page, folder, name, size);
    await page.screenshot({
      path: join(COMMITTED, `${name}-${size}.jpg`),
      type: 'jpeg',
      quality: 70,
      animations: 'allow',
    });
    for (const line of await findings()) console.log(`${name}-${size}: ${line}`);
  }
  await page.setViewportSize(SIZES.desktop);
}

/** Opens an address and waits for what `ready` names. */
async function goTo(host: string, path: string, ready: string): Promise<void> {
  await page.goto(`http://${host}${path}`);
  const seen = page.locator(ready).filter({ visible: true }).first();
  await expect(seen).toBeVisible({ timeout: 30_000 });
}

/** The same, and waits for the last answer. */
async function open(host: string, path: string, ready: string): Promise<void> {
  await goTo(host, path, ready);
  await page.waitForLoadState('networkidle');
}

const url = (procedure: string) => `**/api/rpc/${procedure.replaceAll('.', '/')}`;
const answer = (procedure: string, json: unknown) =>
  page.route(url(procedure), (route) => route.fulfill({ json: { json } }));
const fail = (procedure: string) =>
  page.route(url(procedure), (route) => route.fulfill({ status: 500, json: {} }));
const restore = (...procedures: string[]) =>
  Promise.all(procedures.map((procedure) => page.unroute(url(procedure))));

async function setLanguage(lang: 'en' | 'ar-XB'): Promise<void> {
  await page.locator('select[aria-label]').filter({ hasText: 'ar-XB' }).selectOption(lang);
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'en' ? 'ltr' : 'rtl');
}

/** The page as it stands in the right-to-left test language; back in English after it. */
async function shootRtl(name: string, focus?: string): Promise<void> {
  await setLanguage('ar-XB');
  await shoot(`${name}-ar-xb`, BOTH, focus);
  await setLanguage('en');
}

/** Closes the open drawer or dialog and waits until it is gone. */
async function closeDialog(): Promise<void> {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
}

/** Calls the staff API; what it refuses stops the run. */
async function staff(procedure: string, input: unknown = {}): Promise<Json> {
  const { status, data } = await call(page, ADMIN, procedure, input);
  if (status !== 200) throw new Error(`${procedure} answered ${status}`);
  return data;
}

test('the staff pages', async () => {
  await signInStaff(page, 'owner');
  const plan = {
    description: {},
    public: true,
    seatMin: 1,
    seatMax: null as number | null,
    billingPolicy: null as string | null,
    status: 'active',
    expectedVersion: 'new',
  };
  const policy = {
    key: 'patient',
    name: 'Patient',
    graceDays: 21,
    shutDays: 60,
    trialReadonlyDays: 30,
    reminderDays: [2, 5, 10],
    trialReminderDays: [7, 1],
    readonlyFeatures: null,
    expectedUpdatedAt: 'new',
  };
  await staff('billingPolicies.save', policy);
  await staff('plans.save', { ...plan, key: 'team', name: 'Team', sort: 2, seatMax: 25 });
  await staff('plans.save', {
    ...plan,
    key: 'large',
    name: 'Large',
    description: { en: 'For companies with several offices.' },
    sort: 3,
    seatMin: 10,
    billingPolicy: 'patient',
  });
  for (const feature of ['builder', 'builder.theme']) {
    await staff('plans.setFeature', { key: 'team', feature, on: true });
  }
  for (const [limitKey, value] of Object.entries({
    'records.count': 50_000,
    'storage.bytes': 20_000_000_000,
    'webhooks.endpoints': 5,
  })) {
    await staff('plans.setLimit', { key: 'team', limitKey, value });
  }
  const workspace = async (name: string, subdomain: string) => {
    const ownerEmail = `owner@${subdomain}.test`;
    const made = await staff('tenants.create', { name, subdomain, ownerEmail, planKey: 'team' });
    return made.id as string;
  };
  const trial = await workspace('Sample Harbour', 'sample-harbour');
  const overdue = await workspace('Sample Orchard', 'sample-orchard');
  psql(
    `insert into platform.tenant_billing (tenant_id, trial_ends_at)
       values (${literal(trial)}, now() + interval '5 days')
       on conflict (tenant_id) do update set trial_ends_at = excluded.trial_ends_at;
     insert into platform.tenant_billing (tenant_id, past_due_since)
       values (${literal(overdue)}, now() - interval '20 days')
       on conflict (tenant_id) do update set past_due_since = excluded.past_due_since;
     insert into platform.usage_daily (tenant_id, day, metric, value)
       select t::uuid, (now() at time zone 'utc')::date - back, metric, value from (values
         (${literal(trial)}, 0, 'over.records.count', 1234),
         (${literal(trial)}, 1, 'over.ai.tokens_month', 86),
         (${literal(overdue)}, 2, 'over.storage.bytes', 412),
         (${literal(overdue)}, 1, 'over.rate.user', 37)) as v(t, back, metric, value);`,
    db,
  );
  const offer = {
    scope: 'campaign',
    planKey: 'team',
    days: 21,
    cardRequired: false,
    maxUses: 200 as number | null,
    validUntil: new Date(Date.now() + 60 * DAY).toISOString() as string | null,
  };
  const spring = await staff('trials.offers.save', { ...offer, code: 'spring-sample' });
  await staff('trials.offers.save', { ...offer, code: 'fair-sample', cardRequired: true });
  await staff('trials.offers.save', { ...offer, scope: 'plan', maxUses: null, validUntil: null });
  await staff('trials.offers.save', {
    ...offer,
    scope: 'prospect',
    planKey: 'large',
    email: 'visitor@example.test',
    days: 45,
    maxUses: 1,
  });
  const { id } = await staff('trials.offers.save', { ...offer, code: 'winter-sample' });
  await staff('trials.offers.end', { id });
  expect(spring.id).toBeTruthy();

  const me = await staff('staff.me');
  /** The staff member without the permissions named. */
  const without = (...gone: string[]) =>
    answer('staff.me', {
      ...me,
      permissions: (me.permissions as string[]).filter((p) => !gone.includes(p)),
    });
  const dialog = page.getByRole('dialog');

  await test.step('plans', async () => {
    await open(ADMIN, '/plans', '[data-slot="plans"]');
    await shoot('01-plans-list');
    await shootRtl('01-plans-list');
    await page.getByRole('button', { name: 'New plan' }).click();
    await expect(dialog).toBeVisible();
    await shoot('01-plans-drawer');
    await answer('plans.list', { plans: [] });
    await open(ADMIN, '/plans', 'text=No plans yet.');
    await shoot('01-plans-empty');
    await restore('plans.list');
    await fail('plans.list');
    await open(ADMIN, '/plans', 'main [role="alert"]');
    await shoot('01-plans-error');
    await restore('plans.list');
    await without('tenants.read', 'plans.write');
    await open(ADMIN, '/plans', 'main h1');
    await shoot('01-plans-no-permission');
    await restore('staff.me');

    await open(ADMIN, '/plans/team', '[data-slot="plan-page"]');
    await shoot('01-plan-page');
    await shoot('01-plan-limits', BOTH, '[data-limit="records.count"]');
    await page.getByRole('switch', { name: 'builder', exact: true }).click();
    await expect(dialog).toBeVisible();
    await shoot('01-plan-question');
    await without('plans.write');
    await open(ADMIN, '/plans/team', '[data-slot="plan-page"]');
    await shoot('01-plan-read-only');
    await restore('staff.me');
  });

  await test.step('billing policies', async () => {
    await open(ADMIN, '/billing-policies', '[data-policy="patient"]');
    await shoot('02-policies-list');
    await shootRtl('02-policies-list');
    await page.getByRole('button', { name: 'New policy' }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByLabel('Name').fill('Strict');
    await dialog.getByLabel('Key').fill('strict');
    await dialog.getByLabel('Reminders after a failed payment').fill('1, 400');
    for (const size of BOTH) {
      // Refused at this size: what the page scrolls to belongs to the window it was sent from.
      await page.setViewportSize(SIZES[size]);
      const answered = page.waitForResponse(url('billingPolicies.save'));
      await dialog.getByRole('button', { name: 'Save' }).click();
      await answered;
      await expect(dialog.getByText('Each day must be 0 to 365.')).toBeInViewport();
      await shoot('02-policies-drawer-refused', [size]);
    }
    await fail('billingPolicies.list');
    await open(ADMIN, '/billing-policies', 'main [role="alert"]');
    await shoot('02-policies-error', ['phone']);
    await restore('billingPolicies.list');
  });

  await test.step('trial offers', async () => {
    await open(ADMIN, '/trials', '[data-offer]');
    await shoot('03-trials-list');
    await shootRtl('03-trials-list');
    await page.getByRole('button', { name: 'New offer' }).click();
    await expect(dialog).toBeVisible();
    await shoot('03-trials-drawer');
    await closeDialog();
    await page.getByRole('button', { name: 'End the offer spring-sample' }).first().click();
    await expect(dialog).toBeVisible();
    await shoot('03-trials-end-question');
    await answer('trials.offers.list', { offers: [] });
    await open(ADMIN, '/trials', 'text=No trial offers yet');
    await shoot('03-trials-empty', ['desktop']);
    await restore('trials.offers.list');
  });

  await test.step("a customer's plan and billing", async () => {
    await open(ADMIN, `/tenants/${trial}?tab=plan`, '[data-slot="plan-tab"]');
    await shoot('04-customer-plan');
    await shoot('04-customer-plan-limits', BOTH, '[data-limit="records.count"]');
    await open(ADMIN, `/tenants/${trial}?tab=billing`, '[data-slot="billing-state"]');
    await shoot('04-customer-trial');
    await shootRtl('04-customer-trial');
    await page.getByRole('button', { name: 'Extend the trial', exact: true }).click();
    await dialog.getByRole('textbox', { name: 'Days to add to the trial' }).fill('7');
    await dialog.getByRole('textbox', { name: 'Reason', exact: true }).fill('Asked for more time');
    await shoot('04-customer-extend');
    await open(ADMIN, `/tenants/${overdue}?tab=billing`, '[data-slot="billing-state"]');
    await shoot('04-customer-read-only-stage', ['desktop']);
    await page.getByRole('button', { name: 'Change the rules' }).click();
    await expect(dialog).toBeVisible();
    await shoot('04-customer-rules-drawer');
    await without('billing.override');
    await open(ADMIN, `/tenants/${overdue}?tab=billing`, '[data-slot="billing-read-only"]');
    await shoot('04-customer-no-right-to-change', ['phone']);
    await restore('staff.me');
  });

  await test.step('limits', async () => {
    await open(ADMIN, '/limits', '[data-limit]');
    await shoot('05-limits-report');
    await shootRtl('05-limits-report');
    await answer('limits.report', { rows: [] });
    await open(ADMIN, '/limits?days=1', 'text=No limit would have acted');
    await shoot('05-limits-empty');
    await restore('limits.report');
    await fail('limits.report');
    await open(ADMIN, '/limits', 'main [role="alert"]');
    await shoot('05-limits-error', ['desktop']);
    await restore('limits.report');
  });

  await test.step('setting presets', async () => {
    const setting = '[data-setting="shell/navigation.desktop"]';
    await open(ADMIN, '/setting-presets', 'main h1');
    await shoot('06-presets-as-opened', ['desktop']);
    await staff('staff.settingPresets.set', {
      preset: 'plan:team',
      module: 'shell',
      key: 'navigation.desktop',
      value: 'bottom',
      expectedVersion: null,
    });
    await open(ADMIN, '/setting-presets?preset=plan:team', setting);
    await shoot('06-presets-plan');
    await shootRtl('06-presets-plan');
    await shoot('06-presets-value', BOTH, setting);
    await shoot('06-presets-knowledge', BOTH, '[data-setting^="knowledge/"]');
    await page.getByRole('button', { name: 'Set Desktop', exact: true }).click();
    await expect(dialog).toBeVisible();
    await shoot('06-presets-drawer');
    await fail('staff.settingPresets.list');
    await open(ADMIN, '/setting-presets?preset=plan:team', 'main [role="alert"]');
    await shoot('06-presets-error', ['phone']);
    await restore('staff.settingPresets.list');
  });
});

const inDays = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const PAYER = { name: 'Pat Sample', email: 'pat@example.test' };
/** The billing of a workspace that pays, for its billing user. */
const PAID = {
  plan: { key: 'team', name: 'Team' },
  seats: { used: 3, limit: 5 },
  pastDueSince: null,
  lockAt: null,
  locked: false,
  stage: 'ok',
  readOnlyAt: null,
  shutAt: null,
  state: 'active',
  trialEndsAt: null,
  billingUser: true,
};
const NOT_PAYER = { billingUser: false, payer: PAYER };
const TRIAL = {
  ...PAID,
  state: 'trialing',
  trialEndsAt: inDays(9),
  readOnlyAt: inDays(9),
  shutAt: inDays(39),
  lockAt: inDays(39),
  // As the server answers for a workspace that never paid.
  portal: false,
  subscribed: false,
};
const planCard = (key: string, name: string, about: string, unitAmount: number | null) => ({
  key,
  name,
  description: { en: about },
  price: unitAmount === null ? null : { unitAmount, currency: 'eur', interval: 'month' },
  seatMin: key === 'large' ? 10 : 1,
  seatMax: key === 'large' ? null : 25,
  features: ['core'],
});
const PLANS = [
  planCard('standard', 'Standard', 'The basics for a small team.', 900),
  planCard('team', 'Team', 'Everything of Standard, with own pages and colours.', 1500),
  planCard('large', 'Large', 'For companies with several offices.', null),
];

test('the pages of a workspace', async () => {
  await signIn(page, 'admin@gallery.test', GALLERY);
  const me = (await call(page, GALLERY, 'me.get')).data as Json & { features: string[] };
  const paying = { features: [...new Set([...me.features, 'billing.self_service'])] };
  const as = (change: Json) => answer('me.get', { ...me, ...change });
  const dialog = page.getByRole('dialog');

  await test.step('usage', async () => {
    const real = (await call(page, GALLERY, 'limits.status')).data as {
      items: { key: string; used: number | null; limit: number | null; period: string }[];
    };
    const values: Record<string, [number, number | null]> = {
      'records.count': [850, 1_000],
      'storage.bytes': [2_500_000_000, 2_000_000_000],
      'ai.tokens_month': [40_000, 1_000_000],
      'emails.month': [120, null],
      'datasources.calls_month': [20_000, 20_000],
      'rate.tenant': [12, 6_000],
      'rate.user': [3, 600],
    };
    const items = real.items.map((item) => {
      const [used, limit] = values[item.key] ?? [item.used, item.limit];
      return { ...item, used, limit };
    });
    await answer('billing.status', PAID);
    await answer('limits.status', { ...real, mode: 'observe', items });
    await open(GALLERY, '/settings/usage', '[data-limit="seats"]');
    await shoot('07-usage-counted');
    await shoot('07-usage-speed', BOTH, 'main table');
    await shootRtl('07-usage-counted');
    await restore('limits.status');
    await answer('limits.status', { ...real, mode: 'enforce', items });
    await open(GALLERY, '/settings/usage', '[data-limit="seats"]');
    await shoot('07-usage-enforced', ['phone']);
    await restore('limits.status');
    await page.route(url('limits.status'), () => undefined);
    await goTo(GALLERY, '/settings/usage', 'main :text-matches("^Loading")');
    await shoot('07-usage-loading', ['phone']);
    await restore('limits.status');
    await fail('limits.status');
    await open(GALLERY, '/settings/usage', 'main [role="alert"]');
    await shoot('07-usage-error');
    await restore('limits.status', 'billing.status');
  });

  await test.step('billing', async () => {
    const show = async (status: Json, features: Json, name: string, sizes?: Size[]) => {
      await answer('billing.status', status);
      await as(features);
      await open(GALLERY, '/billing', '[data-slot="billing-state"]');
      await shoot(name, sizes);
      await restore('billing.status', 'me.get');
    };
    await show({ ...PAID, ...NOT_PAYER }, {}, '08-billing-member');
    await show(TRIAL, {}, '08-billing-trial');
    const overdue = {
      ...PAID,
      state: 'past_due',
      stage: 'past_due',
      pastDueSince: inDays(-4),
      readOnlyAt: inDays(10),
      lockAt: inDays(26),
    };
    await show(overdue, { stage: 'past_due' }, '08-billing-overdue');
    const ended = {
      ...TRIAL,
      state: 'restricted',
      stage: 'restricted',
      trialEndsAt: inDays(-2),
      readOnlyAt: inDays(-2),
      lockAt: inDays(28),
    };
    await show(ended, { stage: 'restricted' }, '08-billing-trial-ended');
    const shut = {
      ...PAID,
      state: 'shut',
      stage: 'shut',
      locked: true,
      pastDueSince: inDays(-40),
      lockAt: inDays(-10),
    };
    await show(shut, { stage: 'shut', locked: true }, '08-billing-locked');

    await answer('billing.status', PAID);
    await as(paying);
    await answer('billing.plans', {
      current: { planKey: 'team', seats: 5, state: 'active' },
      plans: PLANS,
    });
    await open(GALLERY, '/billing', '[data-plan="team"]');
    await shoot('08-billing-plans');
    await shoot('08-billing-seats', ['phone'], '[data-plan="large"]');
    await shootRtl('08-billing-plans');
    await answer('billing.preview', {
      dueNow: { amount: 1875, currency: 'eur' },
      next: { amount: 10_500, currency: 'eur', at: inDays(12) },
      prorationDate: Math.floor(Date.now() / 1000),
    });
    await page.getByRole('spinbutton', { name: 'Seats', exact: true }).fill('7');
    await page.getByRole('button', { name: 'See what changes' }).click();
    await expect(dialog).toBeVisible();
    await shoot('08-billing-confirm');
    await restore('billing.status', 'billing.plans', 'billing.preview', 'me.get');
    await fail('billing.status');
    await open(GALLERY, '/billing', 'main [role="alert"]');
    await shoot('08-billing-error', ['desktop']);
    await restore('billing.status');
  });

  await test.step('module settings', async () => {
    const phoneSetting = '[data-setting="navigation.mobile"]';
    await open(GALLERY, '/settings/modules', '[data-module="shell"]');
    await shoot('10-modules-list');
    await shootRtl('10-modules-list');
    const real = (await call(page, GALLERY, 'settings.module.get', { module: 'shell' })).data as {
      settings: Json[];
    };
    const before = real.settings.find((s) => s.key === 'navigation.mobile') as {
      tenantVersion: number | null;
    };
    const store = async (value: string, expectedVersion: number | null) => {
      const input = { module: 'shell', key: 'navigation.mobile', value, expectedVersion };
      const made = await call(page, GALLERY, 'settings.module.set', input);
      expect(made.status).toBe(200);
      return made.data.version as number;
    };
    const version = await store('both', before.tenantVersion);
    await open(GALLERY, '/settings/modules/shell', phoneSetting);
    await shoot('10-module-own-value');
    await shootRtl('10-module-own-value');
    // Someone else stores another value while this page has one chosen.
    const card = page.locator(phoneSetting);
    await card.getByRole('combobox', { name: 'Phone', exact: true }).click();
    await page.getByRole('option', { name: 'Bottom bar', exact: true }).click();
    await store('side', version);
    await card.getByRole('button', { name: 'Save: Phone' }).click();
    await expect(card.locator('[data-slot="setting-conflict"]')).toBeVisible();
    await shoot('10-module-conflict', BOTH, phoneSetting);
    await as({ stage: 'restricted' });
    await open(GALLERY, '/settings/modules/shell', phoneSetting);
    await shoot('10-module-read-only', ['desktop']);
    await restore('me.get');
    await open(GALLERY, '/settings/modules/knowledge', '[data-setting]');
    await shoot('10-module-knowledge');
    await answer('settings.module.list', { modules: [] });
    await open(GALLERY, '/settings/modules', 'text=No module has settings yet.');
    await shoot('10-modules-empty', ['phone']);
    await restore('settings.module.list');
    await fail('settings.module.list');
    await open(GALLERY, '/settings/modules', 'main [role="alert"]');
    await shoot('10-modules-error', ['desktop']);
    await restore('settings.module.list');
    // A workspace whose plan does not have the module settings.
    const acme = tenantHost('acme');
    await signIn(page, 'admin@acme.test', acme);
    await open(acme, '/settings/modules', 'main h1');
    await shoot('10-modules-not-in-the-plan');
  });
});

test('signup with an offer', async () => {
  // `goTo` and not `open`: the page leaves the body of one answer unread, which the browser counts
  // as a request under way, and `/signup/done` asks twice a second; the network is never quiet.
  await signIn(page, 'visitor@example.test', APP);
  const link = '/signup?offer=spring-sample&plan=team';
  // The terms read before the button: those of the trial the answer of `start` will give.
  const terms = async (days: number, cardRequired: boolean) => {
    await restore('signup.terms');
    await answer('signup.terms', {
      plan: { key: 'team', name: 'Team', description: { en: 'For a small team.' } },
      offer: {
        id: '0190f200-0000-7000-8000-00000000000f',
        days,
        cardRequired,
        featuresOff: ['ai.chat'],
        limits: { seats: 5, records: 1000 },
      },
      price: { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' },
      seats: 1,
      total: 900,
      after: { kind: cardRequired ? 'charged' : 'read_only' },
    });
  };
  await terms(21, false);
  const start = async (name: string, reply: Json, sizes?: Size[]) => {
    await answer('signup.start', reply);
    await goTo(APP, link, 'form');
    await page.getByLabel('Workspace name').fill('Sample Harbour');
    await page.getByLabel('Subdomain').fill('sample-bakery');
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByLabel('Workspace name')).toHaveCount(0);
    await shoot(name, sizes);
    await restore('signup.start');
  };
  await goTo(APP, link, 'form');
  await expect(page.getByLabel('Offer code')).toHaveValue('spring-sample');
  await shoot('09-signup-form');
  const signup = { signupId: '0190f200-0000-7000-8000-00000000abcd' };
  const cardless = { ...signup, trial: { days: 21, cardRequired: false }, verify: true };
  await start('09-signup-terms-code', cardless);
  await setLanguage('ar-XB');
  await shoot('09-signup-terms-code-ar-xb');
  await setLanguage('en');
  await answer('signup.verify', { ok: false });
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Start the trial' }).click();
  await expect(page.getByRole('alert').first()).toBeVisible();
  await shoot('09-signup-wrong-code');
  const payment = 'https://pay.example.test/checkout';
  const withCard = { ...signup, checkoutUrl: payment, verify: false };
  await terms(14, true);
  await start('09-signup-terms-card', { ...withCard, trial: { days: 14, cardRequired: true } });
  await start('09-signup-offer-gone', withCard);
  await restore('signup.terms');
  const done = `/signup/done?signupId=${signup.signupId}`;
  await answer('signup.status', { status: 'started', payment: 'processing' });
  await goTo(APP, done, 'main [role="status"]');
  await shoot('09-signup-done-processing', ['desktop']);
  await restore('signup.status');
  await answer('signup.status', { status: 'started', checkoutUrl: payment });
  await goTo(APP, done, 'main [role="alert"]');
  await shoot('09-signup-done-trial-refused');
  await restore('signup.status');
});
