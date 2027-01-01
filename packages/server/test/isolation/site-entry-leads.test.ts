// K1, the leads of what strangers send to a website (track TWS8, step S03; autobuild/SPEC.md Q45.805):
// two workspaces on the very same record type, with the same person, the same entry ids and the same
// website: each entry gets a lead of its own workspace, and a run for one reads and changes nothing
// of the other. Nothing leads from `entryRecords` to another type or another tenant.
// Tenants of this file only.
import { commitVersion } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { publishedSchema } from '../../src/binding/by-keys.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readEntryBinding } from '../../src/sites/entries/binding.ts';
import { personKeys } from '../../src/sites/entries/keys.ts';
import { entryRecords } from '../../src/sites/entries/records.ts';
import { erase, plant } from '../sites/entries/erase-support.ts';
import {
  actor,
  bind,
  coreTenant,
  entriesOf,
  entryOf,
  type LeadSide,
  leadIds,
  leadObjects,
  leadStore,
  leadsOf,
  send,
  someone,
  staffLead,
  work,
} from '../sites/entries/lead-support.ts';
import { inChange, outcomesOf } from '../sites/seams-support.ts';
import { makeSite, tenantSql } from '../sites/support.ts';

const ids = leadIds();
const other = leadIds();
const siteId = newId();
let a: LeadSide;
let b: LeadSide;

async function sideOf(): Promise<LeadSide> {
  const t = await coreTenant();
  const db = getTenantDb(t.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 2,
      objects: [
        ...leadObjects(ids),
        ...leadObjects(other).map((object) =>
          object.id === other.typeId ? ({ ...object, key: 'x_partner' } as typeof object) : object,
        ),
      ],
    },
  });
  const side = { t, db, site: await makeSite(t, { siteId }), ids };
  await bind(side, ids);
  await work(side);
  return side;
}
beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  a = await sideOf();
  b = await sideOf();
}, 60_000);
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const side of [a, b]) if (side) await purgeTenant(side.t.tenantId);
});

describe('the same person in two workspaces', { timeout: 30_000 }, () => {
  it('K1: an entry of A never gets the lead of B, and B stays as it was', async () => {
    const who = someone();
    const ofB = await staffLead(b, who);
    const before = [await leadsOf(b), await entriesOf(b), await outcomesOf(b.t)];
    const entryId = await send(a, { person: who });
    expect((await work(a)).map((run) => run.outcome)).toEqual(['done']);
    const [lead, ...more] = await leadsOf(a);
    expect(more).toEqual([]);
    expect(lead?.id).not.toBe(ofB.id);
    expect(await entryOf(a, entryId)).toMatchObject({ state: 'done', record_id: lead?.id });
    expect([await leadsOf(b), await entriesOf(b), await outcomesOf(b.t)]).toEqual(before);
  });

  it('K1: an entry of A that names the lead of B, or waits with its ids, never comes to it', async () => {
    const who = someone();
    const ofB = await staffLead(b, who);
    const entryId = await send(a, { person: who });
    // As if something had written the record of another workspace on the entry.
    await tenantSql(a.t, 'client', [
      [
        `update tenant.site_entries set type_id = $3::uuid, record_id = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [a.t.tenantId, entryId, ids.typeId, ofB.id],
      ],
    ]);
    const before = await leadsOf(b);
    await work(a);
    const entry = await entryOf(a, entryId);
    expect(entry.state).toBe('done');
    expect(entry.record_id).not.toBe(ofB.id);
    expect((await outcomesOf(a.t)).map((o) => o.record_id)).not.toContain(ofB.id);
    expect(await leadsOf(b)).toEqual(before);
  });
});

describe('what entryRecords gives', { timeout: 30_000 }, () => {
  it('K1: one person, one lead, and a question by id, of the bound type of this workspace alone', async () => {
    const schema = await publishedSchema(a.t.tenantId);
    const binding = await readEntryBinding(a.db, schema);
    expect(binding).toMatchObject({ typeId: ids.typeId });
    const records = entryRecords({ db: a.db, actor, schema, binding, entryTypeId: null });
    expect(Object.keys(records).sort()).toEqual([
      'findLeads',
      'hasLead',
      'holdLead',
      'leadKeys',
      'makeLead',
    ]);
    expect(Object.isFrozen(records)).toBe(true);

    const who = someone();
    const ofB = await staffLead(b, who);
    expect(await records.hasLead(ids.typeId, ofB.id)).toBe(false);
    const found = await a.db.read((tx) => records.findLeads(tx, { email: who.email, phone: null }));
    expect(found).toEqual({ byEmail: null, byPhone: null });
    await inChange(a.t, async (tx) => {
      expect(await records.holdLead(tx, ids.typeId, ofB.id)).toBe(false);
    });
    // The keys of a lead are those of its own workspace, and hashes alone.
    const ofA = await staffLead(a, who);
    const keysOf = (id: string) => a.db.read((tx) => records.leadKeys(tx, id));
    expect(await keysOf(ofB.id)).toEqual([]);
    expect(await keysOf(newId())).toEqual([]);
    expect(await keysOf(ofA.id)).toEqual(personKeys(a.t.tenantId, who));
    // Another type of the same workspace is refused, not answered.
    const wrong = { code: 'site_entry_type' };
    await expect(records.hasLead(other.typeId, newId())).rejects.toMatchObject(wrong);
    await expect(
      inChange(a.t, (tx) => records.holdLead(tx, other.typeId, newId())),
    ).rejects.toMatchObject(wrong);
    // Nothing is bound: nothing is found and nothing is made.
    const none = entryRecords({ db: a.db, actor, schema, binding: null, entryTypeId: null });
    await expect(a.db.read((tx) => none.leadKeys(tx, ofA.id))).rejects.toMatchObject(wrong);
    await expect(
      none.makeLead(
        { id: newId(), commandId: newId(), name: 'Anna Example', email: null, phone: null },
        async () => {},
      ),
    ).rejects.toMatchObject(wrong);
  });

  it('K1: a lead of A under the id of a lead of B is a lead of A', async () => {
    const schema = await publishedSchema(a.t.tenantId);
    const binding = await readEntryBinding(a.db, schema);
    const records = entryRecords({ db: a.db, actor, schema, binding, entryTypeId: null });
    const ofB = await staffLead(b, someone());
    const before = await leadsOf(b);
    const made = await records.makeLead(
      { id: ofB.id, commandId: newId(), name: 'Anna Example', email: null, phone: null },
      async () => {},
    );
    expect(made).toBe('made');
    expect(await records.hasLead(ids.typeId, ofB.id)).toBe(true);
    expect(await leadsOf(b)).toEqual(before);
  });
});

describe('the keys of a lead', { timeout: 30_000 }, () => {
  it('K1: nothing for a record of another type, of another workspace, or one that is not there', async () => {
    const schema = await publishedSchema(a.t.tenantId);
    const binding = await readEntryBinding(a.db, schema);
    const records = entryRecords({ db: a.db, actor, schema, binding, entryTypeId: other.typeId });
    const keysOf = (id: string) => a.db.read((tx) => records.leadKeys(tx, id));
    const who = someone();
    const store = await leadStore(a);
    // The same person as a partner, in a type the entry names but nobody bound.
    const partner = await store.create(other.typeId, {
      id: newId(),
      values: { [other.name]: who.name, [other.email]: who.email, [other.phone]: who.phone },
    });
    const deletedLead = await staffLead(a, who);
    await store.remove(ids.typeId, deletedLead.id, { expectedVersion: 1 });
    const ofB = await staffLead(b, who);
    for (const id of [partner.id, deletedLead.id, ofB.id, newId()]) {
      expect(await keysOf(id)).toEqual([]);
    }

    // So an erasure by any of them, under either type, finds no entry of that person.
    const [waits] = (await plant(a, [{ person: who }])) as [string];
    for (const typeId of [other.typeId, ids.typeId]) {
      for (const id of [partner.id, deletedLead.id, ofB.id, newId()])
        await erase(a, id, { typeId });
    }
    expect(await entryOf(a, waits)).toMatchObject({ state: 'received', error_code: null });
    expect((await entryOf(a, waits)).answers).not.toBeNull();

    // One id in both workspaces: each answers with the person of its own.
    const [mine, theirs] = [someone(), someone()];
    const shared = await staffLead(b, theirs);
    await store.create(ids.typeId, {
      id: shared.id,
      values: { [ids.name]: mine.name, [ids.email]: mine.email, [ids.phone]: mine.phone },
    });
    expect(await keysOf(shared.id)).toEqual(personKeys(a.t.tenantId, mine));
  });
});

describe('an erasure', { timeout: 30_000 }, () => {
  it('K1: of a person of A empties nothing of B, with the same record, person and entry ids', async () => {
    const who = someone();
    const ofA = await staffLead(a, who);
    const entry = [newId(), newId(), newId()] as const;
    for (const side of [a, b]) {
      await plant(side, [
        { id: entry[0], person: who, state: 'done', recordId: ofA.id },
        { id: entry[1], person: who },
        { id: entry[2], person: who, suspect: true },
      ]);
    }
    const before = [await leadsOf(b), await entriesOf(b), await outcomesOf(b.t)];
    await erase(a, ofA.id);
    const left = (await entriesOf(a)).filter((e) => (entry as readonly string[]).includes(e.id));
    expect(left.map((e) => e.answers)).toEqual([null, null]);
    expect([await leadsOf(b), await entriesOf(b), await outcomesOf(b.t)]).toEqual(before);
    // The person of B has no record in A: nothing of either is touched.
    const ofB = await staffLead(b, who);
    const mine = await entriesOf(a);
    await erase(a, ofB.id);
    expect(await entriesOf(a)).toEqual(mine);
    expect((await entriesOf(b)).filter((e) => e.answers === null)).toEqual([]);
  });
});
