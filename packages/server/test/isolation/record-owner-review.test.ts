// K1, the owner of a record: what the independent review added to `record-owner.test.ts` (step
// TIMPCOS05; docs/contracts/records.md §6.17; docs/design/part-40-settings.md section 6). A
// hand-over gives nobody a right by itself; it changes what every rule that asks for the owner
// says, for everybody. So this file pins who gets and who loses what, with real roles: the new
// owner, a lead whose role covers the records of colleagues, and the giver, who loses what is for
// owners, keeps what is for the maker, and gets what a role gives on records of other people.
import { getTenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import {
  buildAccessPolicy,
  OWN_RECORDS,
  type PolicyUser,
  type RoleDef,
  type TypeRules,
} from '@erp/permissions';
import {
  createRecordStore,
  type RecordRow,
  type RecordStoreDeps,
  type SchemaView,
  setRecordOwner,
} from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { answerOf } from '../../../records/test/owner/set-owner.ts';

const DEAL = newId();
const TASK = newId();
const NAME = newId();
const LABEL = newId();
const TASK_DEAL = newId();
const schema: SchemaView = {
  types: [
    { id: DEAL, key: 'deal', storage: 'json', fields: [{ id: NAME, key: 'name', type: 'text' }] },
    {
      id: TASK,
      key: 'task',
      storage: 'json',
      fields: [
        { id: LABEL, key: 'label', type: 'text' },
        { id: TASK_DEAL, key: 'deal', type: 'reference', targetTypeId: DEAL },
      ],
    },
  ],
};

const GIVER = newId();
const COLLEAGUE = newId();
const LEAD = newId();
const THIRD = newId();

const all = { allow: true } as const;
const own = { allow: true, when: OWN_RECORDS };
const when = (op: 'eq' | 'ne', field: string) => ({
  allow: true,
  when: { v: 1 as const, root: { op, left: { field }, right: { var: 'user.id' } } },
});
const ofColleagues = {
  allow: true,
  when: {
    v: 1 as const,
    root: { op: 'in' as const, left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] },
  },
};
const throughDeal = { allow: true, via: [{ field: TASK_DEAL }] };

let tenant: TestTenant;
beforeAll(async () => {
  tenant = await createTestTenant();
});
afterAll(async () => {
  await purgeTenant(tenant.tenantId);
});

const depsOf = (user: string | PolicyUser, rules: Record<string, TypeRules>): RecordStoreDeps => {
  const who = typeof user === 'string' ? { id: user } : user;
  const role: RoleDef = { id: newId(), grants: {}, rules };
  return {
    db: getTenantDb(tenant.tenantId),
    schema,
    policy: buildAccessPolicy([role], who),
    actor: { userId: who.id, staffId: null, requestId: 'k1-owner-review' },
  };
};
const everything = { read: all, create: all, update: all, delete: all };
const wide = (user: string) => depsOf(user, { [DEAL]: everything, [TASK]: everything });
const make = (user: string, typeId = DEAL, values = {}): Promise<RecordRow> =>
  createRecordStore(wide(user)).create(typeId, { values });
const give = (deps: RecordStoreDeps, row: RecordRow, ownerId: string) =>
  answerOf(() =>
    setRecordOwner(deps, row.typeId, row.id, { expectedVersion: row.version, ownerId }),
  );
const now = async (row: RecordRow): Promise<RecordRow> => {
  const found = await createRecordStore(wide(THIRD)).get(row.typeId, row.id);
  if (!found) throw new Error('the record is gone');
  return found;
};
const outcomeOf = async (write: () => Promise<unknown>) => (await answerOf(write)).outcome;
const change = async (deps: RecordStoreDeps, row: RecordRow) => {
  const { version } = await now(row);
  const store = createRecordStore(deps);
  return outcomeOf(() =>
    store.update(row.typeId, row.id, { expectedVersion: version, values: {} }),
  );
};
const remove = async (deps: RecordStoreDeps, row: RecordRow) => {
  const { version } = await now(row);
  const store = createRecordStore(deps);
  return outcomeOf(() => store.remove(row.typeId, row.id, { expectedVersion: version }));
};

describe('who gets and who loses a right by a hand-over (records.md §6.17)', () => {
  it('the giver loses what is for owners and keeps what is for the maker', async () => {
    const owners = depsOf(GIVER, { [DEAL]: { read: all, update: all, delete: own } });
    const makers = depsOf(GIVER, {
      [DEAL]: { read: when('eq', 'createdBy'), update: when('eq', 'createdBy') },
    });
    const deal = await make(GIVER);
    expect((await give(owners, deal, COLLEAGUE)).outcome).toBe('done');
    expect(await remove(owners, deal)).toBe('forbidden');
    expect(await change(makers, deal)).toBe('done');
    // The rule for the maker lets nobody take the record back, and it says nothing of the owner's.
    expect((await give(makers, await now(deal), GIVER)).outcome).toBe('forbidden');
    const colleague = depsOf(COLLEAGUE, { [DEAL]: { read: when('eq', 'createdBy') } });
    expect(await createRecordStore(colleague).get(DEAL, deal.id)).toBeNull();
  });

  it('the giver gets what their role gives on the records of other people, and no more', async () => {
    const others = depsOf(GIVER, {
      [DEAL]: { read: all, update: all, delete: when('ne', 'ownerId') },
    });
    const deal = await make(GIVER);
    expect(await remove(others, deal)).toBe('forbidden');
    expect((await give(others, deal, COLLEAGUE)).outcome).toBe('done');
    // A role that asks for the maker is not moved by the hand-over.
    const notMakers = depsOf(GIVER, { [DEAL]: { read: all, delete: when('ne', 'createdBy') } });
    expect(await remove(notMakers, deal)).toBe('forbidden');
    expect(await remove(others, deal)).toBe('done');
  });

  it('a lead gets the record of a colleague, and the records of third persons that point at it', async () => {
    const rules = {
      [DEAL]: { read: ofColleagues, update: ofColleagues },
      [TASK]: { read: throughDeal, update: throughDeal },
    };
    const lead = depsOf({ id: LEAD, colleagues: [LEAD, COLLEAGUE] }, rules);
    const elsewhere = depsOf({ id: THIRD, colleagues: [THIRD] }, rules);
    const deal = await make(GIVER);
    const task = await make(THIRD, TASK, { [TASK_DEAL]: deal.id });
    const reads = async (deps: RecordStoreDeps) => {
      const store = createRecordStore(deps);
      return [await store.get(DEAL, deal.id), await store.get(TASK, task.id)].map(
        (r) => r !== null,
      );
    };
    expect([await reads(lead), await reads(elsewhere)]).toEqual([
      [false, false],
      [false, false],
    ]);
    expect((await give(wide(GIVER), deal, COLLEAGUE)).outcome).toBe('done');
    expect([await reads(lead), await reads(elsewhere)]).toEqual([
      [true, true],
      [false, false],
    ]);
    expect(await change(lead, task)).toBe('done');
    // A right on the record is no right to hand it on.
    expect((await give(lead, await now(deal), LEAD)).outcome).toBe('forbidden');
  });

  it('a person limited to own records gives one away only through another branch of their rule', async () => {
    const task = { [TASK_DEAL]: (await make(GIVER)).id };
    const onlyOwn = depsOf(GIVER, { [DEAL]: { read: own }, [TASK]: { read: all, update: own } });
    const role = (update: TypeRules['update']): RoleDef => ({
      id: newId(),
      grants: {},
      rules: { [DEAL]: { read: own }, [TASK]: { read: all, update } },
    });
    const ownOrLinked = {
      ...onlyOwn,
      policy: buildAccessPolicy([role(own), role(throughDeal)], { id: GIVER }),
    };
    const linked = await make(GIVER, TASK, task);
    expect((await give(onlyOwn, linked, COLLEAGUE)).outcome).toBe('forbidden');
    expect((await give(ownOrLinked, linked, COLLEAGUE)).outcome).toBe('done');
    const loose = await make(GIVER, TASK);
    expect((await give(ownOrLinked, loose, COLLEAGUE)).outcome).toBe('forbidden');
  });

  it("a portal user's id is an id like any other: their own records, nobody else's", async () => {
    const customer = newId();
    const theirs = await make(GIVER);
    const mine = await make(customer);
    expect((await give(wide(customer), theirs, customer)).outcome).toBe('forbidden');
    const noRight = depsOf(customer, { [DEAL]: { read: own, create: all } });
    expect((await give(noRight, mine, COLLEAGUE)).outcome).toBe('forbidden');
    expect((await give(wide(customer), mine, COLLEAGUE)).outcome).toBe('done');
    expect(await now(theirs)).toEqual(theirs);
  });
});
