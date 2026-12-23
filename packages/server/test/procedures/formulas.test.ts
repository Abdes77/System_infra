// `formulas.*` (step T07DS12; docs/design/part-07.md 2.13, 2.28, 4.7 "Procedures", 4.8): `check`
// against the caller's draft for each purpose, with issues and their positions, the mode of a
// computed formula and the condition of a simple show-when; `functions`; `plans` as an
// administrator and as a role that does not see one input; `status` after a publish (the reconcile
// that follows it); `retry` of a failed field, which queues `formula.recalc`. Every procedure but
// `plans` (feature `core`) is NOT_FOUND while the tenant lacks `records.formulas`.
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { failComputed, reconcileComputed } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { invoiceSchema, typeByKey } from '../../../records/test/documents/support.ts';
import { formulaCheck } from '../../src/procedures/formulas.ts';
import { testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { overrideFeatures } from '../permissions/support.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  type Member,
  objectOf,
  PROBABILITY,
  type Workspace,
} from './support.ts';

const DOUBLE = '0190f300-0000-7000-8000-000000075001';
const AMOUNT2 = '0190f300-0000-7000-8000-000000075002';
const SHOWN = '0190f300-0000-7000-8000-000000075003';
const DEFAULTED = '0190f300-0000-7000-8000-000000075004';
const EDITOR_ROLE = '0190f300-0000-7000-8000-000000075005';
const PROB_RULE = '0190f300-0000-7000-8000-000000075006';
const AMOUNT_RULE = '0190f300-0000-7000-8000-000000075007';
const COMPANY_RULE = '0190f300-0000-7000-8000-000000075008';

const template = readTemplate(join(templatesDir, 'crm')) as { id: string };
// The template's own stored formulas (step T10DS01): the quote total and the quote line amount.
const QUOTE = objectOf('record_type', 'quote').id;
const QUOTE_LINE = objectOf('record_type', 'quote_line').id;
const QUOTE_TOTAL = objectOf('field', 'total', QUOTE).id;
const LINE_AMOUNT = objectOf('field', 'amount', QUOTE_LINE).id;
const field = (id: string, key: string, body: Record<string, unknown>) =>
  ({
    id,
    kind: 'field',
    key,
    rev: 1,
    body: { typeId: DEAL, name: { en: key }, ...body },
  }) as ConfigObject;
/** A template object with `rules` added to its body, as a tenant's override of it. */
const withRules = (o: ConfigObject, rules: unknown[]) =>
  ({
    ...o,
    rev: o.rev + 1,
    base: { layer: template.id, rev: o.rev },
    body: { ...o.body, rules },
  }) as ConfigObject;

const extra: ConfigObject[] = [
  field(DOUBLE, 'x_double', {
    type: 'number',
    order: 900,
    computed: { formula: 'probability * 2' },
  }),
  field(AMOUNT2, 'x_amount2', {
    type: 'money',
    order: 901,
    computed: { formula: 'ROUND(amount * 2, 2)' },
  }),
  field(SHOWN, 'x_shown', { type: 'text', order: 902, showWhen: { formula: 'probability > 50' } }),
  field(DEFAULTED, 'x_defaulted', {
    type: 'number',
    order: 903,
    defaultValue: { formula: '10' },
  }),
  withRules(objectOf('record_type', 'deal'), [
    {
      id: PROB_RULE,
      check: 'ISBLANK(probability) OR probability <= 100',
      message: { en: 'At most 100' },
      fieldId: PROBABILITY,
    },
    {
      id: AMOUNT_RULE,
      check: 'ISBLANK(amount) OR amount * 0 <= amount',
      message: { en: 'Not below 0' },
    },
  ]),
  withRules(objectOf('record_type', 'company'), [
    { id: COMPANY_RULE, check: 'name <> "Nope"', message: { en: 'Company rule' } },
  ]),
  // Edits the data model, sees no record type by itself.
  {
    id: EDITOR_ROLE,
    kind: 'role',
    key: 'x_data_editor',
    rev: 1,
    body: { name: { en: 'Data editor' }, grants: { 'config.edit.data': true }, rules: {} },
  } as ConfigObject,
];

const seedActor = { userId: null, staffId: null, requestId: 'formulas-procedures-test' };

interface Failure {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}
interface Check {
  ok: boolean;
  resultType?: unknown;
  mode?: string;
  issues: { code: string; from: number; to: number; name?: string }[];
  expr?: unknown;
}
type TypePlans = {
  computed: Record<string, { plan: { type?: unknown }; mode: string }>;
  defaults: Record<string, unknown>;
  showWhen: Record<string, unknown>;
  rules: { id: string; plan: unknown; fieldId?: string; message: Record<string, string> }[];
};
interface StatusRow {
  fieldId: string;
  typeId: string;
  state: string;
  done: number;
  total: number | null;
  error: string | null;
}

let ws: Workspace;
/** Made before the feature is turned on: the tenant has no `records.formulas` for it. */
let off: ReturnType<typeof testApp>;
let on: ReturnType<typeof testApp>;

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  off = testApp();
}, 120_000);

const callOff = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(off.as(m.session, ws.host).call(path, input));
const call = <T>(m: Member, path: string, input?: unknown) =>
  answer<T>(on.as(m.session, ws.host).call(path, input));
const check = async (m: Member, input: Record<string, unknown>) => {
  const res = await call<Check>(m, 'formulas.check', { typeId: DEAL, ...input });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data;
};

/** Plain SQL as the migrator in the tenant (`$1` is its id); committed. */
const rowsOf = <T>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query<T & Record<string, unknown>>(text, [ws.tenantId, ...params]);
    await c.query('commit');
    return rows as T[];
  });

describe('without records.formulas', () => {
  it('every procedure but plans is NOT_FOUND', async () => {
    const admin = ws.members.admin;
    const calls: [string, unknown][] = [
      ['formulas.check', { typeId: DEAL, formula: '1 > 0', purpose: 'rule' }],
      ['formulas.functions', undefined],
      ['formulas.status', {}],
      ['formulas.retry', { fieldId: DOUBLE }],
    ];
    for (const [path, input] of calls) {
      const res = await callOff<Failure>(admin, path, input);
      expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(404);
      expect(res.data.code, path).toBe('NOT_FOUND');
    }
    // `plans` needs `core`: published fields keep their plans when the plan loses the key.
    const plans = await callOff<{ types: Record<string, TypePlans> }>(admin, 'formulas.plans');
    expect(plans.status, JSON.stringify(plans.data)).toBe(200);
    expect(Object.keys(plans.data.types[DEAL]?.computed ?? {}).sort()).toEqual(
      [DOUBLE, AMOUNT2].sort(),
    );
  });
});

describe('with records.formulas', () => {
  beforeAll(async () => {
    await overrideFeatures(ws.tenantId, { 'records.formulas': true });
    on = testApp();
  });

  describe('formulas.check', () => {
    it('a computed formula: its result type and its mode, a refused stored value', async () => {
      const admin = ws.members.admin;
      expect(
        await check(admin, {
          formula: 'probability * 2',
          purpose: 'computed',
          fieldType: 'number',
        }),
      ).toEqual({ ok: true, resultType: 'number', mode: 'save', issues: [] });
      // `stored` on a formula that reads only its own record is refused (design 2.21).
      const formula = 'probability * 2';
      expect(
        await check(admin, { formula, purpose: 'computed', fieldType: 'number', stored: true }),
      ).toEqual({
        ok: false,
        resultType: 'number',
        issues: [{ code: 'invalid_setting', from: 0, to: formula.length }],
      });
      // Volatile: computed on read; stored is refused as well.
      const volatile = 'probability + YEAR(TODAY())';
      expect(await check(admin, { formula: volatile, purpose: 'computed' })).toMatchObject({
        ok: true,
        mode: 'read',
      });
      expect(
        await check(admin, { formula: volatile, purpose: 'computed', stored: true }),
      ).toMatchObject({ ok: false, issues: [{ code: 'invalid_setting' }] });
      // Reading another record: `read`, and `job` when stored.
      const cross = 'LEN(company.name)';
      expect(await check(admin, { formula: cross, purpose: 'computed' })).toMatchObject({
        ok: true,
        mode: 'read',
      });
      expect(
        await check(admin, { formula: cross, purpose: 'computed', stored: true }),
      ).toMatchObject({ ok: true, mode: 'job' });
      // A field of the draft computed on save keeps its reader `save` (one computed on read
      // makes it `read`: the draft test below).
      expect(
        await check(admin, { formula: 'x_double + 1', purpose: 'computed', fieldType: 'number' }),
      ).toMatchObject({ ok: true, mode: 'save' });
      // The result must be the field's type, one of the six a computed field may have.
      const text = 'name & "!"';
      expect(
        await check(admin, { formula: text, purpose: 'computed', fieldType: 'number' }),
      ).toMatchObject({ ok: false, issues: [{ code: 'result_type', from: 0, to: text.length }] });
      expect(
        await check(admin, { formula: text, purpose: 'computed', fieldType: 'choice' }),
      ).toEqual({ ok: false, issues: [{ code: 'invalid_setting', from: 0, to: text.length }] });
      // Money must be rounded by construction.
      expect(
        await check(admin, { formula: 'amount * 2', purpose: 'computed', fieldType: 'money' }),
      ).toMatchObject({ ok: false, issues: [{ code: 'money_needs_round' }] });
    });

    it('a default, a show-when with its condition, a rule; issues with their positions', async () => {
      const admin = ws.members.admin;
      expect(
        await check(admin, { formula: 'TODAY()', purpose: 'default', fieldType: 'date' }),
      ).toEqual({ ok: true, resultType: 'date', issues: [] });
      expect(
        await check(admin, { formula: '"x"', purpose: 'default', fieldType: 'number' }),
      ).toMatchObject({ ok: false, issues: [{ code: 'result_type' }] });
      // A default reads only its own record.
      expect(
        await check(admin, { formula: 'LEN(company.name)', purpose: 'default' }),
      ).toMatchObject({ ok: false, issues: [{ code: 'not_allowed_here' }] });

      // A simple show-when comes back as the version 1 condition the condition editor stores.
      const shown = await check(admin, { formula: 'probability > 50', purpose: 'showWhen' });
      expect(shown).toMatchObject({ ok: true, resultType: 'boolean', issues: [] });
      expect(shown.expr).toEqual({
        v: 1,
        root: { op: 'gt', left: { field: PROBABILITY }, right: { value: 50 } },
      });
      // Not of the simple subset: no condition, still a valid show-when.
      const len = await check(admin, { formula: 'LEN(name) > 3', purpose: 'showWhen' });
      expect(len).toMatchObject({ ok: true, issues: [] });
      expect(len.expr).toBeUndefined();
      // Not a boolean.
      expect(await check(admin, { formula: 'probability', purpose: 'showWhen' })).toMatchObject({
        ok: false,
        issues: [{ code: 'result_type' }],
      });

      expect(await check(admin, { formula: 'probability <= 100', purpose: 'rule' })).toEqual({
        ok: true,
        resultType: 'boolean',
        issues: [],
      });
      // An unknown name, with its characters and its name.
      const unknown = await check(admin, {
        formula: 'probability > nothing_here',
        purpose: 'rule',
      });
      expect(unknown.ok).toBe(false);
      expect(unknown.issues).toEqual([
        expect.objectContaining({ code: 'unknown_name', from: 14, to: 26 }),
      ]);
      // A syntax error at its place.
      const broken = await check(admin, { formula: 'probability >', purpose: 'rule' });
      expect(broken.ok).toBe(false);
      expect(broken.issues[0]?.code).toBe('syntax');
      expect(broken.issues[0]?.from).toBeGreaterThanOrEqual(12);
      // An unknown function.
      const fn = await check(admin, { formula: 'NOPE(1) > 0', purpose: 'rule' });
      expect(fn.issues).toEqual([expect.objectContaining({ code: 'unknown_function', from: 0 })]);
      expect(fn.mode).toBeUndefined();
    });

    it('checks against the draft: a field added only in the draft is known', async () => {
      const admin = ws.members.admin;
      const input = { formula: 'x_draft_only * 3', purpose: 'computed', fieldType: 'number' };
      const before = await check(admin, input);
      expect(before.issues.map((i) => i.code)).toEqual(['unknown_name']);
      const draft = await getDraft(ws.db);
      await applyDraftOps(ws.db, seedActor, {
        expectedRev: draft?.rev ?? 0,
        ops: [
          {
            op: 'add',
            object: {
              id: newId(),
              kind: 'field',
              key: 'x_draft_only',
              body: { typeId: DEAL, type: 'number', name: { en: 'Draft only' }, order: 950 },
            },
          },
          {
            op: 'add',
            object: {
              id: newId(),
              kind: 'field',
              key: 'x_draft_now',
              body: {
                typeId: DEAL,
                type: 'number',
                name: { en: 'Draft now' },
                order: 951,
                computed: { formula: 'YEAR(TODAY())' },
              },
            },
          },
        ] as never,
      });
      expect(await check(admin, input)).toEqual({
        ok: true,
        resultType: 'number',
        mode: 'save',
        issues: [],
      });
      // A formula over a draft field computed on read is computed on read too, and cannot be
      // stored (design 2.21), though it reads only its own record and nothing volatile itself.
      const overRead = { formula: 'x_draft_now + 1', purpose: 'computed', fieldType: 'number' };
      expect(await check(admin, overRead)).toEqual({
        ok: true,
        resultType: 'number',
        mode: 'read',
        issues: [],
      });
      expect(await check(admin, { ...overRead, stored: true })).toEqual({
        ok: false,
        resultType: 'number',
        issues: [{ code: 'invalid_setting', from: 0, to: overRead.formula.length }],
      });
      // Not yet published: the published plans do not know it.
      const plans = await call<{ types: Record<string, TypePlans> }>(admin, 'formulas.plans');
      expect(JSON.stringify(plans.data)).not.toContain('x_draft_only');
    });

    it('a hidden field and an unreadable type answer like ones that do not exist', async () => {
      // The mover edits the data model and reads deals without their amount.
      await setUserRoles(ws.db, seedActor, ws.mover.userId, [EDITOR_ROLE, LIMITED_ROLE]);
      const mover = ws.mover;
      const hidden = await check(mover, { formula: 'ISBLANK(amount)', purpose: 'rule' });
      const missing = await check(mover, { formula: 'ISBLANK(zzzzzz)', purpose: 'rule' });
      expect(hidden.ok).toBe(false);
      const strip = (c: Check) => c.issues.map(({ name: _name, ...rest }) => rest);
      expect(strip(hidden)).toEqual(strip(missing));
      expect(JSON.stringify(hidden)).not.toContain(AMOUNT);
      // A computed field over the hidden amount is hidden too.
      const over = await check(mover, { formula: 'x_amount2', purpose: 'computed' });
      expect(over.issues.map((i) => i.code)).toEqual(['unknown_name']);
      // The administrator sees both.
      expect(
        await check(ws.members.admin, { formula: 'ISBLANK(amount)', purpose: 'rule' }),
      ).toMatchObject({ ok: true });
      // A type the mover may not read is NOT_FOUND, as a type of nothing.
      for (const typeId of [COMPANY, newId()]) {
        const res = await call<Failure>(mover, 'formulas.check', {
          typeId,
          formula: '1 > 0',
          purpose: 'rule',
        });
        expect(res.status, JSON.stringify(res.data)).toBe(404);
        expect(res.data.code).toBe('NOT_FOUND');
      }
    });

    it('needs config.edit.data, and takes a formula of 1 to 4,000 characters', async () => {
      for (const m of [ws.members.limited, ws.members.viewer, ws.members.sales]) {
        const res = await call<Failure>(m, 'formulas.check', {
          typeId: DEAL,
          formula: '1 > 0',
          purpose: 'rule',
        });
        expect(res.status, `${m.role} ${JSON.stringify(res.data)}`).toBe(403);
      }
      for (const formula of ['', 'x'.repeat(4001)]) {
        const res = await call<Failure>(ws.members.admin, 'formulas.check', {
          typeId: DEAL,
          formula,
          purpose: 'rule',
        });
        expect(res.status).toBe(400);
      }
    });
  });

  describe('formulas.functions', () => {
    it('lists the functions with their parameters, ROUND among them, without help keys', async () => {
      const res = await call<{ functions: Record<string, unknown>[] }>(
        ws.members.limited,
        'formulas.functions',
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const round = res.data.functions.find((f) => f.name === 'ROUND');
      expect(round).toMatchObject({ name: 'ROUND', returns: expect.any(String), volatile: false });
      expect(Array.isArray(round?.params)).toBe(true);
      expect(res.data.functions.find((f) => f.name === 'TODAY')?.volatile).toBe(true);
      for (const f of res.data.functions) {
        expect(Object.keys(f).sort()).toEqual(['name', 'params', 'returns', 'volatile']);
      }
    });
  });

  describe('formulas.plans', () => {
    it('as an administrator: every published plan, rule and message, never a formula text', async () => {
      const res = await call<{ types: Record<string, TypePlans> }>(
        ws.members.admin,
        'formulas.plans',
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const deal = res.data.types[DEAL] as TypePlans;
      expect(Object.keys(deal.computed).sort()).toEqual([DOUBLE, AMOUNT2].sort());
      expect(deal.computed[DOUBLE]?.mode).toBe('save');
      expect(deal.computed[DOUBLE]?.plan.type).toBe('number');
      expect(Object.keys(deal.showWhen)).toEqual([SHOWN]);
      expect(Object.keys(deal.defaults)).toEqual([DEFAULTED]);
      expect(deal.rules.map((r) => [r.id, r.plan !== null, r.fieldId, r.message])).toEqual([
        [PROB_RULE, true, PROBABILITY, { en: 'At most 100' }],
        [AMOUNT_RULE, true, undefined, { en: 'Not below 0' }],
      ]);
      expect(res.data.types[COMPANY]?.rules.map((r) => r.id)).toEqual([COMPANY_RULE]);
      expect(JSON.stringify(res.data)).not.toContain('probability * 2');
    });

    it('as a role with a hidden input: no plan reads it, no message of an unreadable type', async () => {
      const res = await call<{ types: Record<string, TypePlans> }>(
        ws.members.limited,
        'formulas.plans',
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      // The limited role reads deals only, without their amount.
      expect(Object.keys(res.data.types)).toEqual([DEAL]);
      const deal = res.data.types[DEAL] as TypePlans;
      expect(Object.keys(deal.computed)).toEqual([DOUBLE]);
      expect(Object.keys(deal.showWhen)).toEqual([SHOWN]);
      expect(Object.keys(deal.defaults)).toEqual([DEFAULTED]);
      // The rule over the amount keeps its message for a refusal, without its plan.
      expect(deal.rules.map((r) => [r.id, r.plan === null, r.message.en])).toEqual([
        [PROB_RULE, false, 'At most 100'],
        [AMOUNT_RULE, true, 'Not below 0'],
      ]);
      const text = JSON.stringify(res.data);
      expect(text).not.toContain(AMOUNT);
      expect(text).not.toContain(AMOUNT2);
      expect(text).not.toContain(COMPANY_RULE);
      expect(text).not.toContain('Company rule');
    });
  });

  describe('formulas.status and formulas.retry', () => {
    const states = async (input: Record<string, unknown> = {}) => {
      const res = await call<{ fields: StatusRow[] }>(ws.members.admin, 'formulas.status', input);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data.fields;
    };

    it('status after a publish: the stored fields are filling from the start', async () => {
      expect(await states()).toEqual([]);
      // The reconcile that every publish starts (`formula.reconcile`), on the published schema.
      await reconcileComputed({ db: ws.db, schema: await defaultSchemaOf(ws.tenantId) });
      const fill = (fieldId: string, typeId = DEAL) => ({
        fieldId,
        typeId,
        state: 'filling',
        done: 0,
        total: null,
        error: null,
      });
      expect(await states()).toEqual([
        fill(DOUBLE),
        fill(AMOUNT2),
        fill(QUOTE_TOTAL, QUOTE),
        fill(LINE_AMOUNT, QUOTE_LINE),
      ]);
      expect(await states({ typeId: DEAL })).toEqual([fill(DOUBLE), fill(AMOUNT2)]);
      expect(await states({ typeId: COMPANY })).toEqual([]);
      const res = await call<Failure>(ws.members.limited, 'formulas.status', {});
      expect(res.status).toBe(403);
    });

    it('retry of a failed field sets it filling and queues formula.recalc in one change', async () => {
      const admin = ws.members.admin;
      // A field that is not failed, and one without a state.
      const filling = await call<Failure>(admin, 'formulas.retry', { fieldId: DOUBLE });
      expect(filling.status, JSON.stringify(filling.data)).toBe(422);
      expect(filling.data.data?.issues).toEqual([{ path: 'fieldId', code: 'not_failed' }]);
      const unknown = await call<Failure>(admin, 'formulas.retry', { fieldId: newId() });
      expect(unknown.status, JSON.stringify(unknown.data)).toBe(404);

      // The fifth failed run of the recalculation sets the type's fields failed.
      const schema = await defaultSchemaOf(ws.tenantId);
      await failComputed({ db: ws.db, schema }, { typeId: DEAL, code: 'limit_time' });
      expect((await states()).map((s) => [s.fieldId, s.state, s.error])).toEqual([
        [DOUBLE, 'failed', 'limit_time'],
        [AMOUNT2, 'failed', 'limit_time'],
        [QUOTE_TOTAL, 'filling', null],
        [LINE_AMOUNT, 'filling', null],
      ]);
      const forbidden = await call<Failure>(ws.members.limited, 'formulas.retry', {
        fieldId: DOUBLE,
      });
      expect(forbidden.status).toBe(403);
      expect((await states())[0]?.state).toBe('failed');

      const ok = await call<{ ok: boolean }>(admin, 'formulas.retry', { fieldId: DOUBLE });
      expect(ok.status, JSON.stringify(ok.data)).toBe(200);
      expect(ok.data).toEqual({ ok: true });
      expect(await states()).toEqual([
        { fieldId: DOUBLE, typeId: DEAL, state: 'filling', done: 0, total: null, error: null },
        {
          fieldId: AMOUNT2,
          typeId: DEAL,
          state: 'failed',
          done: 0,
          total: null,
          error: 'limit_time',
        },
        {
          fieldId: QUOTE_TOTAL,
          typeId: QUOTE,
          state: 'filling',
          done: 0,
          total: null,
          error: null,
        },
        {
          fieldId: LINE_AMOUNT,
          typeId: QUOTE_LINE,
          state: 'filling',
          done: 0,
          total: null,
          error: null,
        },
      ]);
      const [row] = await rowsOf<{ cursor: string | null; finished_at: Date | null }>(
        `select cursor::text as cursor, finished_at from tenant.computed_fields
          where tenant_id = $1::uuid and field_id = $2::uuid`,
        [DOUBLE],
      );
      expect(row).toEqual({ cursor: null, finished_at: null });
      // One audit row and the job in the outbox, written by the same transaction.
      const audits = await rowsOf<{ detail: unknown; actor_user_id: string; request_id: string }>(
        `select detail, actor_user_id::text as actor_user_id, request_id from tenant.audit_log
          where tenant_id = $1::uuid and action = 'formula.retry'`,
      );
      expect(audits.map((a) => [a.detail, a.actor_user_id])).toEqual([
        [{ fieldId: DOUBLE }, admin.userId],
      ]);
      const jobs = await rowsOf<{ payload: unknown }>(
        `select payload from tenant.outbox
          where tenant_id = $1::uuid and topic = 'job.formula.recalc'`,
      );
      expect(jobs.map((j) => j.payload)).toEqual([{ typeId: DEAL }]);
      // Now filling: a second retry is refused.
      const again = await call<Failure>(admin, 'formulas.retry', { fieldId: DOUBLE });
      expect(again.status).toBe(422);
    });
  });
});

describe('formulaCheck on a document type', () => {
  // The same answer as publishing gives (records.md §3.2; docs/design/part-15.md D3).
  const schema = invoiceSchema();
  const check = (key: string, formula: string, stored?: boolean) => {
    const { ok, mode, issues } = formulaCheck(schema, {
      typeId: typeByKey(schema, key).id,
      formula,
      purpose: 'computed',
      stored,
    });
    return [ok, mode, issues.map((i) => i.code)];
  };

  it('says read for what still changes after posting and refuses a stored formula', () => {
    expect(check('invoice', 'ISBLANK(paid_amount)')).toEqual([true, 'read', []]);
    expect(check('invoice', 'ISBLANK(updated_at)')).toEqual([true, 'read', []]);
    expect(check('invoice', 'ISBLANK(net_total)')).toEqual([true, 'save', []]);
    expect(check('invoice_line', 'ISBLANK(updated_at)')).toEqual([true, 'save', []]);
    expect(check('invoice', 'customer.name', true)).toEqual([
      false,
      undefined,
      ['invalid_setting'],
    ]);
    expect(check('invoice_line', 'invoice.note', true)).toEqual([
      false,
      undefined,
      ['invalid_setting'],
    ]);
    expect(check('company', 'SUM(invoice.open_amount)', true)).toEqual([true, 'job', []]);
  });
});
