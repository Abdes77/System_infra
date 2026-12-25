// K1, part 14, the counters of numbered fields (docs/design/part-14.md section 5; step T14NS02), in
// a file of its own beside part-14.test.ts. Two light tenants A and B, set up once: the same bill
// type with the same number fields under the same ids, as two tenants on one template have, and one
// numbered field in B alone. Each has a company and a customer, and counters with values of its own.
// Case 12: `money.numbering.list` in A shows no counter, entity or record of B, and
// `money.numbering.setNext` in A with a field of B alone is NOT_FOUND, with an entity id or a record
// id of B in the scope of a shared field `invalid_scope`, each the answer of a random id; nothing of
// B changes. Case 13: creates and a raise in A move A's counters only.
import './faults.ts';
import { newId } from '@erp/db/id';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import {
  addEntity,
  addScopes,
  BILL,
  callsOf,
  F,
  inTenant,
  type NumberWorkspace,
  numberWorkspace,
  storedCounters,
} from '../money/numbering-support.ts';
import { callAs } from './api.ts';
import { changed, fingerprint, type Tenant } from './world.ts';

const app = testApp();
const { bill, customer, list, raise } = callsOf(app);

/** The fields both tenants have, and the one of B alone. */
const N = { plain: newId(), fiscal: newId(), perCustomer: newId(), ofB: newId() };
const SHARED = {
  x_plain: { id: N.plain, numbering: { prefix: 'P-' } },
  x_fiscal: {
    id: N.fiscal,
    numbering: { pattern: '{ENTITY}-{FY}-{seq:4}', per: 'company', date: true },
  },
  x_customer_no: { id: N.perCustomer, numbering: { pattern: '{seq:4}', per: 'customer' } },
} as const;
const DATE = '2026-08-01';

interface Side extends NumberWorkspace {
  entityId: string;
  customerId: string;
}
let a: Side;
let b: Side;

async function side(numbers: Parameters<typeof numberWorkspace>[0]['numbers'], code: string) {
  const ws = await numberWorkspace({ numbers });
  const [entityId, customerId] = [await addEntity(ws, code), await customer(ws, code)];
  return { ...ws, entityId, customerId };
}
beforeAll(async () => {
  [a, b] = await Promise.all([
    side({ ...SHARED }, 'ACOMP'),
    side({ ...SHARED, x_of_b: { id: N.ofB, numbering: { prefix: 'ONLYB-' } } }, 'BCOMP'),
  ]);
}, 120_000);
// B's counters are the same at the start of every case, also after a case whose control moved them.
// Their values are far from any A has, so one that reached A would show.
beforeEach(async () => {
  await inTenant(b, 'delete from tenant.record_counter_scopes where tenant_id = $1::uuid', [
    b.tenantId,
  ]);
  await inTenant(b, 'delete from tenant.record_counters where tenant_id = $1::uuid', [b.tenantId]);
  await addScopes(b, N.fiscal, { [`FY2026|${b.entityId}`]: 7331 });
  await addScopes(b, N.perCustomer, { [`|${b.customerId}`]: 7332, '|': 7333 });
  await inTenant(
    b,
    `insert into tenant.record_counters (tenant_id, field_id, type_id, next_value)
     values ($1::uuid, $2::uuid, $3::uuid, 7334)`,
    [b.tenantId, N.plain, BILL],
  );
});

/** Everything the tenant holds, as `part-14.test.ts` compares it. */
const holdings = (t: Side) =>
  fingerprint({ ids: { tenantId: t.tenantId, ownerId: t.admin.userId } } as Tenant);
/** What of B a text of A holds. */
const ofB = (answer: unknown) => {
  const text = JSON.stringify(answer);
  return [b.tenantId, b.entityId, b.customerId, N.ofB, 'BCOMP', 'ONLYB'].filter((x) =>
    text.includes(x),
  );
};
const billIn = (t: Side, fieldId: string) =>
  bill(t, { [F.company]: t.entityId, [F.customer]: t.customerId, [F.date]: DATE }, fieldId);

describe('part 14: the counters of another tenant', () => {
  it('part 14 case 12: money.numbering.list in A shows no counter, entity or record of B', async () => {
    const before = await holdings(b);
    for (const input of [undefined, { typeId: BILL }]) {
      const answer = await list(a, input);
      expect(ofB(answer)).toEqual([]);
      expect(answer.more).toBe(false);
      expect(answer.counters.map((c) => c.fieldId)).toContain(N.plain);
      expect(answer.counters.filter((c) => c.nextValue >= 7000)).toEqual([]);
    }
    expect(changed(before, await holdings(b)), 'what of tenant B changed').toEqual([]);
    // The control: the same ids show B's counters to B, so the ids above are live.
    const own = await list(b);
    expect(own.counters.map((c) => c.nextValue)).toEqual(
      expect.arrayContaining([7331, 7332, 7333, 7334]),
    );
    expect(own.counters.map((c) => c.fieldId)).toContain(N.ofB);
  });

  it('part 14 case 12: a session of A on the host of B lists and raises nothing', async () => {
    const before = await holdings(b);
    const as = { host: b.host, cookie: a.admin.session.cookie };
    for (const [path, input] of [
      ['money.numbering.list', undefined],
      ['money.numbering.setNext', { fieldId: N.plain, scope: '', next: 9000 }],
    ] as const) {
      const answer = await callAs(app, as, path, input);
      expect([401, 403, 404], JSON.stringify(answer.data)).toContain(answer.status);
      expect(ofB(answer.data)).toEqual([]);
    }
    expect(changed(before, await holdings(b)), 'what of tenant B changed').toEqual([]);
  });

  it('part 14 case 12: money.numbering.setNext in A with a field of B alone is the NOT_FOUND of a random field', async () => {
    const [beforeA, beforeB] = [await holdings(a), await holdings(b)];
    const bodies = [];
    for (const fieldId of [N.ofB, newId()]) {
      const res = await raise(a, { fieldId, scope: '', next: 9000 });
      expect([res.status, res.data.code]).toEqual([404, 'NOT_FOUND']);
      bodies.push(JSON.stringify(res.data));
    }
    expect(bodies[0]).toBe(bodies[1]);
    expect(changed(beforeA, await holdings(a)), 'what of tenant A changed').toEqual([]);
    expect(changed(beforeB, await holdings(b)), 'what of tenant B changed').toEqual([]);
    // The control: B raises its own field.
    expect((await raise(b, { fieldId: N.ofB, scope: '', next: 7335 })).status).toBe(200);
  });

  it.each([
    ['an entity id', N.fiscal, 'FY2026', () => [b.entityId, a.entityId] as const],
    ['a record id', N.perCustomer, '', () => [b.customerId, a.customerId] as const],
  ])(
    'part 14 case 12: money.numbering.setNext in A with %s of B in the scope is the refusal of a random id',
    async (_what, fieldId, period, ids) => {
      const [theirs, mine] = ids();
      const [beforeA, beforeB] = [await holdings(a), await holdings(b)];
      const sent = (id: string) => raise(a, { fieldId, scope: `${period}|${id}`, next: 9000 });
      const refused = await sent(theirs);
      expect(refused).toEqual(await sent(newId()));
      expect(refused.status).toBe(422);
      expect(refused.data.data?.issues).toEqual([{ path: 'scope', code: 'invalid_scope' }]);
      expect(ofB(refused)).toEqual([]);
      expect(changed(beforeA, await holdings(a)), 'what of tenant A changed').toEqual([]);
      expect(changed(beforeB, await holdings(b)), 'what of tenant B changed').toEqual([]);
      // The control: A's own id in its place is taken, above whatever the counter has.
      const { [`${period}|${mine}`]: now = 1 } = await storedCounters(a, fieldId);
      const own = await raise(a, { fieldId, scope: `${period}|${mine}`, next: now + 5 });
      expect(own.status, JSON.stringify(own.data)).toBe(200);
      expect(changed(beforeB, await holdings(b)), 'what of tenant B changed').toEqual([]);
    },
  );

  it("part 14 case 13: creates and a raise in A do not advance B's counters of the same fields", async () => {
    const before = await holdings(b);
    const fields = [N.plain, N.fiscal, N.perCustomer];
    const storedB = await Promise.all(fields.map((id) => storedCounters(b, id)));
    const first = await billIn(a, N.fiscal);
    const second = await billIn(a, N.fiscal);
    const numberIn = (text: unknown) => Number(String(text).slice(-4));
    expect(String(first)).toMatch(/^ACOMP-2026-\d{4}$/);
    expect(numberIn(second)).toBe(numberIn(first) + 1);
    const { '': plain = 0 } = await storedCounters(a, N.plain);
    expect((await raise(a, { fieldId: N.plain, scope: '', next: plain + 100 })).status).toBe(200);

    expect(changed(before, await holdings(b)), 'what of tenant B changed').toEqual([]);
    expect(await Promise.all(fields.map((id) => storedCounters(b, id)))).toEqual(storedB);
    // And A's own numbers took nothing of B's: B goes on where it was.
    expect(numberIn(second)).toBeLessThan(7000);
    expect(await billIn(b, N.fiscal)).toBe('BCOMP-2026-7331');
  });
});
