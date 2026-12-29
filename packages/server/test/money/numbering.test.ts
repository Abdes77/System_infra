// `money.numbering.list` and `money.numbering.setNext` (step T14NS02; docs/design/part-14.md 4.6)
// and the lock on the fiscal year start in `money.entities.update` (Q14.52), end to end through
// the request path: what an admin sees of the counters, their bounds, a raise and the create after
// it, the scopes and fields refused, the audit row and the event, and the locks against open
// creates and raises. Who may call them is K2's (permissions/test/matrix/part-14-numbering.test.ts),
// the tenant boundary K1's (test/isolation/part-14-numbering.test.ts). Each case has a workspace
// of its own.
import { applyDraftOps, getDraft, publish } from '@erp/config/server';
import { type Change, commitChange, type TenantDb, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, pollUntil } from '@erp/db/testing';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { listCounters, type NumberingContext } from '../../src/money/numbering.ts';
import { testApp } from '../../src/testing.ts';
import {
  addEntity,
  addScopes,
  BILL,
  type CounterJson,
  CUSTOMER,
  callsOf,
  F,
  inTenant,
  type Member,
  may,
  type Numbering,
  type NumberWorkspace,
  numberBody,
  numberWorkspace,
  OPTIONS,
  type RefusalJson,
  seedActor,
  storedCounters,
  type WorkspaceSpec,
} from './numbering-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** What the mocks below read: a change to hold open, and the clock of the list. */
const probe = vi.hoisted(() => ({
  /** Runs once inside the transaction of the next change of `action`, after its `apply`. */
  hold: null as null | { action: string; run: (tx: { query: unknown }) => Promise<void> },
  now: null as Date | null,
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: <T>(db: TenantDb, change: Change<T>) => {
      const hold = probe.hold;
      if (hold === null || hold.action !== change.action) return real.commitChange(db, change);
      probe.hold = null;
      return real.commitChange(db, {
        ...change,
        apply: async (tx: TenantWriteTx) => {
          const result = await change.apply(tx);
          await hold.run(tx);
          return result;
        },
      });
    },
  };
});
vi.mock('../../src/money/numbering.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/money/numbering.ts')>();
  const listCounters: typeof real.listCounters = (ctx, input) =>
    real.listCounters(ctx, input, probe.now === null ? {} : { now: () => probe.now as Date });
  return { ...real, listCounters };
});
afterEach(() => {
  probe.hold = null;
  probe.now = null;
});

const { bill, call, customer, list, ok, raise } = callsOf(testApp());

/** A workspace whose bills have the one number `numbering`. */
async function withNumber(numbering: Numbering, rest: Partial<WorkspaceSpec> = {}) {
  const id = newId();
  const ws = await numberWorkspace({ numbers: { x_no: { id, numbering } }, ...rest });
  return { ws, id };
}
const shown = (counters: CounterJson[]) =>
  counters.map((c) => [c.scope, c.nextValue, c.sample] as const);
const issuesOf = (r: { data: RefusalJson }) => r.data.data?.issues;
const thisYear = () => String(new Date().getUTCFullYear());

const FISCAL: Numbering = { pattern: '{ENTITY}-{FY}-{seq:3}', per: 'company', date: true };

/** Holds the next change of `action` open after its writes, until `release`. */
function holdNext(action: string) {
  let release: () => void = () => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pid = new Promise<number>((resolve) => {
    probe.hold = {
      action,
      run: async (tx) => {
        const [row] = await (tx as TenantWriteTx).query<{ pid: number }>(
          'select pg_backend_pid() as pid',
        );
        resolve(Number(row?.pid));
        await released;
      },
    };
  });
  return { pid, release };
}
/** Resolves once a backend waits for a lock that backend `pid` holds. */
const waiterOf = (ws: NumberWorkspace, pid: number) =>
  pollUntil(async () => {
    const rows = await inTenant(
      ws,
      'select 1 from pg_stat_activity where $1::int = any(pg_blocking_pids(pid)) limit 1',
      [pid],
    );
    return rows.length > 0;
  });

describe('money.numbering.list', () => {
  it('numbering list: a field without a pattern has one counter, from 1 before its first number', async () => {
    const { ws, id } = await withNumber({ prefix: 'B-', digits: 4 });
    const acme = await addEntity(ws, 'ACME');
    const one = (nextValue: number, sample: string) => ({
      counters: [{ typeId: BILL, fieldId: id, scope: '', nextValue, sample }],
      more: false,
    });
    expect(await list(ws)).toEqual(one(1, 'B-0001'));
    expect(await bill(ws, { [F.company]: acme }, id)).toBe('B-0001');
    expect(await list(ws)).toEqual(one(2, 'B-0002'));
  });

  it('numbering list: a pattern has one counter per scope, each with the text of its next number', async () => {
    const { ws, id } = await withNumber({ pattern: '{YY}/{MM}-{seq:3}', per: 'kind', date: true });
    const acme = await addEntity(ws, 'ACME');
    const on = (date: string, kind?: string) =>
      bill(ws, { [F.company]: acme, [F.date]: date, ...(kind ? { [F.kind]: kind } : {}) }, id);
    await on('2024-05-31', OPTIONS.sale);
    await on('2024-05-01', OPTIONS.sale);
    await on('2024-11-02');
    const { counters, more } = await list(ws);
    // Counted per choice: no scope is offered that has no number yet.
    expect(shown(counters)).toEqual([
      ['2024-11|', 2, '24/11-002'],
      [`2024-05|${OPTIONS.sale}`, 3, '24/05-003'],
    ]);
    expect(more).toBe(false);
    for (const c of counters) {
      const [period = '', per] = c.scope.split('|');
      expect(await on(`${period}-15`, per || undefined)).toBe(c.sample);
    }
  });

  it('numbering list: samples at a year boundary follow the scope, and today is the day of the entity', async () => {
    const { ws, id } = await withNumber(FISCAL);
    const early = await addEntity(ws, 'WEST', { zone: 'Pacific/Niue' });
    const late = await addEntity(ws, 'EAST', { zone: 'Pacific/Kiritimati' });
    const july = await addEntity(ws, 'JULY', { month: 7 });
    probe.now = new Date('2026-12-31T12:00:00.000Z'); // 2 o'clock on 1 January in Kiritimati
    expect(new Set(shown((await list(ws)).counters))).toEqual(
      new Set([
        [`FY2026|${early}`, 1, 'WEST-2026-001'],
        [`FY2027|${late}`, 1, 'EAST-2027-001'],
        [`FY2027|${july}`, 1, 'JULY-2027-001'],
      ]),
    );
    await addScopes(ws, id, { [`FY2026|${late}`]: 8, [`FY2027|${late}`]: 2 });
    const eastern = (await list(ws)).counters.filter((c) => c.scope.endsWith(late));
    expect(shown(eastern)).toEqual([
      [`FY2027|${late}`, 2, 'EAST-2027-002'],
      [`FY2026|${late}`, 8, 'EAST-2026-008'],
    ]);
    expect(await bill(ws, { [F.company]: late, [F.date]: '2026-12-31' }, id)).toBe('EAST-2026-008');
    expect(await bill(ws, { [F.company]: late, [F.date]: '2027-01-01' }, id)).toBe('EAST-2027-002');
    expect(await bill(ws, { [F.company]: july, [F.date]: '2026-07-01' }, id)).toBe('JULY-2027-001');
  });

  it('numbering list: every entity in use has a current counter before its first number; other fields only their own', async () => {
    const perCompany = newId();
    const perYear = newId();
    const perCustomer = newId();
    const ws = await numberWorkspace({
      numbers: {
        x_a: { id: perCompany, numbering: { pattern: '{ENTITY}-{seq:2}', per: 'company' } },
        x_b: { id: perYear, numbering: { pattern: '{YYYY}-{seq:2}' } },
        x_c: { id: perCustomer, numbering: { pattern: '{YYYY}-{seq:2}', per: 'customer' } },
      },
    });
    const one = await addEntity(ws, 'ONE');
    const two = await addEntity(ws, 'TWO');
    const gone = await addEntity(ws, 'GONE', { archived: true });
    await addScopes(ws, perCompany, { [`|${two}`]: 5 });
    const of = async (id: string) =>
      shown((await list(ws)).counters.filter((c) => c.fieldId === id));
    expect(await of(perCompany)).toEqual(
      [
        [`|${one}`, 1, 'ONE-01'],
        [`|${two}`, 5, 'TWO-05'],
      ].sort(([a], [b]) => (String(a) < String(b) ? -1 : 1)),
    );
    expect(await of(perYear)).toEqual([[`${thisYear()}|`, 1, `${thisYear()}-01`]]);
    expect(await of(perCustomer)).toEqual([]);
    // An archived entity keeps the counters it has; only the one it never used is left out.
    await addScopes(ws, perCompany, { [`|${gone}`]: 3 });
    expect(await of(perCompany)).toContainEqual([`|${gone}`, 3, 'GONE-03']);
  });

  it('numbering list: after the pattern changes, only counters the new pattern can produce are shown', async () => {
    const { ws, id } = await withNumber({ pattern: '{YYYY}-{seq:2}', per: 'kind', date: true });
    const acme = await addEntity(ws, 'ACME');
    const values = { [F.company]: acme, [F.date]: '2025-03-01', [F.kind]: OPTIONS.sale };
    expect(await bill(ws, values, id)).toBe('2025-01');
    // A choice option that is no more, an entity, a month and a malformed scope: all of other patterns.
    await addScopes(ws, id, {
      [`2025|${newId()}`]: 9,
      [`2025|${acme}`]: 9,
      '2025-03|': 9,
      'FY2025|': 9,
      '2025': 9,
    });
    expect(shown((await list(ws)).counters)).toEqual([[`2025|${OPTIONS.sale}`, 2, '2025-02']]);

    const draft = await getDraft(ws.db);
    const actor = { userId: ws.admin.userId, staffId: null, requestId: 'test.money.numbering' };
    const view = await applyDraftOps(ws.db, actor, {
      expectedRev: draft?.rev ?? 0,
      ops: [
        { op: 'update', id, body: numberBody('x_no', { pattern: '{YYYY}{MM}-{seq}', date: true }) },
      ] as never,
    });
    await publish(ws.db, actor, { baseVersion: 1, expectedRev: view.rev });
    probe.now = new Date('2025-03-20T00:00:00.000Z');
    const after = await pollUntil(async () => {
      const { counters } = await list(ws);
      return counters.some((c) => c.scope === '2025-03|') && counters;
    });
    expect(shown(after)).toEqual([['2025-03|', 9, '202503-00009']]);
    expect(await bill(ws, values, id)).toBe('202503-00009');
  });

  it('numbering list: typeId narrows the answer; an unknown, malformed or unseen type is an empty list', async () => {
    const { ws, id } = await withNumber(
      { prefix: 'B' },
      { roles: { blind: { customize: true, rules: { [CUSTOMER]: may } } } },
    );
    const mine = await list(ws, { typeId: BILL });
    expect(mine.counters.map((c) => c.fieldId)).toEqual([id]);
    expect(await list(ws, { typeId: BILL.toUpperCase() })).toEqual(mine);
    const none = { counters: [], more: false };
    for (const typeId of [CUSTOMER, newId(), 'x', '', '\u0000']) {
      expect(await list(ws, { typeId }), typeId).toEqual(none);
    }
    // A type the caller may not read, by name and in the whole list.
    for (const input of [{ typeId: BILL }, {}, undefined]) {
      expect(await list(ws, input, ws.members.blind)).toEqual(none);
    }
  });

  it('numbering bound: the newest period first, then by the second part', async () => {
    const { ws, id } = await withNumber({ pattern: '{YYYY}-{seq}', per: 'customer' });
    const customers = [];
    for (const text of ['one', 'two', 'three']) customers.push(await customer(ws, text));
    customers.sort();
    const scopes = ['2026|', ...customers.map((c) => `2026|${c}`), `2024|${customers[1]}`];
    await addScopes(ws, id, Object.fromEntries([...scopes].reverse().map((s) => [s, 2])));
    expect((await list(ws)).counters.map((c) => c.scope)).toEqual(scopes);
  });

  it('numbering bound: 200 counters of a field and 1,000 in all; more is true only when one is left out', async () => {
    const ids = Array.from({ length: 6 }, () => newId());
    const ws = await numberWorkspace({
      numbers: Object.fromEntries(
        ids.map((id, i) => [`x_n${i}`, { id, numbering: { pattern: '{YYYY}-{seq}' } }]),
      ),
    });
    const years = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, (_, i) => [`${1000 + i}|`, 2]));
    // 199 stored years and the current one, which has no row, in each of five fields.
    for (const id of ids.slice(0, 5)) await addScopes(ws, id, years(199));
    const first = ids[0] as string;
    const of = (counters: CounterJson[], id: string) => counters.filter((c) => c.fieldId === id);
    // Five full fields, and the sixth with its one counter does not fit.
    const full = await list(ws);
    expect([full.counters.length, full.more]).toEqual([1000, true]);
    expect(of(full.counters, ids[5] as string)).toEqual([]);

    const single = await numberWorkspace({
      numbers: { x_n: { id: first, numbering: { pattern: '{YYYY}-{seq}' } } },
    });
    await addScopes(single, first, years(199));
    const exact = await list(single);
    expect([exact.counters.length, exact.more]).toEqual([200, false]);
    expect(exact.counters[0]).toMatchObject({ scope: `${thisYear()}|`, nextValue: 1 });
    expect(exact.counters[199]?.scope).toBe('1000|');
    await addScopes(single, first, { '1999|': 7 });
    const over = await list(single);
    expect([over.counters.length, over.more]).toEqual([200, true]);
    expect(over.counters[1]?.scope).toBe('1999|');
    expect(over.counters[199]?.scope).toBe('1001|');
  });
});

describe('money.numbering.list over counters of records that are not readable', () => {
  it('numbering bound: at most 2,000 rows of a field are read, and more does not tell of the rest', async () => {
    const { ws, id } = await withNumber({ pattern: '{YYYY}-{seq}', per: 'customer' });
    const mine = `2025|${await customer(ws, 'mine')}`;
    const gone = (n: number) =>
      Object.fromEntries(Array.from({ length: n }, () => [`2026|${newId()}`, 2]));
    await addScopes(ws, id, { ...gone(1999), [mine]: 3 });
    expect(shown((await list(ws)).counters)).toEqual([[mine, 3, '2025-00003']]);
    await addScopes(ws, id, gone(1));
    expect(await list(ws)).toEqual({ counters: [], more: false });
  });

  it('numbering bound: the rows of a field are read by one statement, and records are asked for only until the answer is full', async () => {
    const id = newId();
    const field = (id: string, key: string, rest: object) => ({
      id,
      key,
      name: { en: key },
      type: 'text',
      ...rest,
    });
    const type = (id: string, fields: object[]) => ({ id, key: 'x', storage: 'json', fields });
    const autoNumber = { pattern: '{YYYY}-{seq}', perFieldId: F.customer };
    const types = [
      type(BILL, [
        field(F.customer, 'x_customer', { type: 'reference', targetTypeId: CUSTOMER }),
        field(id, 'x_no', { autoNumber }),
      ]),
      type(CUSTOMER, []),
    ];
    const rows = Array.from({ length: 2000 }, () => {
      const per = newId();
      return { scope: `2026|${per}`, period: '2026', per, next_value: '2' };
    });
    /** The list over those rows, of whose records the caller reads the ones `reads` says. */
    const listed = async (reads: (id: string) => boolean) => {
      const statements: string[] = [];
      const asked: number[] = [];
      const tx = {
        tenantId: newId(),
        query: async (sql: string) => {
          statements.push(sql);
          return rows;
        },
      };
      const ctx = {
        db: { read: (run: (t: typeof tx) => unknown) => run(tx) },
        schema: { types },
        policy: { types: {}, all: { read: { allow: true }, hidden: [], readonly: [] } },
        store: {
          getMany: async (_type: string, ids: string[]) => {
            asked.push(ids.length);
            return ids.filter(reads).map((id) => ({ id }));
          },
        },
      };
      const { counters, more } = await listCounters(ctx as unknown as NumberingContext);
      return { statements: statements.length, asked, found: counters.length, more };
    };
    const pages = (n: number) => Array.from({ length: n }, () => 200);
    expect(await listed(() => true)).toEqual({
      statements: 1,
      asked: pages(2),
      found: 200,
      more: true,
    });
    expect(await listed(() => false)).toEqual({
      statements: 1,
      asked: pages(10),
      found: 0,
      more: false,
    });
  });
});

describe('money.numbering.setNext', () => {
  it('numbering raise: a create after it gets the number, with and without a pattern', async () => {
    const plain = newId();
    const yearly = newId();
    const ws = await numberWorkspace({
      numbers: {
        x_a: { id: plain, numbering: { prefix: 'A' } },
        x_b: { id: yearly, numbering: { pattern: '{YYYY}/{seq:3}', date: true } },
      },
    });
    const values = { [F.company]: await addEntity(ws, 'ACME'), [F.date]: '2026-02-02' };
    await bill(ws, values, plain);
    for (const [fieldId, scope, text] of [
      [plain, '', 'A00120'],
      [yearly, '2026|', '2026/120'],
    ] as const) {
      const res = await raise(ws, { fieldId, scope, next: 120 });
      expect(res).toEqual({ status: 200, data: { fieldId, scope, nextValue: 120 } });
      const { counters } = await list(ws);
      expect(counters.find((c) => c.fieldId === fieldId && c.scope === scope)?.sample).toBe(text);
    }
    const next = { [plain]: 'A00120', [yearly]: '2026/120' };
    const made = await ok<{ values: Record<string, unknown> }>(ws, ws.admin, 'records.create', {
      typeId: BILL,
      values,
    });
    expect(made.values).toMatchObject(next);
    expect(await storedCounters(ws, plain)).toEqual({ '': 121 });
  });

  it('numbering raise: a counter that has no row yet takes any next, so an older system is continued', async () => {
    const { ws, id } = await withNumber(FISCAL);
    const acme = await addEntity(ws, 'ACME', { month: 7 });
    const scope = `FY2027|${acme}`;
    expect((await raise(ws, { fieldId: id, scope, next: 501 })).status).toBe(200);
    expect(await bill(ws, { [F.company]: acme, [F.date]: '2026-07-01' }, id)).toBe('ACME-2027-501');
    // 1 is the value a missing counter starts from: allowed once, then it is stored.
    const earlier = { fieldId: id, scope: `FY2026|${acme}`, next: 1 };
    expect((await raise(ws, earlier)).status).toBe(200);
    expect(await storedCounters(ws, id)).toEqual({ [scope]: 502, [earlier.scope]: 1 });
    expect(issuesOf(await raise(ws, earlier))).toEqual([{ path: 'next', code: 'not_higher' }]);
  });

  it('numbering raise: a value at or below the stored one is refused and changes nothing', async () => {
    const { ws, id } = await withNumber({});
    expect((await raise(ws, { fieldId: id, scope: '', next: 40 })).status).toBe(200);
    for (const next of [40, 39, 1]) {
      const res = await raise(ws, { fieldId: id, scope: '', next });
      expect([res.status, res.data.code]).toEqual([422, 'VALIDATION']);
      expect(issuesOf(res)).toEqual([{ path: 'next', code: 'not_higher' }]);
    }
    expect(await storedCounters(ws, id)).toEqual({ '': 40 });
    expect((await raise(ws, { fieldId: id, scope: '', next: 41 })).status).toBe(200);
    expect(await auditOf(ws)).toHaveLength(2);
  });

  it('numbering raise: only the scope named moves', async () => {
    const { ws, id } = await withNumber({ pattern: '{seq}', per: 'customer' });
    const [a, b] = [await customer(ws, 'a'), await customer(ws, 'b')];
    await addScopes(ws, id, { '|': 3, [`|${a}`]: 4, [`|${b}`]: 5 });
    expect((await raise(ws, { fieldId: id, scope: `|${a}`, next: 90 })).status).toBe(200);
    expect(await storedCounters(ws, id)).toEqual({ '|': 3, [`|${a}`]: 90, [`|${b}`]: 5 });
    expect((await raise(ws, { fieldId: id, scope: '|', next: 91 })).status).toBe(200);
    expect(await storedCounters(ws, id)).toEqual({ '|': 91, [`|${a}`]: 90, [`|${b}`]: 5 });
  });

  /** Every scope is refused with one and the same body, and none leaves a row. */
  async function refused(ws: NumberWorkspace, fieldId: string, scopes: string[]) {
    const before = await storedCounters(ws, fieldId);
    for (const scope of scopes) {
      const res = await raise(ws, { fieldId, scope, next: 77 });
      expect(res.status, scope).toBe(422);
      expect(res.data, scope).toEqual((await refusal()).data);
    }
    expect(await storedCounters(ws, fieldId)).toEqual(before);
    expect(await auditOf(ws)).toEqual([]);
  }
  /** The one body, as a field without a pattern answers any scope. */
  let body: Promise<{ data: RefusalJson }> | undefined;
  const refusal = () => {
    body ??= withNumber({}).then(async ({ ws, id }) => {
      const res = await raise(ws, { fieldId: id, scope: 'x', next: 77 });
      expect(issuesOf(res)).toEqual([{ path: 'scope', code: 'invalid_scope' }]);
      return res;
    });
    return body;
  };

  it('numbering scope: a field without a pattern has the empty scope only', async () => {
    const { ws, id } = await withNumber({ prefix: 'A' });
    await refused(ws, id, ['|', ' ', '2026|', '2026', `|${newId()}`, '\u0000']);
  });

  it('numbering scope: a period of another kind, or none that is real', async () => {
    const ids = { year: newId(), month: newId(), none: newId() };
    const ws = await numberWorkspace({
      numbers: {
        x_y: { id: ids.year, numbering: { pattern: '{YYYY}{seq}' } },
        x_m: { id: ids.month, numbering: { pattern: '{YY}{MM}{seq}' } },
        x_n: { id: ids.none, numbering: { pattern: '{seq}' } },
      },
    });
    const never = [
      '',
      '2026',
      '|2026',
      '2026||',
      '2026|\n',
      ' 2026|',
      '2026|x',
      'FY2026|',
      '２026|',
    ];
    await refused(ws, ids.year, [...never, '|', '2026-01|', '0000|', '226|', '20260|', '-2026|']);
    await refused(ws, ids.month, [...never, '|', '2026|', '2026-00|', '2026-13|', '2026-1|']);
    await refused(ws, ids.none, [...never, '2026|', '2026-01|']);
    for (const [fieldId, scope] of [
      [ids.year, '2026|'],
      [ids.month, '2026-12|'],
      [ids.none, '|'],
    ]) {
      expect((await raise(ws, { fieldId, scope, next: 77 })).status, scope).toBe(200);
    }
  });

  it('numbering scope: an option the choice field does not have', async () => {
    const { ws, id } = await withNumber({ pattern: '{seq}', per: 'kind' });
    const acme = await addEntity(ws, 'ACME');
    await refused(ws, id, [`|${newId()}`, `|${acme}`, `|${OPTIONS.sale.toUpperCase()}`, '|Sale']);
    expect((await raise(ws, { fieldId: id, scope: `|${OPTIONS.sale}`, next: 5 })).status).toBe(200);
  });

  it('numbering scope: an option with a dotted id has a counter: numbered, listed, raised, readable in the audit log', async () => {
    const dotted = 'service.on-site';
    const { ws, id } = await withNumber(
      { pattern: 'K-{seq:3}', per: 'kind' },
      {
        kinds: [dotted, 'service'],
        features: ['money.numbering', 'audit.log'],
        roles: { auditor: { customize: true, manageMembers: true, rules: { [BILL]: may } } },
      },
    );
    const acme = await addEntity(ws, 'ACME');
    // No scope of an option that is not there, however near its id is.
    await refused(ws, id, ['|service.', '|.on-site', '|service.on', '|service..on-site']);
    const make = () => bill(ws, { [F.company]: acme, [F.kind]: dotted }, id);
    expect(await make()).toBe('K-001');
    expect(shown((await list(ws)).counters)).toEqual([[`|${dotted}`, 2, 'K-002']]);
    expect((await raise(ws, { fieldId: id, scope: `|${dotted}`, next: 40 })).status).toBe(200);
    expect(shown((await list(ws)).counters)).toEqual([[`|${dotted}`, 40, 'K-040']]);
    expect(await make()).toBe('K-040');
    const reader = ws.members.auditor as Member;
    const { items } = await ok<{ items: { objectId: string; detail: unknown }[] }>(
      ws,
      reader,
      'audit.list',
      { objectKind: 'number_counter' },
    );
    expect(items.map((i) => [i.objectId, i.detail])).toEqual([
      [`${id}||${dotted}`, expect.objectContaining({ changes: { nextValue: [2, 40] } })],
    ]);
  });

  it('numbering scope: an entity the tenant does not have, in upper case, or none where the pattern needs one', async () => {
    const other = await numberWorkspace({ numbers: {} });
    const foreign = await addEntity(other, 'OTHER');
    const ids = { code: newId(), fiscal: newId(), payer: newId() };
    const ws = await numberWorkspace({
      numbers: {
        x_c: { id: ids.code, numbering: { pattern: '{ENTITY}{seq}', per: 'company' } },
        x_f: { id: ids.fiscal, numbering: FISCAL },
        x_p: { id: ids.payer, numbering: { pattern: '{seq}', per: 'payer' } },
      },
    });
    const acme = await addEntity(ws, 'ACME');
    const wrong = [foreign, newId(), acme.toUpperCase(), 'ACME', `${acme}|`, `${acme} `];
    await refused(ws, ids.code, ['|', ...wrong.map((per) => `|${per}`)]);
    await refused(ws, ids.payer, [`|${foreign}`, `|${newId()}`, `|${acme.toUpperCase()}`]);
    await refused(ws, ids.fiscal, ['FY2026|', ...wrong.map((per) => `FY2026|${per}`)]);
    for (const [fieldId, scope] of [
      [ids.code, `|${acme}`],
      [ids.fiscal, `FY2026|${acme}`],
      [ids.payer, `|${acme}`],
      [ids.payer, '|'],
    ]) {
      expect((await raise(ws, { fieldId, scope, next: 77 })).status, scope).toBe(200);
    }
  });

  it('numbering scope: a fiscal year in another form, or one no record of the entity can be in', async () => {
    const { ws, id } = await withNumber(FISCAL);
    const january = await addEntity(ws, 'JAN');
    const july = await addEntity(ws, 'JUL', { month: 7 });
    const forms = ['2026', 'fy2026', 'FY26', 'FY02026', 'FY', '', '2026-01', 'FY2026-01'];
    // The days a fiscal pattern numbers end with 9998-12-31, in the year 9999 of July only.
    await refused(ws, id, [
      ...forms.map((period) => `${period}|${july}`),
      `FY0000|${july}`,
      `FY0001|${july}`,
      `FY9999|${january}`,
    ]);
    for (const scope of [`FY0002|${january}`, `FY9998|${january}`, `FY9999|${july}`]) {
      expect((await raise(ws, { fieldId: id, scope, next: 77 })).status, scope).toBe(200);
    }
  });

  it('numbering scope: a record that is gone, of another type, or unknown', async () => {
    const { ws, id } = await withNumber({ pattern: '{seq}', per: 'customer' });
    const [kept, gone] = [await customer(ws, 'kept'), await customer(ws, 'gone')];
    await ok(ws, ws.admin, 'records.remove', { typeId: CUSTOMER, id: gone, expectedVersion: 1 });
    const company = await addEntity(ws, 'ACME');
    const other = await ok<{ id: string }>(ws, ws.admin, 'records.create', {
      typeId: BILL,
      values: { [F.company]: company },
    });
    // The bill itself took a number: its counter is there, and stays as it is.
    await refused(
      ws,
      id,
      [gone, other.id, newId(), kept.toUpperCase(), 'x'].map((p) => `|${p}`),
    );
    expect((await raise(ws, { fieldId: id, scope: `|${kept}`, next: 5 })).status).toBe(200);
  });

  const notFound = async (ws: NumberWorkspace, fieldId: string, m = ws.admin) => {
    const res = await raise(ws, { fieldId, scope: '', next: 9 }, m);
    expect([res.status, res.data.code], fieldId).toEqual([404, 'NOT_FOUND']);
    return JSON.stringify(res.data);
  };

  it('numbering field: an unknown and a malformed id are the same NOT_FOUND; upper case is the field', async () => {
    const { ws, id } = await withNumber({});
    const bodies = [];
    for (const fieldId of [newId(), 'x', '', BILL, '\u0000', `${id} `]) {
      bodies.push(await notFound(ws, fieldId));
    }
    expect(new Set(bodies).size, bodies.join('\n')).toBe(1);
    const res = await raise(ws, { fieldId: id.toUpperCase(), scope: '', next: 9 });
    expect(res).toEqual({ status: 200, data: { fieldId: id, scope: '', nextValue: 9 } });
    expect((await auditOf(ws))[0]?.object_id).toBe(`${id}|`);
  });

  it('numbering field: a field without autoNumber is the NOT_FOUND of an unknown one', async () => {
    const { ws } = await withNumber({});
    const unknown = await notFound(ws, newId());
    for (const id of [F.title, F.kind, F.company]) expect(await notFound(ws, id)).toBe(unknown);
  });

  it('numbering field: a field hidden from the caller is in no list and is the NOT_FOUND of an unknown one', async () => {
    const ids = { own: newId(), dated: newId(), counted: newId(), seen: newId() };
    const hidden = (...fields: string[]) => ({
      customize: true,
      rules: { [BILL]: { ...may, fields: Object.fromEntries(fields.map((f) => [f, 'hidden'])) } },
    });
    const ws = await numberWorkspace({
      numbers: {
        x_own: { id: ids.own, numbering: {} },
        x_dated: { id: ids.dated, numbering: { pattern: '{YYYY}-{seq}', date: true } },
        x_counted: { id: ids.counted, numbering: { pattern: '{ENTITY}-{seq}', per: 'company' } },
        x_seen: { id: ids.seen, numbering: {} },
      },
      roles: { partial: hidden(ids.own, F.date, F.company), blind: { customize: true, rules: {} } },
    });
    await addEntity(ws, 'ACME');
    const { partial, blind } = ws.members;
    // A number dated by, or counted per, a hidden field is hidden with it.
    expect((await list(ws, {}, partial)).counters.map((c) => c.fieldId)).toEqual([ids.seen]);
    expect((await list(ws)).counters).toHaveLength(4);
    const unknown = await notFound(ws, newId(), partial);
    for (const id of [ids.own, ids.dated, ids.counted]) {
      expect(await notFound(ws, id, partial)).toBe(unknown);
    }
    expect(await notFound(ws, ids.seen, blind)).toBe(unknown);
    expect((await raise(ws, { fieldId: ids.seen, scope: '', next: 9 }, partial)).status).toBe(200);
  });

  it('numbering input: next is a whole number from 1 to 999,999,999,999', async () => {
    const { ws, id } = await withNumber({});
    for (const next of [0, -1, 1.5, 1_000_000_000_000, '5', null, undefined, true]) {
      const res = await raise(ws, { fieldId: id, scope: '', next });
      expect(res.status, String(next)).toBe(400);
    }
    expect(await storedCounters(ws, id)).toEqual({});
    expect((await raise(ws, { fieldId: id, scope: '', next: 999_999_999_999 })).status).toBe(200);
    const acme = await addEntity(ws, 'ACME');
    expect(await bill(ws, { [F.company]: acme }, id)).toBe('999999999999');
    // Creates count on past the highest value a caller may set.
    expect((await list(ws)).counters[0]?.nextValue).toBe(1_000_000_000_000);
  });

  it('numbering input: an unknown or missing member is refused by both procedures', async () => {
    const { ws, id } = await withNumber({});
    const good = { fieldId: id, scope: '', next: 5 };
    for (const input of [
      { ...good, force: true },
      { fieldId: id, next: 5 },
      { scope: '', next: 5 },
      { ...good, scope: null },
      undefined,
    ]) {
      expect((await raise(ws, input)).status, JSON.stringify(input)).toBe(400);
    }
    for (const input of [{ typeId: 5 }, { limit: 5 }, []]) {
      const res = await call(ws, ws.admin, 'money.numbering.list', input);
      expect(res.status, JSON.stringify(input)).toBe(400);
    }
    expect(await storedCounters(ws, id)).toEqual({});
  });

  it('numbering audit: the row names the counter with the old and the new value, the event the counter', async () => {
    const { ws, id } = await withNumber({ pattern: '{YYYY}-{seq}' });
    const input = { fieldId: id, scope: '2026|' };
    await raise(ws, { ...input, next: 7 });
    await raise(ws, { ...input, next: 12 });
    await raise(ws, { ...input, next: 12 });
    const row = (old: number | null, next: number) => ({
      actor: ws.admin.userId,
      kind: 'number_counter',
      object_id: `${id}|2026|`,
      detail: { changes: { nextValue: [old, next] } },
    });
    expect(await auditOf(ws)).toEqual([row(null, 7), row(7, 12)]);
    const events = await inTenant<{ payload: unknown }>(
      ws,
      `select payload from tenant.outbox_v2 where topic = 'money.counter.raised'
       union all select payload from tenant.outbox where topic = 'money.counter.raised'`,
    );
    expect(events.map((e) => e.payload)).toEqual([input, input]);
  });

  it('numbering audit: a raise that waited for an open create names the value the create committed', async () => {
    const { ws, id } = await withNumber({ pattern: '{YYYY}-{seq:2}', date: true });
    const values = { [F.company]: await addEntity(ws, 'ACME'), [F.date]: '2026-01-01' };
    for (const [next, old, text] of [
      [50, 2, '2026-01'], // the create inserts the row
      [60, 51, '2026-50'], // the create updates it
    ] as const) {
      const held = holdNext('record.create');
      const made = bill(ws, values, id);
      const pid = await held.pid;
      const raised = raise(ws, { fieldId: id, scope: '2026|', next });
      await waiterOf(ws, pid);
      held.release();
      expect(await made).toBe(text);
      expect((await raised).status).toBe(200);
      expect((await auditOf(ws)).at(-1)?.detail).toEqual({ changes: { nextValue: [old, next] } });
    }
    expect(await storedCounters(ws, id)).toEqual({ '2026|': 60 });
  });

  it('numbering parallel: 20 raises and creates at once never lower the counter nor repeat a number', async () => {
    const { ws, id } = await withNumber({ pattern: '{YYYY}-{seq:1}', date: true });
    const values = { [F.company]: await addEntity(ws, 'ACME'), [F.date]: '2026-01-01' };
    const scope = '2026|';
    const work = Array.from({ length: 20 }, (_, i) =>
      i % 2 === 0
        ? bill(ws, values, id).then((text) => ({ number: Number(String(text).slice(5)) }))
        : raise(ws, { fieldId: id, scope, next: 3 * i }).then((r) => ({ next: 3 * i, r })),
    );
    const done = await Promise.all(work);
    const numbers = done.flatMap((d) => ('number' in d ? [d.number] : []));
    expect(numbers).toHaveLength(10);
    expect(new Set(numbers).size, numbers.join(' ')).toBe(10);
    const raised = done.flatMap((d) => ('r' in d ? [d] : []));
    for (const { r } of raised) {
      if (r.status !== 200) {
        expect(issuesOf(r)).toEqual([{ path: 'next', code: 'not_higher' }]);
      }
    }
    const { [scope]: end = 0 } = await storedCounters(ws, id);
    expect(end).toBeGreaterThan(Math.max(...numbers));
    const accepted = raised.filter(({ r }) => r.status === 200).map(({ next }) => next);
    expect(end).toBeGreaterThanOrEqual(Math.max(0, ...accepted));
    // In the order they were committed each raise starts at or above where the one before ended.
    const changes = (await auditOf(ws))
      .map((a) => a.detail.changes.nextValue)
      .sort((a, b) => a[1] - b[1]);
    expect(changes.map(([, next]) => next)).toEqual([...accepted].sort((a, b) => a - b));
    let floor = 0;
    for (const [old, next] of changes) {
      expect(old ?? 0).toBeGreaterThanOrEqual(floor);
      expect(next).toBeGreaterThan(old ?? 0);
      floor = next;
    }
  });
});

interface AuditRow extends Record<string, unknown> {
  actor: string;
  kind: string;
  object_id: string;
  detail: { changes: { nextValue: [number | null, number] } };
}
/** The audit rows of the raises, oldest first. */
const auditOf = (ws: NumberWorkspace) =>
  inTenant<AuditRow>(
    ws,
    `select actor_user_id::text as actor, object_kind as kind, object_id, detail
       from tenant.audit_log where action = 'money.counter.raise' order by at, id`,
  );

describe('the lock on the fiscal year start of an entity', () => {
  const features = ['money.numbering', 'money.entities'];
  interface Entity {
    version: number;
    fiscalYearStartMonth: number;
    name: string;
  }
  const entityOf = async (ws: NumberWorkspace, id: string): Promise<Entity> =>
    (
      await ok<{ entities: (Entity & { id: string })[] }>(ws, ws.admin, 'money.entities.list')
    ).entities.find((e) => e.id === id) as Entity;
  const update = async (ws: NumberWorkspace, id: string, patch: object) =>
    call<Entity & RefusalJson>(ws, ws.admin, 'money.entities.update', {
      id,
      expectedVersion: (await entityOf(ws, id)).version,
      patch,
    });
  const LOCKED = [{ path: 'fiscalYearStartMonth', code: 'locked' }];

  it('numbering fiscal lock: the month is locked once the entity has a fiscal counter, by a create or a raise', async () => {
    const { ws, id } = await withNumber(FISCAL, { features });
    const [made, set] = [await addEntity(ws, 'MADE'), await addEntity(ws, 'SET')];
    await bill(ws, { [F.company]: made, [F.date]: '2026-08-01' }, id);
    await raise(ws, { fieldId: id, scope: `FY2020|${set}`, next: 9 });
    for (const entity of [made, set]) {
      const res = await update(ws, entity, { fiscalYearStartMonth: 7, name: 'New' });
      expect([res.status, res.data.code]).toEqual([422, 'VALIDATION']);
      expect(issuesOf(res)).toEqual(LOCKED);
      expect(await entityOf(ws, entity)).toMatchObject({ version: 1, fiscalYearStartMonth: 1 });
    }
  });

  it('numbering fiscal lock: it is open before the first fiscal number, whatever else has counters', async () => {
    const [fiscal, yearly] = [newId(), newId()];
    const ws = await numberWorkspace({
      numbers: {
        x_f: { id: fiscal, numbering: FISCAL },
        x_y: { id: yearly, numbering: { pattern: '{YYYY}{seq}', per: 'payer' } },
      },
      features,
    });
    const [mine, other] = [await addEntity(ws, 'MINE'), await addEntity(ws, 'OTHER')];
    // A calendar counter of the entity, and a fiscal one of another.
    await addScopes(ws, yearly, { [`2026|${mine}`]: 4 });
    await addScopes(ws, fiscal, { [`FY2026|${other}`]: 4 });
    const res = await update(ws, mine, { fiscalYearStartMonth: 7 });
    expect([res.status, res.data.fiscalYearStartMonth]).toEqual([200, 7]);
    expect(await bill(ws, { [F.company]: mine, [F.date]: '2026-08-01' }, fiscal)).toBe(
      'MINE-2027-001',
    );
    expect(issuesOf(await update(ws, mine, { fiscalYearStartMonth: 1 }))).toEqual(LOCKED);
  });

  it('numbering fiscal lock: another field still changes, with the same month sent again', async () => {
    const { ws, id } = await withNumber(FISCAL, { features });
    const acme = await addEntity(ws, 'ACME', { month: 4 });
    await addScopes(ws, id, { [`FY2026|${acme}`]: 3 });
    const res = await update(ws, acme, { name: 'Acme Ltd', code: 'ACM', fiscalYearStartMonth: 4 });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toMatchObject({ name: 'Acme Ltd', fiscalYearStartMonth: 4, version: 2 });
    // The sample prints the code the entity has now.
    const { counters } = await list(ws);
    expect(counters.find((c) => c.scope === `FY2026|${acme}`)?.sample).toBe('ACM-2026-003');
  });

  it.each([
    ['create', 'record.create'],
    ['raise', 'money.counter.raise'],
  ] as const)(
    'numbering fiscal lock: a change of the month waits for an open %s of the first counter and is then refused',
    async (what, action) => {
      const { ws, id } = await withNumber(FISCAL, { features });
      const acme = await addEntity(ws, 'ACME');
      const scope = `FY2026|${acme}`;
      const held = holdNext(action);
      const open =
        what === 'create'
          ? bill(ws, { [F.company]: acme, [F.date]: '2026-08-01' }, id)
          : raise(ws, { fieldId: id, scope, next: 2 });
      const pid = await held.pid;
      const changed = update(ws, acme, { fiscalYearStartMonth: 7 });
      await waiterOf(ws, pid);
      held.release();
      await open;
      const res = await changed;
      expect([res.status, issuesOf(res)]).toEqual([422, LOCKED]);
      expect(await storedCounters(ws, id)).toEqual({ [scope]: 2 });
      expect((await entityOf(ws, acme)).fiscalYearStartMonth).toBe(1);
    },
  );

  it('numbering fiscal lock: a raise waits for an open change of the month and is judged by the new one', async () => {
    const { ws, id } = await withNumber(FISCAL, { features });
    const acme = await addEntity(ws, 'ACME', { month: 7 });
    const held = holdNext('money.entity.update');
    const changed = update(ws, acme, { fiscalYearStartMonth: 1 });
    const pid = await held.pid;
    // The last fiscal year of a July entity is none of a January one.
    const raised = raise(ws, { fieldId: id, scope: `FY9999|${acme}`, next: 2 });
    await waiterOf(ws, pid);
    held.release();
    expect((await changed).status).toBe(200);
    expect(issuesOf(await raised)).toEqual([{ path: 'scope', code: 'invalid_scope' }]);
    expect(await storedCounters(ws, id)).toEqual({});
  });
});

describe('money.counter.raise in the audit log', () => {
  it('numbering audit log: a raise shows its values only to who sees that counter, in the list and the export', async () => {
    const ids = { plain: newId(), dated: newId(), perCustomer: newId(), perCompany: newId() };
    const reader = (customize: boolean, bill: object, customers: object) => ({
      customize,
      manageMembers: true,
      rules: { [BILL]: { ...may, ...bill }, [CUSTOMER]: { ...may, ...customers } },
    });
    const ws = await numberWorkspace({
      features: ['money.numbering', 'audit.log'],
      numbers: {
        x_plain: { id: ids.plain, numbering: { prefix: 'P-' } },
        x_dated: { id: ids.dated, numbering: { pattern: '{YYYY}-{seq:4}', date: true } },
        x_customer_no: { id: ids.perCustomer, numbering: { pattern: '{seq:4}', per: 'customer' } },
        x_company_no: {
          id: ids.perCompany,
          numbering: { pattern: '{ENTITY}-{FY}-{seq:4}', per: 'company' },
        },
      },
      roles: {
        whole: reader(true, {}, {}),
        // The date is hidden, and with it the number dated by it; only one customer is readable.
        partial: reader(
          true,
          { fields: { [F.date]: 'hidden' } },
          {
            read: {
              allow: true,
              when: {
                v: 1,
                root: { op: 'eq', left: { field: F.customerName }, right: { value: 'Open' } },
              },
            },
          },
        ),
        no_customers: { customize: true, manageMembers: true, rules: { [BILL]: may } },
        blind: { customize: true, manageMembers: true, rules: {} },
        uncustomized: reader(false, {}, {}),
      },
    });
    const [company, open, closed] = [
      await addEntity(ws, 'ACME'),
      await customer(ws, 'Open'),
      await customer(ws, 'Closed'),
    ];
    const raised = [
      [ids.plain, '', 4001],
      [ids.dated, '2026|', 4002],
      [ids.perCustomer, `|${open}`, 4003],
      [ids.perCustomer, `|${closed}`, 4004],
      [ids.perCustomer, '|', 4005],
      [ids.perCompany, `FY2026|${company}`, 4006],
    ] as const;
    for (const [fieldId, scope, next] of raised) {
      const res = await raise(ws, { fieldId, scope, next });
      expect(res.status, JSON.stringify(res.data)).toBe(200);
    }

    interface Item {
      objectKind: string;
      objectId: string;
      detail: { changes?: { nextValue?: [number | null, number] } };
    }
    const app = testApp();
    const window = new URLSearchParams({
      from: new Date(Date.now() - 3_600_000).toISOString(),
      to: new Date(Date.now() + 3_600_000).toISOString(),
      format: 'jsonl',
    });
    /** The values a member reads of the raises; every row is there, one without values is `{}`. */
    const seenBy = async (role: string) => {
      const m = ws.members[role];
      if (!m) throw new Error(`no member ${role}`);
      const { items } = await ok<{ items: Item[] }>(ws, m, 'audit.list', {
        objectKind: 'number_counter',
      });
      const file = await app.as(m.session, ws.host).get(`/api/audit/export?${window}`);
      expect(file.status).toBe(200);
      const lines = (await file.text()).trim().split('\n');
      const exported = lines
        .map((line) => JSON.parse(line) as Item)
        .filter((i) => i.objectKind === 'number_counter');
      const valuesOf = (rows: Item[]) => {
        expect(rows.map((i) => i.objectId).sort()).toEqual(
          raised.map(([fieldId, scope]) => `${fieldId}|${scope}`).sort(),
        );
        return rows
          .flatMap((i) => {
            if (i.detail.changes !== undefined) return [i.detail.changes.nextValue?.[1]];
            expect(i.detail).toEqual({});
            return [];
          })
          .sort();
      };
      expect(valuesOf(exported), `the export of ${role}`).toEqual(valuesOf(items));
      return valuesOf(items);
    };
    expect(await seenBy('whole')).toEqual([4001, 4002, 4003, 4004, 4005, 4006]);
    expect(await seenBy('partial')).toEqual([4001, 4003, 4005, 4006]);
    expect(await seenBy('no_customers')).toEqual([4001, 4002, 4005, 4006]);
    expect(await seenBy('blind')).toEqual([]);
    expect(await seenBy('uncustomized')).toEqual([]);
  });

  it('numbering audit log: by the rule of the list, a scope the present pattern cannot produce shows nothing', async () => {
    const ids = { plain: newId(), yearly: newId(), perKind: newId(), fiscal: newId() };
    const ws = await numberWorkspace({
      features: ['money.numbering', 'audit.log'],
      numbers: {
        x_plain: { id: ids.plain, numbering: { prefix: 'P-' } },
        x_yearly: { id: ids.yearly, numbering: { pattern: '{YYYY}-{seq:4}' } },
        x_per_kind: { id: ids.perKind, numbering: { pattern: '{seq:4}', per: 'kind' } },
        x_fiscal: { id: ids.fiscal, numbering: { pattern: '{FY}-{seq:4}', per: 'company' } },
      },
      roles: {
        reader: { customize: true, manageMembers: true, rules: { [BILL]: may } },
      },
    });
    const [archived, other] = [
      await addEntity(ws, 'OLD', { archived: true }),
      await addEntity(await numberWorkspace({ numbers: {} }), 'OTHER'),
    ];
    const shown = [
      `${ids.plain}|`,
      `${ids.yearly}|2026|`,
      `${ids.perKind}||${OPTIONS.sale}`,
      `${ids.fiscal}|FY2026|${archived}`,
    ];
    const masked = [
      // Of an earlier pattern: dated, or counted per a choice, by a field nobody knows any more.
      `${ids.plain}|2026|`,
      `${ids.plain}||old_option`,
      `${ids.yearly}|2026-05|`,
      `${ids.yearly}|2026|old_option`,
      `${ids.yearly}|2026|${OPTIONS.sale}`,
      `${ids.perKind}||old_option`,
      `${ids.fiscal}|FY2026|`,
      `${ids.fiscal}|FY0000|${archived}`,
      `${ids.fiscal}|FY2026|${other}`,
      // No longer numbered, an unknown field, and malformed objects.
      `${F.title}|`,
      `${newId()}|`,
      ids.plain,
      `${ids.plain}x`,
      `${ids.yearly}|2026`,
      '',
    ];
    for (const id of [...shown, ...masked]) {
      await commitChange(ws.db, {
        actor: seedActor,
        action: 'money.counter.raise',
        object: { kind: 'number_counter', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => {},
        audit: () => ({ changes: { nextValue: [null, 7] } }),
        events: () => [{ topic: 'test.numbering', payload: {} }],
      });
    }
    const { items } = await ok<{ items: { objectId: string; detail: object }[] }>(
      ws,
      ws.members.reader as Member,
      'audit.list',
      { objectKind: 'number_counter' },
    );
    expect(items).toHaveLength(shown.length + masked.length);
    const withValues = items.filter((i) => Object.keys(i.detail).length > 0);
    expect(withValues.map((i) => i.objectId).sort()).toEqual([...shown].sort());
  });
});
