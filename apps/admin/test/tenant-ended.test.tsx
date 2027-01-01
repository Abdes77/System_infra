// What staff read of a customer whose subscription is cancelled or over (TUI26S06): the words of the
// billing tab and of the overview, until when the data is kept, the later end the stage form gives,
// opening such a workspace again, the question before a deletion and the open refunds. The app's
// real API client is used; only oRPC's link, the part that sends, is a fake under it.
import { readdirSync, readFileSync } from 'node:fs';
import type { Overrides, TenantDetail } from '@erp/api-contract-admin';
import { I18nextProvider, initI18n } from '@erp/i18n';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingTab } from '../src/views/tenants/billing';
import { stageAfter, stageToAsk } from '../src/views/tenants/billing-facts';
import { OverviewTab } from '../src/views/tenants/overview';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  mount,
  press,
  tabTo,
  tx,
  type,
} from './staff-page';

const link = vi.hoisted(() => ({
  sent: [] as { path: string; input: unknown }[],
  answer: null as ((path: string, input: unknown) => Promise<unknown>) | null,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    call(path: readonly string[], input: unknown): Promise<unknown> {
      const name = path.join('.');
      link.sent.push({ path: name, input });
      return link.answer?.(name, input) ?? Promise.reject(new Error(`no answer for ${name}`));
    }
  },
}));
vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => async () => {},
}));

type Billing = Overrides['billing'];
type Sub = NonNullable<Billing['subscription']>;
type Keep = NonNullable<Billing['keep']>;

const DAY = 86_400_000;
const PAST = '2026-03-04T09:30:00.000Z';
const SINCE = '2026-04-05T09:30:00.000Z';
const TO_COME = '2099-05-06T09:30:00.000Z';
const LATER = '2099-07-08T09:30:00.000Z';

const paying: Billing = {
  state: 'ok',
  pastDueSince: null,
  graceDays: 14,
  graceUntil: null,
  lockAt: null,
  daysLeft: null,
  locked: false,
  shutDays: 30,
  shutUntil: null,
  stage: 'ok',
  restrictedAt: null,
  shutAt: null,
  billingState: 'active',
  trialEndsAt: null,
  policy: null,
  effectivePolicy: 'default',
  override: null,
};
const shut = { stage: 'shut', billingState: 'shut', locked: true } as const;
const keep: Keep = { days: 90, until: TO_COME, pending: null, autoDelete: true };

const languages = Object.fromEntries(
  await Promise.all(
    ['en', 'ar-XB'].map(async (lang) => {
      const catalog = JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8'));
      const i18n = await initI18n({
        fetcher: async () => ({ ok: true, json: async () => catalog }),
      });
      return [lang, i18n] as const;
    }),
  ),
) as Record<'en' | 'ar-XB', Awaited<ReturnType<typeof initI18n>>>;

/** A day as the billing tab says it, and as the overview does. */
const inTab = (iso: string) =>
  new Intl.DateTimeFormat('en', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  }).format(new Date(iso));
const inOverview = (iso: string, lang = 'en') => new Date(iso).toLocaleString(lang);

let billing: Billing;
let detail: TenantDetail;
let permissions: string[];
let reopenAnswer: () => Promise<unknown>;

const tenantWith = (b: Partial<Billing>, more: Partial<TenantDetail> = {}): TenantDetail => ({
  id: 't1',
  name: 'Globex Holdings',
  subdomain: 'globex',
  status: 'active',
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2026-01-01T00:00:00.000Z',
  closedAt: null,
  reopen: null,
  hostnames: [],
  billing: {
    pastDueSince: b.pastDueSince ?? null,
    graceDays: 14,
    graceUntil: null,
    locked: b.locked ?? false,
    billingUserId: null,
    ...(b.subscription ? { subscription: b.subscription } : {}),
    ...(b.keep ? { keep: b.keep } : {}),
  },
  features: [],
  limits: {},
  members: [],
  config: null,
  ...more,
});
const closed = (b: Partial<Billing> = {}) =>
  tenantWith(
    { locked: true, keep, ...b },
    { status: 'closed', closedAt: PAST, reopen: { needsUntil: false, deletionStarted: false } },
  );

beforeEach(() => {
  billing = paying;
  detail = tenantWith({});
  permissions = ['tenants.read', 'tenants.write', 'billing.override', 'payments.refunds'];
  reopenAnswer = async () => ({});
  link.sent = [];
  link.answer = async (path) => {
    switch (path) {
      case 'staff.me':
        return { staffId: 's1', roleKey: 'owner', permissions };
      case 'tenants.get':
        return detail;
      case 'tenants.reopen':
        return reopenAnswer();
      case 'billingPolicies.list':
        return {
          policies: [
            {
              key: 'default',
              name: 'Standard terms',
              graceDays: 14,
              shutDays: 30,
              trialReadonlyDays: 30,
              plans: ['pro'],
            },
          ],
        };
      case 'overrides.get':
        return {
          tenantId: 't1',
          planKey: 'pro',
          planName: 'Pro',
          features: [],
          limits: [],
          billing,
        };
      case 'payments.refunds.open':
        // Until S04b the server answers so for a workspace that is only shut.
        throw Object.assign(new Error('CONFLICT'), {
          code: 'CONFLICT',
          data: { reason: 'not_closed' },
        });
      default:
        throw new Error(`not asked for: ${path}`);
    }
  };
});
afterEach(async () => {
  await endCase();
});

const slot = (name: string) => document.querySelector(`[data-slot="${name}"]`);
/** The lines of a fact of the overview, by its label; null when there is no such fact. */
function fact(label: string): string[] | null {
  const dt = [...document.querySelectorAll('dt')].find((el) => el.textContent === label);
  const dd = dt?.nextElementSibling;
  if (!dd) return null;
  const spans = [...dd.querySelectorAll(':scope > span')];
  return spans.length > 0 ? spans.map((s) => s.textContent ?? '') : [dd.textContent ?? ''];
}
const lines = (name: string) =>
  slot(name) ? [...(slot(name)?.querySelectorAll('span') ?? [])].map((s) => s.textContent) : null;

async function drawTab(b: Partial<Billing>, lang?: 'ar-XB') {
  billing = { ...paying, ...b };
  const page: ReactNode = (
    <BillingTab tenantId="t1" canWrite={permissions.includes('billing.override')} />
  );
  const drawn = await mount(
    lang ? <I18nextProvider i18n={languages[lang]}>{page}</I18nextProvider> : page,
  );
  expect(accessProblems(drawn.host)).toEqual([]);
  return drawn;
}
async function drawOverview(tenant: TenantDetail, lang?: 'ar-XB') {
  detail = tenant;
  const page: ReactNode = (
    <OverviewTab
      tenant={tenant}
      canClose={permissions.includes('tenants.write')}
      canSetTrialEnd={permissions.includes('billing.override')}
      canSeeRefunds={permissions.includes('payments.refunds')}
    />
  );
  const drawn = await mount(
    lang ? <I18nextProvider i18n={languages[lang]}>{page}</I18nextProvider> : page,
  );
  expect(accessProblems(drawn.host)).toEqual([]);
  return drawn;
}

/** name, what the server says, the words and the day of them. */
const WORDS: [string, Partial<Billing>, string, string | null, boolean][] = [
  [
    'cancelled, still running',
    { subscription: { ended: false, at: TO_COME, cancelled: true, openUntil: TO_COME } },
    'cancelled',
    TO_COME,
    false,
  ],
  [
    'set to end, an older server',
    { subscription: { ended: false, at: TO_COME } },
    'cancelled',
    TO_COME,
    false,
  ],
  [
    'ended and shut',
    { ...shut, subscription: { ended: true, at: PAST, openUntil: PAST, ownUntil: PAST } },
    'ended',
    PAST,
    false,
  ],
  [
    'ended, an older server',
    { ...shut, subscription: { ended: true, at: PAST } },
    'ended',
    PAST,
    false,
  ],
  ['ended, day not known', { subscription: { ended: true, at: null } }, 'endedNoDate', null, false],
  [
    'ended, staff gave a later day',
    { subscription: { ended: true, at: PAST, openUntil: LATER, ownUntil: PAST } },
    'cancelled',
    LATER,
    false,
  ],
  [
    'ended by Stripe for a debt that was paid since: nobody cancelled it',
    {
      subscription: {
        ended: true,
        at: PAST,
        cancelled: false,
        openUntil: LATER,
        ownUntil: LATER,
      },
    },
    'over',
    LATER,
    false,
  ],
  [
    'open again, and the end of the closing may still stand',
    {
      subscription: {
        ended: false,
        at: TO_COME,
        cancelled: false,
        openUntil: LATER,
        closing: true,
      },
    },
    'closing',
    TO_COME,
    false,
  ],
  [
    'set to end, and not by a closing',
    { subscription: { ended: false, at: TO_COME, openUntil: TO_COME, closing: false } },
    'cancelled',
    TO_COME,
    false,
  ],
  ['held', { subscription: { ended: true, at: PAST, held: true } }, 'held', PAST, false],
  [
    'ended, with a debt from after the end',
    { ...shut, pastDueSince: SINCE, subscription: { ended: true, at: PAST, openUntil: PAST } },
    'ended',
    PAST,
    true,
  ],
];

describe('the words of a subscription that ends or ended', () => {
  it.each(WORDS)('%s: the billing tab', async (_name, b, key, day, debt) => {
    await drawTab(b);
    expect(slot('billing-state')?.textContent).toBe(
      tx(`billingTab.states.${key}`, { date: day ? inTab(day) : '' }),
    );
    // A debt keeps its own line.
    if (debt) expect(slot('billing-past-due')?.textContent).toBe(inTab(SINCE));
  });

  it.each(WORDS)('%s: the overview', async (_name, b, key, day, debt) => {
    await drawOverview(tenantWith(b));
    expect(fact('Billing')).toEqual([
      tx(`overview.${key}`, { date: day ? inOverview(day) : '' }),
      ...(debt ? [tx('overview.pastDue', { since: inOverview(SINCE) })] : []),
    ]);
  });

  it('says the words the documents name', () => {
    expect(tx('billingTab.states.cancelled', { date: 'D' })).toBe('Cancelled, open until D');
    expect(tx('billingTab.states.ended', { date: 'D' })).toBe('Ended on D');
    expect(tx('billingTab.states.over', { date: 'D' })).toBe('Subscription over, open until D');
    expect(tx('overview.over', { date: 'D' })).toBe('Subscription over, open until D');
    expect(tx('billingTab.states.endedNoDate')).toBe('Ended, day not known');
    expect(tx('billingTab.states.held', { date: 'D' })).toBe(
      'Ended on D, stays open until the customer was told',
    );
    expect(tx('billingTab.keptUntil', { date: 'D' })).toBe('Kept until D');
    expect(tx('billingTab.deletedOn', { date: 'D' })).toBe('Deleted on D');
    expect(tx('billingTab.notByItself')).toBe('Not deleted by itself');
    expect(tx('overview.cancelled', { date: 'D' })).toBe(
      'Cancelled, open until D; no further period is charged after that',
    );
  });

  it('says of a debt that decides only the debt, never that it ends', async () => {
    const b: Partial<Billing> = {
      billingState: 'past_due',
      stage: 'past_due',
      pastDueSince: SINCE,
      subscription: { ended: false, at: TO_COME, cancelled: true },
    };
    await drawTab(b);
    expect(slot('billing-state')?.textContent).toBe(tx('billingTab.states.past_due'));
    await endCase();
    await drawOverview(
      tenantWith({ ...b, subscription: { ended: false, at: null, cancelled: true } }),
    );
    expect(fact('Billing')).toEqual([tx('overview.pastDue', { since: inOverview(SINCE) })]);
  });

  it('keeps a closed workspace "Closed" in the tab, and promises it nothing in the overview', async () => {
    const b: Partial<Billing> = {
      billingState: 'closed',
      stage: 'shut',
      locked: true,
      subscription: { ended: false, at: TO_COME, cancelled: true },
    };
    await drawTab(b);
    expect(slot('billing-state')?.textContent).toBe(tx('billingTab.states.closed'));
    await endCase();
    await drawOverview(closed(b));
    expect(fact('Billing')).toEqual([tx('overview.paid')]);
  });

  // Cancelled at once at Stripe in the middle of a period: over, and its last paid day is still to come.
  it.each([PAST, TO_COME])('never says of a closed one that it ended on %s', async (at) => {
    await drawOverview(closed({ subscription: { ended: true, at, cancelled: true } }));
    expect(fact('Billing')).toEqual([tx('overview.endedClosed', { date: inOverview(at) })]);
  });

  it('shows no lock date and no days left for a debt from after the end', async () => {
    const debt = { pastDueSince: SINCE, lockAt: LATER, daysLeft: 9 };
    await drawTab({ ...debt, subscription: { ended: true, at: PAST, openUntil: LATER } });
    expect(slot('billing-restricted-at')?.textContent).toBe(tx('pageParts.none'));
    expect(slot('billing-days-left')?.textContent).toBe(tx('pageParts.none'));
    await endCase();
    await drawTab({ ...debt, stage: 'past_due', billingState: 'past_due' });
    expect(slot('billing-restricted-at')?.textContent).toBe(inTab(LATER));
    expect(slot('billing-days-left')?.textContent).toBe('9');
  });
});

describe('until when the data is kept', () => {
  const PENDING = '2099-08-09T09:30:00.000Z';
  const CASES: [string, Keep | undefined, [string, string | null][]][] = [
    ['kept', keep, [['keptUntil', TO_COME]]],
    [
      'a deletion waits',
      { ...keep, pending: PENDING },
      [
        ['keptUntil', TO_COME],
        ['deletedOn', PENDING],
      ],
    ],
    [
      'not deleted by itself',
      { ...keep, autoDelete: false },
      [
        ['keptUntil', TO_COME],
        ['notByItself', null],
      ],
    ],
    [
      'one that staff asked for, where nothing is deleted by itself',
      { ...keep, pending: PENDING, autoDelete: false },
      [
        ['keptUntil', TO_COME],
        ['deletedOn', PENDING],
      ],
    ],
    ['not known yet', { ...keep, until: null }, []],
    [
      'the next deletion waits, after one that failed half-way',
      { ...keep, until: null, pending: PENDING },
      [['deletedOn', PENDING]],
    ],
    ['an older server, without it', undefined, []],
  ];

  it.each(CASES)('%s: the tab and the overview', async (_name, data, said) => {
    const b: Partial<Billing> = {
      ...shut,
      subscription: { ended: true, at: PAST },
      ...(data ? { keep: data } : {}),
    };
    await drawTab(b);
    const tab = said.map(([key, day]) => tx(`billingTab.${key}`, { date: day ? inTab(day) : '' }));
    expect(lines('billing-data-kept')).toEqual(tab.length > 0 ? tab : null);
    await endCase();
    await drawOverview(tenantWith(b));
    const overview = said.map(([key, day]) =>
      tx(`billingTab.${key}`, { date: day ? inOverview(day) : '' }),
    );
    expect(fact(tx('overview.data'))).toEqual(overview.length > 0 ? overview : null);
  });
});

describe('in both languages', () => {
  it.each(['en', 'ar-XB'] as const)('%s: the tab and the overview', async (lang) => {
    const t = languages[lang].getFixedT(null, 'admin');
    const b: Partial<Billing> = {
      ...shut,
      subscription: { ended: true, at: PAST },
      keep: { ...keep, autoDelete: false },
    };
    await drawTab(b, lang === 'ar-XB' ? lang : undefined);
    expect(slot('billing-data-kept')?.textContent).toContain(t('billingTab.notByItself'));
    expect(slot('billing-state')?.textContent).not.toContain('billingTab.');
    await endCase();
    await drawOverview(tenantWith(b), lang === 'ar-XB' ? lang : undefined);
    const format = languages[lang].language;
    expect(document.body.textContent).toContain(
      t('overview.ended', { date: inOverview(PAST, format) }),
    );
    expect(document.body.textContent).toContain(t('billingTab.notByItself'));
  });
});

describe('the stage that new values would give an ended workspace', () => {
  const NOW = Date.parse('2026-06-15T12:00:00.000Z');
  const day = (n: number) => new Date(NOW + n * DAY).toISOString();
  const policy = { graceDays: 14, shutDays: 30, trialReadonlyDays: 30 };
  const ended = (more: Partial<Sub>): Sub => ({ ended: true, at: day(-10), ...more });
  const own = (n: number) => ended({ ownUntil: day(n) });
  const later = { stage: 'ok', billingState: 'active' } as const;
  type Change = Parameters<typeof stageAfter>[1];

  it.each<[string, Partial<Billing>, Change, 'ok' | 'past_due' | 'restricted' | 'shut']>([
    ['ended before', { ...shut, subscription: own(-10) }, {}, 'shut'],
    ['ends today, at this moment', { subscription: own(0) }, {}, 'shut'],
    ['ends a minute from now', { subscription: ended({ ownUntil: day(1 / 1440) }) }, {}, 'ok'],
    ['a later shut date', { ...shut, subscription: own(-10) }, { shutUntil: day(5) }, 'ok'],
    ['a later read-only date', { ...shut, subscription: own(-10) }, { graceUntil: day(5) }, 'ok'],
    [
      'the later of the two counts',
      { ...later, subscription: own(-10), graceUntil: day(20) },
      { shutUntil: day(-1) },
      'ok',
    ],
    [
      'a date before its own day changes nothing',
      { ...later, subscription: own(8) },
      { shutUntil: day(1) },
      'ok',
    ],
    [
      'the later date taken away',
      { ...later, subscription: own(-10), shutUntil: day(20) },
      { shutUntil: null },
      'shut',
    ],
    [
      'a debt that decides',
      {
        pastDueSince: day(-1),
        stage: 'past_due',
        billingState: 'past_due',
        subscription: { ended: false, at: null, cancelled: true },
      },
      {},
      'past_due',
    ],
    [
      'a debt from after the end, which shuts nothing open',
      { ...later, pastDueSince: day(-60), subscription: own(5) },
      {},
      'ok',
    ],
    ['held', { ...later, subscription: ended({ held: true }) }, { shutUntil: null }, 'ok'],
    ['day unknown', { ...later, subscription: { ended: true, at: null } }, {}, 'ok'],
    ['without its own day nothing changes', { ...shut, subscription: ended({}) }, {}, 'shut'],
  ])('%s', (_name, b, change, stage) => {
    expect(stageAfter({ ...paying, ...b }, change, policy, NOW)).toBe(stage);
  });

  it('asks before an ended workspace is shut by taking its later end away, and not for held', () => {
    const open = { ...paying, subscription: own(-10), shutUntil: day(20) };
    expect(stageToAsk(open, { shutUntil: null }, policy, policy, NOW)).toBe('shut');
    const held = { ...paying, subscription: ended({ held: true }), pastDueSince: day(-90) };
    expect(stageToAsk(held, { graceDays: 0 }, policy, policy, NOW)).toBeNull();
  });
});

describe('the form that gives a later end', () => {
  const open = () => click(button(document.body, tx('billingTab.change')));
  const note = () => tx('billingTab.laterEnd', { date: inTab(LATER) });
  const sub: Sub = { ended: true, at: PAST, openUntil: LATER, ownUntil: LATER };
  const helpOf = (label: string) =>
    (field(dialog(), label).getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');

  it('says that a day before the own end changes nothing, at both dates', async () => {
    await drawTab({ subscription: sub });
    await open();
    expect(helpOf(tx('billingTab.graceUntil'))).toContain(note());
    expect(helpOf(tx('billingTab.shutUntil'))).toContain(note());
    expect(helpOf(tx('billingTab.graceDaysInput'))).not.toContain(note());
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('says of one that waits for its notice that a date ends the waiting', async () => {
    await drawTab({ subscription: { ended: true, at: PAST, ownUntil: PAST, held: true } });
    await open();
    for (const label of ['graceUntil', 'shutUntil']) {
      expect(helpOf(tx(`billingTab.${label}`))).toContain(tx('billingTab.heldEnd'));
    }
    expect(dialog().textContent).not.toContain('changes nothing');
  });

  it('offers no days to add to the lock date of a debt that decides nothing', async () => {
    const debt = { pastDueSince: SINCE, lockAt: LATER, daysLeft: 9 };
    await drawTab({ ...debt, subscription: sub });
    await open();
    expect(dialog().textContent).not.toContain(tx('billingTab.extendBy'));
    await endCase();
    await drawTab({ ...debt, stage: 'past_due', billingState: 'past_due' });
    await open();
    await type(field(dialog(), tx('billingTab.extendBy')), '5');
    await type(field(dialog(), tx('billingTab.reason')), 'agreed');
    // It ended while the days were typed: they have nothing to be added to and are not left behind.
    billing = { ...paying, ...debt, subscription: sub };
    await click(button(dialog(), 'Save'));
    expect(dialog().textContent).toContain(tx('billingTab.issue.stale'));
    expect(dialog().textContent).not.toContain(tx('billingTab.extendBy'));
    expect((field(dialog(), tx('billingTab.graceUntil')) as HTMLInputElement).value).toBe('');
    await click(button(dialog(), 'Save'));
    expect(dialog().textContent).toContain(tx('billingTab.issue.nothing'));
    expect(link.sent.map((s) => s.path)).not.toContain('overrides.setStage');
  });

  it('calls no trial cancelled, and promises no end, while the end may be the one of a closing', async () => {
    const closing: Sub = { ended: false, at: TO_COME, ownUntil: TO_COME, closing: true };
    const trial = { billingState: 'trialing', trialEndsAt: TO_COME } as const;
    await drawTab({ ...trial, subscription: closing });
    expect(slot('billing-card-charge')?.textContent).toBe(
      tx('billingTab.cardClosing', { date: inTab(TO_COME) }),
    );
    expect(document.body.textContent).not.toMatch(/cancelled/i);
    await open();
    expect(dialog().textContent).not.toContain('changes nothing');
    await endCase();
    await drawTab({ ...trial, subscription: { ...closing, closing: false } });
    expect(slot('billing-card-charge')?.textContent).toBe(
      tx('billingTab.cardNotCharged', { date: inTab(TO_COME) }),
    );
  });

  it('says nothing of it to a customer without an end', async () => {
    await drawTab({});
    await open();
    expect(dialog().textContent).not.toContain('changes nothing');
  });

  it('sends nothing when the subscription ended while the form was open', async () => {
    await drawTab({});
    await open();
    await type(field(dialog(), tx('billingTab.graceDaysInput')), '20');
    await type(field(dialog(), tx('billingTab.reason')), 'agreed');
    billing = { ...paying, subscription: sub };
    await click(button(dialog(), 'Save'));
    expect(dialog().textContent).toContain(tx('billingTab.issue.stale'));
    expect(link.sent.map((s) => s.path)).not.toContain('overrides.setStage');
  });

  it('shows the rules without a way to change them to whoever lacks the right', async () => {
    permissions = ['tenants.read'];
    await drawTab({ ...shut, subscription: sub, keep });
    expect(slot('billing-read-only')).not.toBeNull();
    expect(slot('billing-state')?.textContent).toBe(
      tx('billingTab.states.ended', { date: inTab(PAST) }),
    );
    await click(button(document.body, tx('billingTab.view')));
    expect(field(dialog(), tx('billingTab.shutUntil')).matches('fieldset:disabled *')).toBe(true);
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
  });
});

describe('opening such a workspace again', () => {
  it.each<[string, Keep | undefined, string[]]>([
    ['with the day, deleted by itself', keep, ['keptUntil', 'byItself']],
    ['with the day, not by itself', { ...keep, autoDelete: false }, ['keptUntil']],
    ['without a day, the days that count', { ...keep, days: 400, until: null }, ['keptDays']],
  ])('%s', async (_name, data, keys) => {
    await drawOverview(closed({ keep: data }));
    expect(slot('reopen-data')?.textContent).toBe(
      keys.map((key) => tx(`reopen.${key}`, { date: inTab(TO_COME), count: 400 })).join(' '),
    );
  });

  it('says nothing of the data for an older server, nor once its deletion began', async () => {
    await drawOverview(closed({ keep: undefined }));
    expect(slot('reopen-data')).toBeNull();
    expect(slot('tenant-reopen')?.textContent).toContain(tx('reopen.kept', { when: inTab(PAST) }));
    await endCase();
    await drawOverview({ ...closed(), reopen: { needsUntil: false, deletionStarted: true } });
    expect(slot('reopen-data')).toBeNull();
  });

  async function reopenByKeyboard() {
    await tabTo(button(document.body, tx('reopen.open')));
    await press('Enter');
    await type(field(dialog(), tx('reopen.reason')), 'they asked');
    await tabTo(button(dialog(), tx('reopen.open')));
    await press('Enter');
  }

  it.each<[string, Partial<Billing>, string]>([
    ['ended', { subscription: { ended: true, at: PAST } }, 'textEnded'],
    [
      'ended, with a debt from after the end',
      { subscription: { ended: true, at: PAST }, pastDueSince: SINCE },
      'textEnded',
    ],
    ['ended, day unknown: it opens', { subscription: { ended: true, at: null } }, 'text'],
    ['set to end', { subscription: { ended: false, at: TO_COME } }, 'text'],
    ['a debt that decides', { pastDueSince: SINCE }, 'textOverdue'],
    ['no subscription', {}, 'text'],
  ])('says before the opening what it will be: %s', async (_name, b, key) => {
    await drawOverview(closed(b));
    await click(button(document.body, tx('reopen.open')));
    expect(dialog().textContent).toContain(tx(`reopen.${key}`, { date: inTab(PAST) }));
    expect(dialog().textContent?.includes('can use the workspace again')).toBe(key !== 'textEnded');
    expect(accessProblems(dialog())).toEqual([]);
  });

  // One sentence of the subscription: the dialog's own text where the last paid day is known, else the line below it.
  it.each<[string, Partial<Billing>, 'textEnded' | 'ends' | 'ended' | null]>([
    ['over, the day past', { subscription: { ended: true, at: PAST } }, 'textEnded'],
    ['over, the day to come', { subscription: { ended: true, at: TO_COME } }, 'textEnded'],
    [
      'over, with a debt from after the end',
      { subscription: { ended: true, at: PAST }, pastDueSince: SINCE },
      'textEnded',
    ],
    ['over, day unknown', { subscription: { ended: true, at: null } }, 'ended'],
    [
      'over, a debt decides',
      { subscription: { ended: false, at: null, cancelled: true }, pastDueSince: SINCE },
      'ended',
    ],
    [
      'over, a debt decides, and nobody asked for the end',
      { subscription: { ended: false, at: null, cancelled: false }, pastDueSince: SINCE },
      'ended',
    ],
    ['set to end', { subscription: { ended: false, at: TO_COME } }, 'ends'],
    [
      'set to end, with a debt',
      { subscription: { ended: false, at: TO_COME }, pastDueSince: SINCE },
      'ends',
    ],
    ['only an unpaid one', { pastDueSince: SINCE }, null],
  ])('says once what becomes of the subscription: %s', async (_name, b, what) => {
    await drawOverview(closed(b));
    await click(button(document.body, tx('reopen.open')));
    const text = dialog().textContent ?? '';
    const day = b.subscription?.at ? inTab(b.subscription.at) : '';
    expect(text.includes(tx('reopen.textEnded', { date: day }))).toBe(what === 'textEnded');
    expect(slot('reopen-payment')?.textContent).toBe(
      what === 'ends' || what === 'ended' ? tx(`reopen.payment.${what}`, { when: day }) : undefined,
    );
    // Whoever reads that it is over reads, once, that the opening does not start it again.
    expect(text.split('Opening does not start it again: a new plan must be bought')).toHaveLength(
      what === 'textEnded' || what === 'ended' ? 2 : 1,
    );
  });

  it.each<[string, Sub, string | null, string]>([
    ['over, Stripe silent', { ended: true, at: TO_COME }, 'pending', 'ended'],
    ['over, a debt decides, Stripe silent', { ended: false, at: null }, 'pending', 'ended'],
    ['over, the answer lost', { ended: true, at: TO_COME }, null, 'ended'],
    ['set to end, Stripe silent', { ended: false, at: TO_COME }, 'pending', 'pending'],
    ['bought again meanwhile', { ended: true, at: TO_COME }, 'goes_on', 'goes_on'],
  ])('says after the opening what is true of one %s', async (_name, subscription, became, said) => {
    await drawOverview(closed({ subscription }));
    reopenAnswer = async () => {
      detail = tenantWith({ subscription });
      if (became === null) throw new Error('lost');
      return { subscription: became };
    };
    await reopenByKeyboard();
    expect(slot('overview-said')?.textContent).toBe(
      `${tx('reopen.said')} ${tx(`reopen.after.${said}`)}`,
    );
  });

  it.each<[string, Sub | undefined, Sub | undefined, string | null]>([
    ['it goes on', { ended: false, at: TO_COME }, undefined, 'goes_on'],
    [
      'not taken back yet',
      { ended: false, at: TO_COME },
      { ended: false, at: TO_COME, closing: true },
      'pending',
    ],
    [
      'the customer had cancelled it',
      { ended: false, at: TO_COME },
      { ended: false, at: TO_COME, closing: false },
      'ends',
    ],
    [
      'an older server, which does not say whose end it is',
      { ended: false, at: TO_COME },
      { ended: false, at: TO_COME },
      'pending',
    ],
    ['over meanwhile', { ended: false, at: TO_COME }, { ended: true, at: PAST }, 'ended'],
    ['it never had one', undefined, undefined, null],
  ])(
    'after a lost answer, what the workspace read anew says: %s',
    async (_name, before, now, said) => {
      await drawOverview(closed(before ? { subscription: before } : {}));
      reopenAnswer = async () => {
        detail = tenantWith(now ? { subscription: now } : {});
        throw new Error('lost');
      };
      await reopenByKeyboard();
      expect(slot('overview-said')?.textContent).toBe(
        said ? `${tx('reopen.said')} ${tx(`reopen.after.${said}`)}` : tx('reopen.said'),
      );
    },
  );

  it('says that it stays shut when the answer says so', async () => {
    reopenAnswer = async () => ({ shut: true });
    await drawOverview(closed());
    await reopenByKeyboard();
    expect(dialogs()).toBe(0);
    expect(slot('overview-said')?.textContent).toBe(tx('reopen.saidShut'));
  });

  it.each([
    ['shut because it ended', true, () => tx('reopen.saidShut')],
    ['open', false, () => `${tx('reopen.said')} ${tx('reopen.after.ended')}`],
  ] as const)('after a lost answer, looks: %s', async (_name, locked, said) => {
    await drawOverview(closed());
    reopenAnswer = async () => {
      detail = tenantWith({ locked, subscription: { ended: true, at: PAST } });
      throw new Error('lost');
    };
    await reopenByKeyboard();
    expect(slot('overview-said')?.textContent).toBe(said());
  });
});

describe('the question before a deletion', () => {
  async function ask(data: Keep | undefined) {
    await drawOverview(closed({ keep: data }));
    await tabTo(button(document.body, tx('delete.open')));
    await press('Enter');
    expect(accessProblems(dialog())).toEqual([]);
    return slot('delete-kept');
  }

  it('says until when the data is kept, and refuses nothing', async () => {
    const said = await ask(keep);
    expect(said?.textContent).toBe(tx('delete.keptUntil', { date: inOverview(TO_COME) }));
    // The server does not say whether anybody was told: no mail about a closing names a day.
    expect(said?.textContent).not.toMatch(/was told/);
    // Said when the dialog opens, not only to whoever reads on.
    const about = dialog().getAttribute('aria-describedby') as string;
    expect(document.getElementById(about)?.contains(said)).toBe(true);
    await type(field(dialog(), tx('delete.confirmLabel', { subdomain: 'globex' })), 'globex');
    expect(button(dialog(), tx('delete.confirm')).disabled).toBe(false);
  });

  it.each<[string, Keep | undefined]>([
    ['a day that has passed', { ...keep, until: PAST }],
    ['no day', { ...keep, until: null }],
    ['an older server', undefined],
  ])('says nothing of it: %s', async (_name, data) => {
    expect(await ask(data)).toBeNull();
  });

  it('is not offered without the right', async () => {
    permissions = ['tenants.read'];
    await drawOverview(closed());
    expect(buttonsIn(document.body, tx('delete.open'))).toHaveLength(0);
    expect(buttonsIn(document.body, tx('reopen.open'))).toHaveLength(0);
  });
});

describe('the open refunds', () => {
  const ended: Partial<Billing> = { locked: true, subscription: { ended: true, at: PAST } };
  const debt: Partial<Billing> = {
    locked: true,
    pastDueSince: SINCE,
    subscription: { ended: false, at: null, cancelled: true },
  };

  it.each<[string, () => TenantDetail, number]>([
    ['closed', () => closed(), 1],
    ['shut because it ended', () => tenantWith(ended), 1],
    ['shut for a debt', () => tenantWith(debt), 0],
    ['ended and still open', () => tenantWith({ ...ended, locked: false }), 0],
  ])('%s', async (_name, tenant, shown) => {
    await drawOverview(tenant());
    expect(buttonsIn(document.body, tx('refunds.show'))).toHaveLength(shown);
  });

  it('says in its words of a failure what the server does not answer yet', async () => {
    await drawOverview(tenantWith(ended));
    await click(button(document.body, tx('refunds.show')));
    expect(document.querySelector('[role="alert"]')?.textContent).toBe(tx('refunds.failed'));
  });

  it('are not offered without the right', async () => {
    permissions = ['tenants.read', 'tenants.write'];
    await drawOverview(tenantWith(ended));
    expect(buttonsIn(document.body, tx('refunds.show'))).toHaveLength(0);
  });
});

describe('the number of days that the data is kept', () => {
  const NUMBER = /\b(30|90)[- ]?days?\b|\bdays? (30|90)\b/i;

  it('stands in no file of the staff app', () => {
    const files = readdirSync('apps/admin/src', { recursive: true, encoding: 'utf8' }).filter((f) =>
      /\.tsx?$/.test(f),
    );
    expect(files.length).toBeGreaterThan(50);
    // A line about keeping or deleting: other numbers of days (the range of the usage tab) are fine.
    const found = files.flatMap((f) =>
      readFileSync(`apps/admin/src/${f}`, 'utf8')
        .split('\n')
        .filter((line) => NUMBER.test(line) && /keep|kept|delet|clos|ended/i.test(line)),
    );
    expect(found).toEqual([]);
  });

  it('stands in none of the texts about a closed or ended workspace', () => {
    const admin = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')).admin;
    const texts = JSON.stringify([admin.overview, admin.billingTab, admin.reopen, admin.delete]);
    expect(texts).not.toMatch(NUMBER);
  });
});
