// K1, formulas (docs/design/part-07.md 5, T07D; step T07DS09). `records.computed` answers only
// what the caller's own record store reads: an id of tenant B, an id of A the caller may not read
// (no read right on the type, or outside the caller's read condition) is absent from the answer,
// as an id of nothing is; a type of B alone is NOT_FOUND (case 1). A's shared type gets a field
// computed on read (`x_k1_read`, `LEN(x_name)` plus a volatile part, so its mode is `read`), so
// the control shows A's own id answered with a value. B is unchanged after each call.
import './faults.ts';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { setUserRoles } from '@erp/permissions/server';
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
