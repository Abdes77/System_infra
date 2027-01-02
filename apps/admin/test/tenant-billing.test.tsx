// The billing tab of a customer. The app's real API client is used; only oRPC's link, the part that
// sends, is a fake under it. It answers as `overrides.get`, `overrides.setStage`, `trials.extend`,
// `billingPolicies.list` and `staffUsers.list` do, so a call that is prepared and never sent, or
// success shown before the answer, fails here.
import type { Overrides } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingTab } from '../src/views/tenants/billing';
import {
  billingState,
  canExtendTrial,
  stageAfter,
  stageToAsk,
} from '../src/views/tenants/billing-facts';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  i18n,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const link = vi.hoisted(() => ({
  /** Every request, in order: `group.procedure` and its input. */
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

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString();
/**
 * A moment `days` from now, with milliseconds (123) that a date field cannot show. Up to two seconds
 * early, never late: the days left are rounded up, so a moment too late would count as one more day.
 */
const inDays = (days: number) => iso(Math.floor(Date.now() / 1000) * 1000 + days * DAY - 877);

const POLICIES = [
  { key: 'default', name: 'Standard terms', graceDays: 14, shutDays: 30, plans: ['basic'] },
  { key: 'strict', name: 'Strict terms', graceDays: 2, shutDays: 60, plans: [] },
  { key: 'long', name: 'Long terms', graceDays: 60, shutDays: 90, plans: [] },
  { key: 'early', name: 'Early shut', graceDays: 14, shutDays: 18, plans: [] },
].map((p) => ({ ...p, trialReadonlyDays: 30 }));

/** The policies as the server has them now, and the one of the customer's plan. */
let policies = POLICIES;
let planPolicy = 'default';
let server: {
  policy: string | null;
  graceDays: number | null;
  shutDays: number | null;
  graceUntil: string | null;
  shutUntil: string | null;
  pastDueSince: string | null;
  trialEndsAt: string | null;
  card: boolean;
  closed: boolean;
  subscription?: Overrides['billing']['subscription'];
  offerAfterPlan?: Overrides['billing']['offerAfterPlan'];
  override: Overrides['billing']['override'];
};

function billing(): Overrides['billing'] {
  const policyKey = server.policy ?? planPolicy;
  const rules = policies.find((p) => p.key === policyKey) ?? policies[0];
  if (!rules) throw new Error('no policy');
  const graceDays = server.graceDays ?? rules.graceDays;
  const shutDays = server.shutDays ?? rules.shutDays;
  const now = Date.now();
  let stage: Overrides['billing']['stage'] = 'ok';
  let state: Overrides['billing']['billingState'] = 'active';
  let restrictedAt: number | null = null;
  let shutAt: number | null = null;
  if (server.closed) {
    state = 'closed';
    stage = 'shut';
  } else if (server.pastDueSince) {
    restrictedAt = server.graceUntil
      ? Date.parse(server.graceUntil)
      : Date.parse(server.pastDueSince) + graceDays * DAY;
    shutAt = server.shutUntil
      ? Date.parse(server.shutUntil)
      : restrictedAt + Math.max(shutDays - graceDays, 0) * DAY;
    stage = now < restrictedAt ? 'past_due' : now < shutAt ? 'restricted' : 'shut';
    state = stage;
  } else if (server.trialEndsAt && !server.card) {
    restrictedAt = Date.parse(server.trialEndsAt);
    shutAt = restrictedAt + 30 * DAY;
    stage = now < restrictedAt ? 'ok' : 'restricted';
    state = now < restrictedAt ? 'trialing' : 'restricted';
  } else if (server.trialEndsAt) {
    state = 'trialing';
  }
  const lockAt = server.pastDueSince ? restrictedAt : null;
  return {
    state: 'ok',
    pastDueSince: server.pastDueSince,
    graceDays,
    graceUntil: server.graceUntil,
    lockAt: lockAt === null ? null : iso(lockAt),
    daysLeft: lockAt === null ? null : Math.max(0, Math.ceil((lockAt - now) / DAY)),
    locked: stage === 'shut',
    shutDays,
    shutUntil: server.shutUntil,
    stage,
    restrictedAt: restrictedAt === null ? null : iso(restrictedAt),
    shutAt: shutAt === null ? null : iso(shutAt),
    billingState: state,
    trialEndsAt: server.trialEndsAt,
    ...(server.subscription ? { subscription: server.subscription } : {}),
    ...(server.offerAfterPlan ? { offerAfterPlan: server.offerAfterPlan } : {}),
    policy: server.policy,
    effectivePolicy: policyKey,
    override: server.override,
  };
}

const overrides = (): Overrides => ({
  tenantId: 't1',
  planKey: 'basic',
  planName: 'Basic',
  features: [],
  limits: [],
  billing: billing(),
});

let permissions: string[];
/** Who is signed in now, also in another tab of the browser. */
let staffId: string;
let writes = 0;

async function answer(path: string, input: unknown): Promise<unknown> {
  switch (path) {
    case 'staff.me':
      return { staffId, roleKey: 'owner', permissions };
    case 'staffUsers.list':
      return { users: [{ staffId: 's2', name: 'Robin Vale' }] };
    case 'tenants.get':
      return { id: 't1', name: 'Globex Holdings' };
    case 'billingPolicies.list':
      return {
        policies: policies.map((p) => ({ ...p, plans: p.key === planPolicy ? ['basic'] : [] })),
      };
    case 'overrides.get':
      return overrides();
    case 'overrides.setStage': {
      const { tenantId: _, reason, ...change } = input as Record<string, unknown>;
      for (const key of ['graceUntil', 'shutUntil']) {
        const value = change[key];
        if (typeof value === 'string' && Date.parse(value) <= Date.now()) {
          throw refusal('VALIDATION', { issues: [{ path: key, code: 'not_future' }] });
        }
      }
      Object.assign(server, change);
      server.override = { reason: `${reason}`, by: 's1', at: iso(Date.now() + ++writes) };
      return overrides();
    }
    case 'trials.extend': {
      const v = input as { until: string; reason: string };
      if (Date.parse(v.until) <= Date.now()) {
        throw refusal('VALIDATION', { issues: [{ path: 'until', code: 'not_future' }] });
      }
      server.trialEndsAt = v.until;
      server.override = { reason: v.reason, by: 's1', at: iso(Date.now() + ++writes) };
      return overrides();
    }
    default:
      throw new Error(`not asked for: ${path}`);
  }
}

const paying = () => ({
  policy: null,
  graceDays: null,
  shutDays: null,
  graceUntil: null,
  shutUntil: null,
  pastDueSince: null,
  trialEndsAt: null,
  card: false,
  closed: false,
  override: null,
});
/** A payment that is overdue for `days`. */
const overdue = (days: number) => {
  server.pastDueSince = inDays(-days);
};
/** A trial without a card that ends in `days`. */
const trial = (days: number) => {
  server.trialEndsAt = inDays(days);
};

beforeEach(() => {
  server = paying();
  policies = POLICIES;
  planPolicy = 'default';
  permissions = ['tenants.read', 'billing.override'];
  staffId = 's1';
  link.sent = [];
  link.answer = answer;
});

let page: Awaited<ReturnType<typeof mount>> | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

const draw = async (canWrite = true) => {
  page = await mount(<BillingTab tenantId="t1" canWrite={canWrite} />);
  return page.host;
};
const host = () => {
  if (!page) throw new Error('nothing is drawn');
  return page.host;
};
const slot = (name: string) => host().querySelector(`[data-slot="${name}"]`)?.textContent ?? null;
const sent = (path: string) => link.sent.filter((s) => s.path === path).map((s) => s.input);
const stages = () => sent('overrides.setStage');
const extensions = () => sent('trials.extend');
const openForm = () => click(button(host(), tx('billingTab.change')));
const openTrial = async (days = '7') => {
  await click(button(host(), tx('billingTab.extendTrial')));
  await fill('trialDays', days);
};
const input = (key: string) => field(dialog(), tx(`billingTab.${key}`));
const fill = (key: string, value: string) => type(input(key), value);
const because = (why = 'Agreed by phone') => fill('reason', why);
const save = () => click(button(dialog(), 'Save'));
const formProblem = () => dialog().querySelector('[data-slot="form-problem"]')?.textContent ?? null;
const confirmButton = () => button(dialog(), tx('billingTab.ask.confirm'));
const questionTitle = (stage: 'restricted' | 'shut') =>
  tx(`billingTab.ask.${stage}`, { name: 'Globex Holdings' });
const local = (ms: number) => iso(ms - new Date(ms).getTimezoneOffset() * 60_000).slice(0, 16);
const choose = async (value: string) => {
  const control = input('policy') as HTMLSelectElement;
  await act(async () => {
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
/** Holds the next answer of `path` until the returned function is called. */
function hold(path: string): () => Promise<void> {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let held = false;
  const before = link.answer ?? answer;
  link.answer = async (name, value) => {
    if (name !== path || held) return before(name, value);
    held = true;
    const result = await before(name, value);
    await gate;
    return result;
  };
  return async () => {
    await act(async () => open());
    await settle(12);
  };
}
const twice = async (el: HTMLElement) => {
  await act(async () => {
    el.click();
    el.click();
  });
  await settle(12);
};

const STATES: [string, () => void, string, string][] = [
  ['a running trial', () => trial(5), 'trialing', 'ok'],
  ['a paying customer', () => {}, 'active', 'ok'],
  ['an overdue payment', () => overdue(3), 'past_due', 'past_due'],
  ['read-only', () => overdue(20), 'restricted', 'restricted'],
  ['shut', () => overdue(40), 'shut', 'shut'],
  [
    'closed',
    () => {
      server.closed = true;
    },
    'closed',
    'shut',
  ],
];

describe('what the tab says', () => {
  it.each(STATES)('%s: state, stage and nothing wrong for a screen reader', async (...row) => {
    const [, arrange, state, stage] = row;
    arrange();
    await draw();
    expect(slot('billing-state')).toBe(tx(`billingTab.states.${state}`));
    expect(slot('billing-stage')).toBe(tx(`billingTab.stages.${stage}`));
    expect(accessProblems(host())).toEqual([]);
  });

  const moment = (at: string) =>
    new Intl.DateTimeFormat('en', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(at));

  it('a subscription that ended is not "Paid"; the stage stays', async () => {
    const at = inDays(-3);
    server.subscription = { ended: true, at };
    await draw();
    expect(slot('billing-state')).toBe(`Ended on ${moment(at)}`);
    expect(slot('billing-stage')).toBe('Full use');
    expect(accessProblems(host())).toEqual([]);
  });

  it('on an offer after its plan: which one and since when; any other customer has no such line', async () => {
    await draw();
    expect(slot('billing-offer-after-plan')).toBeNull();
    await page?.unmount();
    const since = inDays(-30);
    server.offerAfterPlan = { family: 'f1', code: 'small', title: { en: 'Small one' }, since };
    await draw();
    expect(slot('billing-offer-after-plan')).toBe(
      tx('billingTab.offerAfterPlanSince', { offer: 'Small one (small)', date: moment(since) }),
    );
    expect(accessProblems(host())).toEqual([]);
    await page?.unmount();
    server.offerAfterPlan = { family: 'f1', code: 'small', title: null, since };
    await draw();
    expect(slot('billing-offer-after-plan')).toContain('small, since');
  });

  it('one that ended at an unknown time says no date', async () => {
    server.subscription = { ended: true, at: null };
    await draw();
    expect(slot('billing-state')).toBe('Ended, day not known');
  });

  it('one that is cancelled says until when it is paid', async () => {
    const at = inDays(9);
    server.subscription = { ended: false, at };
    await draw();
    expect(slot('billing-state')).toBe(`Cancelled, open until ${moment(at)}`);
  });

  it('a trial with a card that was cancelled: the card is not charged', async () => {
    trial(6);
    server.card = true;
    await draw();
    expect(slot('billing-state')).toBe('Trial');
    expect(slot('billing-card-charge')).toContain('The card is charged on ');
    await page?.unmount();
    const at = server.trialEndsAt as string;
    server.subscription = { ended: false, at };
    await draw();
    expect(slot('billing-state')).toBe(`Cancelled, open until ${moment(at)}`);
    expect(slot('billing-card-charge')).toBe(
      `The trial is cancelled: it ends on ${moment(at)} and the card is not charged. A trial with a card cannot be extended.`,
    );
  });

  it('an overdue customer keeps its state until the subscription is over, which then speaks', async () => {
    for (const [days, state] of [
      [3, 'past_due'],
      [20, 'restricted'],
      [40, 'shut'],
    ] as const) {
      overdue(days);
      const at = inDays(4);
      server.subscription = { ended: days === 40, at };
      await draw();
      expect(slot('billing-state')).toBe(
        days === 40 ? `Ended on ${moment(at)}` : tx(`billingTab.states.${state}`),
      );
      await page?.unmount();
    }
    page = null;
  });

  it('a trial that ended is not "no payment is overdue"', async () => {
    trial(-2);
    await draw();
    expect(slot('billing-state')).toBe('Trial ended, read-only');
    expect(slot('billing-past-due')).toBe('–');
  });

  it('takes the sign for "no value" from the catalog', async () => {
    const dash = tx('pageParts.none');
    i18n.addResource('en', 'admin', 'pageParts.none', 'no value');
    try {
      await draw();
      expect([slot('billing-past-due'), slot('billing-days-left')]).toEqual([
        'no value',
        'no value',
      ]);
    } finally {
      i18n.addResource('en', 'admin', 'pageParts.none', dash);
    }
  });

  it('a trial: the days left, and one name for the day it becomes read-only', async () => {
    trial(5);
    await draw();
    expect(slot('billing-days-left')).toBe('5');
    expect(slot('billing-restricted-at')).toBe(slot('billing-trial-ends'));
    expect(slot('billing-restricted-at')).not.toBe(tx('pageParts.none'));
    expect(host().textContent).not.toContain('Lock date');
  });

  it('names the zone of its dates', async () => {
    overdue(3);
    await draw();
    expect(slot('billing-restricted-at')).toMatch(/[AP]M\s\S+$/);
  });

  it("says whether the policy is the plan's or this customer's own", async () => {
    await draw();
    expect(slot('billing-policy')).toBe(tx('billingTab.policyOfPlan', { name: 'Standard terms' }));
    await page?.unmount();
    server.policy = 'strict';
    await draw();
    expect(slot('billing-policy')).toBe(tx('billingTab.policyOwn', { name: 'Strict terms' }));
  });

  it('names who changed the rules last only to who manages staff', async () => {
    server.override = { reason: 'Slow bank', by: 's2', at: inDays(-1) };
    await draw();
    expect(slot('billing-last-change')).toContain('a staff member');
    expect(slot('billing-last-change')).toContain('Slow bank');
    expect(sent('staffUsers.list')).toHaveLength(0);
    await page?.unmount();
    permissions = [...permissions, 'staff.manage'];
    await draw();
    expect(slot('billing-last-change')).toContain('Robin Vale');
    expect(slot('billing-last-change')).not.toContain('a staff member');
  });

  it('says that no reason was given', async () => {
    server.override = { reason: null, by: 's2', at: inDays(-1) };
    await draw();
    expect(slot('billing-last-change')).toContain(tx('billingTab.noReason'));
  });

  it('a payment that is due makes it no trial, whatever dates are there', () => {
    overdue(20);
    const due = { ...billing(), trialEndsAt: inDays(-30) };
    expect(billingState(due)).toBe('restricted');
    expect(canExtendTrial(due)).toBe(false);
  });

  it.each([
    ['FORBIDDEN', () => tx('pageParts.notAllowed')],
    ['NOT_FOUND', () => tx('billingTab.failed')],
  ])('takes the facts away when a later read answers %s', async (code, words) => {
    await draw();
    link.answer = async () => {
      throw refusal(code);
    };
    await act(async () => page?.client.invalidateQueries({ queryKey: ['tenants', 'overrides'] }));
    await settle();
    expect(slot('billing-state')).toBeNull();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(words());
  });
});

describe('the stage form', () => {
  // One moment for the whole file: a minute that passes between typing and comparing moves nothing.
  const soon = Math.floor(Date.now() / 60_000) * 60_000 + 40 * DAY;
  const at = () => soon;

  it.each([
    ['the policy', async () => choose('long'), () => ({ policy: 'long' })],
    ['days until read-only', async () => fill('graceDaysInput', '21'), () => ({ graceDays: 21 })],
    ['days until shut', async () => fill('shutDaysInput', '45'), () => ({ shutDays: 45 })],
    [
      'the fixed lock date',
      async () => fill('graceUntil', local(at())),
      () => ({ graceUntil: iso(at()) }),
    ],
    [
      'the fixed shut date',
      async () => fill('shutUntil', local(at())),
      () => ({ shutUntil: iso(at()) }),
    ],
  ])('sends only %s, with the reason, and says so', async (_, change, wanted) => {
    overdue(3);
    await draw();
    await openForm();
    await change();
    await because('  Agreed by phone  ');
    await save();
    expect(stages()).toEqual([{ tenantId: 't1', ...wanted(), reason: 'Agreed by phone' }]);
    expect(dialogs()).toBe(0);
    expect(slot('billing-said')).toBe(tx('billingTab.saved'));
  });

  it('says that the days left as they are move with another policy, where they may be its', async () => {
    server.shutDays = 45;
    await draw();
    await openForm();
    const help = (key: string) =>
      dialog().querySelector(`#${input(key).id}-help`)?.textContent ?? '';
    const move = tx('billingTab.daysMove', { days: '60', now: '14' });
    expect(help('graceDaysInput')).not.toContain(move);
    await choose('long');
    expect(help('graceDaysInput')).toContain(move);
    // 45 is not the number of the present policy, so it is this customer's own and stays.
    expect(help('shutDaysInput')).toBe(tx('billingTab.daysHelp'));
    await fill('graceDaysInput', '20');
    expect(help('graceDaysInput')).toBe(tx('billingTab.daysHelp'));
  });

  it('gives a field back to the policy with null', async () => {
    server.graceDays = 21;
    server.shutUntil = inDays(50);
    await draw();
    await openForm();
    await fill('graceDaysInput', '');
    await fill('shutUntil', '');
    await because();
    await save();
    expect(stages()).toEqual([
      { tenantId: 't1', graceDays: null, shutUntil: null, reason: 'Agreed by phone' },
    ]);
  });

  it.each([
    ['the policy', async () => choose('long')],
    ['the days', async () => fill('shutDaysInput', '45')],
    ['a date', async () => fill('shutUntil', local(at()))],
    ['the extension', async () => fill('extendBy', '7')],
  ])('sends nothing for %s without a reason', async (_, change) => {
    overdue(3);
    await draw();
    await openForm();
    await change();
    await save();
    await because('   ');
    await save();
    expect(stages()).toEqual([]);
    expect(refusalAt(input('reason'))).toBe(tx('pageParts.issue.required'));
  });

  it('sends nothing when nothing was changed, and no reason over 500 characters', async () => {
    await draw();
    await openForm();
    await because();
    await save();
    expect(formProblem()).toBe(tx('billingTab.issue.nothing'));
    await fill('shutDaysInput', '45');
    await because('x'.repeat(501));
    await save();
    expect(refusalAt(input('reason'))).toBe(tx('pageParts.issue.too_long'));
    expect(stages()).toEqual([]);
  });

  it('says at its field that the server refuses a date in the past', async () => {
    await draw();
    await openForm();
    await fill('shutUntil', local(Date.now() - DAY));
    await because();
    await save();
    expect(stages()).toHaveLength(1);
    expect(refusalAt(input('shutUntil'))).toContain(tx('billingTab.issue.not_future'));
    expect(slot('billing-said')).toBe('');
    expect(input('reason').value).toBe('Agreed by phone');
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('a date typed in part is refused and does not remove the stored one', async () => {
    overdue(20);
    server.graceUntil = inDays(5);
    await draw();
    await openForm();
    // A date field that is typed in part has the value '' and says `badInput`.
    await fill('graceUntil', '');
    Object.defineProperty(input('graceUntil'), 'validity', { value: { badInput: true } });
    await because();
    await save();
    expect(stages()).toEqual([]);
    expect(dialogs()).toBe(1);
    expect(refusalAt(input('graceUntil'))).toBe(tx('billingTab.issue.invalid_date'));
  });

  it('says at its field that the deletion has begun, so a later end changes nothing', async () => {
    await draw();
    await openForm();
    link.answer = async (path, value) => {
      if (path !== 'overrides.setStage') return answer(path, value);
      throw refusal('VALIDATION', { issues: [{ path: 'shutUntil', code: 'deletion_started' }] });
    };
    await fill('shutUntil', local(Date.now() + 9 * DAY));
    await because();
    await save();
    expect(refusalAt(input('shutUntil'))).toContain(tx('billingTab.issue.deletion_started'));
    expect(slot('billing-said')).toBe('');
  });

  it.each(['FORBIDDEN', 'NOT_FOUND'])('says a refusal that names no field: %s', async (code) => {
    await draw();
    await openForm();
    link.answer = async (path, value) => {
      if (path === 'overrides.setStage') throw refusal(code);
      return answer(path, value);
    };
    await fill('shutDaysInput', '45');
    await because();
    await save();
    expect(formProblem()).toBe(tx(`pageParts.issue.${code.toLowerCase()}`));
  });

  it('takes an old refusal away before the next try begins', async () => {
    await draw();
    await openForm();
    await fill('shutUntil', local(Date.now() - DAY));
    await because();
    await save();
    expect(formProblem()).not.toBeNull();
    const release = hold('overrides.get');
    await save();
    expect(formProblem()).toBeNull();
    expect(refusalAt(input('shutUntil'))).toBeUndefined();
    await twice(button(dialog(), 'Save'));
    await release();
    expect(stages()).toHaveLength(2);
  });

  it('extends by 7 days to the millisecond and shows the new date', async () => {
    overdue(20);
    await draw();
    const lockAt = billing().lockAt as string;
    await openForm();
    await fill('extendBy', '7');
    expect(input('graceUntil').value).toBe(local(Date.parse(lockAt) + 7 * DAY));
    await because();
    await save();
    expect(stages()).toEqual([
      {
        tenantId: 't1',
        graceUntil: iso(Date.parse(lockAt) + 7 * DAY),
        reason: 'Agreed by phone',
      },
    ]);
    expect(dialogs()).toBe(0);
    expect(slot('billing-stage')).toBe(tx('billingTab.stages.past_due'));
  });

  it('sends one request for two quick clicks and says "saved" only after the answer', async () => {
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    const release = hold('overrides.setStage');
    await twice(button(dialog(), 'Save'));
    expect(stages()).toHaveLength(1);
    expect(slot('billing-said')).toBe('');
    expect(dialogs()).toBe(1);
    await release();
    expect(stages()).toHaveLength(1);
    expect(slot('billing-said')).toBe(tx('billingTab.saved'));
  });

  it('writes nothing over what a colleague saved since it opened', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    server.graceDays = 21;
    server.shutDays = 50;
    await save();
    expect(stages()).toEqual([]);
    expect(formProblem()).toContain(tx('billingTab.issue.stale'));
    expect(input('graceDaysInput').value).toBe('21');
    expect(input('shutDaysInput').value).toBe('45');
    expect(dialog().textContent).toContain(tx('pageParts.newest', { value: '50' }));
    await save();
    expect(stages()).toEqual([{ tenantId: 't1', shutDays: 45, reason: 'Agreed by phone' }]);
  });

  it.each([
    ['the policy', () => ({ policy: 'long' })],
    ['the days until read-only', () => ({ graceDays: 21 })],
    ['the days until shut', () => ({ shutDays: 50 })],
    ['the fixed lock date', () => ({ graceUntil: inDays(5) })],
    ['the fixed shut date', () => ({ shutUntil: inDays(50) })],
    ['the payment', () => ({ pastDueSince: null })],
  ])('sends nothing when only %s changed since it opened', async (_, theirs) => {
    overdue(3);
    server.graceDays = 14;
    server.shutDays = 30;
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    Object.assign(server, theirs());
    await save();
    expect(stages()).toEqual([]);
    expect(formProblem()).toContain(tx('billingTab.issue.stale'));
  });

  it('keeps what was typed through a second change by somebody else', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('graceDaysInput', '21');
    await fill('shutDaysInput', '45');
    await because();
    // The first one saves the very number that was typed, the second one another.
    server.shutDays = 45;
    await save();
    server.shutDays = 50;
    await save();
    expect(input('shutDaysInput').value).toBe('45');
    await save();
    expect(stages()).toEqual([
      { tenantId: 't1', graceDays: 21, shutDays: 45, reason: 'Agreed by phone' },
    ]);
  });

  it('adds the days to the lock date a colleague moved, and shows that date first', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('extendBy', '7');
    await because();
    server.graceDays = 21;
    await save();
    const wanted = Date.parse(billing().lockAt as string) + 7 * DAY;
    expect(stages()).toEqual([]);
    expect(input('graceUntil').value).toBe(local(wanted));
    await save();
    expect(stages()).toEqual([
      { tenantId: 't1', graceUntil: iso(wanted), reason: 'Agreed by phone' },
    ]);
  });

  it('takes the newest values instead of the typed ones when asked to', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    server.shutDays = 50;
    await save();
    await click(button(dialog(), tx('pageParts.takeNewest')));
    expect(input('shutDaysInput').value).toBe('50');
    expect(formProblem()).toBeNull();
    await save();
    expect(formProblem()).toBe(tx('billingTab.issue.nothing'));
    expect(stages()).toEqual([]);
  });

  it('a date typed by hand takes the place of "Days to add"', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('extendBy', '7');
    await fill('graceUntil', local(at()));
    expect(input('extendBy').value).toBe('');
    await because();
    await save();
    expect(stages()).toEqual([
      { tenantId: 't1', graceUntil: iso(at()), reason: 'Agreed by phone' },
    ]);
  });

  it.each([
    ['graceDaysInput', '1.5', 'not_whole'],
    ['extendBy', 'two', 'not_whole'],
    ['extendBy', '9007199254740991', 'out_of_range'],
  ])('refuses %s with "%s" at its field and sends no other change', async (key, value, code) => {
    overdue(3);
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await fill(key, value);
    await because();
    await save();
    expect(stages()).toEqual([]);
    expect(refusalAt(input(key))).toBe(tx(`pageParts.issue.${code}`));
  });

  it('asks before it closes with something typed, and draws a policy that is gone', async () => {
    server.policy = 'gone';
    await draw();
    await openForm();
    expect(input('policy').value).toBe('gone');
    await because();
    await press('Escape');
    expect(dialogs()).toBe(2);
    expect(dialog().textContent).toContain(tx('pageParts.discardTitle'));
  });

  it('takes the old "Saved." away when it is opened again', async () => {
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    await save();
    expect(slot('billing-said')).toBe(tx('billingTab.saved'));
    await openForm();
    expect(slot('billing-said')).toBe('');
  });

  it('reads the customer anew, past a read that began before a colleague saved', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    const release = hold('overrides.get');
    await act(async () => {
      void page?.client.invalidateQueries({ queryKey: ['tenants', 'overrides'] });
    });
    server.shutDays = 50;
    await save();
    await release();
    expect(stages()).toEqual([]);
    expect(formProblem()).toContain(tx('billingTab.issue.stale'));
  });

  it('writes nothing over what changed while the question was open', async () => {
    overdue(20);
    await draw();
    await openForm();
    await fill('shutDaysInput', '18');
    await because();
    await save();
    server.shutDays = 90;
    await click(confirmButton());
    expect(stages()).toEqual([]);
    expect(dialogs()).toBe(1);
    expect(formProblem()).toContain(tx('billingTab.issue.stale'));
  });

  it('sends nothing when the customer cannot be read', async () => {
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    link.answer = async (path, value) => {
      if (path === 'overrides.get') throw new Error('offline');
      return answer(path, value);
    };
    await save();
    expect(stages()).toEqual([]);
    expect(formProblem()).toBe(tx('billingTab.issue.unread'));
    // The page keeps what it had and says that it may be old.
    expect(slot('billing-state')).toBe('No payment is overdue');
    expect(host().querySelector('[data-slot="refresh-failed"]')).not.toBeNull();
  });
});

describe('an answer that got lost', () => {
  const lose = (then: (value: unknown) => Promise<unknown>) => {
    link.answer = async (path, value) => {
      if (path !== 'overrides.setStage' && path !== 'trials.extend') return answer(path, value);
      await then(value);
      throw new Error('connection reset');
    };
  };
  const trySave = async () => {
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
  };

  it('is "saved" when the change arrived', async () => {
    await trySave();
    lose((value) => answer('overrides.setStage', value));
    await save();
    expect(slot('billing-said')).toBe(tx('billingTab.saved'));
    expect(dialogs()).toBe(0);
  });

  it('is "not saved" when nothing was written', async () => {
    await trySave();
    lose(async () => {});
    await save();
    expect(formProblem()).toBe(tx('pageParts.issue.unknown'));
    expect(slot('billing-said')).toBe('');
  });

  it('cannot be checked when a colleague wrote meanwhile, or nothing can be read', async () => {
    await trySave();
    lose(async () => {
      server.override = { reason: 'Other', by: 's2', at: inDays(0) };
    });
    await save();
    expect(formProblem()).toBe(tx('billingTab.issue.unchecked'));
    lose(async () => {
      link.answer = async () => {
        throw new Error('offline');
      };
    });
    await fill('shutDaysInput', '46');
    await save();
    expect(formProblem()).toContain(tx('billingTab.issue.unchecked'));
    expect(slot('billing-said')).toBe('');
  });
});

describe('a lost answer when something else is stored', () => {
  const by = (who: string, reason: string) => ({ reason, by: who, at: iso(Date.now() + ++writes) });
  /** The answer is lost, and by then `stored` is what the server holds. */
  const loseTo = (stored: () => Partial<typeof server>) => {
    link.answer = async (path, value) => {
      if (path !== 'overrides.setStage' && path !== 'trials.extend') return answer(path, value);
      Object.assign(server, stored());
      throw new Error('connection reset');
    };
  };

  it.each([
    ['of somebody else', { shutDays: 45 }, () => by('s2', 'Agreed by phone')],
    ['for another reason', { shutDays: 45 }, () => by('s1', 'Another reason')],
    ['with other days', { shutDays: 46 }, () => by('s1', 'Agreed by phone')],
  ])('is not "saved" for a change %s', async (_, values, override) => {
    await draw();
    await openForm();
    await fill('shutDaysInput', '45');
    await because();
    loseTo(() => ({ ...values, override: override() }));
    await save();
    expect(formProblem()).toBe(tx('billingTab.issue.unchecked'));
    expect(slot('billing-said')).toBe('');
  });

  it.each([
    ['policy', async () => choose('long')],
    ['fixed date', async () => fill('shutUntil', local(Date.now() + 40 * DAY))],
  ])('is not "saved" when the %s that was sent is not stored', async (_, change) => {
    await draw();
    await openForm();
    await change();
    await because();
    loseTo(() => ({ override: by('s1', 'Agreed by phone') }));
    await save();
    expect(formProblem()).toBe(tx('billingTab.issue.unchecked'));
  });

  it('is not "saved" for a trial that ends at another moment', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    loseTo(() => ({ trialEndsAt: inDays(9), override: by('s2', 'Agreed by phone') }));
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('billingTab.issue.unchecked'),
    );
    expect(slot('billing-said')).toBe('');
  });
});

describe('a change that could not be checked and was stored after all', () => {
  /** Stores the next change; its answer and every read after it are lost until `back` is called. */
  const vanish = () => {
    link.answer = async (path, value) => {
      if (path === 'overrides.setStage' || path === 'trials.extend') {
        await answer(path, value);
        link.answer = async () => {
          throw new Error('offline');
        };
      } else return answer(path, value);
      throw new Error('connection reset');
    };
  };
  const back = () => {
    link.answer = answer;
  };

  it('does not add the days a second time when "Save" is clicked again', async () => {
    overdue(20);
    await draw();
    await openForm();
    await fill('extendBy', '7');
    await because();
    vanish();
    await save();
    expect(formProblem()).toBe(tx('billingTab.issue.unchecked'));
    back();
    await save();
    expect(stages()).toHaveLength(1);
    expect(dialogs()).toBe(0);
    expect(slot('billing-said')).toBe(tx('billingTab.saved'));
  });

  it('says so when something else was typed since, and takes the added days out', async () => {
    overdue(20);
    await draw();
    await openForm();
    await fill('extendBy', '7');
    await because();
    vanish();
    await save();
    back();
    await fill('shutDaysInput', '45');
    await save();
    expect(stages()).toHaveLength(1);
    expect(formProblem()).toContain(tx('billingTab.issue.arrived'));
    expect(input('extendBy').value).toBe('');
    await save();
    expect(stages()[1]).toEqual({ tenantId: 't1', shutDays: 45, reason: 'Agreed by phone' });
  });

  const confirm = () => button(dialog(), tx('billingTab.extendTrial'));
  const alerts = () => dialog().querySelector('[role="alert"]')?.textContent;

  it('does not extend a trial a second time', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    vanish();
    await click(confirm());
    expect(alerts()).toBe(tx('billingTab.issue.unchecked'));
    back();
    await click(confirm());
    expect(extensions()).toHaveLength(1);
    expect(dialogs()).toBe(0);
    expect(slot('billing-said')).toBe(tx('billingTab.saved'));
  });

  it.each([
    ['somebody else', { by: 's2' }],
    ['this person for another reason', { reason: 'Another reason' }],
  ])('does not call the end its own that %s stored', async (_, other) => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    vanish();
    await click(confirm());
    if (server.override) server.override = { ...server.override, ...other };
    back();
    await click(confirm());
    expect(extensions()).toHaveLength(1);
    expect(alerts()).toContain('Someone else changed the end of the trial');
    expect(slot('billing-said')).toBe('');
  });

  it('says so when another reason was typed for the trial since', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    vanish();
    await click(confirm());
    back();
    await because('Agreed in writing');
    await click(confirm());
    expect(extensions()).toHaveLength(1);
    expect(alerts()).toBe(tx('billingTab.issue.arrived'));
  });

  it('says so when other days were typed for the trial since, and asks for the days anew', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    vanish();
    await click(confirm());
    back();
    await fill('trialDays', '14');
    await click(confirm());
    expect(extensions()).toHaveLength(1);
    expect(alerts()).toBe(tx('billingTab.issue.arrived'));
    expect(input('trialDays').value).toBe('');
    expect(confirm().disabled).toBe(true);
  });
});

describe('the question before read-only and shut', () => {
  it('asks before 18 days shut a customer 20 days overdue, and Cancel sends nothing', async () => {
    overdue(20);
    await draw();
    await openForm();
    await fill('shutDaysInput', '18');
    await because();
    await save();
    expect(dialog().textContent).toContain(questionTitle('shut'));
    expect(accessProblems(dialog())).toEqual([]);
    await click(button(dialog(), 'Cancel'));
    expect(stages()).toEqual([]);
    expect(dialogs()).toBe(1);
    await save();
    const release = hold('overrides.setStage');
    await twice(confirmButton());
    await release();
    expect(stages()).toEqual([{ tenantId: 't1', shutDays: 18, reason: 'Agreed by phone' }]);
    expect(dialogs()).toBe(0);
    expect(slot('billing-stage')).toBe('Shut');
  });

  it('asks before a stricter policy makes a customer read-only', async () => {
    overdue(3);
    await draw();
    await openForm();
    await choose('strict');
    await because();
    await save();
    expect(dialog().textContent).toContain(questionTitle('restricted'));
    expect(accessProblems(dialog())).toEqual([]);
    expect(stages()).toEqual([]);
    await click(confirmButton());
    expect(stages()).toEqual([{ tenantId: 't1', policy: 'strict', reason: 'Agreed by phone' }]);
  });

  it("asks when the policy goes back to the plan's, which is a stricter one", async () => {
    overdue(3);
    server.policy = 'long';
    planPolicy = 'strict';
    await draw();
    await openForm();
    await choose('');
    await because();
    await save();
    expect(dialog().textContent).toContain(questionTitle('restricted'));
    await click(confirmButton());
    expect(stages()).toEqual([{ tenantId: 't1', policy: null, reason: 'Agreed by phone' }]);
  });

  it('asks about the days until shut of another policy', async () => {
    overdue(20);
    await draw();
    await openForm();
    await choose('early');
    await because();
    await save();
    expect(dialog().textContent).toContain(questionTitle('shut'));
  });

  it('asks by the policies as they are when "Save" is clicked', async () => {
    overdue(3);
    await draw();
    await openForm();
    await choose('long');
    await because();
    policies = POLICIES.map((p) => (p.key === 'long' ? { ...p, graceDays: 1 } : p));
    await save();
    expect(dialog().textContent).toContain(questionTitle('restricted'));
    expect(stages()).toEqual([]);
  });

  it('sends nothing when the customer cannot be read after the answer', async () => {
    overdue(20);
    await draw();
    await openForm();
    await fill('shutDaysInput', '18');
    await because();
    await save();
    link.answer = async () => {
      throw new Error('offline');
    };
    await click(confirmButton());
    expect(stages()).toEqual([]);
    expect(dialogs()).toBe(1);
    expect(formProblem()).toBe(tx('billingTab.issue.unread'));
  });

  it.each([
    ['a lock date in the past', 'extendBy', '-12', 'graceUntil', 'graceUntil', 'not_future'],
    ['a number below 0', 'graceDaysInput', '-1', 'graceDaysInput', 'graceDays', 'out_of_range'],
  ])('does not ask about %s: the server refuses it', async (_, typed, value, at, path, code) => {
    overdue(3);
    await draw();
    await openForm();
    link.answer = async (name, sending) => {
      if (name !== 'overrides.setStage') return answer(name, sending);
      throw refusal('VALIDATION', { issues: [{ path, code }] });
    };
    await fill(typed, value);
    await because();
    await save();
    expect(stages()).toHaveLength(1);
    expect(dialogs()).toBe(1);
    expect(refusalAt(input(at))).toBeTruthy();
  });

  it.each([
    ['the customer stays read-only', 20, '45'],
    ['the payment stays in the grace period', 3, '18'],
  ])('does not ask when %s', async (_, days, shutDays) => {
    overdue(days);
    await draw();
    await openForm();
    await fill('shutDaysInput', shutDays);
    await because();
    await save();
    expect(stages()).toHaveLength(1);
    expect(dialogs()).toBe(0);
  });

  it('changes stage at the very moment the server does', () => {
    const now = Date.parse('2026-03-29T00:30:00.000Z');
    const rules = { graceDays: 0, shutDays: 0, trialReadonlyDays: 0 };
    const at = (over: Partial<Overrides['billing']>) => ({ ...billing(), ...over });
    const due = (daysAgo: number, ms = 0) =>
      at({ pastDueSince: iso(now - daysAgo * DAY + ms), graceDays: 14, shutDays: 30 });
    // `now() < restricted_at` and `now() < shut_at` (0641_billing_state.sql), days of 24 hours.
    expect(stageAfter(due(14, 1), {}, rules, now)).toBe('past_due');
    expect(stageAfter(due(14), {}, rules, now)).toBe('restricted');
    expect(stageAfter(due(30, 1), {}, rules, now)).toBe('restricted');
    expect(stageAfter(due(30), {}, rules, now)).toBe('shut');
    // A policy with 0 days shuts at once; fewer days until shut than until read-only count as none.
    const none = { policy: 'none', graceDays: null, shutDays: null };
    expect(stageAfter(due(0), none, rules, now)).toBe('shut');
    expect(stageAfter(due(14), { shutDays: 3 }, rules, now)).toBe('shut');
    expect(stageAfter(due(14, 1), { shutDays: 3 }, rules, now)).toBe('past_due');
    // A fixed lock date moves the shut date with it; a fixed shut date does not move.
    const until = iso(now);
    expect(stageAfter(due(40), { graceUntil: until }, rules, now)).toBe('restricted');
    expect(stageAfter(due(40), { graceUntil: until, shutUntil: until }, rules, now)).toBe('shut');
    // A trial without a card, and one with a card, which no rule here ends.
    const ends = at({ trialEndsAt: until, restrictedAt: until });
    expect(stageAfter(ends, {}, { ...rules, trialReadonlyDays: 1 }, now)).toBe('restricted');
    expect(stageAfter(ends, {}, { ...rules, trialReadonlyDays: 1 }, now - 1)).toBe('ok');
    expect(stageAfter(ends, {}, rules, now)).toBe('shut');
    const card = at({ trialEndsAt: iso(now - DAY), restrictedAt: null });
    expect(stageAfter(card, { policy: 'none' }, rules, now)).toBe('ok');
  });

  it('works out the stage for a trial and a policy that keeps own days', () => {
    server.trialEndsAt = inDays(-2);
    const ended = billing();
    const rules = { graceDays: 14, shutDays: 30, trialReadonlyDays: 30 };
    const now = Date.now();
    expect(stageAfter(ended, { shutUntil: inDays(-1) }, rules, now)).toBe('shut');
    expect(stageAfter(ended, { policy: 'x' }, { ...rules, trialReadonlyDays: 1 }, now)).toBe(
      'shut',
    );
    server = { ...paying(), pastDueSince: inDays(-20), graceDays: 25 };
    // Own days that differ from the old policy's stay under the new one.
    expect(
      stageToAsk(billing(), { policy: 'strict' }, rules, POLICIES[1] ?? rules, now),
    ).toBeNull();
  });
});

describe('a trial', () => {
  it.each([
    ['running', 5],
    ['just ended', -2],
  ])('%s without a card is extended by days to the millisecond', async (_, days) => {
    trial(days);
    await draw();
    const end = server.trialEndsAt as string;
    const wanted = iso(Date.parse(end) + 7 * DAY);
    await openTrial();
    expect(dialog().textContent).toContain('The trial ends on');
    expect(dialog().querySelector('[data-slot="trial-new-end"]')?.textContent).toContain(
      'The new end is',
    );
    expect(input('newEndInput').value).toBe(local(Date.parse(wanted)));
    expect(accessProblems(dialog())).toEqual([]);
    const confirm = () => button(dialog(), tx('billingTab.extendTrial'));
    expect(confirm().disabled).toBe(true);
    await because();
    const release = hold('trials.extend');
    await twice(confirm());
    expect(slot('billing-said')).toBe('');
    await release();
    expect(extensions()).toEqual([{ tenantId: 't1', until: wanted, reason: 'Agreed by phone' }]);
    expect(dialogs()).toBe(0);
    expect(slot('billing-said')).toBe(tx('billingTab.saved'));
  });

  it('opens empty: no end is said and nothing can be sent before somebody typed one', async () => {
    trial(5);
    await draw();
    await click(button(host(), tx('billingTab.extendTrial')));
    expect([input('trialDays').value, input('newEndInput').value]).toEqual(['', '']);
    const told = () => dialog().querySelector('[data-slot="trial-new-end"]')?.textContent;
    expect(told()).toBe(tx('billingTab.noNewEnd'));
    await because();
    const confirm = button(dialog(), tx('billingTab.extendTrial'));
    expect(confirm.disabled).toBe(true);
    await fill('trialDays', '3');
    expect(told()).toContain('The new end is');
    expect(confirm.disabled).toBe(false);
  });

  it('says why it is off: read out, and at days that are no whole number', async () => {
    trial(5);
    await draw();
    await openTrial('');
    await because();
    expect(dialog().querySelector('[data-slot="trial-new-end"]')?.getAttribute('role')).toBe(
      'status',
    );
    expect(input('trialDays').getAttribute('aria-invalid')).toBeNull();
    for (const days of ['7.5', 'a week', '9007199254740993', '999999999']) {
      await fill('trialDays', days);
      expect(input('trialDays').getAttribute('aria-invalid')).toBe('true');
      expect(button(dialog(), tx('billingTab.extendTrial')).disabled).toBe(true);
    }
    expect(dialog().textContent).toContain(tx('pageParts.issue.out_of_range'));
    await fill('trialDays', '7');
    expect(input('trialDays').getAttribute('aria-invalid')).toBeNull();
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('shows the new end after it, and names no way to leave the end empty', async () => {
    trial(5);
    await draw();
    const before = slot('billing-trial-ends');
    await openTrial();
    expect(dialog().textContent).toContain(tx('billingTab.endHelp', { zone: 'UTC' }).slice(0, 15));
    expect(dialog().textContent).not.toContain('Leave empty');
    await because();
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(slot('billing-trial-ends')).not.toBe(before);
  });

  it('is not offered to a card trial, which says when the card is charged', async () => {
    trial(5);
    server.card = true;
    await draw();
    expect(buttonsIn(host(), tx('billingTab.extendTrial'))).toHaveLength(0);
    expect(slot('billing-card-charge')).toContain('The card is charged on');
  });

  it.each([
    ['paying', () => {}],
    ['overdue', () => overdue(3)],
  ])('is not offered to a %s customer', async (_, arrange) => {
    arrange();
    await draw();
    expect(buttonsIn(host(), tx('billingTab.extendTrial'))).toHaveLength(0);
  });

  const extend = async () => {
    await openTrial();
    await because();
    await click(button(dialog(), tx('billingTab.extendTrial')));
  };
  const said = () => dialog().querySelector('[role="alert"]')?.textContent;

  it("says the server's refusals in words", async () => {
    trial(-20);
    await draw();
    await extend();
    expect(said()).toBe(tx('billingTab.issue.not_future'));
    link.answer = async (path, value) => {
      if (path !== 'trials.extend') return answer(path, value);
      throw refusal('VALIDATION', { issues: [issue] });
    };
    let issue = { path: 'tenantId', code: 'no_trial' };
    await fill('trialDays', '30');
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(said()).toBe(tx('billingTab.issue.no_trial'));
    for (const code of ['before_end', 'too_far']) {
      issue = { path: 'until', code };
      await click(button(dialog(), tx('billingTab.extendTrial')));
      expect(said()).toBe(tx(`billingTab.issue.${code}`));
    }
  });

  it('writes nothing over an end a colleague moved', async () => {
    trial(5);
    await draw();
    await openTrial();
    server.trialEndsAt = inDays(9);
    await because();
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(extensions()).toEqual([]);
    expect(said()).toContain('Someone else changed the end of the trial');
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(extensions()).toHaveLength(1);
  });

  it('takes an old refusal away before the next try begins, and sends that try once', async () => {
    trial(5);
    await draw();
    link.answer = async (path, value) => {
      if (path === 'trials.extend') throw refusal('FORBIDDEN');
      return answer(path, value);
    };
    await extend();
    expect(said()).toBe(tx('pageParts.issue.forbidden'));
    const release = hold('overrides.get');
    const confirm = () => button(dialog(), tx('billingTab.extendTrial'));
    await twice(confirm());
    expect(said()).toBeUndefined();
    await twice(confirm());
    await release();
    expect(extensions()).toHaveLength(2);
  });

  it('is never made shorter by "Extend"', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    const confirm = () => button(dialog(), tx('billingTab.extendTrial'));
    for (const days of ['0', '-3']) {
      await fill('trialDays', days);
      expect(confirm().disabled).toBe(true);
      expect(dialog().textContent).toContain(tx('billingTab.notLater'));
    }
    await fill('newEndInput', local(Date.now() + DAY));
    expect(confirm().disabled).toBe(true);
    await fill('trialDays', '1');
    expect(confirm().disabled).toBe(false);
  });

  it('sends nothing when the customer cannot be read', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    link.answer = async () => {
      throw new Error('offline');
    };
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(extensions()).toEqual([]);
    expect(said()).toBe(tx('billingTab.issue.unread'));
  });

  it.each([
    ['began to pay', () => ({ trialEndsAt: null })],
    ['added a card', () => ({ card: true })],
  ])('sends nothing when the customer %s while the dialog was open', async (_, since) => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    Object.assign(server, since());
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(extensions()).toEqual([]);
    expect(said()).toBe(tx('billingTab.issue.no_trial'));
  });

  it.each([
    ['arrived', true],
    ['never arrived', false],
  ])('with a lost answer that %s is looked up', async (_, arrived) => {
    trial(5);
    await draw();
    link.answer = async (path, value) => {
      if (path !== 'trials.extend') return answer(path, value);
      if (arrived) await answer(path, value);
      throw new Error('connection reset');
    };
    await extend();
    if (arrived) expect(slot('billing-said')).toBe(tx('billingTab.saved'));
    else expect(said()).toBe(tx('pageParts.issue.unknown'));
  });

  it('takes a new end typed by hand', async () => {
    trial(5);
    await draw();
    await openTrial();
    const at = Math.floor(Date.now() / 60_000) * 60_000 + 20 * DAY;
    await fill('newEndInput', local(at));
    await because();
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(extensions()).toEqual([{ tenantId: 't1', until: iso(at), reason: 'Agreed by phone' }]);
  });
});

describe('the states', () => {
  it('loading', async () => {
    link.answer = () => new Promise(() => {});
    await draw();
    expect(host().querySelector('[role="status"]')?.textContent).toBe('Loading…');
  });

  it('empty: nobody has changed the rules, and they can be', async () => {
    await draw();
    expect(slot('billing-last-change')).toContain(tx('billingTab.neverChanged'));
    expect(button(host(), tx('billingTab.change'))).toBeDefined();
  });

  it('error, with "Try again"', async () => {
    link.answer = async () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await draw();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(tx('billingTab.failed'));
    link.answer = answer;
    await click(button(host(), tx('pageParts.retry')));
    expect(slot('billing-state')).toBe('No payment is overdue');
  });

  it('no permission', async () => {
    link.answer = async () => {
      throw refusal('FORBIDDEN');
    };
    await draw();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(tx('pageParts.notAllowed'));
  });

  it('read-only: the facts, and the rules with every field disabled and the reason', async () => {
    trial(5);
    await draw(false);
    expect(slot('billing-read-only')).toBe(tx('billingTab.readOnly'));
    expect(buttonsIn(host(), tx('billingTab.extendTrial'))).toHaveLength(0);
    await click(button(host(), tx('billingTab.view')));
    expect(dialog().textContent).toContain(tx('billingTab.readOnly'));
    expect(input('shutDaysInput').matches('fieldset:disabled *')).toBe(true);
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
    expect(accessProblems(dialog())).toEqual([]);
  });
});

describe('without a pointer', () => {
  it('changes the rules, answers the question and is back at the button', async () => {
    overdue(20);
    await draw();
    const opener = button(host(), tx('billingTab.change'));
    await tabTo(opener);
    await press('Enter');
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
    await press('Enter');
    await tabTo(input('shutDaysInput'));
    await type(input('shutDaysInput'), '18');
    await tabTo(input('reason'));
    await because();
    await tabTo(button(dialog(), 'Save'));
    await press('Enter');
    await tabTo(confirmButton());
    await press('Enter');
    await settle(12);
    expect(stages()).toHaveLength(1);
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('extends a trial and is back at the button', async () => {
    trial(5);
    await draw();
    const opener = button(host(), tx('billingTab.extendTrial'));
    await tabTo(opener);
    await press('Enter');
    await tabTo(input('trialDays'));
    await fill('trialDays', '7');
    await tabTo(input('reason'));
    await because();
    await tabTo(button(dialog(), tx('billingTab.extendTrial')));
    await press('Enter');
    await settle(12);
    expect(extensions()).toHaveLength(1);
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });
});

describe('somebody else signed in since, in another tab', () => {
  const alerts = () => [...dialog().querySelectorAll('[role="alert"]')].map((el) => el.textContent);
  const other = tx('pageParts.issue.other_staff');

  it('the rules are not sent as theirs, and are when the first one is back', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('graceDays', '20');
    await because();
    staffId = 's2';
    await save();
    expect(formProblem()).toBe(other);
    // The page knows them by now, and what was typed still belongs to who opened the form.
    await save();
    expect(formProblem()).toBe(other);
    expect(stages()).toEqual([]);
    staffId = 's1';
    await save();
    expect(stages()).toHaveLength(1);
  });

  it('nor when the question was answered by them', async () => {
    overdue(20);
    server.graceDays = 30;
    await draw();
    await openForm();
    await fill('graceDays', '5');
    await because();
    await save();
    staffId = 's2';
    await click(confirmButton());
    await settle();
    expect(stages()).toEqual([]);
    expect(formProblem()).toBe(other);
  });

  it('a trial is not extended as them; the dialog they open themselves is theirs', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    staffId = 's2';
    const confirm = () => click(button(dialog(), tx('billingTab.extendTrial')));
    await confirm();
    expect(alerts()).toEqual([other]);
    expect(extensions()).toEqual([]);
    await click(button(dialog(), 'Cancel'));
    await openTrial();
    await because();
    await confirm();
    expect(extensions()).toHaveLength(1);
  });

  it('nothing is sent when it cannot be read who is signed in', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    link.answer = async (path, value) => {
      if (path === 'staff.me') throw new Error('connection reset');
      return answer(path, value);
    };
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(alerts()).toEqual([tx('pageParts.issue.who_unread')]);
    expect(extensions()).toEqual([]);
  });

  it('a slow answer sends once however often clicked; a failed one keeps what was typed', async () => {
    overdue(3);
    await draw();
    await openForm();
    await fill('graceDaysInput', '20');
    await because();
    link.answer = async (path, value) => {
      if (path === 'staff.me') throw new Error('connection reset');
      return answer(path, value);
    };
    await save();
    expect(formProblem()).toBe(tx('pageParts.issue.who_unread'));
    expect([input('graceDaysInput').value, input('reason').value]).toEqual([
      '20',
      'Agreed by phone',
    ]);
    link.answer = answer;
    const release = hold('staff.me');
    await twice(button(dialog(), 'Save'));
    await twice(button(dialog(), 'Save'));
    expect(stages()).toEqual([]);
    await release();
    expect(stages()).toHaveLength(1);
    expect(dialogs()).toBe(0);
  });

  it('it is asked last, right before the change', async () => {
    trial(5);
    await draw();
    await openTrial();
    await because();
    link.sent = [];
    await click(button(dialog(), tx('billingTab.extendTrial')));
    expect(link.sent.map((s) => s.path).slice(0, 3)).toEqual([
      'overrides.get',
      'staff.me',
      'trials.extend',
    ]);
  });
});
