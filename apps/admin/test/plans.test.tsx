// `/plans` and `/plans/$planKey` against a fake staff API: the states, a new plan, a change with the
// `version` it was read with and each refusal, the limits and features as the plan's data holds
// them, and the question before a change that workspaces get at once. The fake answers as
// `plans.*` does; what `plans.save` is sent is checked against the contract's own schema.
import { readFileSync } from 'node:fs';
import type { BillingPolicy, Plan, PlanSaveInput } from '@erp/api-contract-admin';
import { planSaveInputSchema } from '@erp/api-contract-admin';
import {
  CONFIG_LIMIT_KEYS,
  type ConfigLimits,
  configLimitsOf,
  FAIR_USE,
  type FairUse,
  fairUseOf,
  INTAKE_LIMITS,
  type IntakeLimits,
  intakeLimitsOf,
  portalRolesPerUserLimit,
  siteLimitsOf,
  voiceDaySecondsOf,
  WORKFLOW_LIMIT_KEYS,
} from '@erp/config';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import {
  KNOWN_LIMIT_KEYS,
  limitDefault,
  limitHelp,
  limitName,
  limitNameKey,
  unsetMeaning,
  unsetValue,
} from '../src/routes/plans/limit-names';
import { planQuery } from '../src/routes/plans/queries';
import {
  accessProblems,
  answeredTooLate,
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

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  /** Who is signed in now, also in another tab of the browser. */
  staffId: 's1',
  list: vi.fn(),
  get: vi.fn(),
  save: vi.fn(),
  setFeature: vi.fn(),
  setLimit: vi.fn(),
  prices: vi.fn(),
  policies: vi.fn(),
  tenantPlans: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    plans: {
      list: fake.list,
      get: fake.get,
      save: fake.save,
      setFeature: fake.setFeature,
      setLimit: fake.setLimit,
      prices: fake.prices,
    },
    billingPolicies: { list: fake.policies },
    tenants: { plans: fake.tenantPlans },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: fake.staffId, permissions: fake.permissions }),
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));

const { PLAN_FEATURES, PlanPage, PlansPage } = await import('../src/routes/plans/page');
const { forgetStaff } = await import('../src/staff-session');

const plan = (over: Partial<Plan>): Plan => ({
  key: 'standard',
  name: 'Standard',
  description: { en: 'For most.', nl: 'Voor de meesten.' },
  status: 'active',
  public: true,
  sort: 1,
  seatMin: 2,
  seatMax: 10,
  billingPolicy: null,
  features: ['core', 'made.up'],
  limits: {
    'datasources.calls_month': 5000,
    'imports.schedules': 3,
    'made.up_key': 7,
    'roles.perUser': 20,
  },
  tenantCount: 3,
  version: 'v1',
  ...over,
});
const STANDARD = plan({});
const QUIET = plan({
  key: 'quiet',
  name: 'Quiet',
  public: false,
  sort: 2,
  features: ['core'],
  limits: {},
  tenantCount: 0,
});

let stored: Plan[];
let page: Awaited<ReturnType<typeof mount>>;

const label = (name: string) => tx(`plansPage.${name}`);
const describedIn = (tag: string) =>
  tx('plansPage.description', {
    language: new Intl.DisplayNames([i18n.language], { type: 'language' }).of(tag),
  });
const find = (key: string): Plan => {
  const found = stored.find((p) => p.key === key);
  if (!found) throw refusal('VALIDATION', { issues: [{ path: 'key', code: 'unknown_plan' }] });
  return found;
};
const keep = (next: Plan): Plan => {
  stored = [...stored.filter((p) => p.key !== next.key), next];
  return structuredClone(next);
};
const drawList = async () => {
  page = await mount(<PlansPage />);
};
const drawPlan = async (key: string) => {
  page = await mount(<PlanPage planKey={key} />);
};
const element = (selector: string): HTMLElement => {
  const found = page.host.querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const limitRow = (key: string) => element(`tr[data-limit="${key}"]`);
const toggle = (feature: string) => element(`[id="feature-${feature}"]`);
const change = (name: string) => button(page.host, tx('plansPage.changeLimit', { name }));
const remove = (name: string) => button(page.host, tx('plansPage.removeLimit', { name }));
const save = () => click(button(dialog(), 'Save'));
const confirm = (name = 'ask.change') => click(button(dialog(), label(name)));
const cancel = () => click(button(dialog(), 'Cancel'));
const problem = () => dialog().querySelector('[data-slot="form-problem"]')?.textContent ?? null;
const said = () => page.host.querySelector('[data-slot="page-said"]')?.textContent;
const lastSaved = () => fake.save.mock.calls.at(-1)?.[0] as PlanSaveInput;
const openContent = () => click(button(page.host, label('changeContent')));
/** The select or input of the label, chosen as a person does. */
const choose = async (control: Element, value: string) => {
  const select = control as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

beforeEach(() => {
  stored = [STANDARD, QUIET];
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.staffId = 's1';
  fake.list.mockReset().mockImplementation(async () => structuredClone({ plans: stored }));
  fake.get
    .mockReset()
    .mockImplementation(async ({ key }: { key: string }) => structuredClone(find(key)));
  fake.policies.mockReset().mockImplementation(async () => ({
    policies: [{ key: 'patient', name: 'Patient' } as BillingPolicy],
  }));
  fake.tenantPlans.mockReset().mockImplementation(async () => ({ plans: [] }));
  // The section "Prices" has its own file, plan-prices.test.tsx: here it has nothing to show.
  fake.prices.mockReset().mockImplementation(async ({ key }: { key: string }) => ({
    key,
    mode: null,
    saleCurrency: null,
    version: 'p1',
    today: null,
    todayProblem: null,
    unnoted: 0,
    lines: [],
  }));
  fake.save.mockReset().mockImplementation(async (input: PlanSaveInput) => {
    const { expectedVersion, ...values } = planSaveInputSchema.parse(input);
    const current = stored.find((p) => p.key === values.key);
    if (expectedVersion === 'new' && current) {
      throw refusal('CONFLICT', { reason: 'plan_exists' });
    }
    if (expectedVersion !== 'new' && current?.version !== expectedVersion) {
      throw refusal('CONFLICT', { reason: 'stale' });
    }
    if (values.seatMax !== null && values.seatMax < values.seatMin) {
      throw refusal('VALIDATION', { issues: [{ path: 'seatMax', code: 'out_of_range' }] });
    }
    if (values.status === 'retired' && (current?.tenantCount ?? 0) > 0) {
      throw refusal('CONFLICT', { reason: 'plan_in_use' });
    }
    const base = current ?? plan({ features: [], limits: {}, tenantCount: 0 });
    return keep({ ...base, ...values, version: `${base.version}+` });
  });
  fake.setFeature
    .mockReset()
    .mockImplementation(async (v: { key: string; feature: string; on: boolean }) => {
      const current = find(v.key);
      const rest = current.features.filter((f) => f !== v.feature);
      return keep({ ...current, features: v.on ? [...rest, v.feature].sort() : rest });
    });
  fake.setLimit
    .mockReset()
    .mockImplementation(async (v: { key: string; limitKey: string; value: number | null }) => {
      if (!/^[a-z][A-Za-z0-9_]*(\.[a-z][A-Za-z0-9_]*)*$/.test(v.limitKey)) {
        throw refusal('VALIDATION', { issues: [{ path: 'limitKey', code: 'invalid_key' }] });
      }
      const current = find(v.key);
      const limits = { ...current.limits };
      if (v.value === null) delete limits[v.limitKey];
      else limits[v.limitKey] = v.value;
      return keep({ ...current, limits });
    });
});
afterEach(async () => {
  await page?.unmount();
});

describe('the states of the plans pages', () => {
  it('loading: names what is loading', async () => {
    fake.list.mockReturnValue(new Promise(() => {}));
    await drawList();
    const spoken = [...page.host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
    expect(spoken).toContain(label('loading'));
    expect(page.host.querySelector('table')).toBeNull();
  });

  it('empty: says what a plan is and offers the first one', async () => {
    stored = [];
    await drawList();
    expect(page.host.textContent).toContain(label('emptyText'));
    await click(button(page.host, label('emptyAction')));
    expect(dialog().textContent).toContain(label('create'));
  });

  it('error: says so, and "Try again" shows the plans', async () => {
    fake.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await drawList();
    expect(element('[role="alert"]').textContent).toContain(label('failed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(page.host.querySelector('[role="alert"]')).toBeNull();
    expect(element('tr[data-plan="standard"]')).not.toBeNull();
  });

  it('the page of one plan, loading: names what is loading and offers no change', async () => {
    fake.get.mockReturnValue(new Promise(() => {}));
    await drawPlan('standard');
    const spoken = [...page.host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
    expect(spoken).toContain(label('loading'));
    expect(page.host.querySelector('table')).toBeNull();
    expect(buttonsIn(page.host, label('changeContent'))).toHaveLength(0);
  });

  it('the page of one plan, error: says so, and "Try again" shows the plan', async () => {
    fake.get.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    await drawPlan('standard');
    expect(element('[role="alert"]').textContent).toContain(label('failed'));
    expect(page.host.textContent).not.toContain(label('notFound'));
    expect(buttonsIn(page.host, label('changeContent'))).toHaveLength(0);
    await click(button(page.host, tx('pageParts.retry')));
    expect(page.host.querySelector('[role="alert"]')).toBeNull();
    expect(element('h1').textContent).toBe('Standard');
    expect(limitRow('roles.perUser')).not.toBeNull();
  });

  it('a plan that does not exist is said in words', async () => {
    await drawPlan('nobody');
    expect(element('[role="alert"]').textContent).toContain(label('notFound'));
  });

  it('no permission: says so and asks for no plan', async () => {
    fake.permissions = ['usage.read'];
    await drawList();
    expect(element('[role="alert"]').textContent).toBe(tx('pageParts.notAllowed'));
    await page.unmount();
    await drawPlan('standard');
    expect(element('[role="alert"]').textContent).toBe(tx('pageParts.notAllowed'));
    expect(fake.list).not.toHaveBeenCalled();
    expect(fake.get).not.toHaveBeenCalled();
  });

  it('read-only without plans.write: everything can be read, nothing changed', async () => {
    fake.permissions = ['tenants.read'];
    await drawList();
    expect(page.host.textContent).toContain(label('readOnly'));
    expect(buttonsIn(page.host, label('create'))).toHaveLength(0);
    await page.unmount();
    await drawPlan('standard');
    expect(page.host.textContent).toContain(label('readOnly'));
    const switches = [...page.host.querySelectorAll<HTMLButtonElement>('[role="switch"]')];
    expect(switches.length).toBeGreaterThan(0);
    for (const s of switches) expect(s.disabled).toBe(true);
    expect(limitRow('roles.perUser').textContent).toContain('20');
    expect(page.host.querySelectorAll('[data-slot="plan-limits"] button')).toHaveLength(0);
    expect(page.host.querySelector('#limit-new')).toBeNull();
    await click(button(page.host, label('viewContent')));
    expect(field(dialog(), label('name')).value).toBe('Standard');
    for (const control of dialog().querySelectorAll('input, textarea, select')) {
      expect(control.matches(':disabled, fieldset:disabled *')).toBe(true);
    }
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('shows no amount in the list, and says on a plan what a price is', async () => {
    await drawList();
    const money = /[€$£]|\b(EUR|USD|GBP)\b/;
    expect(page.host.textContent).not.toMatch(money);
    await page.unmount();
    await drawPlan('standard');
    expect(page.host.textContent).toContain(tx('plansPage.priceNote'));
    expect(element('[data-slot="plan-limits"]').textContent).not.toMatch(money);
    await openContent();
    expect(dialog().textContent).not.toMatch(money);
  });
});

describe('a new plan and a change of one', () => {
  it('is created not public, active, from one seat, with no upper bound', async () => {
    await drawList();
    await click(button(page.host, label('create')));
    expect(field(dialog(), label('seatMin')).value).toBe('1');
    expect(field(dialog(), label('seatMax')).value).toBe('');
    await type(field(dialog(), label('name')), 'Small');
    await type(field(dialog(), label('key')), 'small');
    await type(field(dialog(), describedIn('en')), 'A small one.');
    await save();
    expect(dialogs()).toBe(0);
    expect(lastSaved()).toEqual({
      key: 'small',
      name: 'Small',
      description: { en: 'A small one.' },
      public: false,
      sort: 0,
      seatMin: 1,
      seatMax: null,
      billingPolicy: null,
      nextFamily: null,
      status: 'active',
      expectedVersion: 'new',
    });
    expect(said()).toBe(tx('plansPage.saved', { name: 'Small' }));
    expect(element('tr[data-plan="small"]').textContent).toContain('Small');
    expect(fake.list).toHaveBeenCalledTimes(1);
  });

  it('plan_exists: says it at the key, and what was typed stays', async () => {
    await drawList();
    await click(button(page.host, label('create')));
    await type(field(dialog(), label('name')), 'Again');
    await type(field(dialog(), label('key')), 'standard');
    await save();
    const key = field(dialog(), label('key'));
    expect(refusalAt(key)).toBe(tx('plansPage.issue.plan_exists'));
    expect(document.activeElement).toBe(key);
    expect(field(dialog(), label('name')).value).toBe('Again');
    expect(accessProblems(dialog())).toEqual([]);
    expect(stored.find((p) => p.key === 'standard')?.name).toBe('Standard');
  });

  it('is sent with the version it was read with and a description per language', async () => {
    await drawPlan('standard');
    await openContent();
    expect(field(dialog(), label('key')).disabled).toBe(true);
    expect(field(dialog(), describedIn('nl')).value).toBe('Voor de meesten.');
    await type(field(dialog(), label('name')), 'Usual');
    await type(field(dialog(), describedIn('en')), 'The usual one.');
    await type(field(dialog(), describedIn('ar-XB')), 'Pseudo.');
    await save();
    // Name and texts never ask.
    expect(dialogs()).toBe(0);
    expect(lastSaved()).toMatchObject({
      name: 'Usual',
      description: { en: 'The usual one.', nl: 'Voor de meesten.', 'ar-XB': 'Pseudo.' },
      expectedVersion: 'v1',
    });
    expect(element('h1').textContent).toBe('Usual');
    await openContent();
    await type(field(dialog(), label('sort')), '5');
    await save();
    expect(lastSaved()).toMatchObject({ sort: 5, expectedVersion: 'v1+' });
    expect(fake.tenantPlans).not.toHaveBeenCalled();
  });

  it('a refused description is said at its language', async () => {
    fake.save.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'description.nl', code: 'too_long' }] }),
    );
    await drawPlan('quiet');
    await openContent();
    await type(field(dialog(), describedIn('nl')), 'Lang.');
    await save();
    expect(refusalAt(field(dialog(), describedIn('nl')))).toBe(tx('pageParts.issue.too_long'));
  });

  it('stale: overwrites nothing, keeps what was typed and shows the newest', async () => {
    await drawPlan('standard');
    await openContent();
    await type(field(dialog(), label('name')), 'Mine');
    keep({ ...STANDARD, name: 'Theirs', sort: 9, version: 'v2' });
    await save();
    await settle();
    expect(problem()).toContain(tx('pageParts.issue.stale'));
    expect(stored.find((p) => p.key === 'standard')?.name).toBe('Theirs');
    expect(field(dialog(), label('name')).value).toBe('Mine');
    expect(field(dialog(), label('sort')).value).toBe('9');
    expect(dialog().textContent).toContain(tx('pageParts.newest', { value: 'Theirs' }));
    await save();
    expect(lastSaved()).toMatchObject({ name: 'Mine', sort: 9, expectedVersion: 'v2' });
    expect(dialogs()).toBe(0);
  });

  it('stale twice: a typed value that equalled the first newest one stays typed', async () => {
    await drawPlan('standard');
    await openContent();
    await type(field(dialog(), label('name')), 'Mine');
    keep({ ...STANDARD, name: 'Mine', version: 'v2' });
    await save();
    keep({ ...STANDARD, name: 'Theirs', version: 'v3' });
    await save();
    expect(problem()).toContain(tx('pageParts.issue.stale'));
    expect(field(dialog(), label('name')).value).toBe('Mine');
    expect(dialog().textContent).toContain(tx('pageParts.newest', { value: 'Theirs' }));
    await save();
    expect(lastSaved()).toMatchObject({ name: 'Mine', expectedVersion: 'v3' });
  });

  it('stale: "Take the newest values" gives up what was typed, and sends nothing', async () => {
    await drawPlan('standard');
    await openContent();
    await type(field(dialog(), label('name')), 'Mine');
    keep({ ...STANDARD, name: 'Theirs', sort: 9, version: 'v2' });
    await save();
    await click(button(dialog(), tx('pageParts.takeNewest')));
    expect(field(dialog(), label('name')).value).toBe('Theirs');
    expect(field(dialog(), label('sort')).value).toBe('9');
    expect(problem()).toBeNull();
    expect(fake.save).toHaveBeenCalledTimes(1);
    expect(find('standard').name).toBe('Theirs');
  });

  it('a change makes the plan names of the customer pages read again', async () => {
    await drawPlan('quiet');
    page.client.setQueryData(['tenants', 'plans'], { plans: [{ key: 'quiet', name: 'Quiet' }] });
    await openContent();
    await type(field(dialog(), label('name')), 'Silent');
    await save();
    expect(page.client.getQueryState(['tenants', 'plans'])?.isInvalidated).toBe(true);
  });

  it.each(['save', 'setLimit'] as const)(
    'what `%s` answers after the session ended goes into no cache',
    async (call) => {
      await drawPlan('quiet');
      // Everything the cache ever holds: the page may read the plan again right after.
      const held: (string | undefined)[] = [];
      page.client
        .getQueryCache()
        .subscribe(({ query }) => held.push(JSON.stringify(query.state.data)));
      fake[call].mockImplementationOnce(async () => {
        forgetStaff(page.client);
        return { ...find('quiet'), name: 'Answered to the first' };
      });
      if (call === 'save') {
        await openContent();
        await type(field(dialog(), label('name')), 'Silent');
        await save();
      } else {
        await choose(field(page.host, label('newLimit')), 'workflows.active');
        await type(field(page.host, label('value')), '4');
        await click(button(page.host, label('addLimit')));
      }
      expect(fake[call]).toHaveBeenCalledTimes(1);
      expect(held.filter((data) => data?.includes('Answered to the first'))).toEqual([]);
    },
  );

  it.each([
    ['a feature', 'setFeature'],
    ['a limit', 'setLimit'],
  ] as const)(
    'an answer for %s with a newer version leaves the open form its own',
    async (_, call) => {
      // Every write answers the whole plan with its version of now, a colleague's edit included.
      stored = [plan({ tenantCount: 0 })];
      let answer = () => {};
      fake[call].mockImplementationOnce(async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
        return structuredClone(find('standard'));
      });
      await drawPlan('standard');
      await click(call === 'setFeature' ? toggle('design.packs') : remove('Roles per user'));
      await openContent();
      await type(field(dialog(), label('sort')), '5');
      keep({ ...find('standard'), name: 'Theirs', version: 'v2' });
      answer();
      await settle();
      // The page has the newer plan; the form still holds the values and the version it began with.
      expect(element('h1').textContent).toBe('Theirs');
      expect(field(dialog(), label('name')).value).toBe('Standard');
      await save();
      expect(lastSaved()).toMatchObject({ name: 'Standard', sort: 5, expectedVersion: 'v1' });
      expect(problem()).toContain(tx('pageParts.issue.stale'));
      expect(find('standard')).toMatchObject({ name: 'Theirs', sort: 1 });
      await save();
      expect(lastSaved()).toMatchObject({ name: 'Theirs', sort: 5, expectedVersion: 'v2' });
    },
  );

  it('stale: the newest policy is said by its name, or as the default one', async () => {
    await drawPlan('standard');
    await openContent();
    await choose(field(dialog(), label('billingPolicy')), 'patient');
    keep({ ...STANDARD, billingPolicy: 'gone', version: 'v2' });
    await save();
    await confirm();
    expect(dialog().textContent).toContain(tx('pageParts.newest', { value: 'gone' }));
    keep({ ...STANDARD, billingPolicy: null, version: 'v3' });
    await save();
    await confirm();
    expect(dialog().textContent).toContain(
      tx('pageParts.newest', { value: label('defaultPolicy') }),
    );
    expect(field(dialog(), label('billingPolicy')).value).toBe('patient');
  });

  it('a language tag that the browser refuses is shown as it is', async () => {
    // `plans.save` takes this tag; `Intl.DisplayNames` throws on it.
    stored = [plan({ description: { 'abc-12345678-1': 'Odd.' } })];
    await drawPlan('standard');
    await openContent();
    const odd = tx('plansPage.description', { language: 'abc-12345678-1' });
    expect(field(dialog(), odd).value).toBe('Odd.');
  });

  it('least seats above most is refused at "most seats"', async () => {
    await drawPlan('quiet');
    await openContent();
    await type(field(dialog(), label('seatMin')), '20');
    await save();
    const most = field(dialog(), label('seatMax'));
    expect(refusalAt(most)).toBe(tx('plansPage.issue.seatMax.out_of_range'));
    expect(document.activeElement).toBe(most);
  });

  it('retiring a plan in use is refused with plan_in_use, said in words', async () => {
    await drawPlan('standard');
    await openContent();
    await choose(field(dialog(), label('status')), 'retired');
    await save();
    expect(fake.save).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain(tx('plansPage.ask.live', { count: 3 }));
    await confirm('ask.retire');
    expect(dialogs()).toBe(1);
    expect(problem()).toContain(tx('plansPage.issue.plan_in_use'));
    expect(stored.find((p) => p.key === 'standard')?.status).toBe('active');
  });
});

describe('the limits and features of a plan', () => {
  it('shows every limit the plan holds, by name or by key', async () => {
    await drawPlan('standard');
    for (const [key, name, value] of [
      ['datasources.calls_month', 'Calls to outside systems per month', '5,000'],
      ['imports.schedules', 'Scheduled imports', '3'],
      ['roles.perUser', 'Roles per user', '20'],
      ['made.up_key', 'made.up_key', '7'],
    ] as const) {
      expect(limitRow(key).querySelector('th span')?.textContent).toBe(name);
      expect(limitRow(key).querySelector('td')?.textContent).toBe(value);
    }
  });

  it('a limit nobody knows can be changed, to 0 too, and removed; a negative one is refused', async () => {
    await drawPlan('standard');
    await click(change('made.up_key'));
    const input = () => field(page.host, tx('plansPage.valueOf', { name: 'made.up_key' }));
    await type(input(), '-1');
    await click(button(limitRow('made.up_key'), 'Save'));
    expect(refusalAt(input())).toBe(tx('plansPage.issue.value.out_of_range'));
    expect(dialogs()).toBe(0);
    expect(accessProblems(page.host)).toEqual([]);
    await type(input(), '0');
    await click(button(limitRow('made.up_key'), 'Save'));
    await confirm();
    expect(fake.setLimit).toHaveBeenLastCalledWith({
      key: 'standard',
      limitKey: 'made.up_key',
      value: 0,
    });
    expect(limitRow('made.up_key').querySelector('td')?.textContent).toBe('0');
    await click(remove('made.up_key'));
    await confirm();
    expect(fake.setLimit).toHaveBeenLastCalledWith({
      key: 'standard',
      limitKey: 'made.up_key',
      value: null,
    });
    expect(page.host.querySelector('tr[data-limit="made.up_key"]')).toBeNull();
  });

  it('adds a known limit and a typed one; a wrong name is said at its field', async () => {
    await drawPlan('quiet');
    expect(page.host.textContent).toContain(label('noLimitsTitle'));
    const add = () => click(button(page.host, label('addLimit')));
    await choose(field(page.host, label('newLimit')), 'workflows.active');
    await type(field(page.host, label('value')), '4');
    await add();
    expect(limitRow('workflows.active').textContent).toContain(
      tx(limitNameKey('workflows.active')),
    );
    await choose(field(page.host, label('newLimit')), '');
    await type(field(page.host, label('limitKey')), 'Wrong Key');
    await type(field(page.host, label('value')), '1');
    await add();
    expect(refusalAt(field(page.host, label('limitKey')))).toBe(
      tx('plansPage.issue.limitKey.invalid_key'),
    );
    await type(field(page.host, label('limitKey')), 'own.key');
    await type(field(page.host, label('value')), '-5');
    await add();
    expect(refusalAt(field(page.host, label('value')))).toBe(
      tx('plansPage.issue.value.out_of_range'),
    );
    await type(field(page.host, label('value')), '5');
    await add();
    expect(limitRow('own.key').textContent).toContain('5');
    expect(fake.setLimit).toHaveBeenCalledTimes(3);
  });

  it('a 0 is shown as 0 for every limit, and the field says what holds without a value', async () => {
    stored = [
      plan({
        limits: {
          'ai.tokens_month': 0,
          'email.external': 0,
          'made.up_key': 0,
          'roles.perUser': 20,
          'workflows.active': 0,
        },
        tenantCount: 0,
      }),
    ];
    await drawPlan('standard');
    const shown = (key: string) => limitRow(key).querySelector('td')?.textContent;
    expect(shown('ai.tokens_month')).toBe('0');
    expect(shown('workflows.active')).toBe('0');
    expect(shown('email.external')).toBe('0');
    expect(shown('made.up_key')).toBe('0');
    expect(shown('roles.perUser')).toBe('20');

    const helpOf = (control: Element) =>
      document.getElementById(`${control.id}-help`)?.textContent ?? null;
    await click(change('Roles per user'));
    const input = () => field(page.host, tx('plansPage.valueOf', { name: 'Roles per user' }));
    expect(helpOf(input())).toBe(tx('limitZero.helpDefault', { value: '200' }));
    expect(input().getAttribute('aria-describedby')).toContain(`${input().id}-help`);
    await type(input(), '0');
    await click(button(limitRow('roles.perUser'), 'Save'));
    expect(shown('roles.perUser')).toBe('0');

    await choose(field(page.host, label('newLimit')), 'workflows.runsPerMonth');
    expect(helpOf(field(page.host, label('value')))).toBe(tx('limitZero.helpPlatform'));
    await choose(field(page.host, label('newLimit')), 'seats');
    expect(helpOf(field(page.host, label('value')))).toBeNull();
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('refuses a value that is no whole number, and one too large to store', async () => {
    await drawPlan('quiet');
    for (const [typed, issue] of [
      ['', 'pageParts.issue.required'],
      ['1.5', 'pageParts.issue.not_whole'],
      ['1e3', 'pageParts.issue.not_whole'],
      ['9007199254740993', 'plansPage.issue.value.out_of_range'],
    ] as const) {
      await type(field(page.host, label('value')), typed);
      await click(button(page.host, label('addLimit')));
      expect(refusalAt(field(page.host, label('value'))), typed).toBe(tx(issue));
    }
    expect(fake.setLimit).not.toHaveBeenCalled();
  });

  it('adding a limit that the plan has already writes over nothing', async () => {
    await drawPlan('standard');
    await choose(field(page.host, label('newLimit')), '');
    await type(field(page.host, label('limitKey')), 'made.up_key');
    await type(field(page.host, label('value')), '1');
    await click(button(page.host, label('addLimit')));
    expect(refusalAt(field(page.host, label('limitKey')))).toBe(
      tx('plansPage.issue.limitKey.limit_exists'),
    );
    expect(dialogs()).toBe(0);
    expect(fake.setLimit).not.toHaveBeenCalled();
  });

  it('a refusal that no field of the row can show is said on the page', async () => {
    // The plan's data may hold a key that `plans.setLimit` refuses.
    stored = [plan({ limits: { 'Odd Key': 1 }, tenantCount: 0 })];
    await drawPlan('standard');
    await click(change('Odd Key'));
    await type(field(page.host, tx('plansPage.valueOf', { name: 'Odd Key' })), '2');
    await click(button(limitRow('Odd Key'), 'Save'));
    expect(element('[data-slot="plan-page"] > [role="alert"]').textContent).toBe(
      label('saveFailed'),
    );
    expect(field(page.host, tx('plansPage.valueOf', { name: 'Odd Key' })).value).toBe('2');
  });

  it('removing one limit keeps what is typed for another', async () => {
    stored = [plan({ tenantCount: 0 })];
    await drawPlan('standard');
    await click(change('Roles per user'));
    const input = () => field(page.host, tx('plansPage.valueOf', { name: 'Roles per user' }));
    await type(input(), '77');
    await click(remove('Scheduled imports'));
    expect(page.host.querySelector('tr[data-limit="imports.schedules"]')).toBeNull();
    expect(input().value).toBe('77');
  });

  it('a second click before the answer sends nothing more', async () => {
    await drawPlan('quiet');
    const twice = async (control: HTMLElement) => {
      await act(async () => {
        control.click();
        control.click();
      });
      await settle();
    };
    await twice(toggle('design.packs'));
    expect(fake.setFeature).toHaveBeenCalledTimes(1);
    await type(field(page.host, label('value')), '4');
    await twice(button(page.host, label('addLimit')));
    expect(fake.setLimit).toHaveBeenCalledTimes(1);
  });

  it('"saved" and "not saved" never stand together', async () => {
    await drawPlan('quiet');
    const failed = () => page.host.querySelector('[data-slot="plan-page"] > [role="alert"]');
    await click(toggle('design.packs'));
    expect(said()).toBe(tx('plansPage.saved', { name: 'Quiet' }));
    fake.setFeature.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await click(toggle('design.packs'));
    expect(failed()?.textContent).toBe(label('saveFailed'));
    expect(said()).toBe('');
    expect(toggle('design.packs').getAttribute('aria-checked')).toBe('true');
    await openContent();
    await type(field(dialog(), label('name')), 'Silent');
    await save();
    expect(said()).toBe(tx('plansPage.saved', { name: 'Silent' }));
    expect(failed()).toBeNull();
  });

  it('a feature nobody knows stands by its key, on, without a switch', async () => {
    await drawPlan('standard');
    const row = element('[data-slot="plan-features"] tr[data-feature="made.up"]');
    expect(row.textContent).toBe(`made.up${label('on')}`);
    expect(row.querySelector('[role="switch"]')).toBeNull();
    expect(toggle('core').getAttribute('aria-checked')).toBe('true');
  });

  it('every switch stands in a label that is 44 px high on a phone', async () => {
    await drawPlan('standard');
    const switches = [...page.host.querySelectorAll('[role="switch"]')];
    expect(switches.length).toBeGreaterThan(1);
    for (const one of switches) {
      expect(one.closest('label')?.classList, one.id).toContain('max-md:min-h-11');
    }
    expect(accessProblems(page.host)).toEqual([]);
  });
});

describe('the question before a change of a live plan', () => {
  it('a feature: asks with the number of workspaces; "Cancel" sends nothing', async () => {
    await drawPlan('standard');
    await click(toggle('design.packs'));
    expect(dialog().textContent).toContain(tx('plansPage.ask.live', { count: 3 }));
    expect(accessProblems(dialog())).toEqual([]);
    await cancel();
    expect(dialogs()).toBe(0);
    expect(fake.setFeature).not.toHaveBeenCalled();
    await click(toggle('design.packs'));
    await confirm();
    expect(fake.setFeature).toHaveBeenCalledWith({
      key: 'standard',
      feature: 'design.packs',
      on: true,
    });
    expect(toggle('design.packs').getAttribute('aria-checked')).toBe('true');
    expect(fake.tenantPlans).not.toHaveBeenCalled();
  });

  it('a limit: asks; "Cancel" sends nothing', async () => {
    await drawPlan('standard');
    await click(remove('Roles per user'));
    expect(dialog().textContent).toContain(tx('plansPage.ask.live', { count: 3 }));
    await cancel();
    expect(fake.setLimit).not.toHaveBeenCalled();
  });

  it.each([
    ['seats', () => type(field(dialog(), label('seatMax')), '12'), 'ask.change'],
    ['the least seats', () => type(field(dialog(), label('seatMin')), '3'), 'ask.change'],
    ['the policy', () => choose(field(dialog(), label('billingPolicy')), 'patient'), 'ask.change'],
    ['visibility', () => click(field(dialog(), label('publicLabel'))), 'ask.change'],
    ['retiring', () => choose(field(dialog(), label('status')), 'retired'), 'ask.retire'],
  ] as const)('%s: asks; "Cancel" sends nothing and the drawer stays', async (_, edit, answer) => {
    await drawPlan('standard');
    await openContent();
    await edit();
    await save();
    expect(dialogs()).toBe(2);
    expect(button(dialog(), label(answer))).toBeDefined();
    expect(dialog().textContent).toContain(tx('plansPage.ask.live', { count: 3 }));
    await cancel();
    expect(dialogs()).toBe(1);
    expect(dialog().contains(document.activeElement)).toBe(true);
    expect(fake.save).not.toHaveBeenCalled();
    // The next "Save" asks again.
    await save();
    expect(dialogs()).toBe(2);
  });

  it('a plan nobody is on is changed without asking', async () => {
    await drawPlan('quiet');
    await click(toggle('design.packs'));
    expect(dialogs()).toBe(0);
    expect(fake.setFeature).toHaveBeenCalledTimes(1);
    await openContent();
    await type(field(dialog(), label('seatMax')), '12');
    await save();
    expect(dialogs()).toBe(0);
    expect(fake.save).toHaveBeenCalledTimes(1);
  });

  it('publishing asks also when nobody is on the plan', async () => {
    await drawPlan('quiet');
    await openContent();
    await click(field(dialog(), label('publicLabel')));
    await save();
    expect(dialog().textContent).toContain(label('ask.publishText'));
    expect(fake.save).not.toHaveBeenCalled();
    await confirm('ask.publish');
    expect(lastSaved().public).toBe(true);
    expect(dialogs()).toBe(0);
  });

  it('making a retired public plan active is publishing it, and asks', async () => {
    stored = [plan({ status: 'retired', tenantCount: 0 })];
    await drawPlan('standard');
    await openContent();
    await choose(field(dialog(), label('status')), 'active');
    await save();
    expect(dialog().textContent).toContain(label('ask.publishText'));
    await cancel();
    expect(fake.save).not.toHaveBeenCalled();
  });
});

describe('keyboard and screen reader', () => {
  it('works without a pointer: a new plan, a switch and a limit, with the focus back', async () => {
    await drawList();
    const opener = button(page.host, label('create'));
    await tabTo(opener);
    await press('Enter');
    expect(document.activeElement).toBe(field(dialog(), label('name')));
    await type(field(dialog(), label('name')), 'Keys');
    await press('Tab');
    await type(field(dialog(), label('key')), 'keys');
    await tabTo(button(dialog(), 'Save'));
    await press('Enter');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
    await page.unmount();

    await drawPlan('standard');
    await tabTo(toggle('design.packs'));
    await press(' ');
    await tabTo(button(dialog(), label('ask.change')));
    await press('Enter');
    expect(fake.setFeature).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(toggle('design.packs'));

    await tabTo(change('Roles per user'));
    await press('Enter');
    const input = field(page.host, tx('plansPage.valueOf', { name: 'Roles per user' }));
    expect(document.activeElement).toBe(input);
    await type(input, '30');
    await press('Enter');
    await tabTo(button(dialog(), label('ask.change')));
    await press('Enter');
    expect(limitRow('roles.perUser').querySelector('td')?.textContent).toBe('30');
    expect(document.activeElement).toBe(change('Roles per user'));
  });

  it('the list has no access problem', async () => {
    await drawList();
    expect(accessProblems(page.host)).toEqual([]);
  });
});

describe('the names of the limits', () => {
  it('every known limit key has a name in the catalog', () => {
    expect(KNOWN_LIMIT_KEYS).toEqual(
      expect.arrayContaining([
        'datasources.calls_month',
        'imports.schedules',
        'roles.perUser',
        'aiRequests',
        'workflows.runsPerMonth',
        'workflows.callsPerMonth',
        'workflows.emailsPerDay',
        'workflows.active',
        'webhooks.endpoints',
      ]),
    );
    const t = i18n.getFixedT(null, 'admin');
    for (const key of KNOWN_LIMIT_KEYS) {
      expect(i18n.exists(`admin:${limitNameKey(key)}`), key).toBe(true);
      expect(limitName(t, key)).not.toBe(key);
    }
    expect(limitName(t, 'made.up_key')).toBe('made.up_key');
  });

  it('what is said of a limit without a value is what the platform reads', () => {
    const t = i18n.getFixedT(null, 'admin');
    const number = new Intl.NumberFormat('en');
    const says = (key: string, value: string | null, help: string | undefined) => {
      expect(unsetValue(t, key, number), key).toBe(value);
      expect(limitHelp(t, key, number), key).toBe(help);
    };
    const read = (key: string, value: number | null) => {
      const shown = { value: number.format(value ?? 0) };
      if (value === null) says(key, tx('limitZero.noLimit'), tx('limitZero.helpNoLimit'));
      else says(key, tx('limitZero.default', shown), tx('limitZero.helpDefault', shown));
    };
    const switches = ['ai.overage', 'limits.enforce', 'limits.enforce_quotas'];
    for (const [member, { key }] of Object.entries(FAIR_USE)) {
      if (switches.includes(key)) says(key, null, undefined);
      else {
        read(key, fairUseOf({})[member as keyof FairUse]);
        // 0 is a value like any other: it allows none.
        expect(fairUseOf({ [key]: 0 })[member as keyof FairUse], key).toBe(0);
      }
    }
    for (const [member, key] of Object.entries(CONFIG_LIMIT_KEYS)) {
      read(key, configLimitsOf({})[member as keyof ConfigLimits]);
      expect(configLimitsOf({ [key]: 0 })[member as keyof ConfigLimits], key).toBe(0);
    }
    for (const [member, { key }] of Object.entries(INTAKE_LIMITS)) {
      read(key, intakeLimitsOf({})[member as keyof IntakeLimits]);
      expect(intakeLimitsOf({ [key]: 0 })[member as keyof IntakeLimits], key).toBe(0);
    }
    read('voice.user_day_seconds', voiceDaySecondsOf({}));
    read('portal.rolesPerUser', portalRolesPerUserLimit({}));
    read('sites.max', siteLimitsOf({}).max);
    expect(siteLimitsOf({ 'sites.max': 0 }).max).toBe(0);
    read('sites.entries_day', siteLimitsOf({}).entriesDay);
    expect(siteLimitsOf({ 'sites.entries_day': 0 }).entriesDay).toBe(0);
    read('voice.seconds_month', null);
    // The server's own reader, which the app may not import: `workflowLimitsOf` reads as the others.
    const source = readFileSync('packages/server/src/workflows/limits.ts', 'utf8');
    expect(source).toContain('return isLimitValue(v) ? v : DEFAULT_WORKFLOW_LIMITS[member];');
    const workflows = Object.values(WORKFLOW_LIMIT_KEYS);
    expect(workflows).toHaveLength(4);
    for (const key of workflows) {
      says(key, tx('limitZero.platform'), tx('limitZero.helpPlatform'));
    }
    read('roles.perUser', limitDefault('roles.perUser'));
    // Of these it is not known here, so nothing is said; every other known key is one of those above.
    const notKnown = [
      'ai.overage',
      'aiRequests',
      'email.domains_max',
      'email.external',
      'email.perDay',
      'limits.enforce',
      'limits.enforce_quotas',
      'money.entities',
      'org.groupsMax',
      'org.unitsMax',
      'org.unitsPerUser',
      'seats',
      'webhooks.endpoints',
    ];
    expect(KNOWN_LIMIT_KEYS.filter((key) => unsetMeaning(key) === null).sort()).toEqual(notKnown);
    expect(unsetMeaning('made.up_key')).toBeNull();
  });

  it('the default of roles per user is that of the permissions', () => {
    const source = readFileSync('packages/permissions/src/contract.ts', 'utf8');
    const found = /ROLES_PER_USER_DEFAULT = (\d+);/.exec(source)?.[1];
    expect(limitDefault('roles.perUser')).toBe(Number(found));
    expect(limitDefault('made.up_key')).toBeNull();
  });
});

describe('a limit of 0', () => {
  it('is shown as 0 for every key; the field says what holds without a value', async () => {
    stored = [plan({ limits: { 'records.count': 0, 'import.rows': 0, 'made.up_key': 0 } })];
    await drawPlan('standard');
    const shown = (key: string) => limitRow(key).querySelector('td')?.textContent;
    expect(shown('records.count')).toBe('0');
    expect(shown('import.rows')).toBe('0');
    expect(shown('made.up_key')).toBe('0');
    const help = () => document.getElementById('limit-edit-value-help')?.textContent ?? null;
    for (const [key, said] of [
      ['records.count', tx('limitZero.helpNoLimit')],
      ['import.rows', tx('limitZero.helpDefault', { value: '5,000' })],
      ['made.up_key', null],
    ] as const) {
      await click(change(limitName(i18n.getFixedT(null, 'admin'), key)));
      expect(help()).toBe(said);
      await click(button(limitRow(key), 'Cancel'));
    }
  });
});

describe('a plan that was not changed', () => {
  it('is not sent, and the drawer says so; a change is', async () => {
    await drawPlan('quiet');
    await openContent();
    await save();
    expect(problem()).toBe(label('issue.nothing'));
    await type(field(dialog(), label('name')), 'Quieter');
    await type(field(dialog(), label('name')), 'Quiet');
    await save();
    expect(problem()).toBe(label('issue.nothing'));
    expect(fake.save).not.toHaveBeenCalled();
    await type(field(dialog(), label('name')), 'Quieter');
    await save();
    expect(lastSaved()).toMatchObject({ key: 'quiet', name: 'Quieter' });
  });

  it('is sent after a save without an answer, which may be stored', async () => {
    await drawPlan('quiet');
    await openContent();
    fake.save.mockRejectedValueOnce(new Error('connection reset'));
    await type(field(dialog(), label('name')), 'Quieter');
    await save();
    await type(field(dialog(), label('name')), 'Quiet');
    await save();
    expect(fake.save).toHaveBeenCalledTimes(2);
  });
});

describe('somebody else signed in since, in another tab', () => {
  const other = tx('pageParts.issue.other_staff');
  const alerts = () =>
    [...page.host.querySelectorAll('[role="alert"]')].map((el) => el.textContent);

  it('a plan, new or changed, is not saved as theirs', async () => {
    await drawPlan('standard');
    await openContent();
    await type(field(dialog(), label('seatMin')), '3');
    await save();
    fake.staffId = 's2';
    await confirm();
    expect(problem()).toBe(other);
    expect(fake.save).not.toHaveBeenCalled();
    fake.staffId = 's1';
    await save();
    await confirm();
    expect(fake.save).toHaveBeenCalledTimes(1);
  });

  it('a limit that is typed and a feature that is asked about are not sent', async () => {
    await drawPlan('standard');
    await click(change('made.up_key'));
    await type(element('tr[data-limit="made.up_key"] input') as HTMLInputElement, '8');
    fake.staffId = 's2';
    await click(button(limitRow('made.up_key'), 'Save'));
    await confirm();
    expect(alerts()).toEqual([other]);
    expect(fake.setLimit).not.toHaveBeenCalled();
    fake.staffId = 's1';
    await click(button(limitRow('made.up_key'), 'Save'));
    await confirm();
    expect(fake.setLimit).toHaveBeenCalledTimes(1);
    await click(toggle('builder'));
    fake.staffId = 's2';
    await confirm();
    expect(alerts()).toEqual([other]);
    expect(fake.setFeature).not.toHaveBeenCalled();
  });
});

describe('an answer that comes after another staff member signed in stays out of their cache', () => {
  const late = async (call: Mock, send: () => Promise<void>) => {
    const held = await answeredTooLate({
      client: page.client,
      call,
      answer: plan({ key: 'quiet', name: 'Answered to the first' }),
      send,
      key: planQuery('quiet').queryKey,
    });
    expect(held.join()).toContain('"Quiet"');
    expect(held.join()).not.toContain('Answered to the first');
  };
  const renamed = async () => {
    await drawPlan('quiet');
    await openContent();
    await type(field(dialog(), label('name')), 'Quieter');
  };

  it('of a save', async () => {
    await renamed();
    await late(fake.save, save);
  });

  it('of the newest plan, read after a save that was stale', async () => {
    await renamed();
    fake.save.mockRejectedValueOnce(refusal('CONFLICT', { reason: 'stale' }));
    await late(fake.get, save);
  });

  it('of a limit', async () => {
    await drawPlan('quiet');
    await type(field(page.host, label('value')), '5');
    const add = () => click(button(page.host, label('addLimit')));
    await late(fake.setLimit, add);
  });
});

it('a plan never offers what only a single account may be given', () => {
  const keys = PLAN_FEATURES.map((f) => f.key);
  expect(keys.length).toBeGreaterThan(20);
  for (const key of ['admin.core', 'staff', 'lifecycle.auto_delete'])
    expect(keys).not.toContain(key);
});
