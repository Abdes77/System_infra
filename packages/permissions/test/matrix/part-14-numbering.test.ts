// K2, part 14, the counters of numbered fields (docs/design/part-14.md section 5, "K2 cases"; step
// T14NS02), in a file of its own beside part-14.test.ts. Case 1: `money.numbering.list` and
// `money.numbering.setNext` by a member without `customize` are FORBIDDEN, and with the feature off
// NOT_FOUND, for an admin too. Case 7: a member with `customize` who may read some customers only:
// a customer he may not read as the second part of a scope is `invalid_scope`, the answer of an id
// that names nothing, and his list is the same, `more` included, with and without its counter.
//
// Two workspaces, set up once: `on` with the feature and `off` without. The helpers of the server's
// tests are imported by relative path.
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../../server/src/testing.ts';
import {
  addScopes,
  BILL,
  CUSTOMER,
  callsOf,
  F,
  inTenant,
  type Member,
  may,
  type NumberWorkspace,
  numberWorkspace,
  storedCounters,
} from '../../../server/test/money/numbering-support.ts';

const { call, customer, list, ok, raise } = callsOf(testApp());

const N = { plain: newId(), perCustomer: newId(), perBound: newId() };
const numbers = {
  x_plain: { id: N.plain, numbering: {} },
  x_per: { id: N.perCustomer, numbering: { pattern: '{YYYY}-{seq}', per: 'customer' } },
  x_bound: { id: N.perBound, numbering: { pattern: '{MM}-{seq}', per: 'customer' } },
} as const;
/** Reads the customers whose name starts with `open` only. */
const openOnly = {
  allow: true,
  when: {
    v: 1,
    root: { op: 'startsWith', left: { field: F.customerName }, right: { value: 'open' } },
  },
};
const roles = {
  partial: { customize: true, rules: { [BILL]: may, [CUSTOMER]: { ...may, read: openOnly } } },
  plain: { customize: false, rules: { [BILL]: may, [CUSTOMER]: may } },
  none: { customize: false, rules: {} },
};

let on: NumberWorkspace;
let off: NumberWorkspace;
let partial: Member;
beforeAll(async () => {
  [on, off] = await Promise.all([
    numberWorkspace({ numbers, roles }),
    numberWorkspace({ numbers, roles, features: ['money.entities', 'money.currencies'] }),
  ]);
  partial = on.members.partial as Member;
}, 120_000);

const PROCEDURES = [
  ['money.numbering.list', undefined],
  ['money.numbering.setNext', { fieldId: N.plain, scope: '', next: 1 }],
] as const;

describe('part 14 K2 case 1: who may call the counters', () => {
  it.each(PROCEDURES)(
    'part 14 K2 case 1: %s by a member without customize is FORBIDDEN',
    async (path, input) => {
      for (const key of ['plain', 'none']) {
        const res = await call<{ code?: string }>(on, on.members[key] as Member, path, input);
        expect([res.status, res.data.code], key).toEqual([403, 'FORBIDDEN']);
      }
      expect(await storedCounters(on, N.plain)).toEqual({});
      // The control: the admin of the same workspace is answered.
      const own = input && { ...input, fieldId: N.perCustomer, scope: '1990|' };
      expect((await call(on, on.admin, path, own)).status).toBe(200);
    },
  );

  it.each(PROCEDURES)(
    'part 14 K2 case 1: %s with its feature off is NOT_FOUND, for an admin too',
    async (path, input) => {
      for (const [key, m] of Object.entries(off.members)) {
        const res = await call<{ code?: string }>(off, m, path, input);
        expect([res.status, res.data.code], key).toEqual([404, 'NOT_FOUND']);
      }
      expect(await storedCounters(off, N.plain)).toEqual({});
    },
  );
});

describe('part 14 K2 case 7: the counter of a record the caller may not read', () => {
  it('part 14 K2 case 7: setNext with an unreadable record is the invalid_scope of an unknown id, and writes nothing', async () => {
    const [open, shut] = [await customer(on, 'open 7'), await customer(on, 'shut 7')];
    // One unreadable record has a counter, as a create of another member leaves it.
    await addScopes(on, N.perCustomer, { [`2026|${shut}`]: 41 });
    const before = await storedCounters(on, N.perCustomer);
    const answers = [];
    // With a value below, at and above the stored one: the counter is never reached.
    for (const id of [shut, newId()]) {
      for (const [period, next] of [
        ['2026', 5],
        ['2026', 41],
        ['2026', 900],
        ['2025', 900],
      ] as const) {
        const input = { fieldId: N.perCustomer, scope: `${period}|${id}`, next };
        answers.push(await raise(on, input, partial));
      }
    }
    expect(answers[0]?.status).toBe(422);
    expect(answers[0]?.data.data?.issues).toEqual([{ path: 'scope', code: 'invalid_scope' }]);
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(await storedCounters(on, N.perCustomer)).toEqual(before);
    const audited = await inTenant(
      on,
      `select 1 from tenant.audit_log where action = 'money.counter.raise' and object_id like $1`,
      [`%|${shut}`],
    );
    expect(audited).toEqual([]);

    // The controls: the member raises a counter of a record he reads, the admin that of the other.
    const input = (id: string) => ({ fieldId: N.perCustomer, scope: `2026|${id}`, next: 900 });
    expect((await raise(on, input(open), partial)).status).toBe(200);
    expect((await raise(on, input(shut))).status).toBe(200);
  });

  it('part 14 K2 case 7: list gives the same rows and the same more with and without the counter of an unreadable record', async () => {
    const [open, shut] = [await customer(on, 'open 8'), await customer(on, 'shut 8')];
    const mine = async (m?: Member) => {
      const { counters, more } = await list(on, {}, m);
      return { more, counters: counters.filter((c) => c.fieldId === N.perBound) };
    };
    const month = (i: number) =>
      `${1200 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
    // As many counters of a record he reads as one field shows: one more would set `more`.
    await addScopes(
      on,
      N.perBound,
      Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`${month(i)}|${open}`, 2])),
    );
    const without = await mine(partial);
    expect([without.counters.length, without.more]).toEqual([200, false]);

    // Newer than all of them, so they stand in front: more than a page of the read, one of a real
    // record he may not read and the others of ids that name nothing.
    await addScopes(on, N.perBound, {
      [`2026-05|${shut}`]: 9,
      ...Object.fromEntries(Array.from({ length: 250 }, () => [`2026-05|${newId()}`, 9])),
    });
    expect(await mine(partial)).toEqual(without);
    expect(JSON.stringify(await list(on, {}, partial))).not.toContain(shut);
    // The control: the admin reads the record and sees its counter; one counter falls out for it.
    const all = await mine(on.admin);
    expect(all.counters[0]).toMatchObject({ scope: `2026-05|${shut}`, nextValue: 9 });
    expect([all.counters.length, all.more]).toEqual([200, true]);
    // And one more counter he may see does set `more` for the member.
    await addScopes(on, N.perBound, { [`2026-06|${open}`]: 2 });
    expect((await mine(partial)).more).toBe(true);
    // The unreadable record is unreadable everywhere: the member's own read of it is empty.
    expect(await ok(on, partial, 'records.get', { typeId: CUSTOMER, id: shut })).toBeNull();
  });
});
