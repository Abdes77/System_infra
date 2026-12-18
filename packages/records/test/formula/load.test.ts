// `loadNeeds` and `evalOnRecords` (docs/design/part-07.md 2.18, 4.4; docs/FORMULAS.md "Rollups"):
// what a plan reads from other records comes through the record store in batches and under its
// permissions, a list of 50 rows costs the store calls of one row, and whatever the reader may
// not see is left out and marks the row partial instead of failing. Every case runs with the
// related records on the `json` and on the `table` sample type.
import { getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant } from '@erp/db/testing';
import { type FValue, type Need, type Plan, rollupKey } from '@erp/formula';
import { checkFormula } from '@erp/formula/check';
import { plain } from '@erp/formula/eval';
import { parseFormula } from '@erp/formula/parse';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  currencyDigits,
  evalOnRecords,
  type FormulaBase,
  formulaEnv,
  loadNeeds,
  type RecordResult,
} from '../../src/formula/server.ts';
import {
  type AccessPolicy,
  createRecordStore,
  type ExprNode,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type TypePolicy,
  type Values,
} from '../../src/index.ts';
import { systemPolicy } from '../../src/system.ts';
import { insertRawRecord, sampleSchema } from '../../src/testing.ts';

const STORAGES = ['json', 'table'] as const;
const schema = sampleSchema();
const actor = { userId: newId(), staffId: null, requestId: 'test.formula-load' };

function sampleType(storage: (typeof STORAGES)[number]): RecordTypeDef {
  const type = schema.types.find((t) => t.storage === storage);
  if (!type) throw new Error(`no ${storage} sample type`);
  return type;
}
const idOf = (type: RecordTypeDef, key: string): string => {
  const field = type.fields.find((f) => f.key === key);
  if (!field) throw new Error(`no field ${key}`);
  return field.id;
};
const byKey = (type: RecordTypeDef, values: Record<string, unknown>): Values =>
  Object.fromEntries(Object.entries(values).map(([k, v]) => [idOf(type, k), v])) as Values;

/** The `json` sample type: every sample `reference` field points at it. */
const J = sampleType('json');

const eur = (amount: number) => ({ currency: 'EUR', amount });
const usd = (amount: number) => ({ currency: 'USD', amount });

/** A plan with every part of the language allowed and no money rounding rule. */
function plan(typeId: string, src: string): Plan {
  const parsed = parseFormula(src);
  if (!parsed.ok) throw new Error(`${src}: ${JSON.stringify(parsed.issues)}`);
  const r = checkFormula(parsed.ast, formulaEnv(schema, typeId), {
    allow: { volatile: true, cross: true, rollup: true },
  });
  if (!r.ok) throw new Error(`${src}: ${JSON.stringify(r.issues)}`);
  return r.plan;
}

const utcDay = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const base = (today = utcDay(0)): FormulaBase => ({
  now: new Date(),
  today,
  timeZone: 'UTC',
  userId: null,
  currencyDigits,
});

/** A value in a comparable form: decimals as plain text, money as `<amount> <code>`. */
function show(v: FValue | null): unknown {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(show);
  if ('currency' in v) return `${plain(v.amount)} ${v.currency}`;
  if ('ms' in v) return `${plain(v.ms)} ms`;
  return plain(v);
}
const shown = (results: RecordResult[]) =>
  results.map((r) => ({
    value: show(r.value),
    ...(r.error === undefined ? {} : { error: r.error }),
    partial: r.partial,
  }));

/** The store calls made through the wrapper, by method. */
type Calls = Record<keyof RecordStore, number>;
function counting(store: RecordStore): { store: RecordStore; calls: Calls } {
  const calls = {} as Calls;
  const wrapped = {} as Record<string, unknown>;
  for (const name of Object.keys(store) as (keyof RecordStore)[]) {
    calls[name] = 0;
    const fn = store[name] as (...args: unknown[]) => unknown;
    wrapped[name] = (...args: unknown[]) => {
      calls[name]++;
      return fn(...args);
    };
  }
  return { store: wrapped as unknown as RecordStore, calls };
}

const ALLOW = { allow: true };
const readAll = (more: Partial<TypePolicy> = {}): TypePolicy => ({
  read: ALLOW,
  create: ALLOW,
  update: ALLOW,
  delete: ALLOW,
  hidden: [],
  readonly: [],
  ...more,
});

describe.each(STORAGES)('loading formula needs with %s related records', (storage) => {
  const S = sampleType(storage);
  const ref = idOf(S, 'reference');
  const sKey = S.key;
  let tenant: TestTenant;
  let db: TenantDb;
  let store: RecordStore;

  async function insertAll(typeId: string, list: Values[]): Promise<RecordRow[]> {
    const out: RecordRow[] = [];
    for (let i = 0; i < list.length; i += 25) {
      const part = list.slice(i, i + 25);
      out.push(...(await Promise.all(part.map((v) => insertRawRecord(db, typeId, v)))));
    }
    return out;
  }
  const child = (parent: RecordRow, values: Record<string, unknown>): Values =>
    byKey(S, { ...values, reference: parent.id });
  const storeWith = (policy: AccessPolicy) => createRecordStore({ db, schema, policy, actor });
  const run = (
    rows: RecordRow[],
    src: string,
    opts: { store?: RecordStore; policy?: AccessPolicy; today?: string } = {},
  ) =>
    evalOnRecords(opts.store ?? store, J.id, rows, plan(J.id, src), base(opts.today), {
      schema,
      ...(opts.policy === undefined ? {} : { policy: opts.policy }),
    });

  // Via: `rows[i]` (type S) -> `mids[i]` (J) -> `grands[i]` (J).
  let grands: RecordRow[];
  let mids: RecordRow[];
  let rows: RecordRow[];
  let hiddenMid: RecordRow;
  let toHidden: RecordRow;
  // Rollups: parents (J) with children (S) pointing at them.
  let counted: RecordRow[];
  let a: RecordRow;
  let b: RecordRow;
  let c: RecordRow;
  let dated: RecordRow;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
    store = storeWith(systemPolicy());
    const n = Array.from({ length: 50 }, (_, i) => i);

    grands = await insertAll(
      J.id,
      n.map((i) => byKey(J, { text: `g${i}`, number: i })),
    );
    mids = await insertAll(
      J.id,
      n.map((i) => byKey(J, { text: `m${i}`, number: i, reference: grands[i]?.id })),
    );
    rows = await insertAll(
      S.id,
      n.map((i) => byKey(S, { text: `r${i}`, reference: mids[i]?.id })),
    );
    // A record that a read rule `number >= 0` leaves out, and a row pointing at it.
    hiddenMid = await insertRawRecord(db, J.id, byKey(J, { text: 'secret', number: -1 }));
    toHidden = await insertRawRecord(db, S.id, byKey(S, { reference: hiddenMid.id }));

    counted = await insertAll(
      J.id,
      n.map((i) => byKey(J, { text: `p${i}` })),
    );
    await insertAll(
      S.id,
      counted.flatMap((p, i) => [
        child(p, { number: i, money: eur(i * 100), date: '2026-02-01' }),
        child(p, { number: i + 1, money: eur(1), date: '2026-02-02' }),
      ]),
    );

    [a, b, c, dated] = await insertAll(J.id, [
      byKey(J, { text: 'a' }),
      byKey(J, { text: 'b' }),
      byKey(J, { text: 'c' }),
      byKey(J, { text: 'dated' }),
    ]);
    if (!a || !b || !c || !dated) throw new Error('parents not inserted');
    await insertAll(S.id, [
      child(a, {
        number: 1,
        money: eur(100),
        date: '2026-01-05',
        date_time: '2026-01-05T10:00:00.000Z',
      }),
      child(a, { number: 4, money: eur(300), date: '2026-03-01' }),
      child(a, { money: eur(50) }),
      child(b, { number: 2.5, money: usd(10) }),
      child(b, { number: 3, money: eur(20) }),
      child(dated, { date: utcDay(0) }),
      child(dated, { date: utcDay(1) }),
    ]);
  }, 120_000);
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  describe('via paths', () => {
    it('reads one hop and two hops of every row', async () => {
      const own = rows.slice(0, 3);
      const one = await evalOnRecords(store, S.id, own, plan(S.id, 'reference.text'), base(), {
        schema,
      });
      expect(shown(one)).toEqual([
        { value: 'm0', partial: false },
        { value: 'm1', partial: false },
        { value: 'm2', partial: false },
      ]);
      const two = plan(S.id, 'reference.reference.number + reference.number');
      expect(shown(await evalOnRecords(store, S.id, own, two, base(), { schema }))).toEqual([
        { value: '0', partial: false },
        { value: '2', partial: false },
        { value: '4', partial: false },
      ]);
    });

    it('marks a row whose reference names a record the reader may not read', async () => {
      const policy: AccessPolicy = {
        // The J entry is written last: with `json` related records S and J are one type.
        types: {
          [S.id]: readAll(),
          [J.id]: readAll({
            read: {
              allow: true,
              when: {
                v: 1,
                root: { op: 'gte', left: { field: idOf(J, 'number') }, right: { value: 0 } },
              },
            },
          }),
        },
      };
      const limited = storeWith(policy);
      const p = plan(S.id, 'reference.text');
      const own = [rows[0] as RecordRow, toHidden, rows[1] as RecordRow];
      // Without the policy only the missing record marks its row.
      expect(shown(await evalOnRecords(limited, S.id, own, p, base(), { schema }))).toEqual([
        { value: 'm0', partial: false },
        { value: null, partial: true },
        { value: 'm1', partial: false },
      ]);
      // With it, a read rule with `when` on the target type marks every row that reached it.
      expect(shown(await evalOnRecords(limited, S.id, own, p, base(), { schema, policy }))).toEqual(
        [
          { value: 'm0', partial: true },
          { value: null, partial: true },
          { value: 'm1', partial: true },
        ],
      );
    });

    it('leaves a hidden field of the target empty and partial', async () => {
      const policy: AccessPolicy = {
        types: { [S.id]: readAll(), [J.id]: readAll({ hidden: [idOf(J, 'text')] }) },
      };
      const limited = storeWith(policy);
      const own = rows.slice(0, 2);
      const p = plan(S.id, 'reference.text');
      expect(shown(await evalOnRecords(limited, S.id, own, p, base(), { schema, policy }))).toEqual(
        [
          { value: null, partial: true },
          { value: null, partial: true },
        ],
      );
      // A row without a reference has nothing left out.
      const none = await insertRawRecord(db, S.id, byKey(S, { text: 'alone' }));
      const loaded = await loadNeeds(limited, S.id, [none], p.needs, { schema, policy });
      expect(loaded.rows[0]?.partial).toBe(false);
    });
  });

  describe('rollups', () => {
    const cases: [string, unknown[]][] = [
      [`COUNT(${sKey})`, ['3', '2', '0']],
      [`COUNT(${sKey}.number)`, ['2', '2', '0']],
      [`COUNT(${sKey} WHERE number > 1)`, ['1', '2', '0']],
      [`SUM(${sKey}.number)`, ['5', '5.5', '0']],
      [`SUM(${sKey}.money)`, ['4.5 EUR', 'currency_mix', null]],
      [`AVG(${sKey}.number)`, ['2.5', '2.75', null]],
      [`AVG(${sKey}.money)`, ['1.5 EUR', 'currency_mix', null]],
      [`MIN(${sKey}.number)`, ['1', '2.5', null]],
      [`MAX(${sKey}.number)`, ['4', '3', null]],
      [`MIN(${sKey}.money)`, ['0.5 EUR', 'currency_mix', null]],
      [`MAX(${sKey}.money)`, ['3 EUR', 'currency_mix', null]],
      [`MIN(${sKey}.date)`, ['2026-01-05', null, null]],
      [`MAX(${sKey}.date)`, ['2026-03-01', null, null]],
      [`MAX(${sKey}.date_time)`, ['2026-01-05T10:00:00.000Z', null, null]],
    ];
    it.each(cases)('%s', async (src, expected) => {
      const results = await run([a, b, c], src);
      expect(results.map((r) => (r.error === undefined ? show(r.value) : r.error))).toEqual(
        expected,
      );
      expect(results.every((r) => !r.partial)).toBe(true);
    });

    it('counts WHERE date < TODAY() by base.today, not by the UTC date', async () => {
      const src = `COUNT(${sKey} WHERE date < TODAY())`;
      expect(shown(await run([dated], src, { today: utcDay(2) }))).toEqual([
        { value: '2', partial: false },
      ]);
      expect(shown(await run([dated], src, { today: utcDay(0) }))).toEqual([
        { value: '0', partial: false },
      ]);
      // `loadNeeds` takes the scope as an option.
      const p = plan(J.id, src);
      const loaded = await loadNeeds(store, J.id, [dated], p.needs, {
        schema,
        scope: { today: utcDay(1) },
      });
      expect(show(loaded.rows[0]?.rollups.get((p.needs[0] as { key: string }).key) as FValue)).toBe(
        '1',
      );
    });

    it('loads a WHERE of 100 conjuncts without a filter error', async () => {
      const where = Array.from({ length: 100 }, () => 'number > 0').join(' AND ');
      const p = plan(J.id, `COUNT(${sKey} WHERE ${where})`);
      const need = p.needs[0] as Extract<Need, { k: 'rollup' }>;
      expect((need.where as { root: { args: unknown[] } }).root.args).toHaveLength(100);
      expect(shown(await run([a, b, c], `COUNT(${sKey} WHERE ${where})`))).toEqual([
        { value: '2', partial: false },
        { value: '2', partial: false },
        { value: '0', partial: false },
      ]);
      expect(shown(await run([a, b, c], `AVG(${sKey}.number WHERE ${where})`))).toEqual([
        { value: '2.5', partial: false },
        { value: '2.75', partial: false },
        { value: null, partial: false },
      ]);
    });

    it('reads records when the value test would push a WHERE past the condition limits', async () => {
      // 198 nodes: the most a `Need.where` holds; with "reference in ids" and "has a value" the
      // filter would have 202, so COUNT and AVG of a field read the records instead.
      const gt = (): ExprNode => ({
        op: 'gt',
        left: { field: idOf(S, 'number') },
        right: { value: 0 },
      });
      const where = {
        v: 1,
        root: {
          op: 'or',
          args: [
            { op: 'and', args: Array.from({ length: 99 }, gt) },
            { op: 'and', args: Array.from({ length: 96 }, gt) },
          ],
        },
      };
      const counted = counting(store);
      const needs: Need[] = ['COUNT', 'AVG'].map((fn) => {
        const node = { fn, typeId: S.id, fieldId: ref, measure: idOf(S, 'number'), where };
        return { k: 'rollup', key: rollupKey(node), ...node };
      });
      const loaded = await loadNeeds(counted.store, J.id, [a, b, c], needs, { schema });
      const values = (key: string) =>
        loaded.rows.map((r) => show(r.rollups.get(key) as FValue | null));
      expect(values((needs[0] as { key: string }).key)).toEqual(['2', '2', '0']);
      expect(values((needs[1] as { key: string }).key)).toEqual(['2.5', '2.75', null]);
      expect(counted.calls.totals).toBe(0);
      expect(counted.calls.list).toBe(2);
      expect(loaded.rows.every((r) => !r.partial)).toBe(true);
    });
  });

  describe('store calls', () => {
    const plans: [string, string, string, Partial<Calls>][] = [
      ['one via hop', 'S', 'reference.text', { getMany: 1 }],
      ['two via hops', 'S', 'reference.reference.text', { getMany: 2 }],
      ['two paths sharing a hop', 'S', 'reference.text & reference.reference.text', { getMany: 2 }],
      ['COUNT', 'J', `COUNT(${sKey} WHERE number > 0)`, { totals: 1 }],
      ['SUM', 'J', `SUM(${sKey}.money)`, { totals: 1 }],
      ['AVG', 'J', `AVG(${sKey}.number)`, { totals: 1 }],
      ['MIN', 'J', `MIN(${sKey}.number)`, { list: 1 }],
      ['MAX', 'J', `MAX(${sKey}.date)`, { list: 1 }],
      ['MIN of money', 'J', `MIN(${sKey}.money)`, { list: 1 }],
    ];
    it.each(plans)('%s costs the same on 1, 10 and 50 rows', async (_, on, src, expected) => {
      const typeId = on === 'S' ? S.id : J.id;
      const own = on === 'S' ? rows : counted;
      const p = plan(typeId, src);
      const seen: Calls[] = [];
      for (const n of [1, 10, 50]) {
        const c = counting(store);
        const results = await evalOnRecords(c.store, typeId, own.slice(0, n), p, base(), {
          schema,
        });
        expect(results).toHaveLength(n);
        expect(results.every((r) => r.error === undefined && r.value !== null)).toBe(true);
        seen.push(c.calls);
      }
      const want = {
        list: 0,
        get: 0,
        totals: 0,
        labels: 0,
        getMany: 0,
        create: 0,
        update: 0,
        remove: 0,
        history: 0,
        computed: 0,
        recompute: 0,
        allows: 0,
        ...expected,
      };
      for (const calls of seen) expect(calls).toEqual(want);
    });
  });

  describe('restricted readers', () => {
    const number = () => idOf(S, 'number');
    const cases: [string, () => AccessPolicy, string[]][] = [
      [
        'source type unreadable',
        () => ({ types: {} }),
        [`COUNT(${sKey})`, `SUM(${sKey}.number)`, `AVG(${sKey}.money)`, `MIN(${sKey}.number)`],
      ],
      [
        'hidden measure',
        () => ({ types: { [S.id]: readAll({ hidden: [number()] }) } }),
        [
          `SUM(${sKey}.number)`,
          `AVG(${sKey}.number)`,
          `MAX(${sKey}.number)`,
          `COUNT(${sKey}.number)`,
        ],
      ],
      [
        // Money MIN and MAX read records: a row without the hidden field must not read as no value.
        'hidden money measure',
        () => ({ types: { [S.id]: readAll({ hidden: [idOf(S, 'money')] }) } }),
        [`MIN(${sKey}.money)`, `MAX(${sKey}.money)`],
      ],
      [
        'hidden reference field',
        () => ({ types: { [S.id]: readAll({ hidden: [ref] }) } }),
        [`COUNT(${sKey})`, `SUM(${sKey}.money)`, `MIN(${sKey}.date)`],
      ],
      [
        'hidden WHERE field',
        () => ({ types: { [S.id]: readAll({ hidden: [number()] }) } }),
        [`COUNT(${sKey} WHERE number > 1)`, `SUM(${sKey}.money WHERE number > 1)`],
      ],
    ];
    it.each(cases)('%s: empty and partial on every row', async (_, policyOf, sources) => {
      const policy = policyOf();
      const limited = storeWith(policy);
      for (const src of sources) {
        for (const opts of [{ store: limited }, { store: limited, policy }]) {
          expect(shown(await run([a, b, c], src, opts)), src).toEqual([
            { value: null, partial: true },
            { value: null, partial: true },
            { value: null, partial: true },
          ]);
        }
      }
    });

    it('leaves a hidden measure empty and partial when a WHERE at its limits reads records', async () => {
      // 198 nodes over `number`, as in "reads records when the value test would push ...": AVG
      // and COUNT of the hidden `money` field read records instead of `totals`.
      const gt = (): ExprNode => ({ op: 'gt', left: { field: number() }, right: { value: 0 } });
      const where = {
        v: 1,
        root: {
          op: 'or',
          args: [
            { op: 'and', args: Array.from({ length: 99 }, gt) },
            { op: 'and', args: Array.from({ length: 96 }, gt) },
          ],
        },
      };
      const needs: Need[] = ['COUNT', 'AVG'].map((fn) => {
        const node = { fn, typeId: S.id, fieldId: ref, measure: idOf(S, 'money'), where };
        return { k: 'rollup', key: rollupKey(node), ...node };
      });
      const limited = storeWith({ types: { [S.id]: readAll({ hidden: [idOf(S, 'money')] }) } });
      const counted = counting(limited);
      const loaded = await loadNeeds(counted.store, J.id, [a, b, c], needs, { schema });
      expect(counted.calls.totals).toBe(0);
      for (const need of needs) {
        const key = (need as { key: string }).key;
        expect(loaded.rows.map((r) => r.rollups.get(key))).toEqual([null, null, null]);
      }
      expect(loaded.rows.every((r) => r.partial)).toBe(true);
    });

    it('marks a rollup partial when the source type is read with a condition', async () => {
      const policy: AccessPolicy = {
        types: {
          [S.id]: readAll({
            read: { allow: true, when: { v: 1, root: { op: 'empty', arg: { field: 'ownerId' } } } },
          }),
        },
      };
      const limited = storeWith(policy);
      expect(shown(await run([a, c], `COUNT(${sKey})`, { store: limited, policy }))).toEqual([
        { value: '3', partial: true },
        { value: '0', partial: true },
      ]);
      expect(shown(await run([a, c], `COUNT(${sKey})`, { store: limited }))).toEqual([
        { value: '3', partial: false },
        { value: '0', partial: false },
      ]);
    });

    it('treats a read rule with link rules (`via`) as conditional (design part 12, 2.10)', async () => {
      // A rule with `via` always has `when`; `conditional` needs nothing more to mark the rows.
      // The store reads everything here, so only the policy given to the loader differs.
      const viaPolicy: AccessPolicy = {
        types: {
          [S.id]: readAll({
            read: {
              allow: true,
              when: { v: 1, root: { op: 'or', args: [] } },
              via: [{ field: ref }],
            },
          }),
        },
      };
      const open = storeWith(systemPolicy());
      expect(
        shown(await run([a, c], `COUNT(${sKey})`, { store: open, policy: viaPolicy })),
      ).toEqual([
        { value: '3', partial: true },
        { value: '0', partial: true },
      ]);
      expect(shown(await run([a, c], `COUNT(${sKey})`, { store: open }))).toEqual([
        { value: '3', partial: false },
        { value: '0', partial: false },
      ]);
    });
  });

  describe('more than 2,000 related records', () => {
    let big: RecordRow;
    let late: RecordRow;
    beforeAll(async () => {
      [big, late] = await insertAll(J.id, [byKey(J, { text: 'big' }), byKey(J, { text: 'late' })]);
      if (!big || !late) throw new Error('parents not inserted');
      const many = Array.from({ length: 2001 }, () => child(big, { number: 1, money: eur(5) }));
      await insertAll(S.id, [...many, child(late, { number: 7, money: eur(9) })]);
    }, 300_000);

    it('gives MIN and MAX empty and partial for a row still open after 2,000 records', async () => {
      const c = counting(store);
      // Sorted ascending, `late` comes after the 2,001 records of `big`.
      expect(shown(await run([big, late], `MIN(${sKey}.number)`, { store: c.store }))).toEqual([
        { value: '1', partial: false },
        { value: null, partial: true },
      ]);
      expect(c.calls.list).toBe(10);
      // Descending, `late` comes first and `big` right after: both are found on the first page.
      expect(shown(await run([big, late], `MAX(${sKey}.number)`))).toEqual([
        { value: '1', partial: false },
        { value: '7', partial: false },
      ]);
      // Money reads every page: past 2,000 records nothing is known.
      for (const fn of ['MIN', 'MAX']) {
        expect(shown(await run([big, late], `${fn}(${sKey}.money)`))).toEqual([
          { value: null, partial: true },
          { value: null, partial: true },
        ]);
      }
      // `totals` has no such bound.
      expect(shown(await run([big, late], `COUNT(${sKey})`))).toEqual([
        { value: '2001', partial: false },
        { value: '1', partial: false },
      ]);
    }, 120_000);
  });
});
