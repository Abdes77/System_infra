// The forms of the staff procedures of one tenant's advertising (Q41.1187; steps TADSS25b, TADSS25a), each with
// values that pass and values that do not. A new form without a line here fails the first test. Below the
// tables: the contracts that are not mounted yet, and what the two screens of one tenant read.
import { eachProcedure } from '@erp/api-contract';
import { type ContractRouterClient, isContractProcedure } from '@orpc/contract';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as schemas from '../src/advertising/schemas.ts';
import {
  type AdminMeta,
  advertisingChanges,
  advertisingChangesErrors,
  advertisingForms,
  advertisingLimits,
  advertisingLimitsErrors,
  advertisingPlans,
  advertisingTenant,
  contractToJson,
} from '../src/index.ts';

const ID = '0190f12c-7e5f-7000-8000-000000000001';
const ID2 = '0190f12c-7e5f-7000-8000-000000000002';
const AT = '2027-02-10T12:00:00.000Z';
const problem = {
  code: 'text_length',
  path: '/campaigns/0',
  severity: 'error',
  params: { max: 30 },
};
const account = {
  accountId: ID,
  platform: 'google',
  origin: 'managed',
  externalId: null,
  name: '',
  identity: null,
  currency: 'USD',
  timeZone: 'UTC',
  status: 'requested',
  mode: null,
  modeSetBy: null,
  protection: 'unknown',
  stopCause: null,
  stoppedByStaff: false,
  stoppedBy: null,
  figuresThrough: null,
  figuresReadAt: null,
  spentThisMonthMinor: null,
};
const anna = { id: ID2, name: 'Anna Berg' };
const limit = { accountId: ID, amountMinor: 0, currency: 'USD', setBy: null };
const month = {
  month: '2027-02',
  currency: 'USD',
  spentMinor: null,
  platformFeeMinor: null,
  platformFeeUnknownMinor: null,
};
const worstCase = { totalMinor: 1, totalNextMinor: 0, currency: 'USD' };
const tenant = {
  state: 'on',
  mode: 'automatic',
  modeSetBy: null,
  stopped: { at: AT, byStaff: true, by: anna, reason: null },
  budget: { amountMinor: 60_000, currency: 'USD' },
  ceiling: { amountMinor: 500_000, currency: 'USD' },
  limits: [limit],
  accounts: [account],
  months: [month],
  funds: { leftMinor: 0, nextChargeOn: null, nextChargeMinor: 0, currency: 'USD' },
  needs: [{ code: 'mailbox', platform: null, accountId: null, name: null, link: null }],
  worstCase,
};
const change = {
  changeId: ID,
  accountId: ID,
  platform: 'meta',
  planId: null,
  campaignKey: null,
  kind: 'set_budget',
  basis: 'policy',
  currency: 'USD',
  from: 1_000,
  to: 2_000,
  raising: true,
  reason: { code: 'plan', figures: { from: 1_000, day: '2027-02-10' } },
  state: 'month_turn',
  waitReason: 'month_turn',
  cancelReason: null,
  guard: {
    accountMinor: 30_000,
    accountNextMinor: 0,
    totalMinor: 60_000,
    totalNextMinor: 0,
    totalCurrency: 'SEK',
    fundsNeeded: { amountMinor: 0, currency: 'SEK' },
  },
  guardReasons: ['total_cap'],
  needsApproval: false,
  undoable: false,
  nextAt: AT,
  errorCode: '100',
  errorMessage: 'Invalid parameter',
  createdAt: AT,
  sentAt: null,
  approvedAt: null,
  decidedBy: null,
  undoneBy: null,
};
const preview = {
  problems: [],
  problemsLeftOut: 0,
  worstCase: null,
  changes: [
    {
      kind: 'create_campaign',
      accountId: ID,
      platform: 'google',
      campaignKey: 'c1',
      currency: 'JPY',
      from: null,
      to: 'c1',
      figures: { daily: 1_000 },
      verdict: 'refused',
      reasons: ['funds'],
    },
  ],
};
const versionOf = { tenantId: ID, planId: ID, version: 1 };
const plan = {
  planId: ID,
  status: 'draft',
  version: 2,
  source: 'staff',
  createdAt: AT,
  savedBy: anna,
  launchedBy: null,
  lastDay: null,
  plan: { any: 1 },
  problems: [problem],
  problemsLeftOut: 2_800,
};
const listed = {
  planId: ID,
  status: 'running',
  currentVersion: 2,
  runningVersion: null,
  updatedAt: AT,
};
const stop = { tenantId: ID, reason: 'Asked by the customer on the phone.' };

/** The first is a whole valid value; what is refused is the first with these members instead. */
interface Table {
  accepted: [Record<string, unknown>, ...Record<string, unknown>[]];
  refused: Record<string, unknown>[];
}
const amounts = (member: string) => [-1, 0.5, 2 ** 53, '5'].map((value) => ({ [member]: value }));
const ids = (...members: string[]) =>
  members.flatMap((m) => [{ [m]: 'x' }, { [m]: null }, { [m]: '' }]);
const needed = (...members: string[]) => members.map((m) => ({ [m]: undefined }));
const reasons = ['', '  ', 'x'.repeat(501), 'a\u0000', '\ud800', null].map((reason) => ({
  reason,
}));
const OK: Table = { accepted: [{ ok: true }], refused: [{ ok: false }, { ok: undefined }] };

const CHANGE: Table = {
  accepted: [
    change,
    {
      ...change,
      state: 'applied',
      planId: ID2,
      campaignKey: 'c1',
      basis: 'plan',
      from: null,
      to: 'paused',
      guard: null,
      guardReasons: [],
      undoable: true,
      errorCode: null,
      errorMessage: null,
      decidedBy: anna,
      undoneBy: { id: ID, name: null },
    },
    { ...change, guard: { ...change.guard, fundsNeeded: null } },
  ],
  refused: [
    { errorMessage: 'x'.repeat(1001) },
    { state: 'x' },
    { reason: { code: 'plan', figures: { a: { b: 1 } } } },
    { basis: { kind: 'plan' } },
    { basis: 'tenant' },
    { from: true },
    { guard: { ...change.guard, totalMinor: null } },
    { guard: { ...change.guard, fundsNeeded: 0 } },
    { guardReasons: ['Too much'] },
    // A staff id alone.
    { decidedBy: ID2 },
    { undoneBy: { id: ID2 } },
    ...needed('from', 'to', 'guard', 'undoable', 'needsApproval', 'decidedBy', 'currency'),
  ],
};

const TABLES: Record<string, Table> = {
  advertisingStaffSchema: {
    accepted: [anna, { id: ID, name: null }],
    refused: [
      ...ids('id'),
      { name: '' },
      { name: '  ' },
      { name: 'anna@example.com' },
      { name: 'Anna (anna@example.com)' },
      { name: undefined },
    ],
  },
  advertisingLimitSchema: {
    accepted: [limit, { ...limit, setBy: anna }],
    refused: [...ids('accountId'), ...amounts('amountMinor'), { setBy: ID2 }, { setBy: undefined }],
  },
  advertisingWorstCaseSchema: {
    accepted: [worstCase],
    refused: [...amounts('totalMinor'), { totalMinor: null }, { totalNextMinor: null }],
  },
  advertisingTenantGetInputSchema: {
    accepted: [{ tenantId: ID }],
    refused: [...ids('tenantId'), ...needed('tenantId')],
  },
  advertisingTenantGetOutputSchema: {
    accepted: [
      tenant,
      {
        ...tenant,
        stopped: null,
        budget: null,
        worstCase: null,
        funds: null,
        modeSetBy: anna,
        limits: [],
        months: [
          { ...month, spentMinor: 0, platformFeeMinor: 0, platformFeeUnknownMinor: 0 },
          { ...month, platformFeeMinor: 500, platformFeeUnknownMinor: 500 },
        ],
        accounts: [
          { ...account, origin: 'connected', protection: null, status: 'closed' },
          { ...account, protection: 'guard', stoppedByStaff: true, stoppedBy: anna },
          {
            ...account,
            externalId: '1',
            mode: 'suggest',
            // As long as the column holds.
            stopCause: 'x'.repeat(60),
            figuresThrough: '2027-02-09',
            figuresReadAt: AT,
            spentThisMonthMinor: 0,
            protection: 'limit_and_guard',
            identity: { id: 'p1', name: 'A Page' },
          },
        ],
      },
      { ...tenant, stopped: { at: AT, byStaff: false, by: null, reason: null } },
    ],
    refused: [
      { ceiling: null },
      { mode: null },
      { state: 'closed' },
      { limits: [{ ...limit, amountMinor: -1 }] },
      { funds: undefined },
      { funds: { leftMinor: 0, nextChargeOn: null, nextChargeMinor: 0 } },
      { modeSetBy: undefined },
      // Staff in a stop of the tenant's, and an id without its name.
      { stopped: { at: AT, byStaff: false, by: anna, reason: null } },
      { stopped: { at: AT, byStaff: true, by: ID2, reason: null } },
      ...[
        { month: '2027-13' },
        { platformFeeMinor: 0 },
        { platformFeeUnknownMinor: 0 },
        { platformFeeMinor: 1, platformFeeUnknownMinor: 2 },
        { platformFeeMinor: undefined },
      ].map((other) => ({ months: [{ ...month, ...other }] })),
      ...[
        { stopCause: 'The card was declined' },
        { stoppedBy: anna },
        { protection: null },
        { origin: 'connected' },
        { spentThisMonthMinor: undefined },
        { spentThisMonthMinor: -1 },
        { figuresReadAt: undefined },
        { identity: undefined },
      ].map((other) => ({ accounts: [{ ...account, ...other }] })),
      { worstCase: { totalMinor: null, totalNextMinor: 0, currency: 'USD' } },
    ],
  },
  advertisingTenantSetModeInputSchema: {
    accepted: [
      { tenantId: ID, mode: 'approve' },
      { tenantId: ID, accountId: ID2, mode: 'suggest' },
    ],
    refused: [...ids('tenantId', 'accountId'), ...needed('tenantId', 'mode'), { mode: null }],
  },
  advertisingTenantSetModeOutputSchema: OK,
  advertisingTenantStopInputSchema: {
    accepted: [stop, { ...stop, accountId: ID2, reason: 'å'.repeat(500) }],
    refused: [...ids('tenantId', 'accountId'), ...reasons, ...needed('tenantId', 'reason')],
  },
  advertisingTenantStopOutputSchema: {
    accepted: [{ state: 'stopping', pausing: 0 }],
    refused: [...amounts('pausing'), { state: 'x' }],
  },
  advertisingTenantStartInputSchema: {
    accepted: [stop, { ...stop, accountId: ID2 }],
    refused: [...ids('tenantId', 'accountId'), ...reasons, { termsVersion: '1' }],
  },
  advertisingTenantStartOutputSchema: { accepted: [{ state: 'on' }], refused: [{ state: null }] },
  advertisingLimitsSetInputSchema: {
    accepted: [{ tenantId: ID, accountId: ID2, amountMinor: 0 }],
    refused: [
      ...ids('tenantId', 'accountId'),
      ...amounts('amountMinor'),
      { amountMinor: null },
      ...needed('tenantId', 'accountId', 'amountMinor'),
    ],
  },
  advertisingLimitsSetOutputSchema: {
    accepted: [
      {
        limits: [
          { ...limit, setBy: anna },
          { ...limit, accountId: ID2 },
        ],
      },
    ],
    refused: [{ limits: undefined }, { limits: [{ ...limit, amountMinor: null }] }],
  },
  advertisingLimitsSetCeilingInputSchema: {
    accepted: [
      { tenantId: ID, ceiling: null },
      { tenantId: ID, ceiling: { amountMinor: 0, currency: 'JPY' } },
    ],
    refused: [
      ...ids('tenantId'),
      ...amounts('ceiling'),
      ...needed('ceiling'),
      { ceiling: { amountMinor: 5 } },
      { ceiling: { amountMinor: null, currency: 'JPY' } },
    ],
  },
  advertisingLimitsSetCeilingOutputSchema: OK,
  advertisingPlanProblemSchema: {
    accepted: [problem],
    refused: [{ code: 'Too long' }, { severity: 'info' }, { params: { max: null } }],
  },
  advertisingPlansListInputSchema: { accepted: [{ tenantId: ID }], refused: ids('tenantId') },
  advertisingPlansListOutputSchema: {
    accepted: [{ plans: [listed, { ...listed, runningVersion: 1 }] }, { plans: [] }],
    refused: [
      { plans: [{ ...listed, currentVersion: 0 }] },
      { plans: [{ ...listed, status: 'x' }] },
    ],
  },
  advertisingPlansGetInputSchema: {
    accepted: [{ tenantId: ID, planId: ID2 }, versionOf],
    refused: [...ids('tenantId', 'planId'), ...needed('planId'), { version: 0 }, { version: null }],
  },
  advertisingPlansGetOutputSchema: {
    accepted: [
      plan,
      { ...plan, source: 'ai', savedBy: null, launchedBy: anna, lastDay: '2027-06-30' },
    ],
    refused: [
      { status: null },
      { version: 0 },
      { source: 'policy' },
      { savedBy: ID2 },
      { lastDay: '2027-06-31' },
      ...amounts('problemsLeftOut'),
      ...needed('plan', 'problems', 'createdAt', 'lastDay', 'savedBy', 'launchedBy'),
    ],
  },
  advertisingPlansSaveInputSchema: {
    accepted: [
      { tenantId: ID, plan: { campaigns: [] } },
      // The kernel says what is wrong with these.
      { tenantId: ID, planId: ID2, plan: null },
      { tenantId: ID, plan: 'x'.repeat(256 * 1024 - 2) },
    ],
    refused: [
      ...ids('tenantId', 'planId'),
      ...needed('tenantId', 'plan'),
      { plan: 'x'.repeat(256 * 1024 - 1) },
      // Two bytes each.
      { plan: 'å'.repeat(128 * 1024) },
      { plan: 1n },
    ],
  },
  advertisingPlansSaveOutputSchema: {
    accepted: [{ planId: ID, version: 1, problems: [problem], problemsLeftOut: 0 }],
    refused: [{ version: 0 }, ...needed('problems', 'problemsLeftOut')],
  },
  advertisingPlansPreviewInputSchema: {
    accepted: [versionOf],
    refused: [...ids('tenantId', 'planId'), ...needed('version')],
  },
  advertisingPlansPreviewOutputSchema: {
    accepted: [preview, { ...preview, worstCase }],
    refused: [
      { problems: null },
      { worstCase: undefined },
      ...amounts('problemsLeftOut'),
      ...[
        { verdict: 'ok' },
        { from: undefined },
        { to: { any: 1 } },
        { figures: { a: null } },
        { currency: undefined },
      ].map((other) => ({ changes: [{ ...preview.changes[0], ...other }] })),
    ],
  },
  advertisingPlansLaunchInputSchema: {
    accepted: [versionOf],
    refused: [...ids('tenantId', 'planId'), ...needed('version'), { version: 1.5 }],
  },
  advertisingPlansLaunchOutputSchema: {
    accepted: [{ changes: 0 }],
    refused: amounts('changes'),
  },
  advertisingPlansEndInputSchema: {
    accepted: [{ tenantId: ID, planId: ID2 }],
    refused: [...ids('tenantId', 'planId'), ...needed('planId')],
  },
  advertisingPlansEndOutputSchema: { accepted: [{ pausing: 1 }], refused: amounts('pausing') },
  advertisingChangesListInputSchema: {
    accepted: [
      { tenantId: ID },
      { tenantId: ID, platform: 'amazon', state: 'proposed', cursor: 'abc' },
    ],
    refused: [
      ...ids('tenantId'),
      ...needed('tenantId'),
      { platform: 'x' },
      { state: 'month_turn' },
      { cursor: '' },
      { cursor: 'x'.repeat(401) },
    ],
  },
  advertisingChangeSchema: CHANGE,
  advertisingChangesGetInputSchema: {
    accepted: [{ tenantId: ID, changeId: ID2 }],
    refused: [...ids('tenantId', 'changeId'), ...needed('tenantId', 'changeId')],
  },
  advertisingChangesGetOutputSchema: CHANGE,
  advertisingChangesListOutputSchema: {
    accepted: [
      { changes: CHANGE.accepted, nextCursor: 'abc' },
      { changes: [], nextCursor: null },
    ],
    refused: [
      { nextCursor: undefined },
      ...CHANGE.refused.map((other) => ({ changes: [{ ...change, ...other }] })),
    ],
  },
  advertisingChangesDecideInputSchema: {
    accepted: [
      { tenantId: ID, ids: [ID, ID2], decision: 'approve' },
      { tenantId: ID, ids: [ID], decision: 'reject' },
    ],
    refused: [
      ...ids('tenantId'),
      { ids: [] },
      { ids: [ID, ID] },
      { ids: ['x'] },
      {
        ids: Array.from(
          { length: 201 },
          (_, n) => `0190f12c-7e5f-7000-8000-${String(n).padStart(12, '0')}`,
        ),
      },
      { decision: 'undo' },
      { decision: undefined },
    ],
  },
  advertisingChangesDecideOutputSchema: {
    accepted: [{ decided: 2 }],
    refused: amounts('decided'),
  },
  advertisingChangesUndoInputSchema: {
    accepted: [{ tenantId: ID, changeId: ID2 }],
    refused: [...ids('tenantId', 'changeId'), ...needed('changeId')],
  },
  advertisingChangesUndoOutputSchema: { accepted: [{ changeId: ID }], refused: ids('changeId') },
};

const LISTS: Record<string, string[]> = {
  advertisingModeSchema: ['automatic', 'approve', 'suggest'],
  advertisingLimitsSetErrorSchema: ['over_budget'],
  advertisingChangeStateSchema: [
    'proposed',
    'waiting',
    'ready',
    'sending',
    'unknown',
    'applied',
    'failed',
    'refused',
    'cancelled',
  ],
  advertisingChangesDecideErrorSchema: ['suggest_only', 'too_old'],
  advertisingChangesUndoErrorSchema: ['not_applied', 'changed_since', 'not_undoable'],
};

const all = schemas as unknown as Record<string, z.ZodType>;
const passes = (name: string, value: unknown) => (all[name] as z.ZodType).safeParse(value).success;

/** Members that hold what somebody else gives a shape to: a plan, and figures by their name. */
const OPEN = ['plan', 'params', 'figures'];

/** `value` with an unknown member, once in every object of ours that stands in it. */
function withStranger(value: unknown): unknown[] {
  if (value === null || typeof value !== 'object') return [];
  const inside = Object.entries(value).flatMap(([key, member]) =>
    (OPEN.includes(key) ? [] : withStranger(member)).map((changed) =>
      Array.isArray(value)
        ? value.map((old, n) => (String(n) === key ? changed : old))
        : { ...value, [key]: changed },
    ),
  );
  return Array.isArray(value) ? inside : [{ ...value, message: 'x' }, ...inside];
}

describe('the forms of the staff procedures of advertising', () => {
  it('are all in the tables of this file', () => {
    const forms = Object.keys(all).filter((name) => name.endsWith('Schema'));
    expect(forms.sort()).toEqual(
      [...Object.keys(TABLES), ...Object.keys(LISTS), 'advertisingPlanSchema'].sort(),
    );
  });

  it.each(Object.entries(TABLES))('%s', (name, { accepted, refused }) => {
    for (const value of accepted) expect([value, passes(name, value)]).toEqual([value, true]);
    for (const other of refused) {
      expect([other, passes(name, { ...accepted[0], ...other })]).toEqual([other, false]);
    }
    for (const value of accepted.flatMap(withStranger)) {
      expect([value, passes(name, value)]).toEqual([value, false]);
    }
  });

  it.each(Object.entries(LISTS))('%s has these and no other', (name, options) => {
    expect((all[name] as unknown as { options: string[] }).options).toEqual(options);
  });

  it('a plan that is a circle or too deep is refused, not thrown', () => {
    const circle: Record<string, unknown> = {};
    circle.self = circle;
    let deep: unknown = [];
    for (let n = 0; n < 100_000; n += 1) deep = [deep];
    expect(passes('advertisingPlanSchema', circle)).toBe(false);
    expect(passes('advertisingPlanSchema', deep)).toBe(false);
  });
});

/** What is looked at of a schema's insides. */
interface Def {
  type: string;
  shape?: Record<string, z.ZodType>;
  catchall?: z.ZodType;
  element?: z.ZodType;
  innerType?: z.ZodType;
  options?: z.ZodType[];
}
const defOf = (schema: z.ZodType) => (schema as unknown as { _zod: { def: Def } })._zod.def;
/** Every schema below this one, itself too; `accounts.[].name` is the path of a member. */
function walk(schema: z.ZodType, path = ''): { path: string; schema: z.ZodType }[] {
  const { shape = {}, element, innerType, options = [] } = defOf(schema);
  const at = (step: string) => (path === '' ? step : `${path}.${step}`);
  return [
    { path, schema },
    ...Object.entries(shape).flatMap(([key, member]) => walk(member, at(key))),
    ...(element ? walk(element, at('[]')) : []),
    ...(innerType ? walk(innerType, path) : []),
    ...options.filter((option) => typeof option === 'object').flatMap((o) => walk(o, path)),
  ];
}

const router = {
  tenant: advertisingTenant,
  limits: advertisingLimits,
  plans: advertisingPlans,
  changes: advertisingChanges,
};
const OURS: Record<string, { meta: AdminMeta; input: z.ZodType; output: z.ZodType }> = {};
eachProcedure(router, (path, procedure) => {
  if (!isContractProcedure(procedure)) return;
  const { meta, inputSchema, outputSchema } = procedure['~orpc'];
  OURS[path.join('.')] = {
    meta: meta as AdminMeta,
    input: inputSchema as z.ZodType,
    output: outputSchema as z.ZodType,
  };
});

/** The table of Q41.1187, with `changes.get`. */
const PERMISSIONS: Record<string, AdminMeta['permission']> = {
  'tenant.get': 'advertising.read',
  'tenant.setMode': 'advertising.manage',
  'tenant.stop': 'advertising.manage',
  'tenant.start': 'advertising.manage',
  'limits.set': 'advertising.money',
  'limits.setCeiling': 'advertising.money',
  'plans.list': 'advertising.read',
  'plans.get': 'advertising.read',
  'plans.preview': 'advertising.read',
  'plans.save': 'advertising.manage',
  'plans.launch': 'advertising.manage',
  'plans.end': 'advertising.manage',
  'changes.list': 'advertising.read',
  'changes.get': 'advertising.read',
  'changes.decide': 'advertising.manage',
  'changes.undo': 'advertising.manage',
};

/** Compiles only while a client made from the contracts has every procedure. */
export const calls = ({
  tenant: t,
  limits,
  plans,
  changes,
}: ContractRouterClient<typeof router>) => {
  const one = { tenantId: ID };
  const version = { ...one, planId: ID, version: 1 };
  return {
    'tenant.get': () => t.get(one),
    'tenant.setMode': () => t.setMode({ ...one, mode: 'approve' }),
    'tenant.stop': () => t.stop({ ...one, reason: 'x' }),
    'tenant.start': () => t.start({ ...one, reason: 'x' }),
    'limits.set': () => limits.set({ ...one, accountId: ID, amountMinor: 0 }),
    'limits.setCeiling': () => limits.setCeiling({ ...one, ceiling: null }),
    'plans.list': () => plans.list(one),
    'plans.get': () => plans.get({ ...one, planId: ID }),
    'plans.preview': () => plans.preview(version),
    'plans.save': () => plans.save({ ...one, plan: {} }),
    'plans.launch': () => plans.launch(version),
    'plans.end': () => plans.end({ ...one, planId: ID }),
    'changes.list': () => changes.list(one),
    'changes.get': () => changes.get({ ...one, changeId: ID }),
    'changes.decide': () => changes.decide({ ...one, ids: [ID], decision: 'reject' }),
    'changes.undo': () => changes.undo({ ...one, changeId: ID }),
  };
};

describe('the staff contracts, not mounted yet', () => {
  it('have every procedure with its permission', () => {
    const none = { tenant: {}, limits: {}, plans: {}, changes: {} };
    expect(Object.keys(calls(none as ContractRouterClient<typeof router>)).sort()).toEqual(
      Object.keys(PERMISSIONS).sort(),
    );
    expect(
      Object.fromEntries(Object.entries(OURS).map(([path, { meta }]) => [path, meta])),
    ).toEqual(
      Object.fromEntries(
        Object.entries(PERMISSIONS).map(([path, permission]) => [
          path,
          { feature: 'admin.core', permission },
        ]),
      ),
    );
    expect(contractToJson(router).procedures).toHaveLength(Object.keys(PERMISSIONS).length);
  });

  it('name their errors, and `changes.get` answers a row of the list', () => {
    expect(advertisingLimitsErrors.set).toBe(schemas.advertisingLimitsSetErrorSchema);
    expect(advertisingChangesErrors.decide).toBe(schemas.advertisingChangesDecideErrorSchema);
    expect(advertisingChangesErrors.undo).toBe(schemas.advertisingChangesUndoErrorSchema);
    expect(advertisingForms.advertisingChangesListOutputSchema.shape.changes.element).toBe(
      OURS['changes.get']?.output,
    );
  });

  it.each(Object.entries(OURS))('%s: strict, and null is told from 0', (_, { input, output }) => {
    for (const { path, schema } of [input, output].flatMap((s) => walk(s))) {
      const { type, catchall, innerType } = defOf(schema);
      if (type === 'object')
        expect([path, catchall && defOf(catchall).type]).toEqual([path, 'never']);
      if (type !== 'nullable' || !/Minor$/.test(path)) continue;
      expect([path, schema.safeParse(null).data, schema.safeParse(0).data]).toEqual([
        path,
        null,
        0,
      ]);
      expect([path, innerType?.safeParse(null).success]).toEqual([path, false]);
      expect([path, schema.safeParse(undefined).success]).toEqual([path, false]);
    }
  });

  it('never answer a staff id without its name beside it', () => {
    const found: string[] = [];
    for (const [name, { output }] of Object.entries(OURS)) {
      for (const { path, schema } of walk(output)) {
        const last = path.split('.').at(-1) ?? '';
        // `stopped.by`, `setBy`, a `staffId`; `byStaff` and `stoppedByStaff` are a yes or no.
        if (!/(^by|By)$|staff/i.test(last)) continue;
        const { type, innerType } = defOf(schema);
        if (type === 'boolean' || schema === schemas.advertisingStaffSchema) continue;
        expect([name, path, innerType === schemas.advertisingStaffSchema]).toEqual([
          name,
          path,
          true,
        ]);
        found.push(`${name} ${path}`);
      }
    }
    expect(found.sort()).toEqual(
      [
        'changes.get decidedBy',
        'changes.get undoneBy',
        'changes.list changes.[].decidedBy',
        'changes.list changes.[].undoneBy',
        'limits.set limits.[].setBy',
        'plans.get launchedBy',
        'plans.get savedBy',
        'tenant.get accounts.[].modeSetBy',
        'tenant.get accounts.[].stoppedBy',
        'tenant.get limits.[].setBy',
        'tenant.get modeSetBy',
        'tenant.get stopped.by',
      ].sort(),
    );
  });
});

/** Design part 41, section 12: screen, what it must do, the procedure, and the member it reads or sends. */
const SCREENS: [screen: string, does: string, procedure: string, member: string][] = [
  ['One tenant', 'accounts', 'tenant.get', 'accounts.[].name'],
  ['One tenant', 'accounts: the Page', 'tenant.get', 'accounts.[].identity.name'],
  ['One tenant', 'accounts: what holds them back', 'tenant.get', 'accounts.[].protection'],
  ['One tenant', 'accounts: how fresh', 'tenant.get', 'accounts.[].figuresReadAt'],
  ['One tenant', 'accounts: spent this month', 'tenant.get', 'accounts.[].spentThisMonthMinor'],
  ['One tenant', 'accounts: who stopped it', 'tenant.get', 'accounts.[].stoppedBy.name'],
  ['One tenant', 'accounts: what is missing', 'tenant.get', 'needs.[].code'],
  ['One tenant', 'accounts: stop one', 'tenant.stop', '> accountId'],
  ['One tenant', 'accounts: go on', 'tenant.start', '> accountId'],
  ['One tenant', 'limits', 'tenant.get', 'limits.[].amountMinor'],
  ['One tenant', 'limits: who set it', 'tenant.get', 'limits.[].setBy.name'],
  ['One tenant', 'limits: set one', 'limits.set', '> amountMinor'],
  ['One tenant', 'limits: all of them after it', 'limits.set', 'limits.[].amountMinor'],
  ['One tenant', 'limits: the ceiling', 'tenant.get', 'ceiling.amountMinor'],
  ['One tenant', 'limits: set the ceiling', 'limits.setCeiling', '> ceiling.currency'],
  ['One tenant', 'limits: the budget', 'tenant.get', 'budget.amountMinor'],
  ['One tenant', 'limits: the money', 'tenant.get', 'funds.leftMinor'],
  ['One tenant', 'limits: spent per month', 'tenant.get', 'months.[].spentMinor'],
  ['One tenant', 'limits: our cost per month', 'tenant.get', 'months.[].platformFeeMinor'],
  ['One tenant', 'limits: the most it can cost', 'tenant.get', 'worstCase.totalMinor'],
  ['One tenant', 'modes', 'tenant.get', 'mode'],
  ['One tenant', 'modes: of an account', 'tenant.get', 'accounts.[].mode'],
  ['One tenant', 'modes: set', 'tenant.setMode', '> mode'],
  ['One tenant', 'plan: which', 'plans.list', 'plans.[].planId'],
  ['One tenant', 'plan as text, and the texts as they look', 'plans.get', 'plan'],
  ['One tenant', 'plan as text: whose', 'plans.get', 'source'],
  ['One tenant', 'plan as text: until when', 'plans.get', 'lastDay'],
  ['One tenant', 'plan as text: save it', 'plans.save', '> plan'],
  ['One tenant', 'plan as text: what is wrong', 'plans.save', 'problems.[].path'],
  ['One tenant', 'plan as difference: before', 'plans.preview', 'changes.[].from'],
  ['One tenant', 'plan as difference: after', 'plans.preview', 'changes.[].to'],
  ['One tenant', 'plan as difference: in what currency', 'plans.preview', 'changes.[].currency'],
  ['One tenant', 'plan as difference: what the guard says', 'plans.preview', 'changes.[].reasons'],
  ['One tenant', 'plan as difference: the most it costs', 'plans.preview', 'worstCase.totalMinor'],
  ['One tenant', 'launch', 'plans.launch', 'changes'],
  ['One tenant', 'end', 'plans.end', 'pausing'],
  ['Changes', 'the list', 'changes.list', 'changes.[].kind'],
  ['Changes', 'the list: what about', 'changes.list', 'changes.[].campaignKey'],
  ['Changes', 'the list: before', 'changes.list', 'changes.[].from'],
  ['Changes', 'the list: after', 'changes.list', 'changes.[].to'],
  ['Changes', 'the list: what became of it', 'changes.list', 'changes.[].state'],
  ['Changes', 'the list: more', 'changes.list', 'nextCursor'],
  ['Changes', 'one of them', 'changes.get', 'state'],
  ['Changes', 'with reason', 'changes.list', 'changes.[].reason.code'],
  ['Changes', 'with reason: who asked', 'changes.list', 'changes.[].basis'],
  ['Changes', 'with figures', 'changes.list', 'changes.[].reason.figures'],
  ['Changes', "with the guard's sums", 'changes.list', 'changes.[].guard.totalMinor'],
  ['Changes', "with the guard's reasons", 'changes.list', 'changes.[].guardReasons'],
  ['Changes', 'approve, reject: which', 'changes.list', 'changes.[].needsApproval'],
  ['Changes', 'approve, reject', 'changes.decide', '> decision'],
  ['Changes', 'approve, reject: who did', 'changes.list', 'changes.[].decidedBy.name'],
  ['Changes', 'undo: which', 'changes.list', 'changes.[].undoable'],
  ['Changes', 'undo', 'changes.undo', '> changeId'],
  ['Changes', 'undo: who did', 'changes.list', 'changes.[].undoneBy.name'],
];

describe('the two screens of one tenant', () => {
  it.each(SCREENS)('%s: %s', (_screen, _does, name, member) => {
    const sent = member.startsWith('> ');
    const schema = sent ? OURS[name]?.input : OURS[name]?.output;
    const paths = schema ? walk(schema).map(({ path }) => path) : [];
    expect(paths).toContain(sent ? member.slice(2) : member);
  });

  it('read or send something of every procedure', () => {
    const used = new Set(SCREENS.map(([, , name]) => name));
    expect(Object.keys(PERMISSIONS).filter((name) => !used.has(name))).toEqual([]);
  });
});
