// The forms of the staff procedures of one tenant's advertising (Q41.1187; step TADSS25b), each with values
// that pass and values that do not. A new form without a line here fails the first test.
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import * as schemas from '../src/advertising/schemas.ts';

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
  currency: 'USD',
  timeZone: 'UTC',
  status: 'requested',
  mode: null,
  stopCause: null,
  figuresThrough: null,
};
const tenant = {
  state: 'on',
  mode: 'automatic',
  stopped: { at: AT, byStaff: true, reason: null },
  budget: { amountMinor: 60_000, currency: 'USD' },
  ceiling: { amountMinor: 500_000, currency: 'USD' },
  limits: [{ accountId: ID, amountMinor: 0, currency: 'USD' }],
  accounts: [account],
  months: [{ month: '2027-02', currency: 'USD', spentMinor: null }],
  needs: [{ code: 'mailbox', platform: null }],
  worstCase: { totalMinor: 1, totalNextMinor: 0, currency: 'USD' },
};
const change = {
  changeId: ID,
  accountId: ID,
  platform: 'meta',
  planId: null,
  kind: 'set_budget',
  raising: true,
  reason: { code: 'plan', figures: { from: 1_000, day: '2027-02-10' } },
  state: 'month_turn',
  waitReason: 'month_turn',
  cancelReason: null,
  nextAt: AT,
  errorCode: '100',
  errorMessage: 'Invalid parameter',
  createdAt: AT,
  sentAt: null,
  approvedAt: null,
};
const preview = {
  problems: [],
  changes: [
    {
      kind: 'create_campaign',
      accountId: ID,
      platform: 'google',
      campaignKey: 'c1',
      verdict: 'refused',
      reasons: ['funds'],
    },
  ],
};
const versionOf = { tenantId: ID, planId: ID, version: 1 };
const plan = { planId: ID, status: 'draft', version: 2, plan: { any: 1 }, problems: [problem] };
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

const TABLES: Record<string, Table> = {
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
        accounts: [
          {
            ...account,
            externalId: '1',
            mode: 'suggest',
            // As long as the column holds.
            stopCause: 'x'.repeat(60),
            figuresThrough: '2027-02-09',
          },
        ],
      },
    ],
    refused: [
      { ceiling: null },
      { mode: null },
      { state: 'closed' },
      { limits: [{ accountId: ID, amountMinor: -1, currency: 'USD' }] },
      { months: [{ month: '2027-13', currency: 'USD', spentMinor: 1 }] },
      { accounts: [{ ...account, stopCause: 'The card was declined' }] },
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
  advertisingLimitsSetOutputSchema: OK,
  advertisingLimitsSetCeilingInputSchema: {
    accepted: [
      { tenantId: ID, amountMinor: null },
      { tenantId: ID, amountMinor: 0 },
    ],
    refused: [...ids('tenantId'), ...amounts('amountMinor'), ...needed('amountMinor')],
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
    accepted: [plan],
    refused: [{ status: null }, { version: 0 }, ...needed('plan', 'problems')],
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
    accepted: [{ planId: ID, version: 1, problems: [problem] }],
    refused: [{ version: 0 }, { problems: undefined }],
  },
  advertisingPlansPreviewInputSchema: {
    accepted: [versionOf],
    refused: [...ids('tenantId', 'planId'), ...needed('version')],
  },
  advertisingPlansPreviewOutputSchema: {
    accepted: [preview],
    refused: [{ problems: null }, { changes: [{ ...preview.changes[0], verdict: 'ok' }] }],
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
  advertisingChangesListOutputSchema: {
    accepted: [
      { changes: [change], nextCursor: 'abc' },
      {
        changes: [
          { ...change, state: 'applied', planId: ID2, errorCode: null, errorMessage: null },
        ],
        nextCursor: null,
      },
    ],
    refused: [
      { nextCursor: undefined },
      { changes: [{ ...change, errorMessage: 'x'.repeat(1001) }] },
      { changes: [{ ...change, state: 'x' }] },
      { changes: [{ ...change, reason: { code: 'plan', figures: { a: { b: 1 } } } }] },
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
