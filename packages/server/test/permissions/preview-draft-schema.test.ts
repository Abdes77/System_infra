// configuration.md §8.3: what a draft says about the record types and fields that are published
// has no effect on the records of a preview (review of the preview repair for main). The draft
// takes the `hidden` tag off a field and gives fields a default, a number pattern, a formula over
// the hidden field, another type, other options and `required`, and the type a rule. Every read
// with the header `1` or `live` answers as without it, and so does every write with `live`. The
// member's own role removed in the draft keeps its published rights, and a preview as it is the
// member's own.
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  AMOUNT,
  COMPANY,
  DEAL,
  LIMITED_ROLE,
  type Member,
  NAME,
  objectOf,
  PROBABILITY,
  STAGE,
} from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace, pageIdsOf, pageOp } from './support.ts';

type Headers = Record<string, string>;
const NONE: Headers = {};
const PREVIEWS: Headers[] = [{ 'x-config-preview': '1' }, { 'x-config-preview': 'live' }];
const LIVE: Headers = { 'x-config-preview': 'live' };
const actor = { userId: null, staffId: null, requestId: 'preview-draft-schema-test' };
const allow = { allow: true };
const everything = { read: allow, create: allow, update: allow, delete: allow };
const AMOUNT_TEXT = /7654321|76543[.,]21|76,543\.21/;
const DESCRIPTION = objectOf('field', 'description', DEAL).id;
const CODE = newId();
const REFERENCE = newId();
const DRAFT_PAGE = newId();
const FIELDS = [NAME, AMOUNT, STAGE, PROBABILITY, DESCRIPTION, CODE, REFERENCE];

let g: GrantWorkspace;
let dealId = '';
const admin = () => g.ws.members.admin;
const mover = () => g.ws.mover;

async function ok<T>(m: Member, procedure: string, input?: unknown, headers = NONE): Promise<T> {
  const res = await g.call(m, procedure, input, headers);
  expect(res.status, `${procedure} ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}
const apply = async (ops: unknown[]) =>
  ok(admin(), 'builder.draftApply', { expectedRev: (await g.draft()).rev, ops });
const textField = (extra: Record<string, unknown> = {}) => ({
  typeId: DEAL,
  type: 'text',
  name: { en: 'Text' },
  order: 95,
  ...extra,
});
/** The draft operation that changes members of a template field's body. */
const change = (key: string, patch: Record<string, unknown>) => {
  const field = objectOf('field', key, DEAL);
  return { op: 'update', id: field.id, body: { ...field.body, ...patch } };
};

/** The answers of every way to read deals, through each field. */
async function reads(headers: Headers) {
  const calls: [string, unknown][] = [
    ['records.get', { typeId: DEAL, id: dealId }],
    ['records.labels', { typeId: DEAL, ids: [dealId] }],
    ['records.computed', { typeId: DEAL, ids: [dealId] }],
    ['records.history', { typeId: DEAL, id: dealId }],
    ['records.search', { query: 'Schema' }],
    ['records.list', { typeId: COMPANY }],
    ['formulas.plans', undefined],
  ];
  for (const field of FIELDS) {
    const sort = [{ field, dir: 'asc' }];
    const filter = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field } } } };
    calls.push(
      ['records.list', { typeId: DEAL, sort }],
      ['records.list', { typeId: DEAL, filter }],
      ['records.totals', { typeId: DEAL, measures: [{ fn: 'count' }], groupBy: { field } }],
      ['records.totals', { typeId: DEAL, measures: [{ fn: 'sum', field }] }],
      ['records.exportCsv', { typeId: DEAL, sort }],
    );
  }
  const out: { call: string; status: number; data: unknown }[] = [];
  for (const [procedure, input] of calls) {
    const { status, data } = await g.call(mover(), procedure, input, headers);
    if (procedure === 'records.exportCsv' && status === 200) {
      // An export says up to when its data reaches (`asOf`, track TS9A), a moment of its own call:
      // checked here, and left out of what two calls must share.
      const { asOf, ...rest } = data as { asOf?: unknown };
      expect(asOf).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      out.push({ call: `${procedure} ${JSON.stringify(input)}`, status, data: rest });
      continue;
    }
    out.push({ call: `${procedure} ${JSON.stringify(input)}`, status, data });
  }
  return out;
}

/** Creates a deal of the values and removes it again: the status and the stored values. */
async function created(values: Record<string, unknown>, headers: Headers) {
  const res = await g.call(mover(), 'records.create', { typeId: DEAL, values }, headers);
  if (res.status !== 200) return { status: res.status, data: res.data };
  const { id, version } = res.data as { id: string; version: number };
  const stored = await ok<{ values: unknown }>(admin(), 'records.get', { typeId: DEAL, id });
  await ok(admin(), 'records.remove', { typeId: DEAL, id, expectedVersion: version });
  return { status: 200, data: stored.values };
}

beforeAll(async () => {
  g = await grantWorkspace({
    features: {
      'builder.role_preview': true,
      'records.csv': true,
      'records.search': true,
      'records.history': true,
      'records.formulas': true,
    },
  });
  await g.discard();
  await apply([
    { op: 'add', object: { id: CODE, kind: 'field', key: 'x_code', body: textField() } },
    { op: 'add', object: { id: REFERENCE, kind: 'field', key: 'x_reference', body: textField() } },
  ]);
  const d = await g.draft();
  await ok(admin(), 'builder.publish', { baseVersion: d.baseVersion, expectedRev: d.rev });
  await setUserRoles(g.ws.db, actor, mover().userId, [g.roleOf['config.publish'], LIMITED_ROLE]);
  const deal = await ok<{ id: string }>(admin(), 'records.create', {
    typeId: DEAL,
    values: {
      [NAME]: 'Schema deal',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 7654321, currency: 'EUR' },
      [PROBABILITY]: 40,
      [DESCRIPTION]: 'As published',
      [CODE]: 'C-1',
      [REFERENCE]: 'R-1',
    },
  });
  dealId = deal.id;
}, 240_000);

afterAll(async () => {
  await g?.discard();
});

describe('a draft that changes published record types and fields', () => {
  beforeAll(async () => {
    await g.discard();
    const type = objectOf('record_type', 'deal');
    const rule = { id: newId(), check: 'name <> "Refused by the draft"', message: { en: 'No' } };
    const secret = 'IF(ISBLANK(amount), "none", "has an amount")';
    await apply([
      pageOp(DRAFT_PAGE, 'x_schema_page'),
      {
        op: 'update',
        id: LIMITED_ROLE,
        body: {
          name: { en: 'Limited' },
          grants: {},
          rules: { [DEAL]: everything, [COMPANY]: everything },
        },
      },
      { op: 'update', id: type.id, body: { ...type.body, rules: [rule] } },
      { op: 'update', id: CODE, body: textField({ defaultValue: { formula: 'name' } }) },
      {
        op: 'update',
        id: REFERENCE,
        body: textField({ autoNumber: { pattern: 'DRAFT-{seq:4}' } }),
      },
      change('description', { type: 'text', computed: { formula: secret } }),
      change('probability', { type: 'text', required: true }),
      change('stage', { options: [{ id: 'drafted', label: { en: 'Drafted' } }] }),
    ]);
  }, 60_000);

  it('answers every read of a preview as without the header', async () => {
    const plain = await reads(NONE);
    // Controls: deals are read, companies are not, and a hidden field is unknown.
    const statuses = new Set(plain.map((r) => r.status));
    expect([...statuses].sort()).toEqual([200, 403, 422]);
    for (const headers of PREVIEWS) {
      const label = JSON.stringify(headers);
      expect(await pageIdsOf(g, mover(), headers), label).toContain(DRAFT_PAGE);
      const answered = await reads(headers);
      expect(answered, label).toEqual(plain);
      expect(JSON.stringify(answered), label).not.toMatch(AMOUNT_TEXT);
      expect(JSON.stringify(answered), label).not.toContain('has an amount');
    }
  }, 120_000);

  it('writes with `live` as without the header', async () => {
    const values = { [NAME]: 'Written', [STAGE]: 'lead' };
    const cases: [Record<string, unknown>, number][] = [
      // No draft default, number or formula is stored, and no draft field is required.
      [values, 200],
      [{ ...values, [PROBABILITY]: 5, [DESCRIPTION]: 'Own', [REFERENCE]: 'Own' }, 200],
      [{ ...values, [NAME]: 'Refused by the draft' }, 200],
      [{ ...values, [STAGE]: 'drafted' }, 422],
      [{ ...values, [PROBABILITY]: 'text' }, 422],
    ];
    for (const [given, status] of cases) {
      const plain = await created(given, NONE);
      expect(plain.status, JSON.stringify(plain.data)).toBe(status);
      expect(await created(given, LIVE), JSON.stringify(given)).toEqual(plain);
    }
  }, 60_000);
});

describe('a draft that removes a role of the previewer', () => {
  it('leaves the published rights, and a preview as that role is their own', async () => {
    await g.discard();
    const plain = await reads(NONE);
    await apply([pageOp(DRAFT_PAGE, 'x_schema_page'), { op: 'remove', id: LIMITED_ROLE }]);
    for (const headers of PREVIEWS) {
      expect(await pageIdsOf(g, mover(), headers)).toContain(DRAFT_PAGE);
      expect(await reads(headers)).toEqual(plain);
      const asRemoved = { ...headers, 'x-config-preview-roles': LIMITED_ROLE };
      expect(await reads(asRemoved)).toEqual(plain);
    }
  }, 120_000);
});
