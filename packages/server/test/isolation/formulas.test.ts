// K1, formulas (docs/design/part-07.md 5, T07D; step T07DS09). `records.computed` answers only
// what the caller's own record store reads: an id of tenant B, an id of A the caller may not read
// (no read right on the type, or outside the caller's read condition) is absent from the answer,
// as an id of nothing is; a type of B alone is NOT_FOUND (case 1). A's shared type gets a field
// computed on read (`x_k1_read`, `LEN(x_name)` plus a volatile part, so its mode is `read`), so
// the control shows A's own id answered with a value. B is unchanged after each call.
//
// Step T07DS12 adds case 2 (`formulas.check`, `status` and `retry` without the grant
// `config.edit.data`: FORBIDDEN, nothing written) and case 4 (`formulas.plans` holds no plan that
// reads a field hidden for the caller, through a path or directly, and no rule message of a type
// the caller may not read). Case 4 publishes more of A after case 1 and gives the member of both
// tenants a role of A that reads the shared type with its name hidden.
//
// Step T07DS15 adds cases 3, 5, 6, 7 and 8, after publishing in A a `save` field over the name
// (`x_k3_len`), an indexed reference with a `job` field over it (`x_k6_ref`, `x_k6_copy`), a field
// computed on read that builds a long text with `&` (`x_k7_big`), a rule that reads the name
// (`x_k5_rule`) and a role that may save the shared type without seeing the name (`x_k5_saver`,
// given to A's spare user). Each case has a control. Case 7's rollup over 100,000 records is in
// `formulas.slow.test.ts` (ERP_SLOW_TESTS=1).
//
// The T07D review repair adds case 5b: a type `x_k9` with a money fee hidden from the saver, a
// `save` total over it (hidden too, effectivePolicy), a `save` sum over visible fields and rules
// shown at the hidden fee and at a visible field. The saver's `currency_mix` on the hidden total
// refuses nothing whatever the fee's currency, and a rule refusal shows the hidden fee as path "";
// the visible sum and rule, and A's owner who sees the fee, are the controls.
import './faults.ts';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { commitChange } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { plansOf } from '@erp/records/formula/server';
import { recordTablesOf, testJsonColumn } from '@erp/records/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FORMULA_RECALC_JOB, recalcFormulas } from '../../src/jobs/formula-recalc.ts';
import { FORMULA_RECOMPUTE_JOB, recomputeFormulas } from '../../src/jobs/formula-recompute.ts';
import { FORMULA_RECONCILE_JOB, reconcileFormulas } from '../../src/jobs/formula-reconcile.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { type Answer, callAs, sentIds } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
const seedActor = { userId: null, staffId: null, requestId: 'k1-formulas-seed' };
let w: World;
let before: Record<string, string>;
/** A's member: reads the shared type, holds no grant. */
let reader: TestSession;
/** A's spare user: reads only the records of the shared type they own (none of the world's). */
let ownOnly: TestSession;
/** The field of A's shared type computed on read. */
let readFieldId: string;

type Computed = Record<string, Record<string, { value: unknown; partial: boolean }>>;

const asA = () => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asB = () => ({ host: w.b.ids.host, cookie: w.b.owner.cookie });
const asReader = () => ({ host: w.a.ids.host, cookie: reader.cookie });
const asOwnOnly = () => ({ host: w.a.ids.host, cookie: ownOnly.cookie });
/** The member of both tenants on A's host, whose role in A reads nothing. */
const asNone = () => ({ host: w.a.ids.host, cookie: w.dual.onA.cookie });

const codeOf = (answer: Answer) => (answer.data as { code?: string }).code;

const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

/** Applies `ops` to A's draft and publishes it. */
async function publishInA(ops: unknown[]): Promise<void> {
  const draft = await getDraft(w.a.db);
  const view = await applyDraftOps(w.a.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: ops as never,
  });
  const versions = await listVersions(w.a.db);
  await publish(w.a.db, seedActor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
}

beforeAll(async () => {
  w = await createWorld(app);
  const readerRole = newId();
  const ownRole = newId();
  const ownerIsUser = {
    v: 1,
    root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
  };
  const role = (id: string, key: string, rule: unknown) => ({
    op: 'add',
    object: {
      id,
      kind: 'role',
      key,
      body: { name: { en: key }, grants: {}, rules: { [w.a.ids.sharedTypeId]: rule } },
    },
  });
  await publishInA([
    {
      op: 'add',
      object: {
        id: newId(),
        kind: 'field',
        key: 'x_k1_read',
        body: {
          typeId: w.a.ids.sharedTypeId,
          type: 'number',
          name: { en: 'x_k1_read' },
          order: 91,
          computed: { formula: 'LEN(x_name) + 0 * YEAR(TODAY())' },
        },
      },
    },
    role(readerRole, 'x_f_reader', { read: { allow: true } }),
    role(ownRole, 'x_f_own', { read: { allow: true, when: ownerIsUser } }),
  ]);
  const schema = await defaultSchemaOf(w.a.ids.tenantId);
  const field = schema.types
    .find((t) => t.id === w.a.ids.sharedTypeId)
    ?.fields.find((f) => f.key === 'x_k1_read');
  if (!field) throw new Error('the read field of A was not published');
  readFieldId = field.id;
  await setUserRoles(w.a.db, seedActor, w.a.ids.memberId, [readerRole]);
  await setUserRoles(w.a.db, seedActor, w.a.ids.spareId, [ownRole]);
  await setUserRoles(w.a.db, seedActor, w.dual.userId, [w.a.ids.roleId]);
  reader = await signInAs(`member.${w.a.sentinel}@example.test`, w.a.ids.host);
  ownOnly = await signInAs(`spare.${w.a.sentinel}@example.test`, w.a.ids.host);
  before = await fingerprint(w.b);
}, 180_000);

describe('fields computed on read across tenants and users', () => {
  it("T07D attack 1: records.computed with ids of tenant B or ids A's caller may not read: those ids are absent", async () => {
    const typeId = w.a.ids.sharedTypeId;
    const aId = w.a.ids.recordId;
    const bId = w.b.ids.recordId;
    const calls: [string, { host: string; cookie: string }, string[], string[]][] = [
      // A's owner with B's record of the shared type on A's host, alone and beside A's own.
      ['A with B record', asA(), [bId], []],
      ['A with B and A records', asA(), [bId, aId, newId()], [aId]],
      // A member of A whose role reads nothing of the shared type.
      ['no read right', asNone(), [aId, bId], []],
      // A member of A whose read condition (own records only) leaves A's record out.
      ['outside the condition', asOwnOnly(), [aId, bId], []],
      // B's owner with A's record on B's host.
      ['B with A record', asB(), [aId], []],
    ];
    for (const [label, as, ids, answered] of calls) {
      const input = { typeId, ids };
      const res = await callAs(app, as, 'records.computed', input);
      expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(200);
      const data = res.data as Computed;
      expect(Object.keys(data).sort(), label).toEqual([...answered].sort());
      const other = as.host === w.b.ids.host ? w.a : w.b;
      expect(leaksOf(data, other), label).toEqual([]);
      if (as.host === w.a.ids.host) {
        expect(JSON.stringify(data), label).not.toContain(bId);
        expect(leaksOf(data, w.b, sentIds(input)), label).toEqual([]);
      } else {
        expect(JSON.stringify(data), label).not.toContain(aId);
        expect(JSON.stringify(data), label).not.toContain(w.a.sentinel);
      }
    }
    // A type of B alone is no type of A: NOT_FOUND, naming nothing of B.
    const own = { typeId: w.b.ids.typeId, ids: [bId] };
    const refused = await callAs(app, asA(), 'records.computed', own);
    expect(refused.status, JSON.stringify(refused.data)).toBe(404);
    expect(codeOf(refused)).toBe('NOT_FOUND');
    expect(leaksOf(refused.data, w.b, sentIds(own))).toEqual([]);
    await expectBUnchanged();

    // Control: A's owner and A's reader get A's own record with the computed value, not partial.
    const got = await callAs(app, asA(), 'records.get', { typeId, id: aId });
    expect(got.status).toBe(200);
    const name = (got.data as { values: Record<string, string> }).values[w.a.ids.nameFieldId];
    expect(typeof name).toBe('string');
    for (const as of [asA(), asReader()]) {
      const res = await callAs(app, as, 'records.computed', { typeId, ids: [aId] });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(res.data).toEqual({
        [aId]: { [readFieldId]: { value: (name as string).length, partial: false } },
      });
      expect(leaksOf(res.data, w.b)).toEqual([]);
    }
    // Asked for by `fieldIds`, the same; a field id of nothing is ignored.
    const asked = await callAs(app, asA(), 'records.computed', {
      typeId,
      ids: [aId, bId],
      fieldIds: [readFieldId, newId()],
    });
    expect(asked.status).toBe(200);
    expect(Object.keys(asked.data as Computed)).toEqual([aId]);
    await expectBUnchanged();
  });
});

describe('the formula procedures without the grant, and the plans a member may see', () => {
  /** An app that reads role assignments again on every request. */
  const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });

  it('T07D attack 2: formulas.check, status and retry without config.edit.data: FORBIDDEN', async () => {
    const audits = async () =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from tenant.audit_log where action = 'formula.retry'`,
        );
        await c.query('commit');
        return row?.n ?? 0;
      });
    const before4 = await audits();
    const calls: [string, unknown][] = [
      [
        'formulas.check',
        { typeId: w.a.ids.sharedTypeId, formula: 'LEN(x_name) > 1', purpose: 'rule' },
      ],
      ['formulas.status', {}],
      ['formulas.status', { typeId: w.a.ids.sharedTypeId }],
      ['formulas.retry', { fieldId: readFieldId }],
    ];
    // A's member who reads the shared type, and the member whose role reads nothing: no grant.
    for (const as of [asReader(), asNone()]) {
      for (const [path, input] of calls) {
        const res = await callAs(app, as, path, input);
        expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(403);
        expect(codeOf(res), path).toBe('FORBIDDEN');
        expect(JSON.stringify(res.data), path).not.toContain(w.a.sentinel);
        expect(leaksOf(res.data, w.b), path).toEqual([]);
      }
    }
    expect(await audits()).toBe(before4);
    // Control: A's owner (customize implies config.edit.data) is answered.
    const ok = await callAs(app, asA(), 'formulas.check', calls[0]?.[1]);
    expect(ok.status, JSON.stringify(ok.data)).toBe(200);
    expect(ok.data).toMatchObject({ ok: true, resultType: 'boolean', issues: [] });
    const status = await callAs(app, asA(), 'formulas.status', {});
    expect(status.status, JSON.stringify(status.data)).toBe(200);
    expect(leaksOf(status.data, w.b)).toEqual([]);
    await expectBUnchanged();
  });

  it('T07D attack 4: formulas.plans holds no plan that reads a field hidden for the caller and no rule message of a type the caller may not read', async () => {
    const shared = w.a.ids.sharedTypeId;
    const ownType = w.a.ids.typeId;
    const name = w.a.ids.nameFieldId;
    const ownField = w.a.ids.fieldId;
    const hiderRole = newId();
    const refField = newId();
    const nameLen = newId();
    const codeLen = newId();
    const via = newId();
    const shown = newId();
    const defaulted = newId();
    const nameRule = newId();
    const codeRule = newId();
    const ownRule = newId();
    const s = w.a.sentinel;
    const field = (id: string, key: string, body: Record<string, unknown>) => ({
      op: 'add',
      object: {
        id,
        kind: 'field',
        key,
        body: { typeId: shared, name: { en: key }, ...body },
      },
    });
    await publishInA([
      {
        op: 'add',
        object: {
          id: hiderRole,
          kind: 'role',
          key: 'x_f_hider',
          body: {
            name: { en: 'x_f_hider' },
            grants: {},
            rules: { [shared]: { read: { allow: true }, fields: { [name]: 'hidden' } } },
          },
        },
      },
      field(refField, 'x_k1_own_ref', {
        type: 'reference',
        targetTypeId: ownType,
        order: 92,
      }),
      field(nameLen, 'x_k1_name_len', {
        type: 'number',
        order: 93,
        computed: { formula: 'LEN(x_name)' },
      }),
      field(codeLen, 'x_k1_code_len', {
        type: 'number',
        order: 94,
        computed: { formula: 'LEN(x_code)' },
      }),
      field(via, 'x_k1_via', {
        type: 'text',
        order: 95,
        computed: { formula: 'x_k1_own_ref.x_own_field' },
      }),
      field(shown, 'x_k1_shown', {
        type: 'text',
        order: 96,
        showWhen: { formula: 'x_name = "a"' },
      }),
      field(defaulted, 'x_k1_defaulted', {
        type: 'text',
        order: 97,
        defaultValue: { formula: 'x_name & "-copy"' },
      }),
      {
        op: 'update',
        id: shared,
        body: {
          name: { en: 'Item' },
          pluralName: { en: 'Items' },
          storage: 'json',
          labelFieldId: name,
          rules: [
            { id: nameRule, check: 'x_name <> "nope"', message: { en: 'k1 name rule' } },
            {
              id: codeRule,
              check: 'LEN(x_code) < 50',
              message: { en: 'k1 code rule' },
              fieldId: w.a.ids.uniqueFieldId,
            },
          ],
        },
      },
      {
        op: 'update',
        id: ownType,
        body: {
          name: { en: `${s} type` },
          pluralName: { en: `${s} types` },
          storage: 'json',
          rules: [{ id: ownRule, check: 'x_own_field <> "x"', message: { en: `${s} own rule` } }],
        },
      },
    ]);
    await setUserRoles(w.a.db, seedActor, w.dual.userId, [hiderRole]);

    type TypePlans = {
      computed: Record<string, { plan: unknown; mode: string }>;
      defaults: Record<string, unknown>;
      showWhen: Record<string, unknown>;
      rules: { id: string; plan: unknown; fieldId?: string; message: Record<string, string> }[];
    };
    const plansOf = async (as: { host: string; cookie: string }) => {
      const res = await callAs(fresh, as, 'formulas.plans');
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      expect(leaksOf(res.data, w.b)).toEqual([]);
      return (res.data as { types: Record<string, TypePlans> }).types;
    };

    // The member who may read the shared type without its name.
    const hider = await plansOf(asNone());
    const text = JSON.stringify(hider);
    // No plan reads the hidden name (directly, through `x_k1_read`), the type the member may not
    // read, or its field; no message, rule or plan of that type.
    for (const id of [name, ownType, ownField, ownRule, readFieldId, nameLen, via, shown]) {
      expect(text, id).not.toContain(id);
    }
    expect(text).not.toContain(s);
    expect(text).not.toContain(defaulted);
    expect(Object.keys(hider)).toEqual([shared]);
    const mine = hider[shared] as TypePlans;
    expect(Object.keys(mine.computed)).toEqual([codeLen]);
    expect(mine.computed[codeLen]?.mode).toBe('save');
    expect(mine.defaults).toEqual({});
    expect(mine.showWhen).toEqual({});
    // The rule over the hidden name keeps its message for a refusal, without its plan.
    expect(mine.rules.map((r) => [r.id, r.plan === null, r.fieldId, r.message.en])).toEqual([
      [nameRule, true, undefined, 'k1 name rule'],
      [codeRule, false, w.a.ids.uniqueFieldId, 'k1 code rule'],
    ]);

    // A's reader sees the shared type whole, still nothing of the type it may not read.
    const reader4 = await plansOf(asReader());
    expect(Object.keys(reader4)).toEqual([shared]);
    expect(Object.keys(reader4[shared]?.computed ?? {}).sort()).toEqual(
      [readFieldId, nameLen, codeLen].sort(),
    );
    expect(JSON.stringify(reader4)).not.toContain(s);

    // Control: A's owner reads both types and gets every plan and message.
    const owner = await plansOf(asA());
    expect(Object.keys(owner[shared]?.computed ?? {}).sort()).toEqual(
      [readFieldId, nameLen, codeLen, via].sort(),
    );
    expect(Object.keys(owner[shared]?.showWhen ?? {})).toEqual([shown]);
    expect(Object.keys(owner[shared]?.defaults ?? {})).toEqual([defaulted]);
    expect(owner[ownType]?.rules.map((r) => [r.id, r.message.en])).toEqual([
      [ownRule, `${s} own rule`],
    ]);
    expect(JSON.stringify(owner)).not.toContain('"formula"');
    await expectBUnchanged();
  });
});

describe('computed values sent, rules read as the system, the formula jobs, limits and hostile texts', () => {
  /** An app that reads role assignments again on every request. */
  const fresh = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const k = {
    len: newId(),
    ref: newId(),
    copy: newId(),
    big: newId(),
    rule: newId(),
    saver: newId(),
  };
  /** Records of A: the one case 5's rule refuses, its control, case 6's source and target. */
  const r = { refused: '', fine: '', source: '', target: '' };
  let saver: TestSession;
  const s = () => w.a.sentinel;
  /** The rule's message: in the configuration only, never in an answer. */
  const ruleMessage = () => `${s()} k5 message`;
  const typeId = () => w.a.ids.sharedTypeId;
  const nameId = () => w.a.ids.nameFieldId;
  /** 21 times the name: 10,290 characters for a name of 490 (case 4's default appends 5). */
  const BIG = `LEN(${Array.from({ length: 21 }, () => 'x_name').join(' & ')}) + 0 * YEAR(TODAY())`;

  type Row = { id: string; version: number; values: Record<string, unknown> };
  const ok = async <T>(as: { host: string; cookie: string }, path: string, input?: unknown) => {
    const res = await callAs(fresh, as, path, input);
    expect(res.status, `${path} ${JSON.stringify(res.data)}`).toBe(200);
    return res.data as T;
  };
  const make = async (values: Record<string, unknown>) =>
    (await ok<Row>(asA(), 'records.create', { typeId: typeId(), values })).id;
  const getRow = (id: string) => ok<Row>(asA(), 'records.get', { typeId: typeId(), id });

  beforeAll(async () => {
    // Made before the rule exists: its name is the one the rule refuses.
    r.refused = await make({ [nameId()]: 'k5-refused' });
    r.fine = await make({ [nameId()]: 'k5-fine' });
    const field = (id: string, key: string, body: Record<string, unknown>) => ({
      op: 'add',
      object: { id, kind: 'field', key, body: { typeId: typeId(), name: { en: key }, ...body } },
    });
    await publishInA([
      field(k.len, 'x_k3_len', {
        type: 'number',
        order: 101,
        computed: { formula: 'LEN(x_name) * 10' },
      }),
      field(k.ref, 'x_k6_ref', {
        type: 'reference',
        order: 102,
        targetTypeId: typeId(),
        indexed: true,
      }),
      field(k.copy, 'x_k6_copy', {
        type: 'text',
        order: 103,
        computed: { formula: 'x_k6_ref.x_name & "-c"', stored: true },
      }),
      field(k.big, 'x_k7_big', { type: 'number', order: 104, computed: { formula: BIG } }),
      {
        op: 'update',
        id: typeId(),
        body: {
          name: { en: 'Item' },
          pluralName: { en: 'Items' },
          storage: 'json',
          labelFieldId: nameId(),
          rules: [{ id: k.rule, check: 'x_name <> "k5-refused"', message: { en: ruleMessage() } }],
        },
      },
      {
        op: 'add',
        object: {
          id: k.saver,
          kind: 'role',
          key: 'x_k5_saver',
          body: {
            name: { en: 'x_k5_saver' },
            grants: {},
            rules: {
              [typeId()]: {
                read: { allow: true },
                create: { allow: true },
                update: { allow: true },
                fields: { [nameId()]: 'hidden' },
              },
            },
          },
        },
      },
    ]);
    await setUserRoles(w.a.db, seedActor, w.a.ids.spareId, [k.saver]);
    saver = await signInAs(`spare.${w.a.sentinel}@example.test`, w.a.ids.host);
    r.source = await make({ [nameId()]: 'k6-src' });
    r.target = await make({ [nameId()]: 'k6-dst', [k.ref]: r.source });
    before = await fingerprint(w.b);
  }, 180_000);

  it('T07D attack 3: a sent value for a computed field is dropped on create and update, through records.importCsv and through the input a page action sends', async () => {
    const forged = `${s()}-forged`;
    // records.create: the `save` value is the formula's, the `job` value is not set by a save.
    const created = await ok<Row>(asA(), 'records.create', {
      typeId: typeId(),
      values: { [nameId()]: 'k3-abc', [k.len]: 999, [k.copy]: forged },
    });
    expect(created.values[k.len]).toBe(60);
    expect(created.values[k.copy] ?? null).toBeNull();
    // records.update: the same; a patch of computed values alone changes nothing.
    const updated = await ok<Row>(asA(), 'records.update', {
      typeId: typeId(),
      id: created.id,
      expectedVersion: created.version,
      values: { [nameId()]: 'k3-abcd', [k.len]: 5, [k.copy]: forged },
    });
    expect(updated.values[k.len]).toBe(70);
    const only = await ok<Row>(asA(), 'records.update', {
      typeId: typeId(),
      id: created.id,
      expectedVersion: updated.version,
      values: { [k.len]: 1, [k.copy]: forged },
    });
    expect(only.values[k.len]).toBe(70);
    // The input of a page action: `createRecord` sends `records.create { typeId, values }` and
    // `updateRecord` `records.update { typeId, id, expectedVersion, values }` (runtime actions.ts).
    const fromAction = await ok<Row>(asA(), 'records.create', {
      typeId: typeId(),
      values: { [nameId()]: 'k3-act', [k.len]: 4, [k.big]: 4 },
    });
    expect(fromAction.values[k.len]).toBe(60);
    expect(fromAction.values[k.big]).toBeUndefined();
    const actionUpdate = await ok<Row>(asA(), 'records.update', {
      typeId: typeId(),
      id: fromAction.id,
      expectedVersion: fromAction.version,
      values: { [nameId()]: 'k3-action', [k.len]: 4, [k.copy]: forged, [k.big]: 4 },
    });
    expect(actionUpdate.values[k.len]).toBe(90);
    expect(actionUpdate.values[k.big]).toBeUndefined();
    // records.importCsv: the computed columns are dropped and named.
    const csv = ['x_name,x_k3_len,x_k6_copy,x_k7_big', `k3-csv,999,${forged},7`, ''].join('\r\n');
    const imported = await ok<{ created: number; failed: number; notices?: unknown[] }>(
      asA(),
      'records.importCsv',
      { typeId: typeId(), mode: 'create', dryRun: false, csv },
    );
    expect(imported).toMatchObject({ created: 1, failed: 0 });
    expect(imported.notices).toEqual(
      expect.arrayContaining([
        { field: 'x_k3_len', code: 'computed' },
        { field: 'x_k6_copy', code: 'computed' },
        { field: 'x_k7_big', code: 'computed' },
      ]),
    );
    const found = await ok<{ rows: Row[] }>(asA(), 'records.list', {
      typeId: typeId(),
      filter: { v: 1, root: { op: 'eq', left: { field: nameId() }, right: { value: 'k3-csv' } } },
    });
    expect(found.rows.map((x) => x.values[k.len])).toEqual([60]);
    // Control: what is stored is the formula's value, nothing that was sent.
    for (const id of [created.id, fromAction.id, found.rows[0]?.id ?? '']) {
      const row = await getRow(id);
      expect(JSON.stringify(row)).not.toContain(forged);
      expect(row.values[k.len]).not.toBe(999);
    }
    expect(leaksOf(found, w.b)).toEqual([]);
    await expectBUnchanged();
  });

  it('T07D attack 5: a rule that reads a field hidden for the saver refuses with rule_failed, and the answer holds only the rule id', async () => {
    const asSaver = () => ({ host: w.a.ids.host, cookie: saver.cookie });
    const was = await getRow(r.refused);
    // The saver may not see the name, and changes the code only.
    const seen = await ok<Row>(asSaver(), 'records.get', { typeId: typeId(), id: r.refused });
    expect(seen.values[nameId()]).toBeUndefined();
    const res = await callAs(fresh, asSaver(), 'records.update', {
      typeId: typeId(),
      id: r.refused,
      expectedVersion: was.version,
      values: { [w.a.ids.uniqueFieldId]: `k5-${s()}` },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(422);
    expect((res.data as { data?: unknown }).data).toEqual({
      issues: [{ path: '', code: 'rule_failed', ruleId: k.rule }],
    });
    const text = JSON.stringify(res.data);
    for (const leak of ['k5-refused', ruleMessage(), nameId(), 'x_name']) {
      expect(text, leak).not.toContain(leak);
    }
    expect(await getRow(r.refused)).toEqual(was);
    // The rule holds for whoever saves: the owner, who sees the name, is refused alike.
    const owner = await callAs(fresh, asA(), 'records.update', {
      typeId: typeId(),
      id: r.refused,
      expectedVersion: was.version,
      values: { [w.a.ids.uniqueFieldId]: `k5o-${s()}` },
    });
    expect(owner.status).toBe(422);
    expect((owner.data as { data?: unknown }).data).toEqual((res.data as { data?: unknown }).data);
    // Control: the same save on a record whose hidden name passes the rule is saved.
    const fine = await getRow(r.fine);
    const saved = await ok<Row>(asSaver(), 'records.update', {
      typeId: typeId(),
      id: r.fine,
      expectedVersion: fine.version,
      values: { [w.a.ids.uniqueFieldId]: `k5f-${s()}` },
    });
    expect(saved.values[w.a.ids.uniqueFieldId]).toBe(`k5f-${s()}`);
    expect(saved.values[nameId()]).toBeUndefined();
    await expectBUnchanged();
  });

  it('T07D attack 5b (review repair): a save field or a rule over a field hidden for the saver never names it, and currency_mix of a hidden save field refuses nothing whatever the hidden currency', async () => {
    const asSaver = () => ({ host: w.a.ids.host, cookie: saver.cookie });
    const k9 = {
      type: newId(),
      amount: newId(),
      fee: newId(),
      extra: newId(),
      note: newId(),
      total: newId(),
      sum: newId(),
      role: newId(),
      all: newId(),
      hiddenRule: newId(),
      shownRule: newId(),
    };
    const field = (id: string, key: string, body: Record<string, unknown>) => ({
      op: 'add',
      object: { id, kind: 'field', key, body: { typeId: k9.type, name: { en: key }, ...body } },
    });
    // `x_k9_total` reads the hidden `x_k9_fee`, so it is hidden from the saver too
    // (effectivePolicy); `x_k9_sum` reads visible fields only. One rule is shown at the hidden
    // fee, one at the visible extra.
    await publishInA([
      {
        op: 'add',
        object: {
          id: k9.type,
          kind: 'record_type',
          key: 'x_k9',
          body: {
            name: { en: 'x_k9' },
            pluralName: { en: 'x_k9s' },
            storage: 'json',
            labelFieldId: k9.note,
            rules: [
              {
                id: k9.hiddenRule,
                check: 'x_k9_note <> "rh"',
                message: { en: 'k9 hidden rule' },
                fieldId: k9.fee,
              },
              {
                id: k9.shownRule,
                check: 'x_k9_note <> "rv"',
                message: { en: 'k9 shown rule' },
                fieldId: k9.extra,
              },
            ],
          },
        },
      },
      field(k9.note, 'x_k9_note', { type: 'text', order: 1 }),
      field(k9.amount, 'x_k9_amount', { type: 'money', order: 2 }),
      field(k9.fee, 'x_k9_fee', { type: 'money', order: 3 }),
      field(k9.extra, 'x_k9_extra', { type: 'money', order: 4 }),
      field(k9.total, 'x_k9_total', {
        type: 'money',
        order: 5,
        computed: { formula: 'x_k9_amount + x_k9_fee' },
      }),
      field(k9.sum, 'x_k9_sum', {
        type: 'money',
        order: 6,
        computed: { formula: 'x_k9_amount + x_k9_extra' },
      }),
      {
        op: 'add',
        object: {
          id: k9.role,
          kind: 'role',
          key: 'x_k9_saver',
          body: {
            name: { en: 'x_k9_saver' },
            grants: {},
            rules: {
              [k9.type]: {
                read: { allow: true },
                create: { allow: true },
                update: { allow: true },
                fields: { [k9.fee]: 'hidden' },
              },
            },
          },
        },
      },
      {
        op: 'add',
        object: {
          id: k9.all,
          kind: 'role',
          key: 'x_k9_all',
          body: {
            name: { en: 'x_k9_all' },
            grants: {},
            rules: {
              [k9.type]: {
                read: { allow: true },
                create: { allow: true },
                update: { allow: true },
              },
            },
          },
        },
      },
    ]);
    // The saver may not see the fee; A's owner, who sees everything of the new type, makes the
    // records and is the control.
    await setUserRoles(w.a.db, seedActor, w.a.ids.spareId, [k.saver, k9.role]);
    await setUserRoles(w.a.db, seedActor, w.a.ids.ownerId, [w.shared.roleId, k9.all]);
    const money = (amount: number, currency: string) => ({ amount, currency });
    const create = async (currency: string) =>
      ok<Row>(asA(), 'records.create', {
        typeId: k9.type,
        values: {
          [k9.note]: `k9-${currency}`,
          [k9.amount]: money(100, currency),
          [k9.fee]: money(5, currency),
          [k9.extra]: money(1, currency),
        },
      });
    const inEur = await create('EUR');
    const inUsd = await create('USD');
    expect(inUsd.values[k9.total]).toEqual(money(105, 'USD'));
    const getK9 = (id: string) => ok<Row>(asA(), 'records.get', { typeId: k9.type, id });
    const update = (as: { host: string; cookie: string }, row: Row, values: unknown) =>
      callAs(fresh, as, 'records.update', {
        typeId: k9.type,
        id: row.id,
        expectedVersion: row.version,
        values,
      });
    const issues = (res: Answer) => (res.data as { data?: { issues?: unknown } }).data?.issues;
    const hiddenIds = [k9.fee, k9.total, 'x_k9_fee', 'x_k9_total', 'k9 hidden rule'];

    // 1. currency_mix: the saver moves amount and extra to USD on both records. The total reads
    // the hidden fee (EUR on one, USD on the other): the answer is the same for both, a save.
    const answers: unknown[] = [];
    for (const row of [inEur, inUsd]) {
      const res = await update(asSaver(), row, {
        [k9.amount]: money(200, 'USD'),
        [k9.extra]: money(2, 'USD'),
      });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      const text = JSON.stringify(res.data);
      for (const leak of hiddenIds) expect(text, leak).not.toContain(leak);
      const saved = res.data as Row;
      expect(saved.version).toBe(2);
      answers.push({ ...saved.values, [k9.note]: null });
    }
    expect(answers[0]).toEqual(answers[1]);
    // What is stored: no total where the currencies mix, the sum where they do not.
    const eurNow = await getK9(inEur.id);
    const usdNow = await getK9(inUsd.id);
    expect(eurNow.values[k9.total]).toBeUndefined();
    expect(eurNow.values[k9.fee]).toEqual(money(5, 'EUR'));
    expect(usdNow.values[k9.total]).toEqual(money(205, 'USD'));
    expect(usdNow.values[k9.sum]).toEqual(money(202, 'USD'));
    // Control: a mix in the visible sum refuses the saver, naming the sum and nothing hidden.
    const visible = await update(asSaver(), usdNow, { [k9.amount]: money(300, 'GBP') });
    expect(visible.status, JSON.stringify(visible.data)).toBe(422);
    expect(issues(visible)).toEqual([{ path: k9.sum, code: 'currency_mix' }]);
    for (const leak of hiddenIds) expect(JSON.stringify(visible.data), leak).not.toContain(leak);
    // Control: the owner, who sees the fee, is refused at the total.
    const owner = await update(asA(), eurNow, {
      [k9.amount]: money(300, 'GBP'),
      [k9.extra]: money(3, 'GBP'),
    });
    expect(owner.status, JSON.stringify(owner.data)).toBe(422);
    expect(issues(owner)).toEqual([{ path: k9.total, code: 'currency_mix' }]);
    expect(await getK9(inEur.id)).toEqual(eurNow);
    expect(await getK9(inUsd.id)).toEqual(usdNow);

    // 2. A rule shown at the hidden fee refuses the saver with path ""; one shown at the visible
    // extra names it. The owner sees both named.
    const hiddenRule = await update(asSaver(), usdNow, { [k9.note]: 'rh' });
    expect(hiddenRule.status, JSON.stringify(hiddenRule.data)).toBe(422);
    expect(issues(hiddenRule)).toEqual([{ path: '', code: 'rule_failed', ruleId: k9.hiddenRule }]);
    for (const leak of hiddenIds) {
      expect(JSON.stringify(hiddenRule.data), leak).not.toContain(leak);
    }
    const shownRule = await update(asSaver(), usdNow, { [k9.note]: 'rv' });
    expect(shownRule.status, JSON.stringify(shownRule.data)).toBe(422);
    expect(issues(shownRule)).toEqual([
      { path: k9.extra, code: 'rule_failed', ruleId: k9.shownRule },
    ]);
    const ownerRule = await update(asA(), usdNow, { [k9.note]: 'rh' });
    expect(ownerRule.status, JSON.stringify(ownerRule.data)).toBe(422);
    expect(issues(ownerRule)).toEqual([
      { path: k9.fee, code: 'rule_failed', ruleId: k9.hiddenRule },
    ]);
    expect(await getK9(inUsd.id)).toEqual(usdNow);
    await setUserRoles(w.a.db, seedActor, w.a.ids.spareId, [k.saver]);
    await setUserRoles(w.a.db, seedActor, w.a.ids.ownerId, [w.shared.roleId]);
    await expectBUnchanged();
  });

  it('T07D attack 6: formula.reconcile, formula.recalc and formula.recompute for A never read or write B, and a slice writes only the fields it computes', async () => {
    const { records } = await recordTablesOf(w.a.db, typeId());
    type Raw = { id: string; version: number; updated_at: string; data: Record<string, unknown> };
    const rawRows = async (): Promise<Map<string, Raw>> => {
      const rows = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
        const found = await c.query<Raw & Record<string, unknown>>(
          `select id::text as id, version, updated_at::text as updated_at,
                  ${testJsonColumn(typeId())} as data
             from ${records} where type_id = $1::uuid and deleted_at is null order by id`,
          [typeId()],
        );
        await c.query('commit');
        return found;
      });
      return new Map(rows.map((x) => [x.id, x]));
    };
    const schema = await defaultSchemaOf(w.a.ids.tenantId);
    const stored = new Set(
      [...(plansOf(schema).types.get(typeId())?.computed ?? new Map())]
        .filter(([, p]) => p.mode !== 'read')
        .map(([id]) => id),
    );
    expect(stored.has(k.len) && stored.has(k.copy)).toBe(true);
    /** A row without the stored computed fields: what a slice must leave as it is. */
    const rest = (x: Raw | undefined) => ({
      version: x?.version,
      updated_at: x?.updated_at,
      data: Object.fromEntries(Object.entries(x?.data ?? {}).filter(([id]) => !stored.has(id))),
    });
    const jobContext = (
      job: string,
      topic: string,
      payload: Record<string, unknown>,
    ): JobContext => {
      const eventId = newId();
      return {
        job,
        tenantId: w.a.ids.tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        remainingMs: () => 20_000,
        db: w.a.db,
        actor: { userId: null, staffId: null, requestId: `job:${eventId}` },
        event: { id: eventId, topic, payload, createdAt: new Date() } as JobContext['event'],
        idempotencyKey: `${job}:${eventId}`,
        commit: (change) => commitChange(w.a.db, change),
      };
    };
    const states = () =>
      withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
        const rows = await c.query<{ field_id: string; state: string }>(
          `select field_id::text as field_id, state from tenant.computed_fields
            where field_id = any($1::uuid[]) order by field_id`,
          [[k.len, k.copy]],
        );
        await c.query('commit');
        return Object.fromEntries(rows.map((x) => [x.field_id, x.state]));
      });

    const first = await rawRows();
    expect(first.get(r.target)?.data[k.copy]).toBeUndefined();
    // formula.reconcile, with A's version and the same event naming B's.
    for (const version of [1, w.b.ids.latestVersion]) {
      await reconcileFormulas(
        jobContext(FORMULA_RECONCILE_JOB, 'config.published', { version, source: 'publish' }),
      );
    }
    expect(await states()).toEqual({ [k.len]: 'filling', [k.copy]: 'filling' });
    // formula.recalc for A's shared type until done; then for B's own type, which A has not.
    for (let n = 0; n < 20; n++) {
      const again = await recalcFormulas(
        jobContext(FORMULA_RECALC_JOB, `job.${FORMULA_RECALC_JOB}`, { typeId: typeId() }),
      );
      if (again === undefined) break;
    }
    expect(await states()).toEqual({ [k.len]: 'ready', [k.copy]: 'ready' });
    await recalcFormulas(
      jobContext(FORMULA_RECALC_JOB, `job.${FORMULA_RECALC_JOB}`, { typeId: w.b.ids.typeId }),
    );
    const second = await rawRows();
    expect([...second.keys()]).toEqual([...first.keys()]);
    for (const [id, row] of second) expect(rest(row), id).toEqual(rest(first.get(id)));
    // Control: the slices computed A's values from A's own records.
    expect(second.get(r.target)?.data[k.copy]).toBe('k6-src-c');
    expect(second.get(r.source)?.data[k.len]).toBe(60);
    await expectBUnchanged();

    // formula.recompute: the source is renamed (an edit), the target follows; an event naming
    // B's record of the shared type does nothing.
    const source = await getRow(r.source);
    await ok<Row>(asA(), 'records.update', {
      typeId: typeId(),
      id: r.source,
      expectedVersion: source.version,
      values: { [nameId()]: 'k6-new' },
    });
    const third = await rawRows();
    for (const id of [r.source, w.b.ids.recordId]) {
      await recomputeFormulas(
        jobContext(FORMULA_RECOMPUTE_JOB, 'record.updated', { typeId: typeId(), id }),
      );
    }
    const fourth = await rawRows();
    expect(fourth.get(r.target)?.data[k.copy]).toBe('k6-new-c');
    for (const [id, row] of fourth) expect(rest(row), id).toEqual(rest(third.get(id)));
    for (const [id, row] of fourth) {
      if (id !== r.target) expect(row.data, id).toEqual(third.get(id)?.data);
    }
    expect(leaksOf(Object.fromEntries(fourth), w.b)).toEqual([]);
    await expectBUnchanged();
  });

  it('T07D attack 7: a formula of 4,000 characters, one 33 levels deep and a text built by repeated & end with their limit code within the deadline', async () => {
    const check = async (formula: string) => {
      const started = performance.now();
      const answer = await ok<{ ok: boolean; issues: { code: string }[] }>(
        asA(),
        'formulas.check',
        { typeId: typeId(), formula, purpose: 'computed' },
      );
      return { answer, ms: performance.now() - started };
    };
    const cases: [string, string, string][] = [
      [
        '4,000 characters of nested parentheses',
        `${'('.repeat(1999)}11${')'.repeat(1999)}`,
        'too_deep',
      ],
      ['4,000 characters of sums', `${'1+'.repeat(1999)}11`, 'too_complex'],
      ['33 levels of calls', `${'ABS('.repeat(33)}1${')'.repeat(33)}`, 'too_deep'],
      ['33 levels of parentheses', `${'('.repeat(33)}1${')'.repeat(33)}`, 'too_deep'],
    ];
    for (const [label, formula, code] of cases) {
      const { answer, ms } = await check(formula);
      expect(answer.ok, label).toBe(false);
      expect(
        answer.issues.map((i) => i.code),
        label,
      ).toEqual([code]);
      expect(ms, label).toBeLessThan(5_000);
    }
    // 4,001 characters do not reach the check: the input is refused at its limit.
    const started4001 = performance.now();
    const tooLong = await callAs(fresh, asA(), 'formulas.check', {
      typeId: typeId(),
      formula: `"${'a'.repeat(3999)}"`,
      purpose: 'computed',
    });
    expect(tooLong.status).toBe(400);
    expect(codeOf(tooLong)).toBe('BAD_REQUEST');
    expect(JSON.stringify(tooLong.data)).toContain('"formula"');
    expect(performance.now() - started4001).toBeLessThan(5_000);
    // Control: 32 levels and 4,000 characters of text are within the limits.
    for (const formula of [
      `${'ABS('.repeat(32)}1${')'.repeat(32)}`,
      `LEN("${'a'.repeat(3993)}")`,
    ]) {
      expect((await check(formula)).answer, formula.slice(0, 12)).toMatchObject({ ok: true });
    }
    expect((await check(BIG)).answer).toMatchObject({ ok: true });

    // The text of 21 names of 490 characters is longer than 10,000: `limit_size` when it is
    // built, not `limit_time` (the evaluation ends before its deadline of 50 ms).
    const long = await make({ [nameId()]: `k7${'z'.repeat(488)}` });
    const short = await make({ [nameId()]: 'k7-short' });
    const started = performance.now();
    const answer = await ok<Computed>(asA(), 'records.computed', {
      typeId: typeId(),
      ids: [long, short],
      fieldIds: [k.big],
    });
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(answer).toEqual({
      [long]: { [k.big]: { value: null, partial: false, error: 'limit_size' } },
      [short]: { [k.big]: { value: 21 * 'k7-short'.length, partial: false } },
    });
    await expectBUnchanged();
  });

  it('T07D attack 8: formula texts holding SQL or script fragments are data: they parse or fail, nothing runs', async () => {
    const sql = `'; drop table tenant.records; --`;
    const script = '</script><script>alert(1)</script>';
    const counts = async () =>
      withConn('migrator', 'tenant', async (c) => {
        const { records } = await recordTablesOf(w.a.db, typeId());
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [w.a.ids.tenantId]);
        const [row] = await c.query<{ n: number }>(
          `select count(*)::int as n from ${records} where tenant_id = $1::uuid`,
          [w.a.ids.tenantId],
        );
        await c.query('commit');
        return row?.n;
      });
    const n = await counts();
    const texts: [string, { ok: boolean; code?: string }][] = [
      [`x_name = "${sql}"`, { ok: true }],
      [`x_name & "${script}"`, { ok: true }],
      [`"${sql}" & "${script}"`, { ok: true }],
      [sql, { ok: false, code: 'syntax' }],
      [`x_name; drop table tenant.records`, { ok: false, code: 'syntax' }],
      [script, { ok: false, code: 'syntax' }],
      ['constructor', { ok: false, code: 'unknown_name' }],
      ['__proto__', { ok: false, code: 'unknown_name' }],
      ['x_name.constructor', { ok: false, code: 'unknown_name' }],
      ['x_k6_ref.__proto__', { ok: false, code: 'unknown_name' }],
      ['CONSTRUCTOR(1)', { ok: false, code: 'unknown_function' }],
      ['PROTOTYPE()', { ok: false, code: 'unknown_function' }],
    ];
    for (const [formula, expected] of texts) {
      const answer = await ok<{ ok: boolean; issues: { code: string }[] }>(
        asA(),
        'formulas.check',
        {
          typeId: typeId(),
          formula,
          purpose: 'computed',
        },
      );
      expect(answer.ok, formula).toBe(expected.ok);
      if (expected.code !== undefined) expect(answer.issues[0]?.code, formula).toBe(expected.code);
    }
    // A record holding them is data too: saved and read back as written.
    const id = await make({ [nameId()]: sql, [w.a.ids.uniqueFieldId]: script });
    const row = await getRow(id);
    expect(row.values[nameId()]).toBe(sql);
    expect(row.values[w.a.ids.uniqueFieldId]).toBe(script);
    expect(row.values[k.len]).toBe(sql.length * 10);
    expect(await counts()).toBe((n ?? 0) + 1);
    await expectBUnchanged();
  });

  it('T07D attack 8: the code that reads formulas holds no eval or new Function', () => {
    // `pnpm check` still finds no eval or new Function in the code.
    const root = join(import.meta.dirname, '..', '..', '..', '..');
    const scan = spawnSync(process.execPath, [join(root, 'tools/checks/no-eval.mjs'), root], {
      encoding: 'utf8',
    });
    expect(scan.status, `${scan.stdout}${scan.stderr}`).toBe(0);
  });
});
