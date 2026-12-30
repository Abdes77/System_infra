// K1, the owner of a record (docs/design/part-40-settings.md 6 "Owner", cases 40 to 43 and 71 to
// 74; autobuild/SPEC.md Q40.501, Q40.506). `setRecordOwner` of `@erp/records` hands over only a
// record the actor's user made and still owns, and asks the rights of `update` before and after.
// Each case tries what must be refused, looks at everything the refusal could have left behind (the
// stored row, its history, its audit rows and its events), and has a control showing that the
// allowed form of the same call works. The actors of the product that are no person signed in (the
// system, staff, a support session, a workflow run) have tests of their own behind the cases.
//
// A publishes two types for the suite: a deal with a hidden-able text, computed values over it and
// over a visible number, a rule and files; and a task that points at a deal, whose rights follow
// the deal by a link rule. Case 74 runs through the API as the people concerned.
import './faults.ts';
import { contract, contractToJson, portalContract } from '@erp/api-contract';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import type { Actor } from '@erp/db';
import { newId } from '@erp/db/id';
import { buildAccessPolicy, OWN_RECORDS, type RoleDef, readOnlyPolicy } from '@erp/permissions';
import { setUserRoles } from '@erp/permissions/server';
import {
  type AccessPolicy,
  type ConflictError,
  createRecordStore,
  createTotalsMemory,
  type RecordRow,
  type RecordStoreDeps,
  type SchemaView,
  TOTALS_MEMORY_TTL_MS,
  type ValidationError,
  type Values,
} from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { insertRawRecord, recordTablesOf } from '@erp/records/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type Answered,
  answerOf,
  type SetOwnerInput,
  setRecordOwner,
} from '../../../records/test/owner/set-owner.ts';
import { setTotalsMemoryForTests } from '../../src/context.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { type Answer, callAs } from './api.ts';
import {
  asTableOwner,
  changed,
  createWorld,
  fingerprint,
  type Tenant,
  uploadAttachment,
  type World,
} from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
const seedActor: Actor = { userId: null, staffId: null, requestId: 'k1-owner-seed' };

// ---------- what the suite publishes in A ----------

const DEAL = newId();
const NAME = newId();
const SECRET = newId();
const AMOUNT = newId();
const DOUBLE = newId();
const SECRET_LENGTH = newId();
const FILES = newId();
const RULE = newId();
const TASK = newId();
const TASK_NAME = newId();
const TASK_DEAL = newId();

const all = { allow: true } as const;
const own = { allow: true, when: OWN_RECORDS };
const everything = { read: all, create: all, update: all, delete: all };
const role = (rules: RoleDef['rules']): RoleDef => ({ id: newId(), grants: {}, rules });

const ROLES = {
  /** Reads and changes every deal and task. */
  wide: role({ [DEAL]: everything, [TASK]: everything }),
  /** Reads every deal and changes their own only. */
  changesOwn: role({ [DEAL]: { read: all, create: all, update: own } }),
  /** Reads every deal and writes none. */
  reads: role({ [DEAL]: { read: all } }),
  /** Changes every deal and deletes their own only. */
  deletesOwn: role({ [DEAL]: { read: all, create: all, update: all, delete: own } }),
  /** Changes every deal, but each field is hidden or read-only for them. */
  locked: role({
    [DEAL]: {
      read: all,
      update: all,
      fields: { [NAME]: 'readonly', [SECRET]: 'hidden', [AMOUNT]: 'readonly', [FILES]: 'readonly' },
    },
  }),
  /** Reads their own deals, changes every deal, and has the tasks of the deals they may read. */
  readsOwn: role({
    [DEAL]: { read: own, create: all, update: all },
    [TASK]: {
      read: { allow: true, via: [{ field: TASK_DEAL }] },
      update: { allow: true, via: [{ field: TASK_DEAL }] },
    },
  }),
} as const;
type RoleName = keyof typeof ROLES;

const add = (id: string, kind: string, key: string, body: Record<string, unknown>) => ({
  op: 'add' as const,
  object: { id, kind, key, body },
});
const field = (id: string, typeId: string, key: string, order: number, more: object) =>
  add(id, 'field', key, { typeId, name: { en: key }, order, ...more });

async function publishInA(): Promise<void> {
  const ops = [
    add(DEAL, 'record_type', 'x_ho_deal', {
      name: { en: 'Deal' },
      pluralName: { en: 'Deals' },
      storage: 'json',
      labelFieldId: NAME,
      rules: [
        {
          id: RULE,
          check: 'LEN(x_ho_secret) < 40',
          message: { en: 'too long' },
          fieldId: SECRET,
        },
      ],
    }),
    field(NAME, DEAL, 'x_ho_name', 10, { type: 'text' }),
    field(SECRET, DEAL, 'x_ho_secret', 20, { type: 'text' }),
    field(AMOUNT, DEAL, 'x_ho_amount', 30, { type: 'number' }),
    field(DOUBLE, DEAL, 'x_ho_double', 40, {
      type: 'number',
      computed: { formula: 'x_ho_amount * 2' },
    }),
    field(SECRET_LENGTH, DEAL, 'x_ho_secret_length', 50, {
      type: 'number',
      computed: { formula: 'LEN(x_ho_secret)' },
    }),
    field(FILES, DEAL, 'x_ho_files', 60, { type: 'attachment' }),
    add(TASK, 'record_type', 'x_ho_task', {
      name: { en: 'Task' },
      pluralName: { en: 'Tasks' },
      storage: 'json',
      labelFieldId: TASK_NAME,
    }),
    field(TASK_NAME, TASK, 'x_ho_task_name', 10, { type: 'text' }),
    field(TASK_DEAL, TASK, 'x_ho_task_deal', 20, { type: 'reference', targetTypeId: DEAL }),
    ...Object.entries(ROLES).map(([key, r]) =>
      add(r.id, 'role', `x_ho_${key.toLowerCase()}`, {
        name: { en: key },
        grants: r.grants,
        rules: r.rules,
      }),
    ),
  ];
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

// ---------- the world and the people ----------

let w: World;
let schema: SchemaView;
/** B's shared record type, and a record in B made and owned by the member of both workspaces. */
let schemaOfB: SchemaView;
let dualsInB: RecordRow;
/** Members of A: the giver, the colleague who gets a record, a third person. */
let giver: string;
let colleague: string;
let third: string;
let giverSession: TestSession;
let colleagueSession: TestSession;

const actorOf = (userId: string | null, staffId: string | null = null): Actor => ({
  userId,
  staffId,
  requestId: 'k1-owner',
});
const policyOf = (name: RoleName, userId: string): AccessPolicy =>
  buildAccessPolicy([ROLES[name]], { id: userId });
/** What a store of `userId` with the role `name` in A is made of. */
const depsOf = (userId: string, name: RoleName): RecordStoreDeps => ({
  db: w.a.db,
  schema,
  policy: policyOf(name, userId),
  actor: actorOf(userId),
});
/** The same as somebody who may do everything: how the records of the cases are made. */
const makerDeps = (userId: string | null): RecordStoreDeps => ({
  db: w.a.db,
  schema,
  policy: systemPolicy(),
  actor: actorOf(userId),
});
const VALUES: Values = { [NAME]: 'Deal', [SECRET]: 'the hidden words', [AMOUNT]: 21 };
/** A deal `userId` makes, and so owns; nobody makes and owns one for null. */
const makeDeal = (userId: string | null, values: Values = VALUES): Promise<RecordRow> =>
  createRecordStore(makerDeps(userId)).create(DEAL, { values });

const handOver = (
  deps: RecordStoreDeps,
  row: RecordRow,
  ownerId: string,
  over: Partial<SetOwnerInput> = {},
): Promise<Answered> =>
  answerOf(() =>
    setRecordOwner(deps, row.typeId, row.id, { expectedVersion: row.version, ownerId, ...over }),
  );
/** The row of a hand-over that must succeed. */
const given = (answer: Answered): RecordRow => {
  if (answer.outcome !== 'done') throw answer.error;
  return answer.value;
};
/** The error of a call that must be refused. */
const errorIn = <T>(answer: Answered<T>): Error => {
  if (answer.outcome === 'done') throw new Error('the call was not refused');
  return answer.error;
};
/** All an error says: its own members, the message and the name included. */
const textOf = (error: Error): string =>
  JSON.stringify({ ...error, name: error.name, message: error.message });

interface Kept {
  row: Record<string, unknown> | null;
  versions: { version: number; action: string; changes: unknown }[];
  audit: { action: string; detail: Record<string, unknown> }[];
  events: { topic: string; payload: unknown }[];
}
/** Everything a write of the record `id` could leave: the stored row, history, audit, outbox. */
async function keptOf(t: Tenant, id: string, typeId = DEAL): Promise<Kept> {
  const { records } = await recordTablesOf(t.db, typeId);
  const [found] = await asTableOwner(
    t.ids.tenantId,
    `select (select to_jsonb(r) from ${records} r where r.id = $1::uuid) as row,
            (select coalesce(jsonb_agg(to_jsonb(v) order by v.version), '[]')
               from tenant.record_versions v where v.record_id = $1::uuid) as versions,
            (select coalesce(jsonb_agg(to_jsonb(a) order by a.at, a.id), '[]')
               from tenant.audit_log a where a.object_id = $1::text) as audit,
            (select coalesce(jsonb_agg(jsonb_build_object('topic', o.topic, 'payload', o.payload)
                                       order by o.payload ->> 'version', o.topic), '[]')
               from tenant.outbox o where o.payload ->> 'id' = $1::text) as events`,
    [id],
  );
  return found as unknown as Kept;
}
/** Runs `attempt` on the record, which must be refused with `outcome`, and keep nothing. */
async function refused(
  outcome: Answered['outcome'],
  id: string,
  attempt: () => Promise<Answered>,
  t: Tenant = w.a,
): Promise<Error> {
  const before = await keptOf(t, id);
  const answer = await attempt();
  expect(answer.outcome).toBe(outcome);
  expect(await keptOf(t, id), 'a refusal keeps nothing').toEqual(before);
  return errorIn(answer);
}

beforeAll(async () => {
  w = await createWorld(app);
  await publishInA();
  schema = await defaultSchemaOf(w.a.ids.tenantId);
  schemaOfB = await defaultSchemaOf(w.b.ids.tenantId);
  giver = w.a.ids.memberId;
  colleague = w.a.ids.spareId;
  third = w.dual.userId;
  await setUserRoles(w.a.db, seedActor, giver, [ROLES.readsOwn.id]);
  await setUserRoles(w.a.db, seedActor, colleague, [ROLES.readsOwn.id]);
  await setUserRoles(w.a.db, seedActor, third, [ROLES.wide.id]);
  giverSession = await signInAs(w.a.memberEmail, w.a.ids.host);
  colleagueSession = await signInAs(w.a.spareEmail, w.a.ids.host);
  dualsInB = await createRecordStore({
    db: w.b.db,
    schema: schemaOfB,
    policy: systemPolicy(),
    actor: actorOf(third),
  }).create(w.b.ids.sharedTypeId, { values: { [w.b.ids.nameFieldId]: 'made in B' } });
}, 180_000);
afterAll(() => setTotalsMemoryForTests(null));

describe('handing a record to another owner', () => {
  it('case 40: a record of another workspace, a deleted one and an unreadable one are all NOT_FOUND, alike', async () => {
    const fingerprintOfB = await fingerprint(w.b);
    // The person made and owns every record here, so nothing but its absence stops them.
    const deleted = await makeDeal(third);
    await createRecordStore(makerDeps(third)).remove(DEAL, deleted.id, { expectedVersion: 1 });
    const unreadable = await makeDeal(third, { ...VALUES, [NAME]: 'Closed' });
    const readsSome: AccessPolicy = buildAccessPolicy(
      [
        role({
          [DEAL]: {
            ...everything,
            read: {
              allow: true,
              when: {
                v: 1,
                root: { op: 'eq', left: { field: NAME }, right: { value: 'Deal' } },
              },
            },
          },
        }),
      ],
      { id: third },
    );
    const readsNone = buildAccessPolicy([role({ [DEAL]: { update: all } })], { id: third });
    const wide = depsOf(third, 'wide');
    // The shared type has the same id in both workspaces; the policy allows everything on it.
    const shared = { ...wide, policy: systemPolicy() };

    const missing = errorIn(await handOver(wide, { ...deleted, id: newId() }, colleague));
    const errors = [
      await refused('not_found', dualsInB.id, () => handOver(shared, dualsInB, colleague), w.b),
      await refused('not_found', deleted.id, () =>
        handOver(wide, deleted, colleague, { expectedVersion: 2 }),
      ),
      await refused('not_found', unreadable.id, () =>
        handOver({ ...wide, policy: readsSome }, unreadable, colleague),
      ),
      await refused('not_found', unreadable.id, () =>
        handOver({ ...wide, policy: readsNone }, unreadable, colleague),
      ),
    ];
    for (const error of errors) expect(textOf(error)).toBe(textOf(missing));
    expect(changed(fingerprintOfB, await fingerprint(w.b)), 'what of B changed').toEqual([]);

    // Controls: each is handed over where it lives and may be read.
    const readable = await makeDeal(third);
    expect(given(await handOver({ ...wide, policy: readsSome }, readable, colleague)).ownerId).toBe(
      colleague,
    );
    expect(given(await handOver(wide, unreadable, colleague)).ownerId).toBe(colleague);
    const inB = { ...shared, db: w.b.db, schema: schemaOfB };
    expect(given(await handOver(inB, dualsInB, w.b.ids.ownerId)).ownerId).toBe(w.b.ids.ownerId);
  });

  it('case 41: a person who may change only their own records hands one to a colleague: refused, nothing kept', async () => {
    const mine = await makeDeal(giver);
    const limited = depsOf(giver, 'changesOwn');
    const commandId = newId();
    await refused('forbidden', mine.id, () => handOver(limited, mine, colleague));
    await refused('forbidden', mine.id, () => handOver(limited, mine, colleague, { commandId }));
    expect(await createRecordStore(limited).get(DEAL, mine.id)).toMatchObject({ ownerId: giver });

    // Controls: they may change the record itself; with the right to change every record the same
    // hand-over works, and the command id the refusal saw is still unused.
    const saved = await createRecordStore(limited).update(DEAL, mine.id, {
      expectedVersion: mine.version,
      values: { [AMOUNT]: 22 },
    });
    const done = await handOver(depsOf(giver, 'wide'), saved, colleague, { commandId });
    expect(given(done)).toMatchObject({ ownerId: colleague, createdBy: giver, version: 3 });
    expect((await keptOf(w.a, mine.id)).row).toMatchObject({ owner_id: colleague });
  });

  it('case 42: a person who may read but not change, or not write at all (read-only preview): refused', async () => {
    const mine = await makeDeal(giver);
    const wide = depsOf(giver, 'wide');
    await refused('forbidden', mine.id, () => handOver(depsOf(giver, 'reads'), mine, colleague));
    const preview = { ...wide, policy: readOnlyPolicy(wide.policy) };
    await refused('forbidden', mine.id, () => handOver(preview, mine, colleague));
    // Both read it, so the refusal is about changing.
    expect(await createRecordStore(preview).get(DEAL, mine.id)).toEqual(mine);
    expect(await createRecordStore(depsOf(giver, 'reads')).get(DEAL, mine.id)).toEqual(mine);
    // Control: outside the preview the same person hands it over.
    expect(given(await handOver(wide, mine, colleague)).ownerId).toBe(colleague);
  });

  it('case 43: no store, procedure or input reaches the owner of a record', async () => {
    // Blocks, workflow steps, scripts and AI tools hold a record store: it has no such member.
    const runs = await principalOf(
      w.a.db,
      { kind: 'user', userId: third, roleId: null },
      'k1-owner-members',
    );
    for (const store of [createRecordStore(depsOf(giver, 'wide')), runs.store]) {
      const members: string[] = [];
      for (let o: object | null = store; o && o !== Object.prototype; o = Object.getPrototypeOf(o))
        members.push(...Object.getOwnPropertyNames(o));
      expect(members).toContain('update');
      expect(members.filter((name) => /owner/i.test(name))).toEqual([]);
    }

    // No procedure takes a new owner: no input of the two contracts has a member of such a name.
    const takesOwner = (schemaOfInput: unknown): string[] => {
      if (Array.isArray(schemaOfInput)) return schemaOfInput.flatMap(takesOwner);
      if (schemaOfInput === null || typeof schemaOfInput !== 'object') return [];
      const { properties } = schemaOfInput as { properties?: Record<string, unknown> };
      return [
        ...Object.keys(properties ?? {}).filter((k) => /^(new)?_?owner(_?id)?$/i.test(k)),
        ...Object.values(schemaOfInput).flatMap(takesOwner),
      ];
    };
    expect(takesOwner({ properties: { row: { properties: { ownerId: {} } } } })).toEqual([
      'ownerId',
    ]);
    const procedures = [contract, portalContract].flatMap((c) => contractToJson(c).procedures);
    expect(procedures.map((p) => p.path)).toContain('records.update');
    expect(procedures.filter((p) => takesOwner(p.input).length > 0).map((p) => p.path)).toEqual([]);

    // Sent to `records.create` and `records.update` all the same.
    const as = { host: w.a.ids.host, cookie: w.a.owner.cookie };
    const typeId = w.a.ids.sharedTypeId;
    const name = w.a.ids.nameFieldId;
    const issuesOf = (answer: Answer) =>
      (answer.data as { data?: { issues?: { path: string; code: string }[] } }).data?.issues?.map(
        ({ path, code }) => ({ path, code }),
      );
    const unknown = [{ path: 'ownerId', code: 'unknown_field' }];
    const id = newId();
    const inside = await callAs(app, as, 'records.create', {
      typeId,
      id,
      values: { [name]: 'x', ownerId: colleague },
    });
    expect(inside.status).not.toBe(200);
    expect(issuesOf(inside)).toEqual(unknown);
    expect((await keptOf(w.a, id, typeId)).row).toBeNull();
    const beside = await callAs(app, as, 'records.create', {
      typeId,
      id,
      ownerId: colleague,
      values: { [name]: 'x' },
    });
    expect(beside.status, JSON.stringify(beside.data)).toBe(200);
    expect(beside.data).toMatchObject({ ownerId: w.a.ids.ownerId, createdBy: w.a.ids.ownerId });

    const before = await keptOf(w.a, id, typeId);
    const patched = await callAs(app, as, 'records.update', {
      typeId,
      id,
      expectedVersion: 1,
      values: { [name]: 'y', ownerId: colleague },
    });
    expect(patched.status).not.toBe(200);
    expect(issuesOf(patched)).toEqual(unknown);
    expect(await keptOf(w.a, id, typeId)).toEqual(before);
    // Control: beside the values it is dropped, and the update itself is made.
    const updated = await callAs(app, as, 'records.update', {
      typeId,
      id,
      expectedVersion: 1,
      ownerId: colleague,
      values: { [name]: 'y' },
    });
    expect(updated.status, JSON.stringify(updated.data)).toBe(200);
    expect(updated.data).toMatchObject({ version: 2, values: { [name]: 'y' } });
    expect((await keptOf(w.a, id, typeId)).row).toMatchObject({
      owner_id: w.a.ids.ownerId,
      version: 2,
    });
  });

  it("case 71: a person who may change every record neither takes a colleague's nor hands on one that is not theirs in both ways", async () => {
    const wide = depsOf(giver, 'wide');
    const theirs = await makeDeal(colleague);
    // They take a colleague's record.
    await refused('forbidden', theirs.id, () => handOver(wide, theirs, giver));
    // They hand on a colleague's record.
    await refused('forbidden', theirs.id, () => handOver(wide, theirs, third));
    // They made it, and somebody else owns it by now (control: the hand-over that made it so).
    const gone = given(await handOver(wide, await makeDeal(giver), colleague));
    expect(gone).toMatchObject({ createdBy: giver, ownerId: colleague });
    await refused('forbidden', gone.id, () => handOver(wide, gone, giver));
    await refused('forbidden', gone.id, () => handOver(wide, gone, third));
    // They own it, and somebody else made it (control: the colleague gave it to them).
    const got = given(await handOver(depsOf(colleague, 'wide'), theirs, giver));
    expect(got).toMatchObject({ createdBy: colleague, ownerId: giver });
    await refused('forbidden', got.id, () => handOver(wide, got, third));
    // Every one of these records they may change.
    for (const row of [gone, got]) {
      const saved = await createRecordStore(wide).update(DEAL, row.id, {
        expectedVersion: row.version,
        values: { [AMOUNT]: 1 },
      });
      expect(saved.version).toBe(row.version + 1);
    }
  });

  it('case 72: a person whose role deletes only own records gains that right on no record they did not own', async () => {
    const deps = depsOf(giver, 'deletesOwn');
    const store = createRecordStore(deps);
    const remove = (row: RecordRow) => () =>
      answerOf(async () => {
        await store.remove(DEAL, row.id, { expectedVersion: row.version });
        return row;
      });
    const handedAway = given(await handOver(deps, await makeDeal(giver), colleague));
    for (const row of [await makeDeal(colleague), await makeDeal(null), handedAway]) {
      await refused('forbidden', row.id, remove(row));
      await refused('forbidden', row.id, () => handOver(deps, row, giver));
      await refused('forbidden', row.id, remove(row));
      expect((await keptOf(w.a, row.id)).row).toMatchObject({ deleted_at: null });
    }
    // Control: a record they made and own they delete.
    const mine = await makeDeal(giver);
    expect((await remove(mine)()).outcome).toBe('done');
    expect(await store.get(DEAL, mine.id)).toBeNull();
  });

  it('case 73: with every field read-only or hidden the answer is that of update, and nothing about a hidden field shows', async () => {
    const deps = depsOf(giver, 'locked');
    const store = createRecordStore(deps);
    const hiddenIn = (text: string) =>
      [SECRET, SECRET_LENGTH, 'the hidden words', 'x_ho_secret'].filter((s) => text.includes(s));
    /** Two equal deals of the giver without their computed values: any write stores them. */
    const twin = (values: Values = VALUES) =>
      insertRawRecord(w.a.db, DEAL, values, { schema, ownerId: giver, createdBy: giver });
    const updated = await twin();
    const handed = await twin();
    const byUpdate = await store.update(DEAL, updated.id, { expectedVersion: 1, values: {} });
    const byHandOver = given(await handOver(deps, handed, colleague));

    // The answer: the visible fields, the visible computed one with its new value among them.
    expect(byHandOver.values).toEqual({ [NAME]: 'Deal', [AMOUNT]: 21, [DOUBLE]: 42 });
    expect(byHandOver).toEqual({
      ...byUpdate,
      id: handed.id,
      ownerId: colleague,
      createdAt: byHandOver.createdAt,
      updatedAt: byHandOver.updatedAt,
    });
    expect(hiddenIn(JSON.stringify(byHandOver))).toEqual([]);

    // The history as the giver reads it, who still reads every deal.
    const entriesOf = async (id: string) => (await store.history(DEAL, id)).entries;
    const entries = await entriesOf(handed.id);
    expect(entries.map((e) => e.changes)).toEqual([{ [DOUBLE]: [null, 42] }]);
    expect(entries.map(({ at: _at, ...e }) => e)).toEqual(
      (await entriesOf(updated.id)).map(({ at: _at, ...e }) => e),
    );
    expect(hiddenIn(JSON.stringify(entries))).toEqual([]);

    // The stored rows hold every computed value that changed, as `update` writes them.
    const changes = { [DOUBLE]: [null, 42], [SECRET_LENGTH]: [null, 16] };
    const a = await keptOf(w.a, updated.id);
    const b = await keptOf(w.a, handed.id);
    expect(a.versions.map((v) => v.changes)).toEqual([changes]);
    expect(b.versions.map((v) => v.changes)).toEqual([changes]);
    const detailsOf = (kept: Kept, action: string) =>
      kept.audit
        .filter((row) => row.action === action)
        .map(({ detail: { owner: _owner, ...detail } }) => detail);
    expect(detailsOf(a, 'record.update')).toEqual([{ typeId: DEAL, version: 2, changes }]);
    expect(detailsOf(b, 'record.owner')).toEqual(detailsOf(a, 'record.update'));

    // Every refusal: the outdated version with the stored row, the failed rule over a hidden
    // field, the bad owner id, and a colleague's record. The first two are those of `update`.
    const stored = await makeDeal(giver);
    const errors: Error[] = [];
    const stale = await refused('conflict', stored.id, () =>
      handOver(deps, stored, colleague, { expectedVersion: 9 }),
    );
    const staleUpdate = await answerOf(() =>
      store.update(DEAL, stored.id, { expectedVersion: 9, values: {} }),
    );
    expect((stale as ConflictError).current).toEqual(await store.get(DEAL, stored.id));
    expect((stale as ConflictError).current.values).toHaveProperty(DOUBLE, 42);
    expect(textOf(stale)).toBe(textOf(errorIn(staleUpdate)));
    const tooLong = await twin({ ...VALUES, [SECRET]: 'the hidden words'.repeat(3) });
    const broken = await refused('validation', tooLong.id, () =>
      handOver(deps, tooLong, colleague),
    );
    const brokenUpdate = await answerOf(() =>
      store.update(DEAL, tooLong.id, { expectedVersion: 1, values: {} }),
    );
    expect((broken as ValidationError).issues).toHaveLength(1);
    expect(textOf(broken)).toBe(textOf(errorIn(brokenUpdate)));
    errors.push(stale, broken);
    errors.push(await refused('validation', stored.id, () => handOver(deps, stored, 'nobody')));
    const theirs = await makeDeal(colleague);
    errors.push(await refused('forbidden', theirs.id, () => handOver(deps, theirs, giver)));
    for (const error of errors) expect(hiddenIn(textOf(error))).toEqual([]);
  });

  describe('case 74, through the API as the people concerned', () => {
    // The giver and the colleague read their own deals, change every deal, and have the tasks of
    // the deals they may read. So the giver can hand a deal over and then loses sight of it.
    const asGiver = () => ({ host: w.a.ids.host, cookie: giverSession.cookie });
    const asColleague = () => ({ host: w.a.ids.host, cookie: colleagueSession.cookie });
    type As = ReturnType<typeof asGiver>;
    const ok = async <T>(as: As, path: string, input: unknown): Promise<T> => {
      const answer = await callAs(app, as, path, input);
      expect(answer.status, `${path}: ${JSON.stringify(answer.data)}`).toBe(200);
      return answer.data as T;
    };
    const notFound = async (as: As, path: string, input: unknown): Promise<void> => {
      const answer = await callAs(app, as, path, input);
      expect(answer.status, `${path}: ${JSON.stringify(answer.data)}`).toBe(404);
    };
    /** What `records.get` finds; an answer without a record is `{ json: null }` in `callAs`. */
    const rowFor = async (as: As, typeId: string, id: string): Promise<RecordRow | null> => {
      const answer = await ok<RecordRow | { json: null }>(as, 'records.get', { typeId, id });
      if ('id' in answer) return answer;
      expect(answer).toEqual({ json: null });
      return null;
    };
    const listed = async (as: As, typeId: string): Promise<string[]> =>
      (await ok<{ rows: RecordRow[] }>(as, 'records.list', { typeId })).rows.map((r) => r.id);

    /** A deal of the giver with a clean file and a comment. */
    let deal: RecordRow;
    let fileId: string;

    beforeAll(async () => {
      fileId = await uploadAttachment(app, giverSession, w.a.ids.host, 'handed over');
      deal = await ok<RecordRow>(asGiver(), 'records.create', {
        typeId: DEAL,
        values: { ...VALUES, [FILES]: [fileId] },
      });
      await asTableOwner(
        w.a.ids.tenantId,
        `update tenant.file_objects set status = 'clean', scanned_at = now() where id = $1::uuid`,
        [fileId],
      );
      await ok(asGiver(), 'comments.create', {
        typeId: DEAL,
        recordId: deal.id,
        body: 'a comment',
      });
    });

    it('case 74: after the hand-over the lists, files and comments of a record follow the new owner at once', async () => {
      const at = { typeId: DEAL, recordId: deal.id };
      const file = { ...at, fieldId: FILES };
      const label = { typeId: DEAL, ids: [deal.id] };
      const sees = async (as: As) => {
        expect(await listed(as, DEAL)).toContain(deal.id);
        expect(await rowFor(as, DEAL, deal.id)).toMatchObject({ createdBy: giver });
        expect(await ok(as, 'records.labels', label)).toEqual({ [deal.id]: 'Deal' });
        expect(JSON.stringify(await ok(as, 'files.info', file))).toContain(fileId);
        await ok(as, 'files.download', { ...file, fileId });
        expect(JSON.stringify(await ok(as, 'comments.list', at))).toContain('a comment');
        await ok(as, 'records.history', { typeId: DEAL, id: deal.id });
      };
      const seesNothing = async (as: As) => {
        expect(await listed(as, DEAL)).not.toContain(deal.id);
        expect(await rowFor(as, DEAL, deal.id)).toBeNull();
        expect(await ok(as, 'records.labels', label)).toEqual({});
        await notFound(as, 'files.info', file);
        await notFound(as, 'files.download', { ...file, fileId });
        await notFound(as, 'comments.list', at);
        await notFound(as, 'records.history', { typeId: DEAL, id: deal.id });
      };
      await sees(asGiver());
      await seesNothing(asColleague());
      const deps = depsOf(giver, 'readsOwn');
      const row = given(await handOver(deps, deal, colleague));
      expect(row).toMatchObject({ ownerId: colleague, createdBy: giver, version: 2 });
      await seesNothing(asGiver());
      await sees(asColleague());
      // The giver lost it for good: they do not find the record they would take back.
      await refused('not_found', deal.id, () => handOver(deps, row, giver));
    });

    it('case 74: after the hand-over the totals follow the new owner, within 60 seconds from any process', async () => {
      let clock = Date.now();
      const memory = createTotalsMemory({ now: () => clock });
      setTotalsMemoryForTests(memory);
      const count = async (as: As): Promise<number> => {
        const totals = await ok<{ groups: { values: Record<string, unknown> }[] }>(
          as,
          'records.totals',
          { typeId: DEAL, measures: [{ key: 'n', fn: 'count' }] },
        );
        return Number(Object.values(totals.groups[0]?.values ?? { n: 0 })[0]);
      };
      const counts = async () => [await count(asGiver()), await count(asColleague())] as const;
      const [first, second] = [await makeDeal(giver), await makeDeal(giver)];
      const [gave, got] = await counts();
      const deps = depsOf(giver, 'readsOwn');
      // With the process's totals memory, as a store of a request has it: at once.
      const totals = { memory, head: () => null, version: 1 };
      given(await handOver({ ...deps, totals }, first, colleague));
      expect(await counts()).toEqual([gave - 1, got + 1]);
      // Without it, as from another process: once the kept totals are 60 seconds old.
      given(await handOver(deps, second, colleague));
      expect(TOTALS_MEMORY_TTL_MS).toBeLessThanOrEqual(60_000);
      clock += TOTALS_MEMORY_TTL_MS;
      expect(await counts()).toEqual([gave - 2, got + 2]);
    });

    it("case 74: after the hand-over a third person's record linked to it opens for the new owner and closes for the giver", async () => {
      const linked = await makeDeal(giver);
      let task = await createRecordStore(depsOf(third, 'wide')).create(TASK, {
        values: { [TASK_NAME]: 'Task', [TASK_DEAL]: linked.id },
      });
      const change = () => ({
        typeId: TASK,
        id: task.id,
        expectedVersion: task.version,
        values: { [TASK_NAME]: `Task ${task.version}` },
      });
      const has = async (as: As) => {
        expect(await listed(as, TASK)).toContain(task.id);
        expect(await rowFor(as, TASK, task.id)).toMatchObject({ createdBy: third, ownerId: third });
        task = await ok<RecordRow>(as, 'records.update', change());
      };
      const hasNot = async (as: As) => {
        expect(await listed(as, TASK)).not.toContain(task.id);
        expect(await rowFor(as, TASK, task.id)).toBeNull();
        await notFound(as, 'records.update', change());
      };
      await has(asGiver());
      await hasNot(asColleague());
      given(await handOver(depsOf(giver, 'readsOwn'), linked, colleague));
      await hasNot(asGiver());
      await has(asColleague());
      // The task itself is as the two updates left it, with its own maker and owner.
      expect(await createRecordStore(depsOf(third, 'wide')).get(TASK, task.id)).toEqual(task);
      expect(task).toMatchObject({ version: 3, ownerId: third, createdBy: third });
    });
  });
});

describe('the actors that are no person signed in', () => {
  /** The system made and owns nothing by name: both columns are null, as is the actor's user. */
  const nobodys = async () => {
    const row = await makeDeal(null);
    expect(row).toMatchObject({ ownerId: null, createdBy: null });
    return row;
  };

  it('a system actor is refused, on a record nobody made and nobody owns too', async () => {
    const row = await nobodys();
    const system = makerDeps(null);
    await refused('forbidden', row.id, () => handOver(system, row, colleague));
    const mine = await makeDeal(giver);
    await refused('forbidden', mine.id, () => handOver(system, mine, colleague));
    // Control: the system may change both.
    for (const { id } of [row, mine]) {
      const saved = await createRecordStore(system).update(DEAL, id, {
        expectedVersion: 1,
        values: { [AMOUNT]: 5 },
      });
      expect(saved.version).toBe(2);
    }
  });

  it('a staff actor without a user is refused, on a record nobody made and nobody owns too', async () => {
    const row = await nobodys();
    const staff = { ...makerDeps(null), actor: actorOf(null, newId()) };
    await refused('forbidden', row.id, () => handOver(staff, row, colleague));
    const mine = await makeDeal(giver);
    await refused('forbidden', mine.id, () => handOver(staff, mine, colleague));
    // Control: the same actor may change the record.
    const saved = await createRecordStore(staff).update(DEAL, row.id, {
      expectedVersion: 1,
      values: { [AMOUNT]: 5 },
    });
    expect(saved.version).toBe(2);
  });

  it('a support session has the rights of the member it is signed in as, no more', async () => {
    const support = (name: RoleName): RecordStoreDeps => ({
      ...depsOf(giver, name),
      actor: actorOf(giver, newId()),
    });
    const mine = await makeDeal(giver);
    const theirs = await makeDeal(colleague);
    await refused('forbidden', mine.id, () => handOver(support('changesOwn'), mine, colleague));
    await refused('forbidden', mine.id, () => handOver(support('reads'), mine, colleague));
    await refused('forbidden', theirs.id, () => handOver(support('wide'), theirs, giver));
    // Control: what the member may hand over, the session may.
    expect(given(await handOver(support('wide'), mine, colleague)).ownerId).toBe(colleague);
  });

  it('a workflow run as a role is refused, with every right of the role', async () => {
    const run = await principalOf(
      w.a.db,
      { kind: 'role', userId: null, roleId: ROLES.wide.id },
      'k1-owner-run-role',
    );
    expect(run.actor).toMatchObject({ userId: null, staffId: null });
    const deps = { db: w.a.db, schema, policy: run.policy, actor: run.actor };
    const made = await run.store.create(DEAL, { values: VALUES });
    expect(made).toMatchObject({ ownerId: null, createdBy: null });
    const mine = await makeDeal(giver);
    for (const row of [made, mine]) {
      await refused('forbidden', row.id, () => handOver(deps, row, colleague));
      // Control: the run may change the record.
      const saved = await run.store.update(DEAL, row.id, {
        expectedVersion: 1,
        values: { [AMOUNT]: 5 },
      });
      expect(saved.version).toBe(2);
    }
  });

  it("a workflow run as a person has that person's rights, no more", async () => {
    const runAs = async (userId: string): Promise<RecordStoreDeps> => {
      const run = await principalOf(
        w.a.db,
        { kind: 'user', userId, roleId: null },
        'k1-owner-run-person',
      );
      return { db: w.a.db, schema, policy: run.policy, actor: run.actor };
    };
    const byThird = await makeDeal(third);
    const byGiver = await makeDeal(giver);
    // The third person changes every deal; the giver reads only their own.
    await refused('forbidden', byGiver.id, async () =>
      handOver(await runAs(third), byGiver, third),
    );
    await refused('not_found', byThird.id, async () =>
      handOver(await runAs(giver), byThird, giver),
    );
    // Control: each run hands over what its person made and owns.
    expect(given(await handOver(await runAs(third), byThird, colleague)).ownerId).toBe(colleague);
    expect(given(await handOver(await runAs(giver), byGiver, colleague)).ownerId).toBe(colleague);
  });
});
