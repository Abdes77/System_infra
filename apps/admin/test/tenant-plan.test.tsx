// The plan tab of a customer and the tab in the address. The app's real API client is used; only
// oRPC's link, the part that sends, is a fake under it. It answers as `overrides.*`, `plans.list`
// and `tenantRestore.list` do, so a call that is prepared and never sent, or success shown before
// the answer, fails here. The tabs by address are drawn with the real router.
import { readFileSync } from 'node:fs';
import type { Overrides, Plan } from '@erp/api-contract-admin';
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlanTab } from '../src/views/tenants/plan';
import {
  accessProblems,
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
  permissions: string[];
};

const PLANS: Pick<Plan, 'key' | 'name' | 'status' | 'features' | 'limits'>[] = [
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
      policy: null,
      effectivePolicy: 'default',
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
  };
  switch (path) {
    case 'staff.me':
      return { staffId: 's1', roleKey: 'owner', permissions: server.permissions };
    case 'tenants.get':
      return {
        id: 't1',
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
    permissions: ['tenants.read', 'plans.write'],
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

  it('says what 0 does: a quota has no limit, another key its default, an unknown key stays 0', async () => {
    server.limits = { 'records.count': 0, 'import.rows': 0, 'made.up_key': 0 };
    await draw();
    expect(limit('records.count').values[3]).toBe(tx('limitZero.noLimit'));
    expect(limit('import.rows').values[3]).toBe(tx('limitZero.default', { value: '5,000' }));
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

  it('a workflow limit at 0 is the limit of the platform, without a figure', async () => {
    server.limits = { 'workflows.runsPerMonth': 0, aiRequests: 0 };
    await draw();
    expect(limit('workflows.runsPerMonth').values[3]).toBe(tx('limitZero.platform'));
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

describe('a change of the plan', () => {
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

  it('says "no limit" for a quota at 0 or unset, the default for a default key, else "no value"', async () => {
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
        line(tx('limitNames.records_count'), '100', noLimit),
        line(tx('limitNames.storage_bytes'), '100', noLimit),
      ]);
    } finally {
      [pro.limits, small.limits] = held as [Plan['limits'], Plan['limits']];
    }
  });

  it('a workflow limit at 0 or unset is the limit of the platform, and no change between them', async () => {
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
      const line = (name: string) =>
        tx('planTab.ask.limit', { name, from: '9', to: tx('limitZero.platform') });
      expect([...dialog().querySelectorAll('li')].map((li) => li.textContent)).toEqual([
        line(tx('limitNames.workflows_active')),
        line(tx('limitNames.workflows_callsPerMonth')),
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
  });

  it('keeps the question open with the reason when the server refuses', async () => {
    await draw();
    await choose('small');
    await click(planButton());
    link.answer = async (path, input) => {
      if (path === 'overrides.setPlan') {
        throw refusal('VALIDATION', { issues: [{ path: 'planKey', code: 'unknown_plan' }] });
      }
      return answer(path, input);
    };
    await click(button(dialog(), tx('planTab.save')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('planTab.issue.unknown_plan'),
    );
    expect(said()).toBe('');
  });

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

  it('a click on a tab replaces the address', async () => {
    const { host, router, chosen } = await open('/tenants/t1');
    await vi.waitFor(() => expect(chosen()).toBe('overview'));
    const entries = window.history.length;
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
    expect(host.querySelector('[data-slot="plan-tab"]')).not.toBeNull();
  });

  it.each([
    ['keeps the page when only the reading again fails', 'INTERNAL_SERVER_ERROR', true],
    ['takes the page away when the customer is gone', 'NOT_FOUND', false],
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
