// Who is around a sale (Q41.1706) and which advertisement it belongs to (Q41.1708): on the CRM
// template in a real tenant, read as the bound role, and the attack cases on facts.
import { newId } from '@erp/db/id';
import { purgeTenant } from '@erp/db/testing';
import type { RecordRow, RecordStore, Values } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LeadShape, ResultBinding } from '../../../src/advertising/results/binding.ts';
import {
  type Around,
  type OriginFacts,
  type OriginsOf,
  originFor,
  personAround,
} from '../../../src/advertising/results/match.ts';
import {
  dropPerson,
  keyHash,
  PEOPLE_HITS_MAX,
  type PersonKey,
  personTables,
  putDenied,
  putPerson,
  type RecordRef,
} from '../../../src/advertising/results/people-table.ts';
import { resultReader } from '../../../src/advertising/results/role.ts';
import { inChange } from '../../schedule/support.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';
import { type ResultsTenant, resultsTenant, STORE_METHODS, WEBSITE } from './support.ts';

let t: ResultsTenant;
beforeAll(async () => {
  t = await resultsTenant('results-match');
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
});

const NO = { ...WEBSITE, consent: 'denied' } as const;
const YES = { ...WEBSITE, consent: 'granted' } as const;

let count = 0;
/** An address and a number nobody had before in this file. */
const mail = () => `p${++count}@example.com`;
const number = () => `+1512234${1000 + ++count}`;

const lead = (
  at: { email?: string; phone?: string },
  origins: Partial<OriginFacts>[] = [{}],
): Promise<RecordRef> =>
  t.add(
    t.lead.typeId,
    {
      ...(at.email && { [t.lead.emailFieldId as string]: at.email }),
      ...(at.phone && { [t.lead.phoneFieldId as string]: at.phone }),
    },
    origins,
  );
const person = (
  at: { email?: string; phone?: string },
  origins: Partial<OriginFacts>[] = [],
): Promise<RecordRef> =>
  t.add(
    t.binding.personTypeId as string,
    {
      ...(at.email && { [t.binding.emailFieldId as string]: at.email }),
      ...(at.phone && { [t.binding.phoneFieldId as string]: at.phone }),
    },
    origins,
  );
const saleOf = (one: RecordRef | null, origins: Partial<OriginFacts>[] = []) =>
  t.add(
    t.binding.typeId,
    {
      [t.binding.fieldId]: 'won',
      ...(one && { [t.binding.referenceFieldId as string]: one.recordId }),
    },
    origins,
  );

/** `personAround` for a sale of the tenant, read as the bound role through the cut store. */
async function look(
  sale: RecordRef,
  {
    binding = t.binding,
    store = t.store,
    originsOf = t.originsOf,
  }: { binding?: ResultBinding; store?: RecordStore; originsOf?: OriginsOf } = {},
): Promise<Around> {
  const reader = resultReader(store, binding, t.lead);
  const row = (await reader.get(binding.typeId, sale.recordId)) as RecordRow;
  return personAround({
    tenantId: t.tenantId,
    reader,
    tables: personTables(t.db),
    originsOf,
    binding,
    lead: t.lead,
    sale: row,
  });
}
const found = async (...input: Parameters<typeof look>) => {
  const around = await look(...input);
  if (around.kind !== 'found') throw new Error(JSON.stringify(around));
  return around;
};
const idOf = async (ref: RecordRef, n = 0) =>
  (await t.originsOf(ref.typeId, ref.recordId))[n]?.id as string;
const idsOf = (...refs: RecordRef[]) => refs.map((ref) => ref.recordId);

describe('the bound way to the person', () => {
  it('person: the leads with the address of the record the sale refers to', async () => {
    const [email, phone] = [mail(), number()];
    const ann = await person({ email, phone });
    const first = await lead({ email });
    const second = await lead({ email, phone });
    expect(await found(await saleOf(ann))).toEqual({
      kind: 'found',
      originLeads: idsOf(first, second),
      noLeads: idsOf(first, second),
      others: [],
      personRecord: ann,
      personRef: first.recordId,
      deniedBy: null,
      originCountries: ['US'],
    });
  });

  /** A type of the template that refers to a lead stands in for a sale that does. */
  const byLead = (): ResultBinding => {
    const type = t.schema.types.find((x) => x.key === 'inbox_conversation');
    const reference = type?.fields.find((f) => f.targetTypeId === t.lead.typeId);
    return {
      ...t.binding,
      ...{ typeId: type?.id as string, way: 'lead', referenceFieldId: reference?.id as string },
      personTypeId: null,
      emailFieldId: t.lead.emailFieldId,
      phoneFieldId: t.lead.phoneFieldId,
    };
  };
  const saleOfLead = (binding: ResultBinding, one: RecordRef) => {
    const type = t.schema.types.find((x) => x.id === binding.typeId);
    const required = Object.fromEntries(
      (type?.fields ?? [])
        .filter((f) => f.required && f.type === 'choice')
        .map((f) => [f.id, f.options?.[0]?.id as string]),
    );
    return t.add(binding.typeId, {
      ...required,
      [binding.referenceFieldId as string]: one.recordId,
    });
  };

  it('lead: the lead the sale names, also without an address, and who shares its own', async () => {
    const binding = byLead();
    const [email, phone] = [mail(), number()];
    const named = await lead({ email, phone });
    const sameEmail = await lead({ email });
    const samePhone = await lead({ email: mail(), phone }, [NO]);
    const around = await found(await saleOfLead(binding, named), { binding });
    expect(around).toMatchObject({
      originLeads: idsOf(named, sameEmail),
      noLeads: idsOf(named, sameEmail, samePhone),
      personRecord: null,
      personRef: named.recordId,
      deniedBy: await idOf(samePhone),
    });

    const silent = await lead({});
    expect(await found(await saleOfLead(binding, silent), { binding })).toMatchObject({
      originLeads: idsOf(silent),
      noLeads: idsOf(silent),
    });
  });

  it('lead: one the role cannot read is no lead', async () => {
    const binding = byLead();
    const sale = await saleOfLead(binding, await lead({ email: mail() }));
    const store = { ...t.store, getMany: async () => [] };
    expect(await look(sale, { binding, store })).toEqual({ kind: 'look', why: 'no_lead' });
  });

  it('self: the sale is the lead', async () => {
    const binding: ResultBinding = {
      ...t.binding,
      ...{ typeId: t.lead.typeId, way: 'self', referenceFieldId: null, personTypeId: null },
      emailFieldId: t.lead.emailFieldId,
      phoneFieldId: t.lead.phoneFieldId,
    };
    const email = mail();
    const older = await lead({ email }, [{ ...NO, country: 'DE' }]);
    const sale = await lead({ email });
    expect(await found(sale, { binding })).toEqual({
      kind: 'found',
      originLeads: idsOf(older, sale),
      noLeads: idsOf(older, sale),
      others: [],
      personRecord: null,
      personRef: older.recordId,
      deniedBy: await idOf(older),
      originCountries: ['DE', 'US'],
    });
  });

  it('own: the address stands on the sale itself', async () => {
    // The person type of the template stands in for a sale with an e-mail field of its own.
    const binding: ResultBinding = {
      ...t.binding,
      ...{ typeId: t.binding.personTypeId as string, way: 'own' },
      ...{ referenceFieldId: null, personTypeId: null },
    };
    const email = mail();
    const one = await lead({ email });
    const sale = await person({ email }, [{ ...YES, country: 'ES' }]);
    const otherSale = await person({ email }, [NO]);
    expect(await found(sale, { binding })).toMatchObject({
      originLeads: idsOf(one),
      noLeads: idsOf(one),
      others: [otherSale],
      personRecord: null,
      deniedBy: await idOf(otherSale),
      originCountries: ['US', 'ES'],
    });
  });
});

describe('who gives the origin', () => {
  it('nobody without a person, without an address, or without a lead', async () => {
    expect(await look(await saleOf(null))).toEqual({ kind: 'look', why: 'no_address' });
    const silent = await person({});
    expect(await look(await saleOf(silent))).toEqual({ kind: 'look', why: 'no_address' });
    const local = await person({ phone: '5122341999' });
    expect(await look(await saleOf(local))).toEqual({ kind: 'look', why: 'no_address' });
    const alone = await person({ email: mail(), phone: number() });
    expect(await look(await saleOf(alone))).toEqual({ kind: 'look', why: 'no_lead' });
    const gone = await person({ email: mail() });
    const sale = await saleOf(gone);
    await t.remove(gone);
    expect(await look(sale)).toEqual({ kind: 'look', why: 'no_address' });
  });

  it('one single lead by the phone, when none has the address', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email, phone }));
    const one = await lead({ phone });
    expect((await found(sale)).originLeads).toEqual(idsOf(one));
    await lead({ phone });
    expect(await look(sale)).toEqual({ kind: 'look', why: 'ambiguous' });
    // One with the address decides it, and the others still count for a "no".
    const known = await lead({ email });
    const around = await found(sale);
    expect(around.originLeads).toEqual(idsOf(known));
    expect(around.noLeads).toHaveLength(3);
  });

  it('not a lead that only shares an address with another lead', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email }));
    const first = await lead({ email, phone });
    const second = mail();
    const samePhone = await lead({ email: second, phone });
    const next = await lead({ email: second });
    const around = await found(sale);
    expect(around.originLeads).toEqual(idsOf(first));
    expect(around.noLeads).toEqual(idsOf(first, samePhone, next));
  });

  it('five leads of one address, and not six', async () => {
    const email = mail();
    const sale = await saleOf(await person({ email }));
    for (let i = 0; i < 5; i += 1) await lead({ email });
    expect((await found(sale)).originLeads).toHaveLength(5);
    await lead({ email }, [NO]);
    expect(await look(sale)).toEqual({ kind: 'look', why: 'ambiguous' });
  });
});

describe('who can say no', () => {
  it('a lead found only through the phone of another lead', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email }));
    const known = await lead({ email, phone });
    const hidden = await lead({ email: mail(), phone }, [NO]);
    const around = await found(sale);
    expect(around.originLeads).toEqual(idsOf(known));
    expect(around.deniedBy).toBe(await idOf(hidden));
  });

  it('a lead behind the address of another person or sale', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email, phone }));
    await lead({ email });
    const second = mail();
    const colleague = await person({ email: second, phone }, [{ ...YES, country: 'FR' }]);
    const behind = await lead({ email: second }, [NO]);
    const around = await found(sale);
    expect(around.others).toEqual([colleague]);
    expect(around.originCountries).toEqual(expect.arrayContaining(['US', 'FR']));
    expect(around.deniedBy).toBe(await idOf(behind));
  });

  it('the person record or the sale, by an origin that is no advertisement', async () => {
    const email = mail();
    const known = await lead({ email });
    const said = await person({ email }, [NO]);
    const byPerson = await found(await saleOf(said));
    expect(byPerson.deniedBy).toBe(await idOf(said));
    expect(byPerson.originLeads).toEqual(idsOf(known));
    // The record of this sale is not one that only shares its address.
    expect(byPerson.others).toEqual([]);

    const other = mail();
    await lead({ email: other });
    const sale = await saleOf(await person({ email: other }), [NO]);
    expect((await found(sale)).deniedBy).toBe(await idOf(sale));
  });

  it('a lead that is deleted, by address and by number', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email, phone }));
    const known = await lead({ email });
    const gone = await lead({ email: mail(), phone }, [NO]);
    const said = await idOf(gone);
    expect((await found(sale)).deniedBy).toBe(said);
    await t.remove(gone);
    // Before and after the table hears of it.
    expect(await found(sale)).toMatchObject({ deniedBy: said, noLeads: idsOf(known) });
    await inChange(t.db, (tx) => dropPerson(tx, gone));
    expect(await found(sale)).toMatchObject({ deniedBy: said, noLeads: idsOf(known) });
  });

  it('a lead whose origins are deleted while the search runs', async () => {
    const email = mail();
    const sale = await saleOf(await person({ email }));
    const going = await lead({ email }, [YES]);
    const originId = newId();
    const keys: PersonKey[] = [{ kind: 'email', value: email }];
    // It says no and goes after it was found: its "no" is kept, its origins are not there any more.
    const originsOf: OriginsOf = async () => {
      const saidAt = '2026-06-20T12:00:00.000Z';
      await inChange(t.db, (tx) => putDenied(tx, { keys, originId, saidAt }));
      return [];
    };
    const around = await found(sale, { originsOf });
    expect(around).toMatchObject({ noLeads: idsOf(going), deniedBy: originId });
  });

  it('nobody whose copy no longer holds', async () => {
    const email = mail();
    const sale = await saleOf(await person({ email }));
    const known = await lead({ email });
    const moved = await lead({ email }, [YES]);
    await t.change(moved, { [t.lead.emailFieldId as string]: mail() });
    expect((await found(sale)).noLeads).toEqual(idsOf(known));
  });

  it('one whose copy is stale and whose address now is found on the way', async () => {
    const [email, phone, second] = [mail(), number(), mail()];
    const sale = await saleOf(await person({ email }));
    const moved = await lead({ email }, [YES]);
    const known = await lead({ email, phone });
    const middle = await lead({ email: second, phone });
    // Its row still says the first address; the second one is met two lookups later.
    await t.change(moved, { [t.lead.emailFieldId as string]: second });
    expect((await found(sale)).noLeads).toEqual(idsOf(moved, known, middle));
  });

  it('the first that said it, of two', async () => {
    const email = mail();
    const sale = await saleOf(await person({ email }));
    await lead({ email }, [{ ...NO, at: '2026-06-02T09:00:00.000Z' }, {}]);
    const early = await lead({ email }, [{ ...NO, at: '2026-05-02T09:00:00.000Z' }]);
    expect((await found(sale)).deniedBy).toBe(await idOf(early));
  });
});

describe('the search', () => {
  it('comes back from a circle', async () => {
    const [a, b, x, y] = [mail(), mail(), number(), number()];
    const sale = await saleOf(await person({ email: a }));
    const circle = [
      await lead({ email: a, phone: x }),
      await lead({ email: b, phone: x }),
      await lead({ email: b, phone: y }, [NO]),
      await lead({ email: a, phone: y }),
    ];
    const around = await found(sale);
    expect(around.noLeads).toEqual(idsOf(...circle));
    expect(around.deniedBy).toBe(await idOf(circle[2] as RecordRef));
  });

  it('ends after three lookups when the last one found something new', async () => {
    const [a, b, x, y] = [mail(), mail(), number(), number()];
    const sale = await saleOf(await person({ email: a }));
    await lead({ email: a, phone: x });
    await lead({ email: b, phone: x });
    const third = await lead({ email: b });
    expect((await found(sale)).noLeads).toHaveLength(3);
    // It has a number now that nobody has looked up yet: a "no" may stand behind it.
    await t.change(third, { [t.lead.phoneFieldId as string]: y });
    expect(await look(sale)).toEqual({ kind: 'ambiguous' });
  });

  it('reads in calls of at most 200, and ends past 50 leads', async () => {
    const phone = number();
    const email = mail();
    const sale = await saleOf(await person({ email, phone }));
    const known = await lead({ email });
    for (let i = 0; i < 49; i += 1) await lead({ phone }, [YES]);
    // 250 records that are gone, and rows of a type that is bound no longer.
    const old = newId();
    await inChange(t.db, async (tx) => {
      const keys: PersonKey[] = [{ kind: 'phone', value: phone }];
      const seenAt = '2026-06-20T12:00:00.000Z';
      for (let i = 0; i < 250; i += 1) {
        const typeId = i < 240 ? t.lead.typeId : old;
        await putPerson(tx, { typeId, recordId: newId(), keys, seenAt });
      }
    });
    const sizes: number[] = [];
    const store: RecordStore = {
      ...t.store,
      getMany: (typeId, ids) => {
        sizes.push(ids.length);
        return t.store.getMany(typeId, ids);
      },
    };
    const around = await found(sale, { store });
    expect(around.originLeads).toEqual(idsOf(known));
    expect(around.noLeads).toHaveLength(50);
    expect(Math.max(...sizes)).toBe(200);
    await lead({ phone }, [NO]);
    expect(await look(sale)).toEqual({ kind: 'ambiguous' });
  });

  it('ends at a number that more than 1,000 records had, also when none has it now', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email, phone }));
    await lead({ email });
    const hash = keyHash(t.tenantId, { kind: 'phone', value: phone });
    const had = (records: number) =>
      inChange(t.db, (tx) =>
        tx.query(
          `insert into tenant.ads_result_people (tenant_id, type_id, record_id, key_hash, seen_at)
           select $1::uuid, $2::uuid, gen_random_uuid(), $3, now() from generate_series(1, $4::int)`,
          [t.tenantId, t.lead.typeId, hash, records],
        ),
      );
    // With the lead of the address these are 1,000 hits.
    await had(PEOPLE_HITS_MAX - 1);
    expect((await found(sale)).noLeads).toHaveLength(1);
    await had(1);
    expect(await look(sale)).toEqual({ kind: 'ambiguous' });
  });

  it('asks the store for the bound types alone, by `get` and `getMany`', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email, phone }));
    await lead({ email, phone });
    await person({ email: mail(), phone }, [YES]);
    const calls = new Set<string>();
    const types = new Set<string>();
    const store = Object.fromEntries(
      STORE_METHODS.map((name) => [
        name,
        (first: string, ...rest: never[]) => {
          calls.add(name);
          types.add(first);
          return (t.store[name] as (...args: unknown[]) => unknown)(first, ...rest);
        },
      ]),
    ) as unknown as RecordStore;
    expect((await found(sale, { store })).others).toHaveLength(1);
    expect([...calls].sort()).toEqual(['get', 'getMany']);
    expect([...types].sort()).toEqual(
      [t.lead.typeId, t.binding.personTypeId, t.binding.typeId].sort(),
    );
  });

  it('answers no address, no number and no hash', async () => {
    const [email, phone] = [mail(), number()];
    const sale = await saleOf(await person({ email, phone }));
    await lead({ email, phone }, [NO]);
    const text = JSON.stringify(await found(sale));
    expect(text).not.toContain(email);
    expect(text).not.toContain(phone.slice(2));
    expect(text).not.toMatch(/[0-9a-f]{64}/);
  });
});

describe('attack cases', () => {
  type Facts = {
    tenantId: string;
    reader: Record<string, Values>;
    tables: {
      people: (RecordRef & { key: string })[];
      denied: { key: string; originId: string }[];
    };
    originsOf: Record<string, Partial<OriginFacts>[]>;
    binding: ResultBinding;
    lead: LeadShape;
    sale: { id: string; values: Values };
  };

  /** The case run on its facts, the lists of what comes back sorted by id. */
  async function run(attack: ResultAttack) {
    const facts = factsOf(attack, 'personAround') as unknown as Facts;
    const base = factsOf(attack, 'OriginFacts') as unknown as OriginFacts;
    const hashOf = (text: string) => {
      const [kind, value] = text.split(' ') as [PersonKey['kind'], string];
      return keyHash(facts.tenantId, { kind, value });
    };
    const around = await personAround({
      ...facts,
      reader: {
        getMany: async (typeId, ids) =>
          ids.flatMap((id) => {
            const values = facts.reader[`${typeId}/${id}`];
            const createdAt = '2026-06-10T09:00:00.000Z';
            return values ? [{ id, typeId, createdAt, values } as RecordRow] : [];
          }),
      },
      tables: {
        findPeople: async (hashes) =>
          facts.tables.people.filter((row) => hashes.includes(hashOf(row.key))),
        findDenied: async (hashes) =>
          facts.tables.denied
            .filter((row) => hashes.includes(hashOf(row.key)))
            .map((row) => row.originId),
      },
      originsOf: async (typeId, recordId) =>
        (facts.originsOf[`${typeId}/${recordId}`] ?? []).map((over) => ({ ...base, ...over })),
    });
    if (around.kind !== 'found') return around;
    return {
      ...around,
      originLeads: [...around.originLeads].sort(),
      noLeads: [...around.noLeads].sort(),
      personRecord: around.personRecord?.recordId,
    };
  }

  it('same-person-1, same-person-2: a no on a website form, and by a shared phone', async () => {
    const [both, one] = [['L1', 'L2'], ['L1']];
    expect(await run(resultAttack('same-person-1'))).toMatchObject({
      kind: 'found',
      deniedBy: 'o2',
      originLeads: both,
      noLeads: both,
      personRecord: 'P1',
    });
    expect(await run(resultAttack('same-person-2'))).toMatchObject({
      kind: 'found',
      deniedBy: 'o2',
      originLeads: one,
      noLeads: both,
    });
  });

  it('same-person-3: a no that stands although its lead is deleted', async () => {
    expect(await run(resultAttack('same-person-3'))).toMatchObject({
      kind: 'found',
      deniedBy: 'o9',
      noLeads: ['L1'],
    });
  });

  it('same-person-4: a no on the sixth lead behind a shared number', async () => {
    expect(await run(resultAttack('same-person-4'))).toMatchObject({
      kind: 'found',
      deniedBy: 'om6',
      originLeads: ['L1'],
      noLeads: ['L1', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6'],
    });
  });

  it('same-person-5, same-person-6: a shared address, and several by the phone alone', async () => {
    const ambiguous = { kind: 'look', why: 'ambiguous' };
    expect(await run(resultAttack('same-person-5'))).toEqual(ambiguous);
    expect(await run(resultAttack('same-person-6'))).toEqual(ambiguous);
  });

  it('same-person-7, same-person-8: 51 leads, and a chain of more than 3 rounds', async () => {
    expect(await run(resultAttack('same-person-7'))).toEqual({ kind: 'ambiguous' });
    expect(await run(resultAttack('same-person-8'))).toEqual({ kind: 'ambiguous' });
  });

  it('same-person-9: four leads in a circle', async () => {
    expect(await run(resultAttack('same-person-9'))).toMatchObject({
      kind: 'found',
      deniedBy: 'o3',
      originLeads: ['L1', 'L4'],
      noLeads: ['L1', 'L2', 'L3', 'L4'],
    });
  });

  it('same-person-10: the copy of an address is stale', async () => {
    expect(await run(resultAttack('same-person-10'))).toMatchObject({
      kind: 'found',
      deniedBy: null,
      originLeads: ['L1'],
      noLeads: ['L1'],
    });
  });

  it('same-person-11, same-person-12: a no on the person record, and on the sale', async () => {
    const one = { kind: 'found', originLeads: ['L1'] };
    expect(await run(resultAttack('same-person-11'))).toMatchObject({ ...one, deniedBy: 'op' });
    expect(await run(resultAttack('same-person-12'))).toMatchObject({ ...one, deniedBy: 'os' });
  });

  it('same-person-13: an older origin from Spain beside one without a country', async () => {
    const around = await run(resultAttack('same-person-13'));
    expect(around).toMatchObject({ kind: 'found', deniedBy: null, originCountries: ['ES'] });
  });

  const origin = (attack: ResultAttack) => {
    const base = factsOf(attack, 'OriginFacts') as unknown as OriginFacts;
    const { origins, at } = factsOf(attack, 'originFor') as unknown as {
      origins: Partial<OriginFacts>[];
      at: string;
    };
    const got = originFor(
      origins.map((over) => ({ ...base, ...over })),
      at,
    );
    return got === 'no_origin' ? got : got.id;
  };

  it('same-person-16, same-person-17: the newest, also when it says no', () => {
    expect(origin(resultAttack('same-person-16'))).toBe('o2');
    expect(origin(resultAttack('same-person-17'))).toBe('o2');
  });

  it('same-person-18: none from before the instant', () => {
    expect(origin(resultAttack('same-person-18'))).toBe('no_origin');
  });
});
