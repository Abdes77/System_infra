// The two tables a person is found by (Q41.1707), in tenants of a real database.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  addressesOf,
  dropPerson,
  findDenied,
  findPeople,
  keyHash,
  liftDenied,
  type PersonKey,
  personKeys,
  personTables,
  putDenied,
  putPerson,
  type RecordRef,
} from '../../../src/advertising/results/people-table.ts';
import { asMigrator, inChange, unique } from '../../schedule/support.ts';
import { factsOf, resultAttack } from './attacks/cases.ts';
import { crmTemplate } from './support.ts';

const email = (value: string): PersonKey => ({ kind: 'email', value });
const phone = (value: string): PersonKey => ({ kind: 'phone', value });
const at = (minute: number) => new Date(Date.UTC(2026, 5, 20, 12, minute)).toISOString();
/** Each test has people of its own, so none sees the rows of another. */
const someone = () => email(`${newId()}@example.com`);

let db: TenantDb;
let other: TenantDb;
beforeAll(async () => {
  const made = [];
  for (const name of ['one', 'two']) {
    made.push(await createTestTenant({ subdomain: unique(`people-${name}`) }));
  }
  [db, other] = made.map((t) => getTenantDb(t.tenantId)) as [TenantDb, TenantDb];
});
afterAll(async () => {
  for (const one of [db, other]) if (one) await purgeTenant(one.tenantId);
});

const typeId = newId();
const lead = (): RecordRef => ({ typeId, recordId: newId() });
const put = (ref: RecordRef, keys: PersonKey[], minute: number, to = db) =>
  inChange(to, (tx) => putPerson(tx, { ...ref, keys, seenAt: at(minute) }));
const people = (key: PersonKey, of = db) =>
  of.read((tx) => findPeople(tx, [keyHash(of.tenantId, key)]));
const denied = (key: PersonKey, of = db) =>
  of.read((tx) => findDenied(tx, [keyHash(of.tenantId, key)]));

describe('personKeys', () => {
  it('takes every address and every international number, each once and in one form', () => {
    expect(
      personKeys({
        emails: [' Ann@Example.com', 'ann@example.com', 'bob@example.org'],
        phones: ['+1 (512) 555-0143', '0015125550143', '+4915112345678'],
      }),
    ).toEqual([
      email('ann@example.com'),
      email('bob@example.org'),
      phone('+15125550143'),
      phone('+4915112345678'),
    ]);
  });

  it('takes no number without its country, and no text that is no address', () => {
    expect(personKeys({ emails: ['ann', ''], phones: ['5125550143', '+1', 'none'] })).toEqual([]);
  });
});

describe('addressesOf', () => {
  const { binding, lead: shape, firmTypeId } = crmTemplate();
  const values = {
    [shape.emailFieldId as string]: 'l@example.com',
    [shape.phoneFieldId as string]: '+15125550143',
    [binding.emailFieldId as string]: 'p@example.com',
  };

  it('reads the fields that are bound for the type, as they are stored', () => {
    const of = (type: string, over = {}) =>
      addressesOf(type, values, { ...binding, ...over }, shape);
    const ofLead = { emails: ['l@example.com'], phones: ['+15125550143'] };
    const ofPerson = { emails: ['p@example.com'], phones: [] };
    const none = { emails: [], phones: [] };
    expect(of(shape.typeId)).toEqual(ofLead);
    expect(of(binding.personTypeId as string)).toEqual(ofPerson);
    expect(of(binding.typeId)).toEqual(none);
    expect(of(firmTypeId)).toEqual(none);
    expect(of(binding.typeId, { way: 'own', personTypeId: null })).toEqual(ofPerson);
  });
});

describe('keyHash', () => {
  it('is another one for another tenant, kind or value, however the parts are cut', () => {
    const hashes = [
      keyHash('t1', email('ab')),
      keyHash('t', email('1ab')),
      keyHash('t2', email('ab')),
      keyHash('t1', phone('ab')),
      keyHash('t1', email('a')),
    ];
    expect(new Set(hashes).size).toBe(5);
    for (const hash of hashes) expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(keyHash('t1', email('ab'))).toBe(hashes[0]);
  });

  it('same-person-15: one person in two tenants has two hashes', async () => {
    const attack = resultAttack('same-person-15');
    const of = (call: number) => {
      const { tenantId, key } = factsOf(attack, 'keyHash', call);
      return keyHash(tenantId as string, key as PersonKey);
    };
    expect(of(1)).not.toBe(of(2));

    const [ref, key] = [lead(), someone()];
    await put(ref, [key], 1);
    expect(await people(key)).toEqual([ref]);
    expect(await people(key, other)).toEqual([]);
    // Not by the hash alone: the row of one tenant is never another's.
    const theirs = keyHash(db.tenantId, key);
    expect(await other.read((tx) => findPeople(tx, [theirs]))).toEqual([]);
  });
});

describe('the people of a tenant', () => {
  it('finds everybody with one of the keys, each once', async () => {
    const [a, b] = [lead(), lead()];
    const [mine, shared] = [someone(), someone()];
    await put(a, [mine, shared], 1);
    await put(b, [shared], 1);
    const hashes = [mine, shared].map((key) => keyHash(db.tenantId, key));
    const found = await personTables(db).findPeople(hashes);
    expect(found).toHaveLength(2);
    expect(found).toEqual(expect.arrayContaining([a, b]));
    expect(await personTables(db).findPeople([])).toEqual([]);
  });

  it('knows a lead by its new address and no longer by the old one', async () => {
    const [ref, kept, old, fresh] = [lead(), someone(), someone(), someone()];
    await put(ref, [kept, old], 1);
    await put(ref, [kept, fresh], 2);
    expect(await people(old)).toEqual([]);
    expect(await people(kept)).toEqual([ref]);
    expect(await people(fresh)).toEqual([ref]);
    const rows = await asMigrator<{ seen: string }>(
      db.tenantId,
      `select to_char(seen_at at time zone 'utc', 'MI') as seen
         from tenant.ads_result_people where record_id = $1::uuid`,
      [ref.recordId],
    );
    expect(rows.map((r) => r.seen)).toEqual(['02', '02']);
    await put(ref, [], 3);
    expect(await people(kept)).toEqual([]);
  });

  it('keeps the newer address when an older reading of the lead is written last', async () => {
    const [ref, old, fresh] = [lead(), someone(), someone()];
    await put(ref, [fresh], 2);
    await put(ref, [old], 1);
    expect(await people(fresh)).toEqual([ref]);
    // The next reading takes away what no longer holds.
    await put(ref, [fresh], 3);
    expect(await people(old)).toEqual([]);
    // An older reading of the same address does not make it older: one from between keeps it too.
    await put(ref, [fresh], 0);
    await put(ref, [], 2);
    expect(await people(fresh)).toEqual([ref]);
  });

  it('forgets a record that is gone, and never its no', async () => {
    const [ref, neighbour, key, originId] = [lead(), lead(), someone(), newId()];
    await put(ref, [key], 1);
    await put(neighbour, [key], 1);
    await inChange(db, (tx) => putDenied(tx, { keys: [key], originId, saidAt: at(1) }));
    await inChange(db, (tx) => dropPerson(tx, ref));
    expect(await people(key)).toEqual([neighbour]);
    expect(await denied(key)).toEqual([originId]);
  });

  it('writes nothing of a transaction that breaks off', async () => {
    const [ref, key] = [lead(), someone()];
    const broken = inChange(db, async (tx) => {
      await putPerson(tx, { ...ref, keys: [key], seenAt: at(1) });
      throw new Error('killed');
    });
    await expect(broken).rejects.toThrow('killed');
    expect(await people(key)).toEqual([]);
  });

  it('takes 20 writers at once, in any order of the records', async () => {
    const [a, b] = [lead(), lead()];
    const [shared, originId] = [someone(), newId()];
    const last = someone();
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        inChange(db, async (tx) => {
          const keys = i === 19 ? [shared, last] : [shared, someone()];
          for (const ref of i % 2 ? [a, b] : [b, a]) {
            await putPerson(tx, { ...ref, keys: i % 3 ? keys : keys.reverse(), seenAt: at(i) });
          }
          await putDenied(tx, { keys, originId, saidAt: at(i) });
        }),
      ),
    );
    expect(await people(last)).toHaveLength(2);
    expect(await people(shared)).toHaveLength(2);
    expect(await denied(shared)).toEqual([originId]);
    for (const ref of [a, b]) await put(ref, [last], 30);
    expect(await people(shared)).toEqual([]);
  });
});

describe('a "no"', () => {
  it('same-person-14: two origins say no with one address, one takes it back', async () => {
    const attack = resultAttack('same-person-14');
    const ids = new Map([
      ['o1', newId()],
      ['o2', newId()],
    ]);
    const idOf = (fact: Record<string, unknown>) => ids.get(fact.originId as string) as string;
    for (const call of [1, 2]) {
      const fact = factsOf(attack, 'putDenied', call);
      const { keys, saidAt } = fact as { keys: PersonKey[]; saidAt: string };
      await inChange(db, (tx) => putDenied(tx, { keys, saidAt, originId: idOf(fact) }));
    }
    const [key] = factsOf(attack, 'putDenied').keys as [PersonKey];
    expect(await denied(key)).toEqual([ids.get('o1'), ids.get('o2')]);
    await inChange(db, (tx) => liftDenied(tx, idOf(factsOf(attack, 'liftDenied'))));
    expect(await denied(key)).toEqual([ids.get('o2')]);
    await inChange(db, (tx) => liftDenied(tx, ids.get('o2') as string));
    expect(await denied(key)).toEqual([]);
  });

  it('is said once however often it is written, and taken back for every key at once', async () => {
    const [a, b, originId] = [someone(), someone(), newId()];
    const say = (keys: PersonKey[], minute: number) =>
      inChange(db, (tx) => putDenied(tx, { keys, originId, saidAt: at(minute) }));
    await say([a], 1);
    await say([a, b], 2);
    const rows = await asMigrator<{ said: string }>(
      db.tenantId,
      `select to_char(said_at at time zone 'utc', 'MI') as said
         from tenant.ads_result_denied where origin_id = $1::uuid order by said_at`,
      [originId],
    );
    expect(rows.map((r) => r.said)).toEqual(['01', '02']);
    await inChange(db, (tx) => liftDenied(tx, originId));
    expect([await denied(a), await denied(b)]).toEqual([[], []]);
  });

  it('is not seen, and not taken back, by another tenant', async () => {
    const [key, originId] = [someone(), newId()];
    await inChange(db, (tx) => putDenied(tx, { keys: [key], originId, saidAt: at(1) }));
    expect(await denied(key, other)).toEqual([]);
    await inChange(other, (tx) => liftDenied(tx, originId));
    expect(await denied(key)).toEqual([originId]);
  });
});
