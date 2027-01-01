// `/trials` against a fake staff API under a real router (the filters are the address): the states,
// an offer of each kind, a change that sends every field with the version the form was opened with,
// each refusal, the signup link and the question before an offer ends. The fake answers as
// `trials.offers.*` does; what `save` is sent is checked against the contract's own schema.

import { readFileSync } from 'node:fs';
import {
  type Plan,
  type TrialOffer,
  type TrialOfferSaveInput,
  trialOfferSaveInputSchema,
} from '@erp/api-contract-admin';
import { TRIAL_DEFAULTS, withTrialGuards } from '@erp/config';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import {
  localInput,
  offerState,
  offersQuery,
  signupLink,
  validateTrialsSearch,
} from '../src/routes/trials/queries';
import {
  accessProblems,
  answeredTooLate,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  /** Who is signed in now, also in another tab of the browser. */
  staffId: 's1',
  list: vi.fn(),
  save: vi.fn(),
  end: vi.fn(),
  plans: vi.fn(),
  figures: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    trials: { offers: { list: fake.list, save: fake.save, end: fake.end, figures: fake.figures } },
    plans: { list: fake.plans },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: fake.staffId, permissions: fake.permissions }),
  }),
}));

const { TrialsPage } = await import('../src/routes/trials/page');

const offer = (over: Partial<TrialOffer>): TrialOffer => ({
  id: 'o1',
  scope: 'campaign',
  code: 'spring-24',
  planKey: 'pro',
  email: null,
  days: 30,
  cardRequired: false,
  featuresOff: ['records.csv'],
  limits: { 'records.count': 500, 'made.up_key': 7 },
  maxUses: 10,
  uses: 3,
  validUntil: '2099-03-01T12:34:56.000Z',
  status: 'active',
  createdBy: 's1',
  createdAt: '2026-12-03T00:00:00.000Z',
  version: 'v1',
  ...over,
});
const CAMPAIGN = offer({});
const PERSON = offer({
  id: 'o2',
  scope: 'prospect',
  code: null,
  email: 'ann@client.test',
  planKey: 'standard',
  cardRequired: true,
  featuresOff: [],
  limits: {},
  maxUses: null,
  uses: 0,
  validUntil: null,
  createdAt: '2026-12-02T00:00:00.000Z',
});
const OLD = offer({
  id: 'o3',
  scope: 'plan',
  code: null,
  planKey: 'standard',
  status: 'ended',
  createdAt: '2026-12-01T00:00:00.000Z',
});
const PLANS = [
  { key: 'standard', name: 'Standard', status: 'active' },
  { key: 'pro', name: 'Pro', status: 'active' },
  { key: 'gone', name: 'Gone', status: 'retired' },
] as Plan[];

let stored: TrialOffer[];
let retired: string[];
let page: Awaited<ReturnType<typeof mount>>;
let router: ReturnType<typeof makeRouter>;

function makeRouter(url: string) {
  const root = createRootRoute();
  const trials = createRoute({
    getParentRoute: () => root,
    path: '/trials',
    validateSearch: validateTrialsSearch,
    component: TrialsPage,
  });
  return createRouter({
    routeTree: root.addChildren([trials]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
}
const draw = async (url = '/trials') => {
  router = makeRouter(url);
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
};

const label = (name: string) => tx(`trialsPage.${name}`);
const named = (name: string) => tx(`trialsPage.field.${name}`);
/** The numbers of every stored offer, each with one version and this many signups. */
const counted = (signups: number) =>
  stored.map(({ id, family }) => {
    const all = { signups, workspaces: 0, paying: 0 };
    return { family: family ?? id, versions: [{ id, ...all }], all };
  });
const row = (id: string) => page.host.querySelector<HTMLElement>(`tr[data-offer="${id}"]`);
/** The names of the buttons in the rows of the table, in order. */
const actions = () =>
  [...page.host.querySelectorAll('tr[data-offer] button')].map((b) => b.getAttribute('aria-label'));
const rowIds = () =>
  [...page.host.querySelectorAll('tr[data-offer]')].map((r) => r.getAttribute('data-offer'));
const pill = (filter: string, value: string) => {
  const found = page.host.querySelector<HTMLElement>(
    `[data-filter="${filter}"] [data-value="${value}"]`,
  );
  if (!found) throw new Error(`no pill ${filter}=${value}`);
  return found;
};
const save = () => click(button(dialog(), 'Save'));
/** A new offer has no "Save": it is published, and the question is answered where one comes. */
const publish = async () => {
  await click(button(dialog(), label('publish')));
  if (dialogs() > 1) await click(button(dialog(), label('publish')));
};
/** What a save says of the fields that the offer does not use (the price: offer-price.test.tsx). */
const PLAIN = {
  priceId: null,
  recordTypes: null,
  nextFamily: null,
  title: null,
  description: null,
};
const problem = () => dialog().querySelector('[data-slot="form-problem"]')?.textContent ?? null;
const said = () => page.host.querySelector('[data-slot="page-said"]')?.textContent;
const lastSaved = () => fake.save.mock.calls.at(-1)?.[0] as TrialOfferSaveInput;
const openNew = () => click(button(page.host, label('create')));
const openOffer = (who: string) => click(button(page.host, tx('trialsPage.changeName', { who })));
const scope = (value: string) =>
  click(dialog().querySelector(`input[name="offer-scope"][value="${value}"]`) as HTMLElement);
const planSelect = () => field(dialog(), label('plan'));
/** The select of the label, chosen as a person does. */
const choose = async (control: Element, value: string) => {
  const select = control as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const feature = (key: string) =>
  dialog().querySelector(`[aria-labelledby="offer-feature-${key}"]`) as HTMLElement;

beforeEach(() => {
  stored = [CAMPAIGN, PERSON, OLD];
  retired = [];
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.staffId = 's1';
  // As the server: it knows every version of every offer.
  fake.figures.mockReset().mockImplementation(async () => ({ offers: counted(0) }));
  fake.plans.mockReset().mockImplementation(async () => structuredClone({ plans: PLANS }));
  fake.list
    .mockReset()
    .mockImplementation(async (v: { scope?: string; status?: string; planKey?: string }) =>
      structuredClone({
        offers: stored.filter(
          (o) =>
            (!v.scope || o.scope === v.scope) &&
            (!v.status || o.status === v.status) &&
            (!v.planKey || o.planKey === v.planKey),
        ),
      }),
    );
  fake.save.mockReset().mockImplementation(async (input: TrialOfferSaveInput) => {
    const { id, expectedVersion, ...values } = trialOfferSaveInputSchema.parse(input);
    const issues: { path: string; code: string }[] = [];
    if (values.scope === 'campaign' && !values.code)
      issues.push({ path: 'code', code: 'required' });
    if (values.scope === 'prospect' && !values.email) {
      issues.push({ path: 'email', code: 'required' });
    }
    if (!values.planKey) issues.push({ path: 'planKey', code: 'unknown_plan' });
    if (values.days < 1 || values.days > 90) issues.push({ path: 'days', code: 'out_of_range' });
    for (const [key, value] of Object.entries(values.limits ?? {})) {
      if (value < 0) issues.push({ path: `limits.${key}`, code: 'out_of_range' });
    }
    if (issues.length > 0) throw refusal('VALIDATION', { issues });
    if (retired.includes(values.planKey)) {
      throw refusal('VALIDATION', { issues: [{ path: 'planKey', code: 'plan_retired' }] });
    }
    const current = stored.find((o) => o.id === id);
    if (id !== undefined && current?.version !== expectedVersion) {
      throw refusal('CONFLICT', { reason: 'stale' });
    }
    const others = stored.filter((o) => o.id !== id);
    if (values.code && others.some((o) => o.code === values.code)) {
      throw refusal('CONFLICT', { reason: 'code_taken' });
    }
    if (
      values.scope === 'plan' &&
      (current?.status ?? 'active') === 'active' &&
      others.some(
        (o) => o.scope === 'plan' && o.status === 'active' && o.planKey === values.planKey,
      )
    ) {
      throw refusal('CONFLICT', { reason: 'plan_offer_exists' });
    }
    const next = offer({
      ...(current ?? { uses: 0, createdAt: '2026-12-04T00:00:00.000Z' }),
      ...(values as Partial<TrialOffer>),
      limits: withTrialGuards(values.limits ?? current?.limits ?? {}),
      id: id ?? 'o9',
      version: `${current?.version ?? 'v'}+`,
    });
    stored = [next, ...others];
    return structuredClone(next);
  });
  fake.end.mockReset().mockImplementation(async ({ id }: { id: string }) => {
    const current = stored.find((o) => o.id === id);
    if (!current) throw refusal('NOT_FOUND');
    const next: TrialOffer = { ...current, status: 'ended', version: `${current.version}+` };
    stored = stored.map((o) => (o.id === id ? next : o));
    return structuredClone(next);
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await page?.unmount();
});

describe('the states of the trials page', () => {
  it('loading: names what is loading', async () => {
    fake.list.mockReturnValue(new Promise(() => {}));
    await draw();
    const spoken = [...page.host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
    expect(spoken).toContain(label('loading'));
    expect(page.host.querySelector('table')).toBeNull();
  });

  it('empty: says what an offer is and offers the first one; filtered: offers all', async () => {
    stored = [];
    await draw();
    expect(page.host.textContent).toContain(label('emptyText'));
    await click(button(page.host, label('emptyAction')));
    expect(dialog().textContent).toContain(label('create'));
    await page.unmount();
    stored = [CAMPAIGN];
    await draw('/trials?status=ended');
    expect(page.host.textContent).toContain(label('noMatch'));
    await click(button(page.host, label('showAll')));
    expect(router.state.location.search).toEqual({});
    expect(rowIds()).toEqual(['o1']);
  });

  it('on a phone each cell says what it is, and the buttons of a row wrap', async () => {
    await draw();
    expect(page.host.querySelector('[data-slot="table-box"]')?.className).toContain('flex-col');
    const cells = [...page.host.querySelectorAll<HTMLElement>('tbody td')];
    const bare = cells.filter((cell) => !cell.dataset.label && !cell.querySelector('button'));
    expect(bare.map((cell) => cell.textContent)).toEqual([]);
    const rows = [...page.host.querySelectorAll('td > div')];
    expect(rows.length).toBeGreaterThan(0);
    for (const div of rows) expect(div.className).toContain('flex-wrap');
  });

  it('error: says so, and "Try again" shows the offers', async () => {
    fake.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    expect(page.host.querySelector('[role="alert"]')?.textContent).toContain(label('failed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(page.host.querySelector('[role="alert"]')).toBeNull();
    expect(row('o1')).not.toBeNull();
  });

  it('no permission: says so and asks for no offer', async () => {
    fake.permissions = ['usage.read'];
    await draw();
    expect(page.host.querySelector('[role="alert"]')?.textContent).toBe(tx('pageParts.notAllowed'));
    expect(fake.list).not.toHaveBeenCalled();
    expect(fake.plans).not.toHaveBeenCalled();
    expect(page.host.querySelectorAll('button')).toHaveLength(0);
  });

  it('read-only without plans.write: everything can be read, nothing changed', async () => {
    fake.permissions = ['tenants.read'];
    await draw();
    expect(page.host.textContent).toContain(label('readOnly'));
    expect(buttonsIn(page.host, label('create'))).toHaveLength(0);
    // Read and copy, nothing that changes or ends.
    expect(actions()).toEqual([
      tx('trialsPage.viewName', { who: 'spring-24' }),
      tx('trialsPage.runningName', { who: 'spring-24' }),
      tx('trialsPage.copyName', { who: 'spring-24' }),
      tx('trialsPage.viewName', { who: 'ann@client.test' }),
      tx('trialsPage.runningName', { who: 'ann@client.test' }),
      tx('trialsPage.viewName', { who: tx('trialsPage.everyone', { plan: 'Standard' }) }),
      tx('trialsPage.runningName', { who: tx('trialsPage.everyone', { plan: 'Standard' }) }),
    ]);
    await click(button(page.host, tx('trialsPage.viewName', { who: 'spring-24' })));
    expect(dialog().textContent).toContain(label('readOnly'));
    expect(field(dialog(), named('days')).value).toBe('30');
    for (const control of dialog().querySelectorAll('input, select')) {
      expect(control.matches('fieldset:disabled *')).toBe(true);
    }
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
  });
});

describe('the list', () => {
  it('shows for whom, uses of the most, "no limit", the end with its time zone, the status', async () => {
    await draw();
    expect(rowIds()).toEqual(['o1', 'o2', 'o3']);
    expect(row('o1')?.textContent).toContain(tx('trialsPage.usedOf', { uses: '3', max: '10' }));
    expect(row('o2')?.textContent).toContain(tx('trialsPage.usedNoLimit', { uses: '0' }));
    expect(row('o2')?.textContent).toContain(label('noEnd'));
    const zone = new Intl.DateTimeFormat('en', { hour: '2-digit', timeZoneName: 'short' })
      .formatToParts(new Date(CAMPAIGN.validUntil as string))
      .find((part) => part.type === 'timeZoneName')?.value as string;
    expect(row('o1')?.textContent).toContain(zone);
    expect(row('o3')?.textContent).toContain(tx('trialsPage.everyone', { plan: 'Standard' }));
    expect(row('o3')?.textContent).toContain(tx('trialsPage.statusValue.ended'));
    // Only a running campaign has a link to copy.
    expect(actions()).toEqual([
      tx('trialsPage.changeName', { who: 'spring-24' }),
      tx('trialsPage.runningName', { who: 'spring-24' }),
      tx('trialsPage.copyName', { who: 'spring-24' }),
      tx('trialsPage.endName', { who: 'spring-24' }),
      tx('trialsPage.changeName', { who: 'ann@client.test' }),
      tx('trialsPage.runningName', { who: 'ann@client.test' }),
      tx('trialsPage.endName', { who: 'ann@client.test' }),
      tx('trialsPage.viewName', { who: tx('trialsPage.everyone', { plan: 'Standard' }) }),
      tx('trialsPage.runningName', { who: tx('trialsPage.everyone', { plan: 'Standard' }) }),
    ]);
  });

  it('the numbers come after the list, a zero and a place while they are counted; asked for once', async () => {
    let answer: (value: unknown) => void = () => {};
    fake.figures.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    await draw();
    const numbers = (id: string) =>
      [...(row(id)?.querySelectorAll('[data-figure]') ?? [])].map((cell) => cell.textContent);
    expect(numbers('o1')).toEqual(Array(3).fill(`…${label('figuresLoading')}`));
    answer({
      offers: [
        {
          family: 'o1',
          versions: [{ id: 'o1', signups: 1204, workspaces: 9, paying: 0 }],
          all: { signups: 1204, workspaces: 9, paying: 0 },
        },
      ],
    });
    await settle();
    expect(numbers('o1')).toEqual(['1,204', '9', '0']);
    expect(page.host.textContent).toContain(label('figuresHelp'));
    expect(fake.figures.mock.calls).toEqual([[{}]]);
  });

  it('numbers that fail take nothing away: a dash with the reason, and "Try again"', async () => {
    fake.figures.mockRejectedValueOnce(new Error('down'));
    await draw();
    const cell = () => row('o1')?.querySelector('[data-figure="signups"]')?.textContent;
    expect(cell()).toBe(`–${label('figuresFailed')}`);
    expect(actions()).toContain(tx('trialsPage.changeName', { who: 'spring-24' }));
    expect(accessProblems(page.host)).toEqual([]);
    fake.figures.mockResolvedValue({ offers: counted(2) });
    await click(button(page.host, tx('pageParts.retry')));
    expect(cell()).toBe('2');
    expect(page.host.querySelector('[data-slot="figures-failed"]')).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
    // A later question that fails leaves the numbers, and says that they may be old.
    fake.figures.mockRejectedValueOnce(new Error('down'));
    await act(async () => void page.client.invalidateQueries({ queryKey: ['trials', 'figures'] }));
    await settle();
    expect(cell()).toBe('2');
    expect(page.host.querySelector('[data-slot="figures-failed"]')?.textContent).toContain(
      tx('pageParts.refreshFailed'),
    );
  });

  it('an offer the numbers know nothing of is not "being counted" for ever', async () => {
    fake.figures.mockResolvedValue({ offers: counted(1).filter((one) => one.family !== 'o1') });
    await draw();
    const cell = () => row('o1')?.querySelector('[data-figure="signups"]')?.textContent;
    expect(cell()).toBe(`–${label('figuresFailed')}`);
    fake.figures.mockResolvedValue({ offers: counted(3) });
    await click(button(page.host, tx('pageParts.retry')));
    expect(cell()).toBe('3');
    expect(page.host.querySelector('[data-slot="figures-failed"]')).toBeNull();
  });

  it('expired or used up is shown as that, with no link to copy, also under "Active"', async () => {
    stored = [
      offer({ id: 'o5', code: 'past', validUntil: '2020-01-01T00:00:00.000Z' }),
      offer({ id: 'o6', code: 'full', uses: 10, maxUses: 10 }),
    ];
    await draw('/trials?status=active');
    expect(row('o5')?.textContent).toContain(tx('trialsPage.statusValue.expired'));
    expect(row('o6')?.textContent).toContain(tx('trialsPage.statusValue.usedUp'));
    for (const id of ['o5', 'o6']) {
      expect(row(id)?.textContent).not.toContain(tx('trialsPage.statusValue.active'));
    }
    // Both can still be changed or ended.
    expect(actions()).toEqual(
      ['past', 'full'].flatMap((who) => [
        tx('trialsPage.changeName', { who }),
        tx('trialsPage.runningName', { who }),
        tx('trialsPage.endName', { who }),
      ]),
    );
    expect(fake.list).toHaveBeenLastCalledWith({ status: 'active' });
  });

  it('the state has the boundaries of signup: at the second, and at the most uses', () => {
    const now = Date.parse('2027-01-01T00:00:00.000Z');
    const at = (over: Partial<TrialOffer>) =>
      offerState(offer({ validUntil: null, uses: 0, maxUses: null, ...over }), now);
    expect(at({})).toBe('active');
    expect(at({ validUntil: '2027-01-01T00:00:00.001Z' })).toBe('active');
    expect(at({ validUntil: '2027-01-01T00:00:00.000Z' })).toBe('expired');
    expect(at({ uses: 9, maxUses: 10 })).toBe('active');
    expect(at({ uses: 10, maxUses: 10 })).toBe('usedUp');
    expect(at({ uses: 11, maxUses: 10 })).toBe('usedUp');
    expect(at({ status: 'ended', uses: 10, maxUses: 10 })).toBe('ended');
  });

  it('the filters are kept in the address and asked of the server', async () => {
    await draw();
    await click(pill('scope', 'prospect'));
    expect(router.state.location.search).toEqual({ scope: 'prospect' });
    expect(fake.list).toHaveBeenLastCalledWith({ scope: 'prospect' });
    expect(rowIds()).toEqual(['o2']);
    expect(pill('scope', 'prospect').getAttribute('aria-pressed')).toBe('true');
    await click(pill('status', 'active'));
    await click(pill('plan', 'standard'));
    expect(router.state.location.search).toEqual({
      scope: 'prospect',
      status: 'active',
      plan: 'standard',
    });
    expect(fake.list).toHaveBeenLastCalledWith({
      scope: 'prospect',
      status: 'active',
      planKey: 'standard',
    });
    await click(pill('scope', ''));
    expect(router.state.location.search).toEqual({ status: 'active', plan: 'standard' });
  });

  it('a second filter that is chosen before the page has followed the first keeps both', async () => {
    await draw();
    await act(async () => {
      pill('scope', 'campaign').click();
      pill('status', 'active').click();
    });
    await settle();
    expect(router.state.location.search).toEqual({ scope: 'campaign', status: 'active' });
    expect(rowIds()).toEqual(['o1']);
  });

  it('an address is read; an unknown value is dropped', async () => {
    await draw('/trials?scope=nobody&status=ended&plan=standard');
    expect(fake.list).toHaveBeenLastCalledWith({ status: 'ended', planKey: 'standard' });
    expect(rowIds()).toEqual(['o3']);
    expect(pill('scope', '').getAttribute('aria-pressed')).toBe('true');
    expect(validateTrialsSearch({ scope: 'x', status: 'y', plan: '', other: 1 })).toEqual({});
  });
});

describe('a new offer', () => {
  const save = publish;

  it('each kind has its own field only, and the others are sent as null', async () => {
    await draw();
    await openNew();
    const has = (name: string) =>
      [...dialog().querySelectorAll('label')].some(
        (l) => (l.textContent ?? '').replace(/\*$/, '') === named(name),
      );
    expect([has('code'), has('email')]).toEqual([true, false]);
    await scope('plan');
    expect([has('code'), has('email')]).toEqual([false, false]);
    await scope('prospect');
    expect([has('code'), has('email')]).toEqual([false, true]);
    await type(field(dialog(), named('email')), 'bo@client.test');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '14');
    await save();
    expect(lastSaved()).toEqual({
      scope: 'prospect',
      code: null,
      email: 'bo@client.test',
      planKey: 'pro',
      days: 14,
      cardRequired: false,
      ...TRIAL_DEFAULTS,
      ...PLAIN,
      maxUses: null,
      validUntil: null,
      status: 'active',
    });
    expect(dialogs()).toBe(0);
    expect(said()).toBe(tx('trialsPage.published', { who: 'bo@client.test' }));
    expect(row('o9')?.textContent).toContain('bo@client.test');
  });

  it('a campaign with everything filled in; a retired plan is not offered', async () => {
    await draw();
    await openNew();
    expect([...planSelect().querySelectorAll('option')].map((o) => o.value)).toEqual([
      '',
      'standard',
      'pro',
    ]);
    await type(field(dialog(), named('code')), 'summer');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '21');
    await click(field(dialog(), label('cardRequired')));
    await click(feature('records.pdf'));
    await choose(field(dialog(), label('newLimit')), 'records.count');
    await click(button(dialog(), label('addLimit')));
    const amount = field(dialog(), tx('limitNames.records_count'));
    expect(document.activeElement).toBe(amount);
    await type(amount, '100');
    await type(field(dialog(), named('maxUses')), '5');
    await type(field(dialog(), named('validUntil')), '2027-01-31T18:00');
    await save();
    expect(lastSaved()).toEqual({
      scope: 'campaign',
      code: 'summer',
      email: null,
      planKey: 'pro',
      days: 21,
      cardRequired: true,
      featuresOff: ['domains.custom', 'records.pdf'],
      limits: { ...TRIAL_DEFAULTS.limits, 'records.count': 100 },
      ...PLAIN,
      maxUses: 5,
      validUntil: new Date('2027-01-31T18:00').toISOString(),
      status: 'active',
    });
  });

  it('starts with what the server holds back by default in a trial, shown and changeable', async () => {
    const sql = readFileSync('packages/db/migrations/platform/0640_billing_plans.sql', 'utf8');
    const column = (name: string) =>
      new RegExp(`^  ${name} \\S+ not null default '(.*)',$`, 'm').exec(sql)?.[1] ?? '';
    expect(JSON.parse(column('limits'))).toEqual(TRIAL_DEFAULTS.limits);
    expect(column('features_off')).toBe(`{${TRIAL_DEFAULTS.featuresOff.join(',')}}`);
    await draw();
    await openNew();
    expect(feature('domains.custom').getAttribute('aria-checked')).toBe('true');
    expect(field(dialog(), tx('limitNames.email_external')).value).toBe('0');
    expect(field(dialog(), tx('limitNames.ai_tokens_month')).value).toBe('200000');
    await click(feature('domains.custom'));
    await click(
      button(dialog(), tx('trialsPage.removeLimit', { name: tx('limitNames.email_external') })),
    );
    await type(field(dialog(), named('code')), 'open');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '7');
    await save();
    const { 'email.external': _, ...rest } = TRIAL_DEFAULTS.limits;
    expect(lastSaved()).toMatchObject({ featuresOff: [] });
    expect(lastSaved().limits).toEqual(rest);
  });

  it('says that a guard that is not in the list is set to its default by a save', async () => {
    const told = (...keys: string[]) =>
      tx('trialsPage.guardsFilled', {
        limits: keys
          .map((key) => {
            const amount = new Intl.NumberFormat('en').format(TRIAL_DEFAULTS.limits[key] ?? -1);
            return `${tx(`limitNames.${key.replaceAll('.', '_')}`)}: ${amount}`;
          })
          .join(', '),
      });
    const toAdd = () => field(dialog(), label('newLimit'));
    const help = () => {
      const id = toAdd().getAttribute('aria-describedby');
      return id ? dialog().querySelector(`[id="${id}"]`)?.textContent : undefined;
    };
    const remove = (key: string) =>
      click(button(dialog(), tx('trialsPage.removeLimit', { name: tx(`limitNames.${key}`) })));
    await draw();
    await openNew();
    expect(help()).toBeUndefined();
    await remove('ai_tokens_month');
    // The focus is on the control that carries it, so a screen reader says it at once.
    expect(document.activeElement).toBe(toAdd());
    expect(help()).toBe(told('ai.tokens_month'));
    await remove('email_external');
    expect(help()).toBe(told('email.external', 'ai.tokens_month'));
    await choose(toAdd(), 'email.external');
    await click(button(dialog(), label('addLimit')));
    await type(field(dialog(), tx('limitNames.email_external')), '20');
    expect(help()).toBe(told('ai.tokens_month'));
    await type(field(dialog(), named('code')), 'open');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '7');
    await save();
    // What was said is what the offer has when it is opened again.
    await openOffer('open');
    expect(field(dialog(), tx('limitNames.ai_tokens_month')).value).toBe('200000');
    expect(field(dialog(), tx('limitNames.email_external')).value).toBe('20');
    expect(help()).toBeUndefined();
  });

  it('an old offer without the guards says so where it can be saved, and only there', async () => {
    const start = tx('trialsPage.guardsFilled', { limits: '' }).slice(0, 30);
    await draw();
    await openOffer('spring-24');
    expect(dialog().textContent).toContain(start);
    await page.unmount();
    fake.permissions = ['tenants.read'];
    await draw();
    await click(button(page.host, tx('trialsPage.viewName', { who: 'spring-24' })));
    expect(dialog().textContent).not.toContain(start);
  });

  it('says at a limit what 0 and no value do where that is known, as the page of a plan does', async () => {
    await draw();
    await openOffer('spring-24');
    const helpOf = (key: string) => {
      const { id } = field(dialog(), tx(`limitNames.${key}`));
      return dialog().querySelector(`[id="${id}-help"]`)?.textContent;
    };
    expect(helpOf('records_count')).toBe(tx('limitZero.helpNoLimit'));
    await choose(field(dialog(), label('newLimit')), 'email.external');
    await click(button(dialog(), label('addLimit')));
    // What holds without a value is not known here.
    expect(helpOf('email_external')).toBeUndefined();
  });

  it('plans that could not be loaded are asked for again when the drawer opens', async () => {
    fake.plans.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await draw();
    expect(fake.plans).toHaveBeenCalledTimes(1);
    await openNew();
    expect(fake.plans).toHaveBeenCalledTimes(2);
    expect([...planSelect().querySelectorAll('option')].map((o) => o.value)).toEqual([
      '',
      'standard',
      'pro',
    ]);
  });

  it('is in a list whose first read began before the save and answers after it', async () => {
    await draw();
    let answer: () => void = () => {};
    fake.list.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve({ offers: [CAMPAIGN] });
      }),
    );
    await click(pill('scope', 'campaign'));
    await openNew();
    await type(field(dialog(), named('code')), 'summer');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '14');
    await save();
    expect(said()).toBe(tx('trialsPage.published', { who: 'summer' }));
    answer();
    await settle();
    expect(rowIds()).toEqual(['o9', 'o1']);
  });

  const saveDays = async (days: string) => {
    await openNew();
    await type(field(dialog(), named('code')), `days-${days}`);
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), days);
    await save();
  };

  it('days 1 and 90 are taken', async () => {
    await draw();
    for (const days of ['1', '90']) {
      await saveDays(days);
      expect(dialogs(), days).toBe(0);
    }
  });

  it('days 0 and 91 are refused at the field', async () => {
    await draw();
    for (const days of ['0', '91']) {
      await saveDays(days);
      expect(dialogs(), days).toBe(1);
      const control = field(dialog(), named('days'));
      expect(refusalAt(control)).toBe(tx('trialsPage.issue.days.out_of_range'));
      expect(document.activeElement).toBe(control);
      await press('Escape');
      await click(button(dialog(), tx('pageParts.discard')));
    }
  });

  it('what is no number or a moment typed in part is said, and nothing is sent', async () => {
    await draw();
    await openNew();
    await type(field(dialog(), named('maxUses')), 'many');
    const until = field(dialog(), named('validUntil'));
    Object.defineProperty(until, 'validity', { value: { badInput: true } });
    await save();
    expect(refusalAt(field(dialog(), named('days')))).toBe(tx('pageParts.issue.required'));
    expect(refusalAt(field(dialog(), named('maxUses')))).toBe(tx('pageParts.issue.not_whole'));
    expect(refusalAt(until)).toBe(tx('trialsPage.issue.invalid_date'));
    expect(fake.save).not.toHaveBeenCalled();
  });

  it.each([
    ['code_taken', 'campaign', () => named('code')],
    ['plan_offer_exists', 'plan', () => label('plan')],
  ])('%s: said at its field, and what was typed stays', async (reason, kind, at) => {
    stored = [CAMPAIGN, offer({ id: 'o4', scope: 'plan', code: null, planKey: 'pro' })];
    await draw();
    await openNew();
    await scope(kind);
    if (kind === 'campaign') await type(field(dialog(), named('code')), 'spring-24');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '14');
    await save();
    expect(refusalAt(field(dialog(), at()))).toBe(tx(`trialsPage.issue.${reason}`));
    expect(field(dialog(), named('days')).value).toBe('14');
  });

  it('another kind is another form: the refusal of the first one goes', async () => {
    await draw();
    await openNew();
    await save();
    expect(problem()).toBe(tx('pageParts.issue.check'));
    await scope('plan');
    expect(problem()).toBeNull();
    expect(refusalAt(field(dialog(), named('days')))).toBeUndefined();
  });

  it('plan_retired: said at the plan', async () => {
    retired = ['pro'];
    await draw();
    await openNew();
    await type(field(dialog(), named('code')), 'late');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '14');
    await save();
    expect(refusalAt(planSelect())).toBe(tx('trialsPage.issue.plan_retired'));
  });

  it('a refusal of something the form does not draw is said at its top', async () => {
    fake.save.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'scope', code: 'immutable' }] }),
    );
    await draw();
    await openOffer('spring-24');
    await click(button(dialog(), 'Save'));
    expect(problem()).toContain(tx('trialsPage.issue.immutable'));
  });
});

describe('a change of an offer', () => {
  it('sends every field with the version; untouched ones as they were', async () => {
    await draw();
    await openOffer('spring-24');
    expect(field(dialog(), named('validUntil')).value).toBe(localInput(CAMPAIGN.validUntil));
    const radios = dialog().querySelectorAll('input[name="offer-scope"]');
    for (const radio of radios) expect(radio.matches('fieldset:disabled *')).toBe(true);
    await type(field(dialog(), named('days')), '45');
    await save();
    expect(lastSaved()).toEqual({
      id: 'o1',
      expectedVersion: 'v1',
      scope: 'campaign',
      code: 'spring-24',
      email: null,
      planKey: 'pro',
      days: 45,
      cardRequired: false,
      featuresOff: ['records.csv'],
      limits: { 'made.up_key': 7, 'records.count': 500 },
      ...PLAIN,
      maxUses: 10,
      validUntil: CAMPAIGN.validUntil,
    });
    // The next change starts from the answer.
    await openOffer('spring-24');
    await type(field(dialog(), named('maxUses')), '');
    await type(field(dialog(), named('validUntil')), '');
    await save();
    expect(lastSaved()).toMatchObject({
      expectedVersion: 'v1+',
      maxUses: null,
      validUntil: null,
    });
    expect(row('o1')?.textContent).toContain(tx('trialsPage.usedNoLimit', { uses: '3' }));
  });

  it('the end is shown and typed in the time of the browser, and sent as the moment it is', async () => {
    // 5 hours behind UTC in winter, 4 in summer.
    vi.stubEnv('TZ', 'America/New_York');
    stored = [offer({ validUntil: '2099-01-31T17:00:30.000Z' })];
    await draw();
    await openOffer('spring-24');
    const until = () => field(dialog(), named('validUntil'));
    expect(until().value).toBe('2099-01-31T12:00');
    await save();
    expect(lastSaved().validUntil).toBe('2099-01-31T17:00:30.000Z');
    await openOffer('spring-24');
    await type(until(), '2099-07-01T09:00');
    await save();
    expect(lastSaved().validUntil).toBe('2099-07-01T13:00:00.000Z');
  });

  it('a limit that is removed or typed keeps what was typed in the other rows', async () => {
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), tx('limitNames.records_count')), '900');
    await click(button(dialog(), tx('trialsPage.removeLimit', { name: 'made.up_key' })));
    // The button is gone: the focus is where the next limit is chosen.
    expect(document.activeElement).toBe(field(dialog(), label('newLimit')));
    expect(field(dialog(), tx('limitNames.records_count')).value).toBe('900');
    await save();
    expect(lastSaved().limits).toEqual({ 'records.count': 900 });
  });

  it('a refused limit is said at its row', async () => {
    await draw();
    await openOffer('spring-24');
    const amount = field(dialog(), tx('limitNames.records_count'));
    await type(amount, '-1');
    await save();
    expect(refusalAt(amount)).toBe(tx('pageParts.issue.out_of_range'));
    expect(document.activeElement).toBe(amount);
  });

  it('stale: an open form keeps its version, so a colleague is never overwritten', async () => {
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '45');
    // A colleague saves, and the page behind the form reads the list again.
    const theirs = { ...CAMPAIGN, days: 60, maxUses: 99, version: 'v2' };
    stored = [theirs, PERSON, OLD];
    await act(async () => {
      await page.client.invalidateQueries({ queryKey: offersQuery({}).queryKey });
    });
    await settle();
    expect(row('o1')?.textContent).toContain('99');
    await save();
    expect(fake.save.mock.calls[0]?.[0]).toMatchObject({ expectedVersion: 'v1', maxUses: 10 });
    expect(problem()).toContain(tx('pageParts.issue.stale'));
    expect(stored.find((o) => o.id === 'o1')).toEqual(theirs);
    // What was typed stays, with theirs named; what was not typed is the newest.
    const days = field(dialog(), named('days'));
    expect(days.value).toBe('45');
    expect(dialog().querySelector(`#${days.id}-help`)?.textContent).toContain(
      tx('pageParts.newest', { value: '60' }),
    );
    expect(field(dialog(), named('maxUses')).value).toBe('99');
    await save();
    expect(lastSaved()).toMatchObject({ days: 45, maxUses: 99, expectedVersion: 'v2' });
    expect(dialogs()).toBe(0);
  });

  it('stale: "Take the newest values" drops what was typed, and the next save is on theirs', async () => {
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '45');
    stored = [{ ...CAMPAIGN, days: 60, version: 'v2' }, PERSON, OLD];
    await save();
    await click(button(dialog(), tx('pageParts.takeNewest')));
    expect(field(dialog(), named('days')).value).toBe('60');
    expect(problem()).toBeNull();
    await save();
    expect(lastSaved()).toMatchObject({ days: 60, expectedVersion: 'v2' });
  });

  it('a save that makes a version: it takes the place of the one before, and the next save is on it', async () => {
    const first = { ...CAMPAIGN, family: 'o1', offered: true };
    const second = { ...first, id: 'o1b', days: 45, version: 'w1' };
    stored = [first, PERSON, OLD];
    fake.save.mockImplementationOnce(async () => {
      stored = [second, { ...first, offered: false }, PERSON, OLD];
      return structuredClone(second);
    });
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '45');
    await save();
    expect(dialogs()).toBe(0);
    for (const read of ['the answer', 'the list, read again']) {
      expect(row('o1'), read).toBeNull();
      expect(row('o1b')?.textContent, read).toContain('45');
      await act(async () => {
        await page.client.invalidateQueries({ queryKey: offersQuery({}).queryKey });
      });
      await settle();
    }
    await openOffer('spring-24');
    await type(field(dialog(), named('maxUses')), '20');
    await save();
    expect(lastSaved()).toMatchObject({ id: 'o1b', expectedVersion: 'w1', maxUses: 20 });
  });

  it('stale because a colleague made a version: theirs is the newest, and the next save is on it', async () => {
    const first = { ...CAMPAIGN, family: 'o1', offered: true };
    stored = [first, PERSON, OLD];
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '45');
    stored = [
      { ...first, id: 'o1b', days: 60, version: 'w1' },
      { ...first, offered: false, version: 'v2' },
      PERSON,
      OLD,
    ];
    await save();
    expect(problem()).toContain(tx('pageParts.issue.stale'));
    const days = field(dialog(), named('days'));
    expect(days.value).toBe('45');
    expect(dialog().querySelector(`#${days.id}-help`)?.textContent).toContain(
      tx('pageParts.newest', { value: '60' }),
    );
    await click(button(dialog(), tx('pageParts.takeNewest')));
    await type(field(dialog(), named('maxUses')), '20');
    fake.save.mockImplementationOnce(async () => structuredClone(stored[0] as TrialOffer));
    await save();
    expect(lastSaved()).toMatchObject({ id: 'o1b', expectedVersion: 'w1', days: 60, maxUses: 20 });
  });

  it('stale because a colleague ended it: it can then only be read', async () => {
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '45');
    stored = [{ ...CAMPAIGN, status: 'ended', version: 'v2' }];
    await save();
    expect(dialog().textContent).toContain(label('endedReadOnly'));
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
    expect(problem()).toContain(tx('pageParts.issue.stale'));
  });

  it('an ended offer can be read, not changed', async () => {
    await draw();
    const who = tx('trialsPage.everyone', { plan: 'Standard' });
    await click(button(page.host, tx('trialsPage.viewName', { who })));
    expect(dialog().textContent).toContain(label('endedReadOnly'));
    expect(field(dialog(), named('days')).value).toBe('30');
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
  });

  it('sends one save, also when Save is pressed again while it runs', async () => {
    fake.save.mockReturnValueOnce(new Promise(() => {}));
    await draw();
    await openOffer('spring-24');
    await act(async () => {
      button(dialog(), 'Save').click();
      button(dialog(), 'Save').click();
    });
    await settle();
    await save();
    await press('Escape');
    expect(fake.save).toHaveBeenCalledTimes(1);
    expect(dialogs()).toBe(1);
  });
});

describe('the signup link', () => {
  it('is on app. of the same domain, with the port and the plan', () => {
    const at = (hostname: string, port = '') => ({ protocol: 'https:', hostname, port });
    expect(signupLink('spring-24', 'pro', at('admin.example.com'))).toBe(
      'https://app.example.com/signup?offer=spring-24&plan=pro',
    );
    expect(signupLink('a1', 'x_y', at('admin.localhost', '3001'))).toBe(
      'https://app.localhost:3001/signup?offer=a1&plan=x_y',
    );
    expect(signupLink('a1', 'pro', at('localhost', '3001'))).toBe('/signup?offer=a1&plan=pro');
  });

  it('copying says so through role=status, and a refusing browser is said too', async () => {
    const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    await draw();
    const copy = button(page.host, tx('trialsPage.copyName', { who: 'spring-24' }));
    vi.stubGlobal('location', { protocol: 'https:', hostname: 'admin.example.com', port: '' });
    try {
      await click(copy);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(write).toHaveBeenLastCalledWith(
      'https://app.example.com/signup?offer=spring-24&plan=pro',
    );
    const status = page.host.querySelector('[data-slot="page-said"]');
    expect(status?.getAttribute('role')).toBe('status');
    expect(said()).toBe(tx('trialsPage.copied', { code: 'spring-24' }));
    // On a host that is not `admin.` only the path is known, and the page says so.
    await click(copy);
    const link = signupLink('spring-24', 'pro', window.location);
    expect(link).toBe('/signup?offer=spring-24&plan=pro');
    expect(write).toHaveBeenLastCalledWith(link);
    expect(said()).toBe(tx('trialsPage.copiedPath', { code: 'spring-24' }));
    write.mockRejectedValue(new Error('not allowed'));
    await click(copy);
    expect(said()).toBe(tx('trialsPage.copyFailed', { code: 'spring-24' }));
    expect(page.host.querySelector('[data-slot="link-by-hand"]')?.textContent).toBe(link);
    // Something else is begun: nothing of the copy stays.
    await openNew();
    expect(said()).toBe('');
    expect(page.host.querySelector('[data-slot="link-by-hand"]')).toBeNull();
  });

  it('a late answer of the clipboard says nothing over what was begun since', async () => {
    let answer: () => void = () => {};
    vi.spyOn(navigator.clipboard, 'writeText').mockReturnValue(
      new Promise<void>((resolve) => {
        answer = resolve;
      }),
    );
    await draw();
    await click(button(page.host, tx('trialsPage.copyName', { who: 'spring-24' })));
    await openNew();
    answer();
    await settle();
    expect(said()).toBe('');
  });
});

describe('the end of an offer', () => {
  const endOf = (who: string) => button(page.host, tx('trialsPage.endName', { who }));

  it('asks first; "Cancel" ends nothing', async () => {
    await draw();
    await click(endOf('spring-24'));
    expect(dialog().textContent).toContain(label('endText'));
    await click(button(dialog(), 'Cancel'));
    expect(fake.end).not.toHaveBeenCalled();
    expect(dialogs()).toBe(0);
  });

  it('the drawer and the question are drawn beside each other under keys of their own', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    await draw();
    await openOffer('spring-24');
    await press('Escape');
    await click(endOf('spring-24'));
    expect(dialog().textContent).toContain(label('endText'));
    const told = errors.mock.calls.map((call) => String(call[0]));
    expect(told.filter((text) => text.includes('same key'))).toEqual([]);
  });

  it('ends it, says so, and the offer can then only be read', async () => {
    await draw();
    await click(endOf('spring-24'));
    await click(button(dialog(), label('end')));
    expect(fake.end).toHaveBeenCalledWith({ id: 'o1' });
    expect(dialogs()).toBe(0);
    expect(said()).toBe(tx('trialsPage.ended', { who: 'spring-24' }));
    expect(row('o1')?.textContent).toContain(tx('trialsPage.statusValue.ended'));
    expect(button(page.host, tx('trialsPage.viewName', { who: 'spring-24' }))).toBeDefined();
    // The button that opened the question is gone: the title has the focus.
    expect(document.activeElement).toBe(page.host.querySelector('h1'));
  });

  it('a list read before the end that answers after it does not make the offer active again', async () => {
    await draw();
    let answer: () => void = () => {};
    fake.list.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve({ offers: [CAMPAIGN, PERSON, OLD] });
      }),
    );
    await act(async () => {
      void page.client.invalidateQueries({ queryKey: offersQuery({}).queryKey });
    });
    await click(endOf('spring-24'));
    await click(button(dialog(), label('end')));
    answer();
    await settle();
    expect(said()).toBe(tx('trialsPage.ended', { who: 'spring-24' }));
    expect(row('o1')?.textContent).toContain(tx('trialsPage.statusValue.ended'));
  });

  it('sends one call; a refusal is said in the question, and the next opening is clean', async () => {
    let refuse: (error: Error) => void = () => {};
    fake.end.mockReturnValueOnce(
      new Promise((_, reject) => {
        refuse = reject;
      }),
    );
    await draw();
    await click(endOf('spring-24'));
    await act(async () => {
      button(dialog(), label('end')).click();
      button(dialog(), label('end')).click();
    });
    await settle();
    expect(fake.end).toHaveBeenCalledTimes(1);
    refuse(refusal('NOT_FOUND'));
    await settle();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('pageParts.issue.not_found'),
    );
    expect(said()).toBe('');
    await click(button(dialog(), 'Cancel'));
    await click(endOf('spring-24'));
    expect(dialog().querySelector('[role="alert"]')).toBeNull();
  });
});

describe('a second try after a refusal', () => {
  it('sends the end of an offer once, however often it is clicked', async () => {
    fake.end.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await draw();
    await click(button(page.host, tx('trialsPage.endName', { who: 'spring-24' })));
    await click(button(dialog(), label('end')));
    expect(dialog().querySelector('[role="alert"]')).not.toBeNull();
    fake.end.mockReturnValue(new Promise(() => {}));
    for (let i = 0; i < 4; i++) {
      await act(async () => button(dialog(), label('end')).click());
    }
    await settle();
    expect(fake.end).toHaveBeenCalledTimes(2);
  });

  it('sends a change once, however often it is clicked', async () => {
    fake.save.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await draw();
    await openOffer('spring-24');
    await save();
    expect(problem()).toBe(tx('pageParts.issue.forbidden'));
    fake.save.mockReturnValue(new Promise(() => {}));
    for (let i = 0; i < 4; i++) await act(async () => button(dialog(), 'Save').click());
    await settle();
    expect(fake.save).toHaveBeenCalledTimes(2);
  });
});

describe('without a pointer', () => {
  /** The new offer is saved, its drawer closed, and the focus back at the button that opened it. */
  const madeFrom = (opener: HTMLElement) => {
    expect(lastSaved()).toMatchObject({ code: 'keys', planKey: 'pro', days: 7 });
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  };

  it('makes an offer and is back at the button', async () => {
    await draw();
    const opener = button(page.host, label('create'));
    await tabTo(opener);
    await press('Enter');
    await tabTo(field(dialog(), named('code')));
    await type(field(dialog(), named('code')), 'keys');
    await tabTo(planSelect());
    // The keys of a select are the browser's.
    await choose(planSelect(), 'pro');
    await tabTo(field(dialog(), named('days')));
    await type(field(dialog(), named('days')), '7');
    await press('Enter');
    madeFrom(opener);
    // The answer of before knows nothing of the new offer: its numbers are asked for again.
    expect(fake.figures).toHaveBeenCalledTimes(2);
    expect(page.host.querySelector('[data-slot="figures-failed"]')).toBeNull();
  });

  // The way from the days to "Save" is long: Tab stops at every feature. So the features are walked
  // in quarters, each from where the one before it ended, and the rest in the case after them.
  it.each([1, 2, 3, 4])('reaches the fields behind the features, quarter %i', async (quarter) => {
    await draw();
    await openNew();
    const boxes = dialog().querySelectorAll<HTMLElement>(
      '[data-field="offer-featuresOff"] [role="checkbox"]',
    );
    expect(boxes.length).toBeGreaterThan(4);
    const stop = (at: number) => {
      if (at === 0) return field(dialog(), named('days'));
      if (at === 4) return field(dialog(), named('maxUses'));
      return boxes[Math.floor((boxes.length * at) / 4)] as HTMLElement;
    };
    stop(quarter - 1).focus();
    await tabTo(stop(quarter));
  });

  it('reaches "Save as draft" from there, and saves with it', async () => {
    await draw();
    const opener = button(page.host, label('create'));
    await openNew();
    await type(field(dialog(), named('code')), 'keys');
    await choose(planSelect(), 'pro');
    await type(field(dialog(), named('days')), '7');
    field(dialog(), named('maxUses')).focus();
    await tabTo(button(dialog(), label('saveDraft')));
    await press('Enter');
    madeFrom(opener);
  });

  it('ends an offer; Escape in the question goes back to its button', async () => {
    stored = [offer({ id: 'o9', code: 'keys' })];
    await draw();
    const end = button(page.host, tx('trialsPage.endName', { who: 'keys' }));
    await tabTo(end);
    await press('Enter');
    await press('Escape');
    expect(document.activeElement).toBe(end);
    await press('Enter');
    await tabTo(button(dialog(), label('end')));
    await press('Enter');
    expect(fake.end).toHaveBeenCalledWith({ id: 'o9' });
    expect(dialogs()).toBe(0);
  });
});

describe('accessProblems finds nothing', () => {
  it('in the list with its filters', async () => {
    await draw();
    expect(rowIds()).toHaveLength(3);
    expect(accessProblems(page.host)).toEqual([]);
  });

  it.each(['campaign', 'plan', 'prospect'])('in the drawer of the kind %s', async (kind) => {
    await draw();
    await openNew();
    await scope(kind);
    await click(button(dialog(), label('addLimit')));
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('in the drawer with a refusal', async () => {
    await draw();
    await openNew();
    await type(field(dialog(), named('days')), '0');
    await publish();
    expect(refusalAt(field(dialog(), named('days')))).toBeDefined();
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('in the question before an offer ends', async () => {
    await draw();
    await click(button(page.host, tx('trialsPage.endName', { who: 'spring-24' })));
    expect(accessProblems(dialog())).toEqual([]);
  });
});

describe('what is not sent', () => {
  const GUARDED = offer({ limits: { ...TRIAL_DEFAULTS.limits, 'records.count': 500 } });

  it('an offer that was not changed: the drawer says so; a change is sent', async () => {
    stored = [GUARDED];
    await draw();
    await openOffer('spring-24');
    await save();
    expect(problem()).toBe(label('issue.nothing'));
    expect(fake.save).not.toHaveBeenCalled();
    await type(field(dialog(), named('days')), '31');
    await save();
    expect(lastSaved()).toMatchObject({ id: 'o1', days: 31 });
  });

  it('an old offer without the guards is: the untouched save fills them in, once', async () => {
    await draw();
    await openOffer('spring-24');
    await save();
    expect(fake.save).toHaveBeenCalledTimes(1);
    expect(stored[0]?.limits).toMatchObject(TRIAL_DEFAULTS.limits);
    await openOffer('spring-24');
    await save();
    expect(problem()).toBe(label('issue.nothing'));
    expect(fake.save).toHaveBeenCalledTimes(1);
  });

  it('an unchanged offer is sent after a save without an answer, which may be stored', async () => {
    stored = [GUARDED];
    await draw();
    await openOffer('spring-24');
    fake.save.mockRejectedValueOnce(new Error('connection reset'));
    await type(field(dialog(), named('days')), '31');
    await save();
    await type(field(dialog(), named('days')), '30');
    await save();
    expect(fake.save).toHaveBeenCalledTimes(2);
  });

  it('what was typed is by now what a colleague saved: the save after stale is sent', async () => {
    stored = [GUARDED];
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '45');
    stored = [{ ...GUARDED, days: 45, version: 'v2' }];
    await save();
    expect(problem()).toContain(tx('pageParts.issue.stale'));
    await save();
    expect(lastSaved()).toMatchObject({ days: 45, expectedVersion: 'v2' });
  });

  it('what one person opened, as somebody else who signed in since in another tab', async () => {
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '31');
    fake.staffId = 's2';
    await save();
    expect(problem()).toBe(tx('pageParts.issue.other_staff'));
    expect(fake.save).not.toHaveBeenCalled();
    fake.staffId = 's1';
    await save();
    expect(fake.save).toHaveBeenCalledTimes(1);
    await click(button(page.host, tx('trialsPage.endName', { who: 'spring-24' })));
    fake.staffId = 's2';
    await click(button(dialog(), label('end')));
    expect(dialog().textContent).toContain(tx('pageParts.issue.other_staff'));
    expect(fake.end).not.toHaveBeenCalled();
  });
});

describe('an answer that comes after another staff member signed in stays out of their list', () => {
  const late = async (call: Mock, send: () => Promise<void>, answer: unknown) => {
    const held = await answeredTooLate({
      client: page.client,
      call,
      answer,
      send,
      key: offersQuery({}).queryKey,
    });
    expect(held.join()).toContain('spring-24');
    expect(held.join()).not.toContain('to-the-first');
  };
  const mine = offer({ code: 'to-the-first' });

  it('of a save', async () => {
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '31');
    await late(fake.save, save, mine);
  });

  it('of an end', async () => {
    await draw();
    await click(button(page.host, tx('trialsPage.endName', { who: 'spring-24' })));
    const end = () => click(button(dialog(), label('end')));
    await late(fake.end, end, mine);
  });

  it('of the newest offer, read after a save that was stale', async () => {
    await draw();
    await openOffer('spring-24');
    await type(field(dialog(), named('days')), '31');
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
    await late(fake.list, save, { offers: [mine] });
  });
});
