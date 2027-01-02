// The plan tab of a customer and the tab in the address. The app's real API client is used; only
// oRPC's link, the part that sends, is a fake under it. It answers as `overrides.*`, `plans.list`
// and `tenantRestore.list` do, so a call that is prepared and never sent, or success shown before
// the answer, fails here. The tabs by address are drawn with the real router.
import { readFileSync } from 'node:fs';
import type { Overrides, Plan } from '@erp/api-contract-admin';
import { WORKFLOW_LIMIT_KEYS } from '@erp/config';
import { act, createElement, useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanTab } from '../src/views/tenants/plan';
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

/** What the fake server holds of the workspace `t1`. */
let server: {
  planKey: string;
  features: Record<string, boolean>;
  limits: Record<string, number>;
  /** The states of its restore runs, newest first. */
  runs: string[];
  /** Its own billing policy; null: the plan's. */
  policy: string | null;
  permissions: string[];
  /** Who is signed in now, also in another tab of the browser. */
  staffId: string;
};

const PLANS: (Pick<Plan, 'key' | 'name' | 'status' | 'features' | 'limits'> &
  Partial<Pick<Plan, 'billingPolicy'>>)[] = [
  {
    key: 'pro',
    name: 'Pro',
    status: 'active',
    features: ['crm.deals', 'tenant_restore'],
    limits: { 'datasources.calls_month': 5000, 'made.up_key': 7, 'workflows.active': 9 },
  },
  { key: 'small', name: 'Small', status: 'active', features: ['crm.deals'], limits: {} },
  { key: 'old', name: 'Old', status: 'retired', features: [], limits: {} },
];
const planOf = (key: string) => {
  const found = PLANS.find((p) => p.key === key);
  if (!found) throw refusal('VALIDATION', { issues: [{ path: 'planKey', code: 'unknown_plan' }] });
  return found;
};

function overrides(): Overrides {
  const plan = planOf(server.planKey);
  const features = ['builder', 'crm.deals', 'tenant_restore'].map((key) => {
    const inPlan = plan.features.includes(key);
    const override = server.features[key] ?? null;
    return {
      key,
      description: null,
      inPlan,
      override,
      enabled: override ?? inPlan,
      source:
        override === null
          ? ('plan' as const)
          : override
            ? ('override_on' as const)
            : ('override_off' as const),
    };
  });
  const keys = [...new Set([...Object.keys(plan.limits), ...Object.keys(server.limits)])].sort();
  return {
    tenantId: 't1',
    planKey: plan.key,
    planName: plan.name,
    features,
    limits: keys.map((key) => {
      const of = plan.limits[key] ?? null;
      const own = server.limits[key] ?? null;
      return { key, plan: of, override: own, effective: own ?? of ?? 0 };
    }),
    billing: {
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
      policy: server.policy,
      effectivePolicy: server.policy ?? plan.billingPolicy ?? 'default',
      override: null,
    },
  };
}

async function answer(path: string, input: unknown): Promise<unknown> {
  const v = input as {
    key: string;
    enabled: boolean | null;
    value: number | null;
    planKey: string;
    tenantId: string;
  };
  switch (path) {
    case 'staff.me':
      return { staffId: server.staffId, roleKey: 'owner', permissions: server.permissions };
    case 'tenants.get':
      return {
        id: v.tenantId,
        name: 'Globex Holdings',
        subdomain: 'globex',
        status: 'active',
        planKey: server.planKey,
        planName: planOf(server.planKey).name,
        createdAt: '2026-01-02T03:04:05.000Z',
        closedAt: null,
        hostnames: [],
        billing: {
          pastDueSince: null,
          graceDays: 14,
          graceUntil: null,
          locked: false,
          billingUserId: null,
        },
        features: [],
        limits: {},
        members: [],
        config: null,
      };
    case 'tenants.list':
      return { tenants: [], total: 0, nextCursor: null };
    case 'tenants.plans':
      return { plans: [] };
    case 'overrides.get':
      return overrides();
    case 'plans.list':
      return { plans: structuredClone(PLANS) };
    case 'billingPolicies.list':
      return {
        policies: [
          { key: 'default', name: 'Default' },
          { key: 'strict', name: 'Strict rules' },
        ],
      };
    case 'tenantRestore.list':
      if (!overrides().features.find((f) => f.key === 'tenant_restore')?.enabled) {
        throw refusal('FORBIDDEN', { reason: 'feature_off' });
      }
      return { rows: server.runs.map((state, i) => ({ id: `r${i}`, state })), nextCursor: null };
    case 'overrides.setPlan':
      planOf(v.planKey);
      server.planKey = v.planKey;
      return overrides();
    case 'overrides.setFeature':
      if (v.enabled === null) delete server.features[v.key];
      else server.features[v.key] = v.enabled;
      return overrides();
    case 'overrides.setLimit':
      if (!/^[a-z][A-Za-z0-9_]*(\.[a-z][A-Za-z0-9_]*)*$/.test(v.key)) {
        throw refusal('VALIDATION', { issues: [{ path: 'key', code: 'invalid_key' }] });
      }
      if (v.value === null) delete server.limits[v.key];
      else server.limits[v.key] = v.value;
      return overrides();
    default:
      throw new Error(`not asked for: ${path}`);
  }
}

beforeEach(() => {
  server = {
    planKey: 'pro',
    features: {},
    limits: {},
    runs: [],
    policy: null,
    permissions: ['tenants.read', 'plans.write'],
    staffId: 's1',
  };
  link.sent = [];
  link.answer = answer;
});

const writes = () =>
  link.sent.filter(({ path }) => /^overrides\.set/.test(path)).map((s) => [s.path, s.input]);

let page: Awaited<ReturnType<typeof mount>> | null = null;
afterEach(async () => {
  await page?.unmount();
  page = null;
});

const draw = async (canWrite = true) => {
  page = await mount(<PlanTab tenantId="t1" canWrite={canWrite} />);
  return page.host;
};
const host = () => {
  if (!page) throw new Error('nothing is drawn');
  return page.host;
};
const element = (selector: string): HTMLElement => {
  const found = host().querySelector<HTMLElement>(selector);
  if (!found) throw new Error(`nothing matches ${selector}`);
  return found;
};
const text = (selector: string) => element(selector).textContent;
const feature = (key: string) => element(`tr[data-feature="${key}"]`);
const limit = (key: string) => {
  const row = element(`tr[data-limit="${key}"]`);
  return {
    name: row.querySelector('th span')?.textContent,
    values: ['default', 'plan', 'override', 'effective'].map(
      (slot) => row.querySelector(`[data-slot="limit-${slot}"]`)?.textContent,
    ),
    remove: button(row, tx('planTab.removeLimit')),
  };
};
const said = () => text('[data-slot="plan-said"]');
const problem = () => host().querySelector('[data-slot="plan-problem"]')?.textContent ?? null;
const select = () => field(host(), tx('planTab.change')) as HTMLSelectElement;
const planButton = () => button(host(), tx('planTab.save'));
const choose = async (value: string) => {
  const control = select();
  await act(async () => {
    control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const setLimit = async (key: string, value: string) => {
  await type(field(host(), tx('planTab.limitKey')), key);
  await type(field(host(), tx('planTab.limitValue')), value);
  await click(button(host(), tx('planTab.setLimit')));
};
/** Holds the next answer of `path` until the returned function is called. */
function hold(path: string): () => Promise<void> {
  let open: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  let held = false;
  link.answer = async (name, input) => {
    if (name !== path || held) return answer(name, input);
    held = true;
    // Read now, answered later.
    const result = await answer(name, input);
    await gate;
    return result;
  };
  return async () => {
    await act(async () => open());
    await settle();
  };
}

/** `path` writes, or not, and its answer is lost; with `blind` nothing can be read after it. */
const loseAnswer = (path: string, writes: boolean, blind = false) => {
  let lost = false;
  link.answer = async (name, input) => {
    if (name === path) {
      lost = true;
      if (writes) await answer(name, input);
      throw new TypeError('Failed to fetch');
    }
    if (blind && lost && name === 'overrides.get') throw new TypeError('Failed to fetch');
    return answer(name, input);
  };
};

describe('the limits', () => {
  it("shows the three that are always listed by name, with the plan's value or the default", async () => {
    await draw();
    expect(limit('datasources.calls_month')).toMatchObject({
      name: tx('limitNames.datasources_calls_month'),
      values: ['20,000', '5,000', '–', '5,000'],
    });
    expect(limit('imports.schedules')).toMatchObject({
      name: tx('limitNames.imports_schedules'),
      values: ['10', '–', '–', tx('limitZero.default', { value: '10' })],
    });
    expect(limit('roles.perUser')).toMatchObject({
      name: tx('limitNames.roles_perUser'),
      values: ['200', '–', '–', tx('limitZero.default', { value: '200' })],
    });
  });

  it('lists the number of websites the same way', async () => {
    await draw();
    expect(limit('sites.max')).toMatchObject({
      name: tx('limitNames.sites_max'),
      values: ['3', '–', '–', tx('limitZero.default', { value: '3' })],
    });
  });

  it('takes the sign for "no value" from the catalog', async () => {
    const dash = tx('pageParts.none');
    i18n.addResource('en', 'admin', 'pageParts.none', 'no value');
    try {
      await draw();
      expect(limit('roles.perUser').values.slice(1, 3)).toEqual(['no value', 'no value']);
    } finally {
      i18n.addResource('en', 'admin', 'pageParts.none', dash);
    }
  });

  it('sets an override of each of the three and removes it', async () => {
    await draw();
    for (const key of ['datasources.calls_month', 'imports.schedules', 'roles.perUser']) {
      const before = limit(key).values;
      await setLimit(key, '42');
      expect(limit(key).values[2]).toBe('42');
      expect(limit(key).values[3]).toBe('42');
      expect(said()).toBe(tx('planTab.saved'));
      await click(limit(key).remove);
      expect(limit(key).values).toEqual(before);
    }
    expect(writes()).toHaveLength(6);
  });

  it('shows a key nobody knows, from the plan and from an override only', async () => {
    await draw();
    expect(limit('made.up_key')).toMatchObject({
      name: 'made.up_key',
      values: ['–', '7', '–', '7'],
    });
    await page?.unmount();
    server.planKey = 'small';
    server.limits = { 'made.up_key': 3 };
    await draw();
    expect(limit('made.up_key').values).toEqual(['–', '–', '3', '3']);
  });

  it('a limit of 0 is 0 for every key; the field says what holds without a value', async () => {
    server.limits = { 'records.count': 0, 'import.rows': 0, 'made.up_key': 0 };
    await draw();
    expect(limit('records.count').values[3]).toBe('0');
    expect(limit('import.rows').values[3]).toBe('0');
    expect(limit('made.up_key').values[3]).toBe('0');
    const value = () => field(host(), tx('planTab.limitValue'));
    const help = () => document.getElementById('limit-value-help')?.textContent ?? null;
    await type(field(host(), tx('planTab.limitKey')), 'records.count');
    expect(help()).toBe(tx('limitZero.helpNoLimit'));
    expect(value().getAttribute('aria-describedby')).toContain('limit-value-help');
    await type(field(host(), tx('planTab.limitKey')), 'import.rows');
    expect(help()).toBe(tx('limitZero.helpDefault', { value: '5,000' }));
    await type(field(host(), tx('planTab.limitKey')), 'made.up_key');
    expect(help()).toBeNull();
  });

  it('shows the four workflow limits with their defaults where nothing sets them', async () => {
    server.planKey = 'small';
    await draw();
    const row = (key: string, value: string) =>
      expect(limit(`workflows.${key}`)).toMatchObject({
        name: tx(`limitNames.workflows_${key}`),
        values: [value, '–', '–', tx('limitZero.default', { value })],
      });
    row('runsPerMonth', '2,000');
    row('callsPerMonth', '5,000');
    row('emailsPerDay', '200');
    row('active', '50');
    await page?.unmount();
    // The plan's own value stands beside the default, and is the one in force.
    server.planKey = 'pro';
    await draw();
    expect(limit('workflows.active').values).toEqual(['50', '9', '–', '9']);
  });

  it('sets each of the four workflow limits, sets it to 0 and removes it', async () => {
    await draw();
    const keys = Object.values(WORKFLOW_LIMIT_KEYS);
    expect(keys).toHaveLength(4);
    for (const key of keys) {
      const before = limit(key).values;
      await setLimit(key, '7');
      expect(limit(key).values).toEqual([before[0], before[1], '7', '7']);
      await setLimit(key, '0');
      expect(limit(key).values).toEqual([before[0], before[1], '0', '0']);
      await click(limit(key).remove);
      expect(limit(key).values).toEqual(before);
    }
    expect(writes()).toEqual(
      keys.flatMap((key) =>
        [7, 0, null].map((value) => ['overrides.setLimit', { tenantId: 't1', key, value }]),
      ),
    );
  });

  it.each([-1, 2.5])(
    'a stored %s of a workflow limit counts as unset, as the server reads it',
    async (bad) => {
      server.planKey = 'small';
      server.limits = { 'workflows.runsPerMonth': bad };
      await draw();
      expect(limit('workflows.runsPerMonth').values[3]).toBe(
        tx('limitZero.default', { value: '2,000' }),
      );
    },
  );

  it('the field says that 0 of a workflow limit allows none and that another limit holds without a value', async () => {
    server.limits = { aiRequests: 0 };
    await draw();
    expect(limit('aiRequests')).toMatchObject({
      name: tx('limitNames.aiRequests'),
      values: ['–', '–', '0', '0'],
    });
    const help = () => document.getElementById('limit-value-help')?.textContent ?? null;
    await type(field(host(), tx('planTab.limitKey')), 'workflows.runsPerMonth');
    expect(help()).toBe(tx('limitZero.helpPlatform'));
    await type(field(host(), tx('planTab.limitKey')), 'aiRequests');
    expect(help()).toBeNull();
  });

  it('gives the workflow limits their names', async () => {
    server.limits = {
      'workflows.runsPerMonth': 1,
      'workflows.callsPerMonth': 2,
      'workflows.emailsPerDay': 3,
    };
    await draw();
    for (const key of ['runsPerMonth', 'callsPerMonth', 'emailsPerDay', 'active']) {
      expect(limit(`workflows.${key}`).name).toBe(tx(`limitNames.workflows_${key}`));
    }
  });

  it('says what the screen or the server refuses, at its field, and keeps what was typed', async () => {
    await draw();
    await setLimit('', '1.5');
    expect(refusalAt(field(host(), tx('planTab.limitKey')))).toBe(tx('planTab.issue.key.required'));
    expect(refusalAt(field(host(), tx('planTab.limitValue')))).toBe(
      tx('pageParts.issue.not_whole'),
    );
    expect(writes()).toEqual([]);
    await setLimit('Bad Key', '1');
    expect(refusalAt(field(host(), tx('planTab.limitKey')))).toBe(
      tx('planTab.issue.key.invalid_key'),
    );
    expect(field(host(), tx('planTab.limitKey')).value).toBe('Bad Key');
    expect(said()).toBe('');
  });

  it('refuses a negative value itself; spaces around are dropped, and a saved row is emptied', async () => {
    await draw();
    await setLimit('roles.perUser', '-5');
    expect(refusalAt(field(host(), tx('planTab.limitValue')))).toBe(
      tx('pageParts.issue.out_of_range'),
    );
    expect(writes()).toEqual([]);
    await type(field(host(), tx('planTab.limitValue')), ' 6 ');
    expect(problem()).toBeNull();
    await setLimit(' roles.perUser ', ' 6 ');
    expect(writes()).toEqual([
      ['overrides.setLimit', { tenantId: 't1', key: 'roles.perUser', value: 6 }],
    ]);
    expect(field(host(), tx('planTab.limitKey')).value).toBe('');
    expect(field(host(), tx('planTab.limitValue')).value).toBe('');
  });

  it('while the answer stays at the top, a control with the focus scrolls to below it', async () => {
    await draw();
    const tab = host().querySelector('[data-slot="plan-tab"]');
    const kept = '[&_:is(button,a,input,select)]:scroll-mt-32';
    expect(tab?.classList).not.toContain(kept);
    // Refused by the page itself, then saved: both answers are the box that stays in sight.
    for (const value of ['-5', '6']) {
      await setLimit('roles.perUser', value);
      expect(host().querySelector('.sticky')).not.toBeNull();
      expect(tab?.classList, value).toContain(kept);
    }
  });

  it('lists the keys in order, each under its name, and offers them at the field', async () => {
    server.limits = { 'a.first': 1, 'z.last': 1 };
    await draw();
    const keys = [...host().querySelectorAll<HTMLElement>('tr[data-limit]')].map(
      (row) => row.dataset.limit,
    );
    expect(keys).toEqual([
      'a.first',
      'config.navDepth',
      'config.objects',
      'config.pageNodes',
      'config.rolesPerItem',
      'datasources.calls_month',
      'imports.schedules',
      'made.up_key',
      'roles.perUser',
      'sites.entries_day',
      'sites.max',
      'workflows.active',
      'workflows.callsPerMonth',
      'workflows.emailsPerDay',
      'workflows.runsPerMonth',
      'z.last',
    ]);
    expect(text('tr[data-limit="roles.perUser"] th')).toContain('roles.perUser');
    expect(
      [...host().querySelectorAll('#limit-keys option')].map((o) => o.getAttribute('value')),
    ).toEqual(keys);
  });

  it('two quick clicks set or remove a limit once, and each button names its row', async () => {
    server.limits = { 'roles.perUser': 5 };
    await draw();
    const { remove } = limit('roles.perUser');
    const names = (b: HTMLElement) =>
      document.getElementById(b.getAttribute('aria-describedby') ?? '')?.textContent;
    expect(names(remove)).toBe(tx('limitNames.roles_perUser'));
    expect(names(button(feature('builder'), tx('planTab.forceOff')))).toBe('builder');
    await act(async () => {
      remove.click();
      remove.click();
    });
    await settle();
    expect(writes()).toHaveLength(1);
    await type(field(host(), tx('planTab.limitKey')), 'roles.perUser');
    await type(field(host(), tx('planTab.limitValue')), '7');
    const set = button(host(), tx('planTab.setLimit'));
    await act(async () => {
      set.click();
      set.click();
    });
    await settle();
    expect(writes()).toHaveLength(2);
  });

  it('keeps what is typed in the add row when an override of another row is removed', async () => {
    server.limits = { 'roles.perUser': 5 };
    await draw();
    await type(field(host(), tx('planTab.limitKey')), 'imports.schedules');
    await type(field(host(), tx('planTab.limitValue')), '8');
    await click(limit('roles.perUser').remove);
    expect(field(host(), tx('planTab.limitKey')).value).toBe('imports.schedules');
    expect(field(host(), tx('planTab.limitValue')).value).toBe('8');
  });
});

describe('features and saving', () => {
  it('switches a feature off and back to the plan', async () => {
    await draw();
    await click(button(feature('builder'), tx('planTab.forceOff')));
    expect(feature('builder').dataset.source).toBe('override_off');
    await click(button(feature('builder'), tx('planTab.usePlan')));
    expect(feature('builder').dataset.source).toBe('plan');
    expect(writes().map(([, input]) => input)).toEqual([
      { tenantId: 't1', key: 'builder', enabled: false },
      { tenantId: 't1', key: 'builder', enabled: null },
    ]);
  });

  it('sends nothing for what already holds, though the buttons keep the focus', async () => {
    await draw();
    await click(button(feature('builder'), tx('planTab.usePlan')));
    await click(limit('roles.perUser').remove);
    await click(planButton());
    expect(dialogs()).toBe(0);
    expect(writes()).toEqual([]);
    expect(button(feature('builder'), tx('planTab.usePlan')).getAttribute('aria-disabled')).toBe(
      'true',
    );
  });

  it('sends one request for two quick clicks and says "saved" only after the answer', async () => {
    await draw();
    const release = hold('overrides.setFeature');
    const off = button(feature('builder'), tx('planTab.forceOff'));
    await act(async () => {
      off.click();
      off.click();
    });
    await settle();
    expect(writes()).toHaveLength(1);
    expect(said()).toBe('');
    await release();
    expect(said()).toBe(tx('planTab.saved'));
  });

  it('a refusal says why, and takes "saved" away', async () => {
    await draw();
    await click(button(feature('builder'), tx('planTab.forceOff')));
    link.answer = async (path, input) => {
      if (path === 'overrides.setFeature') throw refusal('FORBIDDEN');
      return answer(path, input);
    };
    await click(button(feature('builder'), tx('planTab.usePlan')));
    expect(problem()).toBe(tx('pageParts.issue.forbidden'));
    expect(said()).toBe('');
  });

  it('a read that was under way before a change does not put the old values back', async () => {
    await draw();
    const release = hold('overrides.get');
    await act(async () => {
      void page?.client.invalidateQueries({ queryKey: ['tenants'] });
    });
    await settle();
    await click(button(feature('builder'), tx('planTab.forceOff')));
    await release();
    expect(feature('builder').dataset.source).toBe('override_off');
  });
});

describe('an answer that is lost', () => {
  const askSmall = async () => {
    await draw();
    await choose('small');
    await click(planButton());
  };
  const refused = () => dialog().querySelector('[role="alert"]')?.textContent;

  it('a plan change that arrived is said to be saved', async () => {
    await askSmall();
    loseAnswer('overrides.setPlan', true);
    await click(button(dialog(), tx('planTab.save')));
    expect(dialogs()).toBe(0);
    expect(said()).toBe(tx('planTab.saved'));
    expect(text('[data-slot="plan-current"]')).toBe(tx('planTab.current', { plan: 'Small' }));
  });

  it('a plan change that did not arrive is said not to be saved', async () => {
    await askSmall();
    loseAnswer('overrides.setPlan', false);
    await click(button(dialog(), tx('planTab.save')));
    expect(refused()).toBe(tx('pageParts.issue.unknown'));
    expect(said()).toBe('');
  });

  it('a plan change that cannot be looked up is said to be unchecked', async () => {
    await askSmall();
    loseAnswer('overrides.setPlan', true, true);
    await click(button(dialog(), tx('planTab.save')));
    expect(refused()).toBe(tx('planTab.issue.unchecked'));
    expect(said()).toBe('');
  });

  it.each([
    ['arrived', true, false, 'planTab.saved', null],
    ['did not arrive', false, false, '', 'pageParts.issue.unknown'],
    ['cannot be looked up', true, true, '', 'planTab.issue.unchecked'],
  ])('a switch that %s', async (_name, arrives, blind, good, bad) => {
    await draw();
    loseAnswer('overrides.setFeature', arrives, blind);
    await click(button(feature('builder'), tx('planTab.forceOff')));
    expect(said()).toBe(good && tx(good));
    expect(problem()).toBe(bad && tx(bad));
  });

  it('a limit that arrived, set and removed, is saved; one that did not keeps what was typed', async () => {
    await draw();
    loseAnswer('overrides.setLimit', true);
    await setLimit('roles.perUser', '5');
    expect(said()).toBe(tx('planTab.saved'));
    expect(limit('roles.perUser').values[2]).toBe('5');
    await click(limit('roles.perUser').remove);
    expect(said()).toBe(tx('planTab.saved'));
    expect(limit('roles.perUser').values[2]).toBe('–');
    loseAnswer('overrides.setLimit', false);
    await setLimit('roles.perUser', '6');
    expect(problem()).toBe(tx('pageParts.issue.unknown'));
    expect(field(host(), tx('planTab.limitValue')).value).toBe('6');
  });
});

describe('a change of the plan', () => {
  it('names the billing policy that comes with the plan, unless the customer has its own', async () => {
    const small = PLANS.find((p) => p.key === 'small');
    if (!small) throw new Error('no plan');
    small.billingPolicy = 'strict';
    const line = () => dialog().querySelector('[data-slot="plan-policy"]')?.textContent ?? null;
    try {
      await draw();
      await choose('small');
      await click(planButton());
      expect(line()).toBe(tx('planTab.ask.policy', { from: 'Default', to: 'Strict rules' }));
      await page?.unmount();
      server.policy = 'default';
      await draw();
      await choose('small');
      await click(planButton());
      expect(line()).toBeNull();
      await page?.unmount();
      server.policy = null;
      small.billingPolicy = null;
      await draw();
      await choose('small');
      await click(planButton());
      expect(line()).toBeNull();
    } finally {
      delete small.billingPolicy;
    }
  });

  it('asks first with both names, the price and the subscription; Cancel sends nothing', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    const words = dialog().textContent;
    expect(words).toContain(tx('planTab.ask.plans', { from: 'Pro', to: 'Small' }));
    expect(words).toContain(tx('planTab.ask.price'));
    expect(words).toContain(tx('planTab.ask.follows'));
    await click(button(dialog(), 'Cancel'));
    expect(dialogs()).toBe(0);
    expect(writes()).toEqual([]);
  });

  it('says so where no feature and no limit changes', async () => {
    server.features = { 'crm.deals': true, tenant_restore: true };
    server.limits = { 'datasources.calls_month': 1, 'made.up_key': 1, 'workflows.active': 1 };
    await draw();
    await choose('small');
    await click(planButton());
    expect(dialog().textContent).toContain(tx('planTab.ask.nothing'));
  });

  it('says "no limit" for an unset quota, 0 for one at 0, the default for a default key, else "no value"', async () => {
    const [pro, small] = PLANS as [(typeof PLANS)[number], (typeof PLANS)[number]];
    const held = [pro.limits, small.limits];
    pro.limits = {
      'records.count': 100,
      'storage.bytes': 100,
      'import.rows': 100,
      'made.up_key': 7,
    };
    small.limits = { 'records.count': 0 };
    try {
      await draw();
      await choose('small');
      await click(planButton());
      const line = (name: string, from: string, to: string) =>
        tx('planTab.ask.limit', { name, from, to });
      const noLimit = tx('limitZero.noLimit');
      expect([...dialog().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
        line(tx('limitNames.import_rows'), '100', tx('limitZero.default', { value: '5,000' })),
        line('made.up_key', '7', tx('planTab.ask.noValue')),
        line(tx('limitNames.records_count'), '100', '0'),
        line(tx('limitNames.storage_bytes'), '100', noLimit),
      ]);
    } finally {
      [pro.limits, small.limits] = held as [Plan['limits'], Plan['limits']];
    }
  });

  it('an unset workflow limit is its default, and 0 is another value', async () => {
    const [pro, small] = PLANS as [(typeof PLANS)[number], (typeof PLANS)[number]];
    const held = [pro.limits, small.limits];
    pro.limits = {
      'workflows.active': 9,
      'workflows.callsPerMonth': 9,
      'workflows.emailsPerDay': 0,
    };
    small.limits = { 'workflows.active': 0 };
    try {
      await draw();
      await choose('small');
      await click(planButton());
      const line = (name: string, from: string, to: string) =>
        tx('planTab.ask.limit', { name: tx(`limitNames.workflows_${name}`), from, to });
      const byDefault = (value: string) => tx('limitZero.default', { value });
      expect([...dialog().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
        line('active', '9', '0'),
        line('callsPerMonth', '9', byDefault('5,000')),
        line('emailsPerDay', '0', byDefault('200')),
      ]);
    } finally {
      [pro.limits, small.limits] = held as [Plan['limits'], Plan['limits']];
    }
  });

  it('names the features and limits that change, and leaves out what an override holds', async () => {
    server.features = { tenant_restore: true };
    server.limits = { 'workflows.active': 3 };
    await draw();
    await choose('small');
    await click(planButton());
    const changes = dialog().querySelector('[data-slot="plan-changes"]');
    expect([...(changes?.querySelectorAll('li') ?? [])].map((li) => li.textContent)).toEqual([
      tx('planTab.ask.limit', {
        name: tx('limitNames.datasources_calls_month'),
        from: '5,000',
        to: tx('limitZero.default', { value: '20,000' }),
      }),
      tx('planTab.ask.limit', {
        name: 'made.up_key',
        from: '7',
        to: tx('planTab.ask.noValue'),
      }),
    ]);
    expect(changes?.textContent).not.toContain('tenant_restore');
    expect(changes?.textContent).toContain(tx('planTab.ask.overrides'));
  });

  it('names the features that go off and those that come on', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    expect(dialog().textContent).toContain(tx('planTab.ask.off', { list: 'tenant_restore' }));
    await click(button(dialog(), 'Cancel'));
    await page?.unmount();
    server.planKey = 'small';
    await draw();
    await choose('pro');
    await click(planButton());
    expect(dialog().textContent).toContain(tx('planTab.ask.on', { list: 'tenant_restore' }));
  });

  it('sends one request on two quick clicks and then shows the new plan', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    const yes = button(dialog(), tx('planTab.save'));
    await act(async () => {
      yes.click();
      yes.click();
    });
    await settle();
    expect(writes()).toEqual([['overrides.setPlan', { tenantId: 't1', planKey: 'small' }]]);
    expect(dialogs()).toBe(0);
    expect(text('[data-slot="plan-current"]')).toBe(tx('planTab.current', { plan: 'Small' }));
    expect(said()).toBe(tx('planTab.saved'));
  });

  it('writes nothing over a plan somebody else set meanwhile', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    server.planKey = 'old';
    await click(button(dialog(), tx('planTab.save')));
    expect(writes()).toEqual([]);
    expect(dialogs()).toBe(0);
    expect(problem()).toBe(tx('planTab.issue.stale'));
    expect(said()).toBe('');
    expect(text('[data-slot="plan-current"]')).toBe(tx('planTab.current', { plan: 'Old' }));
    expect(select().value).toBe('old');
  });

  it('finds the chosen plan in force already: says saved, sends nothing, blames nobody', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    // An earlier try that arrived without its answer.
    server.planKey = 'small';
    await click(button(dialog(), tx('planTab.save')));
    expect(writes()).toEqual([]);
    expect(dialogs()).toBe(0);
    expect(problem()).toBeNull();
    expect(said()).toBe(tx('planTab.saved'));
    expect(select().value).toBe('small');
  });

  const refusedFor = async (code: string) => {
    await draw();
    await choose('small');
    await click(planButton());
    link.answer = async (path, input) => {
      if (path === 'overrides.setPlan') {
        throw refusal('VALIDATION', { issues: [{ path: 'planKey', code }] });
      }
      return answer(path, input);
    };
    await click(button(dialog(), tx('planTab.save')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(tx(`planTab.issue.${code}`));
    expect(said()).toBe('');
  };

  it('keeps the question open with the reason when the server refuses', () =>
    refusedFor('unknown_plan'));

  it('and says so when the plan was retired meanwhile', () => refusedFor('plan_retired'));

  it('does not offer a retired plan unless it is the present one', async () => {
    await draw();
    expect([...select().options].map((o) => o.value)).toEqual(['pro', 'small']);
    await page?.unmount();
    server.planKey = 'old';
    await draw();
    expect([...select().options].map((o) => o.value)).toEqual(['old', 'pro', 'small']);
    expect(select().value).toBe('old');
  });
});

describe('a running restore', () => {
  const off = () => click(button(feature('tenant_restore'), tx('planTab.forceOff')));

  it('asks with the consequence before the feature is switched off', async () => {
    server.runs = ['swapping'];
    await draw();
    await off();
    expect(dialog().textContent).toContain(tx('planTab.restore.running'));
    expect(writes()).toEqual([]);
    await click(button(dialog(), 'Cancel'));
    expect(writes()).toEqual([]);
    await off();
    await click(button(dialog(), tx('planTab.forceOff')));
    expect(writes()).toEqual([
      ['overrides.setFeature', { tenantId: 't1', key: 'tenant_restore', enabled: false }],
    ]);
    expect(dialogs()).toBe(0);
  });

  it('switches without a question when every run is over', async () => {
    server.runs = ['done', 'failed', 'cancelled'];
    await draw();
    await off();
    expect(dialogs()).toBe(0);
    expect(writes()).toHaveLength(1);
  });

  it('asks and says so when the runs cannot be read', async () => {
    await draw();
    link.answer = async (path, input) => {
      if (path === 'tenantRestore.list') throw refusal('INTERNAL_SERVER_ERROR');
      return answer(path, input);
    };
    await off();
    expect(dialog().textContent).toContain(tx('planTab.restore.unknown'));
    expect(writes()).toEqual([]);
  });

  it('asks also when somebody else switched the feature on after this page was read', async () => {
    server.planKey = 'small';
    await draw();
    expect(feature('tenant_restore').dataset.source).toBe('plan');
    server.features = { tenant_restore: true };
    server.runs = ['staging'];
    await off();
    expect(dialog().textContent).toContain(tx('planTab.restore.running'));
    expect(writes()).toEqual([]);
  });

  it('switches without a question when the feature is off already', async () => {
    server.planKey = 'small';
    await draw();
    await off();
    expect(dialogs()).toBe(0);
    expect(writes()).toHaveLength(1);
  });

  it('asks also when "Use the plan" switches it off, and not when the plan has it', async () => {
    server.planKey = 'small';
    server.features = { tenant_restore: true };
    server.runs = ['staging'];
    await draw();
    await click(button(feature('tenant_restore'), tx('planTab.usePlan')));
    expect(dialog().textContent).toContain(tx('planTab.restore.running'));
    expect(writes()).toEqual([]);
    await click(button(dialog(), tx('planTab.forceOff')));
    expect(writes().map(([, input]) => input)).toEqual([
      { tenantId: 't1', key: 'tenant_restore', enabled: null },
    ]);
    await page?.unmount();
    server.planKey = 'pro';
    server.features = { tenant_restore: true };
    await draw();
    await click(button(feature('tenant_restore'), tx('planTab.usePlan')));
    expect(dialogs()).toBe(0);
    expect(writes()).toHaveLength(2);
  });

  it('asks when the runs may not be read for another reason than the switch', async () => {
    await draw();
    link.answer = async (path, input) => {
      if (path === 'tenantRestore.list') throw refusal('FORBIDDEN');
      return answer(path, input);
    };
    await off();
    expect(dialog().textContent).toContain(tx('planTab.restore.unknown'));
    expect(writes()).toEqual([]);
  });

  it('keeps the question open with the reason, said once, when the switch is refused', async () => {
    server.runs = ['swapping'];
    await draw();
    await off();
    link.answer = async (path, input) => {
      if (path === 'overrides.setFeature') throw refusal('FORBIDDEN');
      return answer(path, input);
    };
    await click(button(dialog(), tx('planTab.forceOff')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('pageParts.issue.forbidden'),
    );
    expect(problem()).toBeNull();
    expect(said()).toBe('');
  });

  it('a plan change waits for the check, and says nothing where the feature stays', async () => {
    server.runs = ['swapping'];
    await draw();
    const release = hold('tenantRestore.list');
    await choose('small');
    await click(planButton());
    const warning = () =>
      dialog().querySelector('[data-slot="restore-warning"]')?.textContent ?? null;
    expect(warning()).toBe(tx('planTab.restore.checking'));
    await click(button(dialog(), tx('planTab.save')));
    expect(writes()).toEqual([]);
    await release();
    expect(warning()).toBe(tx('planTab.restore.running'));
    await click(button(dialog(), tx('planTab.save')));
    expect(writes()).toHaveLength(1);
    await page?.unmount();
    // Held by an override: another plan does not end it.
    server.planKey = 'pro';
    server.features = { tenant_restore: true };
    await draw();
    await choose('small');
    await click(planButton());
    expect(warning()).toBeNull();
  });

  it('a plan that has the feature: no warning, also not from the check of an earlier question', async () => {
    PLANS.push({
      key: 'team',
      name: 'Team',
      status: 'active',
      features: ['tenant_restore'],
      limits: {},
    });
    try {
      server.runs = ['swapping'];
      await draw();
      const release = hold('tenantRestore.list');
      await choose('small');
      await click(planButton());
      await click(button(dialog(), 'Cancel'));
      await choose('team');
      await click(planButton());
      const warning = () => dialog().querySelector('[data-slot="restore-warning"]');
      expect(warning()).toBeNull();
      await release();
      expect(warning()).toBeNull();
      expect(link.sent.filter((s) => s.path === 'tenantRestore.list')).toHaveLength(1);
    } finally {
      PLANS.pop();
    }
  });

  it('says it in the question of a change to a plan without the feature', async () => {
    server.runs = ['needs_command'];
    await draw();
    await choose('small');
    await click(planButton());
    expect(dialog().querySelector('[data-slot="restore-warning"]')?.textContent).toBe(
      tx('planTab.restore.running'),
    );
  });
});

describe('the states', () => {
  it('loading', async () => {
    link.answer = () => new Promise(() => {});
    await draw();
    expect(host().querySelector('[role="status"]')?.textContent).toBe('Loading…');
  });

  it('empty: without any limit of a plan or an override the listed limits stand at their defaults', async () => {
    server.planKey = 'small';
    await draw();
    const standing = tx('limitZero.default', { value: '200' });
    expect(limit('roles.perUser').values).toEqual(['200', '–', '–', standing]);
  });

  it('error, with "Try again"', async () => {
    link.answer = async () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await draw();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(tx('planTab.failed'));
    link.answer = answer;
    await click(button(host(), tx('pageParts.retry')));
    expect(element('[data-slot="plan-tab"]')).toBeDefined();
  });

  it('"Try again" keeps the focus on the tab while it asks', async () => {
    link.answer = async () => {
      throw refusal('INTERNAL_SERVER_ERROR');
    };
    await draw();
    link.answer = () => new Promise(() => {});
    const again = button(host(), tx('pageParts.retry'));
    again.focus();
    await click(again);
    expect(document.activeElement).not.toBe(document.body);
    expect(host().contains(document.activeElement)).toBe(true);
  });

  it.each([
    ['only fails', 'INTERNAL_SERVER_ERROR', true, 'pageParts.refreshFailed'],
    ['is refused', 'FORBIDDEN', false, 'pageParts.notAllowed'],
    ['finds no customer', 'NOT_FOUND', false, 'tenant.notFound'],
  ])('a later read that %s keeps or takes the tab', async (_name, code, kept, words) => {
    await draw();
    link.answer = async (path, input) => {
      if (path === 'overrides.get') throw refusal(code);
      return answer(path, input);
    };
    await act(async () => {
      await page?.client.invalidateQueries({ queryKey: ['tenants'] });
    });
    await settle();
    expect(host().querySelector('[data-slot="plan-tab"]') !== null).toBe(kept);
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(tx(words));
  });

  it('the plans cannot be read: the rest stands, and "Try again" brings the choice', async () => {
    link.answer = async (path, input) => {
      if (path === 'plans.list') throw refusal('INTERNAL_SERVER_ERROR');
      return answer(path, input);
    };
    await draw();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(tx('planTab.plansFailed'));
    expect(feature('builder')).toBeDefined();
    link.answer = answer;
    await click(button(host(), tx('pageParts.retry')));
    expect(select().value).toBe('pro');
  });

  it('another customer starts without what was typed for the one before', async () => {
    function Two() {
      const [id, setId] = useState('t1');
      return (
        <>
          <button type="button" onClick={() => setId('t2')}>
            next
          </button>
          <PlanTab tenantId={id} canWrite />
        </>
      );
    }
    page = await mount(<Two />);
    // Both are read already, so nothing is drawn between them.
    page.client.setQueryData(['tenants', 'overrides', 't2'], { ...overrides(), tenantId: 't2' });
    await choose('small');
    await type(field(host(), tx('planTab.limitKey')), 'roles.perUser');
    await click(button(host(), 'next'));
    expect(field(host(), tx('planTab.limitKey')).value).toBe('');
    expect(select().value).toBe('pro');
  });

  it('no permission', async () => {
    link.answer = async () => {
      throw refusal('FORBIDDEN');
    };
    await draw();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(tx('pageParts.notAllowed'));
  });

  it('read-only: the plan, the features and the limits, and no button', async () => {
    await draw(false);
    expect(text('[data-slot="plan-current"]')).toContain('Pro');
    expect(feature('builder')).toBeDefined();
    expect(element('tr[data-limit="roles.perUser"]')).toBeDefined();
    expect(text('[data-slot="plan-read-only"]')).toBe(tx('planTab.readOnly'));
    expect(host().textContent).toContain(tx('planTab.delay'));
    expect(host().querySelectorAll('button, input, select')).toHaveLength(0);
    expect(buttonsIn(host(), tx('planTab.save'))).toHaveLength(0);
  });
});

describe('without a pointer', () => {
  it('changes the plan and is back at the button, also after Escape', async () => {
    await draw();
    await tabTo(select());
    // The keys of a select are the browser's.
    await choose('small');
    await tabTo(planButton());
    await press('Enter');
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(planButton());
    await press('Enter');
    await tabTo(button(dialog(), tx('planTab.save')));
    await press('Enter');
    expect(writes()).toHaveLength(1);
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(planButton());
  });
});

describe('accessProblems finds nothing', () => {
  it('in the plan tab with an override', async () => {
    server.features = { builder: true };
    server.limits = { 'roles.perUser': 5 };
    await draw();
    expect(accessProblems(host())).toEqual([]);
  });

  it('in its read-only form', async () => {
    await draw(false);
    expect(accessProblems(host())).toEqual([]);
  });

  it('in the question before the plan changes', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    expect(accessProblems(dialog())).toEqual([]);
  });
});

describe('the tab in the address', () => {
  const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
  let app: { root: { unmount: () => void }; host: HTMLElement } | null = null;

  // Reads and compiles the code of the whole app once, as `page-data.test.tsx` does: no case is
  // about it. `open` still loads the modules afresh, from what was compiled here.
  beforeAll(async () => {
    vi.stubGlobal('__APP_ENV__', 'test');
    await import('../src/router');
    await import('react-dom/client');
  });
  beforeEach(() => {
    vi.stubGlobal('__APP_ENV__', 'test');
  });
  afterEach(async () => {
    const mounted = app;
    if (mounted) {
      await act(async () => mounted.root.unmount());
      mounted.host.remove();
      app = null;
    }
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  /** The app's modules, loaded afresh, drawn at `path`. */
  async function open(path: string) {
    vi.resetModules();
    window.history.replaceState(null, '', path);
    const { I18nextProvider, initI18n } = await import('@erp/i18n');
    const { QueryClientProvider } = await import('@tanstack/react-query');
    const { RouterProvider } = await import('@tanstack/react-router');
    const { createRoot } = await import('react-dom/client');
    const { queryClient } = await import('../src/api');
    const { router } = await import('../src/router');
    const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });
    const element = document.createElement('div');
    document.body.append(element);
    const root = createRoot(element);
    app = { root, host: element };
    await act(async () => {
      root.render(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(
            QueryClientProvider,
            { client: queryClient },
            createElement(RouterProvider, { router }),
          ),
        ),
      );
    });
    await settle(20);
    const chosen = () =>
      element.querySelector('[role="tab"][aria-selected="true"]')?.id.split('-trigger-')[1];
    return { host: element, router, chosen };
  }

  const ALL = ['tenants.read', 'plans.write', 'audit.read', 'usage.read'];

  it.each(['overview', 'members', 'configuration', 'plan', 'billing', 'audit', 'usage'])(
    'opens %s',
    async (tab) => {
      server.permissions = ALL;
      const { chosen } = await open(`/tenants/t1?tab=${tab}`);
      await vi.waitFor(() => expect(chosen()).toBe(tab));
    },
  );

  it.each([
    ['an unknown tab', 'nothing'],
    ['the audit tab without audit.read', 'audit'],
    ['the usage tab without usage.read', 'usage'],
  ])('opens the overview for %s', async (_name, tab) => {
    const { chosen } = await open(`/tenants/t1?tab=${tab}`);
    await vi.waitFor(() => expect(chosen()).toBe('overview'));
  });

  it.each([
    ['of the customer', false],
    ['of a customer that is gone', true],
  ])('"All tenants" on the page %s is 44 px high on a phone', async (_name, gone) => {
    link.answer = async (path, input) => {
      if (gone && path === 'tenants.get') throw refusal('NOT_FOUND');
      return answer(path, input);
    };
    const { host } = await open('/tenants/t1');
    await vi.waitFor(() => {
      const back = [...host.querySelectorAll('a')].find((a) => a.textContent === tx('tenant.back'));
      expect(back?.classList).toContain('max-md:min-h-11');
      expect(back?.closest('[role="alert"]') !== null).toBe(gone);
    });
  });

  it.each([
    ['may only read the plan without plans.write', ['tenants.read'], 0],
    ['may change it with plans.write', ['tenants.read', 'plans.write'], 1],
  ])('the page: staff %s', async (_name, permissions, selects) => {
    server.permissions = permissions;
    const { host } = await open('/tenants/t1?tab=plan');
    await vi.waitFor(() => expect(host.querySelector('[data-slot="plan-tab"]')).not.toBeNull());
    expect(host.querySelectorAll('#plan-select')).toHaveLength(selects);
    expect(host.querySelectorAll('[data-slot="plan-tab"] button').length > 0).toBe(selects > 0);
  });

  it('another address opens its tab, also after a click', async () => {
    const { host, router, chosen } = await open('/tenants/t1');
    await vi.waitFor(() => expect(chosen()).toBe('overview'));
    await act(async () => {
      host
        .querySelector('[role="tab"][id$="-trigger-plan"]')
        ?.dispatchEvent(
          new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
        );
    });
    await settle();
    expect(chosen()).toBe('plan');
    await act(async () => router.history.push('/tenants/t1?tab=members'));
    await settle();
    await vi.waitFor(() => expect(chosen()).toBe('members'));
    await act(async () => router.history.push('/tenants/t1'));
    await settle();
    await vi.waitFor(() => expect(chosen()).toBe('overview'));
  });

  it('another customer: this page stays until that one is read, then its own data stands', async () => {
    const { host, router } = await open('/tenants/t1?tab=plan');
    await vi.waitFor(() => expect(host.querySelector('[data-slot="plan-tab"]')).not.toBeNull());
    link.sent = [];
    const release = hold('tenants.get');
    // Not awaited: the navigation ends with the answer that is held.
    act(() => router.history.push('/tenants/t2?tab=plan'));
    await settle();
    expect(host.querySelector('[data-slot="plan-tab"]')).not.toBeNull();
    await release();
    await vi.waitFor(() => expect(host.querySelector('[data-slot="plan-tab"]')).not.toBeNull());
    expect(link.sent).toContainEqual({ path: 'tenants.get', input: { tenantId: 't2' } });
    await click(
      button(
        host.querySelector('tr[data-feature="builder"]') as HTMLElement,
        tx('planTab.forceOff'),
      ),
    );
    expect(writes()).toEqual([
      ['overrides.setFeature', { tenantId: 't2', key: 'builder', enabled: false }],
    ]);
  });

  it('a click on a tab replaces the address', async () => {
    const { host, router, chosen } = await open('/tenants/t1');
    await vi.waitFor(() => expect(chosen()).toBe('overview'));
    const entries = window.history.length;
    link.sent = [];
    const trigger = host.querySelector('[role="tab"][id$="-trigger-plan"]');
    await act(async () => {
      // Radix opens a tab on `mousedown`.
      trigger?.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
      );
    });
    await settle();
    expect(chosen()).toBe('plan');
    expect(router.state.location.pathname).toBe('/tenants/t1');
    expect(router.state.location.search).toEqual({ tab: 'plan' });
    expect(window.location.search).toBe('?tab=plan');
    expect(window.history.length).toBe(entries);
    // The customer is on the page already; only the tab asks for its own data.
    expect(link.sent.map((s) => s.path)).not.toContain('tenants.get');
    expect(host.querySelector('[data-slot="plan-tab"]')).not.toBeNull();
  });

  it.each([
    ['keeps the page when only the reading again fails', 'INTERNAL_SERVER_ERROR', true],
    ['takes the page away when the customer is gone', 'NOT_FOUND', false],
    ['takes the page away when it is refused', 'FORBIDDEN', false],
  ])('%s after a change', async (_name, code, kept) => {
    const { host } = await open('/tenants/t1?tab=plan');
    await vi.waitFor(() => expect(host.querySelector('[data-slot="plan-tab"]')).not.toBeNull());
    link.answer = async (path, input) => {
      if (path === 'tenants.get') throw refusal(code);
      return answer(path, input);
    };
    const row = host.querySelector('tr[data-feature="builder"]');
    if (!row) throw new Error('no row');
    await click(button(row, tx('planTab.forceOff')));
    expect(writes()).toHaveLength(1);
    expect(host.querySelector('[data-slot="plan-said"]')?.textContent ?? null).toBe(
      kept ? tx('planTab.saved') : null,
    );
    expect(host.querySelector('[data-slot="tenant-refresh-failed"]')?.textContent ?? null).toBe(
      kept ? tx('pageParts.refreshFailed') : null,
    );
    expect(host.textContent?.includes(tx('tenant.notFound'))).toBe(!kept);
  });
});

describe('somebody else signed in since, in another tab', () => {
  const other = tx('pageParts.issue.other_staff');

  it('a plan that was asked about is not given as theirs', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    server.staffId = 's2';
    const confirm = () => click(button(dialog(), tx('planTab.save')));
    await confirm();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(other);
    expect(writes()).toEqual([]);
    server.staffId = 's1';
    await confirm();
    expect(writes()).toEqual([['overrides.setPlan', { tenantId: 't1', planKey: 'small' }]]);
  });

  it('a limit that was typed is not set as theirs, also at the second try', async () => {
    await draw();
    await type(field(host(), tx('planTab.limitKey')), 'roles.perUser');
    server.staffId = 's2';
    await setLimit('roles.perUser', '9');
    expect(problem()).toBe(other);
    await click(button(host(), tx('planTab.setLimit')));
    expect(problem()).toBe(other);
    expect(writes()).toEqual([]);
  });

  it('what they begin themselves on the same page is theirs, after a limit of the first one', async () => {
    await draw();
    await type(field(host(), tx('planTab.limitKey')), 'roles.perUser');
    await setLimit('roles.perUser', '9');
    server.staffId = 's2';
    // Refused once: from here on the page is drawn for them.
    await click(button(feature('crm.deals'), tx('planTab.forceOff')));
    expect(problem()).toBe(other);
    await setLimit('roles.perUser', '10');
    expect(writes().map(([, sent]) => (sent as { value: number }).value)).toEqual([9, 10]);
    await choose('small');
    await click(planButton());
    await click(button(dialog(), tx('planTab.save')));
    expect(writes()).toHaveLength(3);
  });

  it('a feature is not switched as theirs from a page drawn for the first one', async () => {
    await draw();
    server.staffId = 's2';
    const off = () => click(button(feature('crm.deals'), tx('planTab.forceOff')));
    await off();
    expect(problem()).toBe(other);
    expect(writes()).toEqual([]);
    // The page is drawn for them from now on, and nothing was typed: the next click is theirs.
    await off();
    expect(writes()).toHaveLength(1);
  });
});
