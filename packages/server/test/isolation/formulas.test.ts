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
import './faults.ts';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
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
