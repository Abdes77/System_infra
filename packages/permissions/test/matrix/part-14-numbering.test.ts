// K2, part 14, the counters of numbered fields (docs/design/part-14.md section 5, "K2 cases"; step
// T14NS02), in a file of its own beside part-14.test.ts. Case 1: `money.numbering.list` and
// `money.numbering.setNext` by a member without `customize` are FORBIDDEN, and with the feature off
// NOT_FOUND, for an admin too. Case 7: a member with `customize` who may read some customers only:
// a customer he may not read as the second part of a scope is `invalid_scope`, the answer of an id
// that names nothing, and his list is the same, `more` included, with and without its counter.
// Case 6 (step T14NS03): a pattern with `{ENTITY}` counted per a required company the creator may not
// write: the number is taken in the default company's scope whatever they send, and a creator who may
// not see the company does not see the number either.
//
// Two workspaces, set up once, for cases 1 and 7: `on` with the feature and `off` without; case 6 has
// one of its own, and each of its tests counts from what it finds. The helpers of the server's
// tests are imported by relative path.
import { newId } from '@erp/db/id';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../../server/src/testing.ts';
import {
  addEntity,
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

describe('part 14 K2 case 6: the series of a creator who may not write the company', () => {
  const NUMBER = newId();
  const PATTERN = 'INV-{ENTITY}-{FY}-{seq:6}';
  const companyAs = (mode: 'readonly' | 'hidden') => ({
    customize: false,
    rules: { [BILL]: { ...may, fields: { [F.company]: mode } } },
  });
  interface Bill {
    id: string;
    version: number;
    values: Record<string, unknown>;
  }
  interface Report {
    created: number;
    failed: number;
    errors: { row: number; field: string | null; message: string }[];
  }
  let ws: NumberWorkspace;
  let main = '';
  let other = '';
  beforeAll(async () => {
    ws = await numberWorkspace({
      numbers: {
        x_no: { id: NUMBER, numbering: { pattern: PATTERN, per: 'company', date: true } },
      },
      roles: {
        readonly: companyAs('readonly'),
        hidden: companyAs('hidden'),
        writer: { customize: false, rules: { [BILL]: may } },
      },
      features: ['records.csv'],
    });
    main = await addEntity(ws, 'MAIN', { isDefault: true });
    other = await addEntity(ws, 'OTHER');
    // Both series are under way, far apart, so a number tells which one it is of.
    await addScopes(ws, NUMBER, { [`FY2026|${main}`]: 100, [`FY2026|${other}`]: 5000 });
  }, 120_000);

  const member = (key: string) => ws.members[key] as Member;
  /** The next number of each company in 2026. */
  const next = async () => {
    const stored = await storedCounters(ws, NUMBER);
    expect(Object.keys(stored).sort(), 'no other scope was made').toEqual(
      [`FY2026|${main}`, `FY2026|${other}`].sort(),
    );
    return { main: stored[`FY2026|${main}`] ?? 0, other: stored[`FY2026|${other}`] ?? 0 };
  };
  const text = (code: string, n: number) => `INV-${code}-2026-${String(n).padStart(6, '0')}`;
  const create = (m: Member, values: Record<string, unknown> = {}) =>
    ok<Bill>(ws, m, 'records.create', {
      typeId: BILL,
      values: { [F.title]: 'K2C6', [F.date]: '2026-08-01', ...values },
    });
  const get = (m: Member, id: string) => ok<Bill>(ws, m, 'records.get', { typeId: BILL, id });
  const listed = async (m: Member, id: string) =>
    (await ok<{ rows: Bill[] }>(ws, m, 'records.list', { typeId: BILL, limit: 200 })).rows.find(
      (r) => r.id === id,
    );
  const exported = async (m: Member) =>
    (await ok<{ csv: string }>(ws, m, 'records.exportCsv', { typeId: BILL })).csv;
  /** What a creator can send for the company: nothing, one of the workspace, or no company at all. */
  const sendable = () => [undefined, other, other.toUpperCase(), main, newId(), 'OTHER', null];

  it('part 14 K2 case 6: a company read-only for the creator: the number is of the default company, whatever they send', async () => {
    const m = member('readonly');
    for (const sent of sendable()) {
      const before = await next();
      const made = await create(m, {
        [NUMBER]: text('OTHER', 1),
        ...(sent === undefined ? {} : { [F.company]: sent }),
      });
      const wanted = { [NUMBER]: text('MAIN', before.main), [F.company]: main };
      expect(made.values, String(sent)).toMatchObject(wanted);
      expect((await get(ws.admin, made.id)).values).toMatchObject(wanted);
      expect((await listed(m, made.id))?.values).toMatchObject(wanted);
      expect(await next(), String(sent)).toEqual({ main: before.main + 1, other: before.other });
    }
  });

  it('part 14 K2 case 6: a company hidden from the creator: the same, and neither it nor the number is in any answer', async () => {
    const m = member('hidden');
    for (const sent of sendable()) {
      const before = await next();
      const made = await create(m, sent === undefined ? {} : { [F.company]: sent });
      const number = text('MAIN', before.main);
      // After the create a round only reads, so its reads run side by side: one after another they
      // took 3 of the case's 5 seconds.
      const reads = [get(m, made.id), listed(m, made.id), exported(m)];
      const answers = [made, ...(await Promise.all(reads))];
      for (const [at, answer] of answers.entries()) {
        const body = JSON.stringify(answer);
        expect(body, `answer ${at}`).toContain('K2C6');
        for (const secret of [
          NUMBER,
          F.company,
          number,
          'INV-',
          'MAIN',
          main,
          'x_no',
          'x_company',
        ]) {
          expect(body, `answer ${at}`).not.toContain(secret);
        }
      }
      expect(await next(), String(sent)).toEqual({ main: before.main + 1, other: before.other });
      // The admin reads both, in the record and in the file.
      const wanted = { [NUMBER]: number, [F.company]: main };
      const [one, inList, csv] = await Promise.all([
        get(ws.admin, made.id),
        listed(ws.admin, made.id),
        exported(ws.admin),
      ]);
      expect(one.values).toMatchObject(wanted);
      expect(inList?.values).toMatchObject(wanted);
      const row = csv.split('\r\n').find((line) => line.includes(number));
      expect(row, number).toContain(',MAIN');
    }
    // Asking for the number is asking for a field that is not there.
    for (const fieldId of [NUMBER, newId()]) {
      const filter = {
        v: 1,
        root: { op: 'startsWith', left: { field: fieldId }, right: { value: 'INV-OTHER' } },
      };
      const res = await call<{ data?: unknown }>(ws, m, 'records.list', { typeId: BILL, filter });
      expect([res.status, res.data.data]).toEqual([
        422,
        { issues: [{ path: 'filter', code: 'unknown_field', message: 'unknown field' }] },
      ]);
    }
  });

  it('part 14 K2 case 6: an import and a later update choose no other series either', async () => {
    const file = (title: string) =>
      `x_title,x_date,x_company\r\n${title},2026-08-01,OTHER\r\n${title},2026-08-01,${other}\r\n`;
    const load = (m: Member, csv: string) =>
      ok<Report>(ws, m, 'records.importCsv', { typeId: BILL, mode: 'create', dryRun: false, csv });
    const before = await next();
    // Read-only: the cells are left unread. Hidden: the file names a column that is not there.
    expect(await load(member('readonly'), file('K2C6 read'))).toMatchObject({ created: 2 });
    expect(await next()).toEqual({ main: before.main + 2, other: before.other });
    expect(await load(member('hidden'), file('K2C6 hidden'))).toMatchObject({
      created: 0,
      errors: [{ row: 1, field: 'x_company', message: 'unknown_column' }],
    });
    expect(await next()).toEqual({ main: before.main + 2, other: before.other });

    for (const key of ['readonly', 'hidden']) {
      const { main: n } = await next();
      const made = await create(member(key));
      const moved = await ok<Bill>(ws, member(key), 'records.update', {
        typeId: BILL,
        id: made.id,
        expectedVersion: 1,
        values: { [F.company]: other, [NUMBER]: text('OTHER', 1), [F.title]: 'K2C6 moved' },
      });
      expect(moved.version, key).toBe(2);
      expect((await get(ws.admin, made.id)).values, key).toMatchObject({
        [F.title]: 'K2C6 moved',
        [F.company]: main,
        [NUMBER]: text('MAIN', n),
      });
      expect(await next(), key).toEqual({ main: n + 1, other: before.other });
    }
  });

  it('part 14 K2 case 6: the control: who may write the company gets the series of the one they chose', async () => {
    const m = member('writer');
    const before = await next();
    const chosen = await create(m, { [F.company]: other });
    expect(chosen.values).toMatchObject({
      [F.company]: other,
      [NUMBER]: text('OTHER', before.other),
    });
    const left = await create(m);
    expect(left.values).toMatchObject({ [F.company]: main, [NUMBER]: text('MAIN', before.main) });
    expect(await next()).toEqual({ main: before.main + 1, other: before.other + 1 });
  });
});
