// TS10BS13a: what the index of each kind of a generated table is good for under forced row security,
// read from the plans PostgreSQL makes. It checks the policy of a table first, so a comparison is the
// condition of an index only when its functions are leakproof; the name of the index in a plan does
// not tell (docs/DECISIONS.md, TS10B plan). Asked as `erp_client`, which neither owns the table nor
// bypasses row security, with no kind of scan switched off. On one scratch database of this file.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SqlRunner } from '../../src/contract.ts';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import { fieldColumn, type TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { withConn } from '../../src/testing.ts';
import {
  asMovedTenant,
  deleteMovedTenants,
  ensureMoved,
  movedTenant,
  type ScratchTenantDatabase,
  scratchTenantDatabase,
  seedPlanned,
} from './support.ts';

let scratch: ScratchTenantDatabase | undefined;
const db = (): ScratchTenantDatabase => scratch as ScratchTenantDatabase;
const tenants: string[] = [];

const FIELDS = {
  url: { fieldId: newId(), kind: 'text', text: true, indexed: true },
  status: { fieldId: newId(), kind: 'text', text: true, indexed: true },
  amount: { fieldId: newId(), kind: 'numeric', text: false, indexed: true },
  price: { fieldId: newId(), kind: 'money', text: false, indexed: true },
  day: { fieldId: newId(), kind: 'date', text: false, indexed: true },
  moment: { fieldId: newId(), kind: 'timestamptz', text: false, indexed: true },
  owner: { fieldId: newId(), kind: 'uuid', text: false, indexed: true },
} as const satisfies Record<string, TypeTablePlan['columns'][number]>;
type FieldName = keyof typeof FIELDS;
const PLAN: TypeTablePlan = { v: 1, typeId: newId(), columns: Object.values(FIELDS) };
const f = (name: FieldName): string => `i."${fieldColumn(FIELDS[name].fieldId)}"`;
const currency = `i."${fieldColumn(FIELDS.price.fieldId)}_currency"`;
/** As a plan names the column. */
const bare = (name: FieldName): string => fieldColumn(FIELDS[name].fieldId);

const RECORDS = 20_000;
const OTHERS = 1000;
let table = '';
let own = '';
let other = '';

/** One record; `null` where it has no value. Texts are ASCII, so their order is that of the bytes. */
interface Values {
  id: string;
  url: string;
  status: string | null;
  amount: number | null;
  price: number | null;
  currency: string | null;
  day: string | null;
  moment: string | null;
  owner: string | null;
}
const OWNERS = Array.from({ length: 5000 }, () => newId());
const URLS = Array.from(
  { length: RECORDS },
  (_, n) => `https://example.test/${randomBytes(16).toString('hex')}/${n}`,
);
const dayOf = (n: number) => new Date(Date.UTC(2020, 0, 1 + (n % 2000))).toISOString().slice(0, 10);
const momentOf = (n: number) => new Date(Date.UTC(2020, 0, 1, 0, n)).toISOString();
/** The values of record `n`, the same in both tenants: amounts are 20,000 different ones, mixed. */
const valuesOf = (n: number): Values => ({
  id: newId(),
  url: URLS[n] as string,
  status: `opt-${n % 5}`,
  amount: ((n * 7919) % RECORDS) + 0.25,
  price: ((n * 7919) % RECORDS) * 100,
  currency: n % 3 === 0 ? 'USD' : 'EUR',
  day: dayOf(n),
  moment: momentOf(n),
  owner: OWNERS[n % OWNERS.length] as string,
});
const textAlone = (length: number): Values => ({
  id: newId(),
  url: randomBytes(length).toString('base64url').slice(0, length),
  status: null,
  amount: null,
  price: null,
  currency: null,
  day: null,
  moment: null,
  owner: null,
});
const AT_LIMIT = textAlone(500);
const ABOVE_LIMIT = textAlone(501);
const OWN = [...Array.from({ length: RECORDS }, (_, n) => valuesOf(n)), AT_LIMIT, ABOVE_LIMIT];
const OTHER = Array.from({ length: OTHERS }, (_, n) => valuesOf(n));

/** The records of `tenantId` in the table, each with 416 characters in `extra`. */
async function insertRecords(tenantId: string, records: readonly Values[]): Promise<void> {
  const columns = [bare('url'), bare('status'), bare('amount'), bare('price')];
  columns.push(`${bare('price')}_currency`, bare('day'), bare('moment'), bare('owner'));
  await asMovedTenant(
    tenantId,
    async (c) => {
      for (let k = 0; k < records.length; k += 5000) {
        await c.query(
          `insert into tenant."${table}" (tenant_id, type_id, id, extra, ${columns.join(', ')})
           select $1::uuid, $2::uuid, v.id, jsonb_build_object('note', repeat(md5(v.url), 13)),
                  v.url, v.status, v.amount, v.price, v.currency, v.day, v.moment, v.owner
             from jsonb_to_recordset($3::jsonb) as v (id uuid, url text, status text, amount numeric,
                  price bigint, currency text, day date, moment timestamptz, owner uuid)`,
          [tenantId, PLAN.typeId, JSON.stringify(records.slice(k, k + 5000))],
        );
      }
      // The shared index of a `split` tenant keeps every indexed kind but money.
      for (const [name, column, value] of [
        ['url', 'v_text', `left(${f('url')}, 200)`],
        ['status', 'v_text', f('status')],
        ['amount', 'v_num', f('amount')],
        ['day', 'v_date', f('day')],
        ['moment', 'v_time', f('moment')],
        ['owner', 'v_id', f('owner')],
      ] as const) {
        await c.query(
          `insert into tenant.record_index_v2 (tenant_id, type_id, record_id, field_id, ${column})
           select i.tenant_id, i.type_id, i.id, $1::uuid, ${value} from tenant."${table}" i
            where ${f(name)} is not null`,
          [FIELDS[name].fieldId],
        );
      }
    },
    db().target,
    db().env,
  );
}

/** As `erp_client` on the scratch database, with `tenantId` set for the session, or none. */
const asClient = <T>(tenantId: string | null, fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn(
    'client',
    db().target,
    async (c) => {
      if (tenantId !== null) {
        await c.query("select set_config('app.tenant_id', $1, false)", [tenantId]);
      }
      return fn(c);
    },
    db().env,
  );

/** A statement over the generated table; `$1` is the tenant, `$2` the type. */
const over = (match: string, tail = 'limit 20001'): string =>
  `select i.id::text as id from tenant."${table}" i
    where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.deleted_at is null
      and ${match} ${tail}`;
/** The same over the shared index; `$3` is the field. */
const shared = (match: string, tail = 'limit 20001'): string =>
  `select i.record_id::text as id from tenant.record_index_v2 i
    where i.tenant_id = $1::uuid and i.type_id = $2::uuid and i.field_id = $3::uuid
      and ${match} ${tail}`;
/** A list of values as the record store writes it. */
const each = (value: string): string =>
  `any(array(select ${value} from jsonb_array_elements_text($3::jsonb) e(v)))`;

interface Node {
  'Node Type': string;
  'Index Name'?: string;
  'Index Cond'?: string;
  'Heap Fetches'?: number;
  Filter?: string;
  Plans?: Node[];
}
interface Scan {
  /** The kinds of the nodes that read the table or an index of it. */
  nodes: string[];
  index: string[];
  cond: string;
  filter: string;
  heapFetches: number | undefined;
}
/** How PostgreSQL reads the records of `statement`: the scans of its plan, together. */
async function scanOf(
  c: SqlRunner,
  statement: string,
  params: unknown[],
  options = 'format json',
): Promise<Scan> {
  const [row] = await c.query(`explain (${options}) ${statement}`, params);
  const [{ Plan }] = Object.values(row as object)[0] as [{ Plan: Node }];
  const all: Node[] = [];
  const walk = (node: Node): void => {
    // Not the function that takes the list of values apart.
    if (/Scan$/.test(node['Node Type']) && node['Node Type'] !== 'Function Scan') all.push(node);
    for (const inner of node.Plans ?? []) walk(inner);
  };
  walk(Plan);
  return {
    nodes: all.map((node) => node['Node Type']),
    index: all.flatMap((node) => node['Index Name'] ?? []),
    cond: all.map((node) => node['Index Cond'] ?? '').join(' '),
    filter: all.map((node) => node.Filter ?? '').join(' '),
    heapFetches: all[0]?.['Heap Fetches'],
  };
}
const idsOf = async (c: SqlRunner, statement: string, params: unknown[]): Promise<string[]> =>
  (await c.query<{ id: string }>(statement, params)).map((r) => r.id);
/** The records `keep` takes, by id, in no order. */
const idsIn = (records: readonly Values[], keep: (v: Values) => boolean): string[] =>
  records
    .filter(keep)
    .map((v) => v.id)
    .sort();
const escaped = (text: string): string => text.replace(/[()]/g, '\\$&');
/** A comparison of `value` (as a plan writes it) with one of the operators. */
const compares = (value: string, operators: string): RegExp =>
  new RegExp(`${escaped(value)}\\)?(::text)?( COLLATE "C")?\\)? (${operators}) `);

const MD5 = `md5(${f('url')}) = md5($3::text) and ${f('url')} = $3::text`;
const MD5_IN = `md5(${f('url')}) = ${each('md5(v)')} and ${f('url')} = ${each('v')}`;
const whole = (name: 'url' | 'status', compared: string): string =>
  `500 >= length(${f(name)}) and ${f(name)} collate "C" ${compared}`;
const inEuro = `${currency} collate "C" = 'EUR'`;

beforeAll(async () => {
  await ensureMoved();
  scratch = await scratchTenantDatabase('erp_t10a_use_');
  own = await movedTenant(db().id);
  other = await movedTenant(db().id);
  tenants.push(own, other);
  table = await seedPlanned(own, PLAN, db().target, db().env);
  expect(
    await applyGeneratedMigrations({
      env: db().env,
      tenantIds: [own],
      log: () => {},
      retryPauseMs: 50,
    }),
  ).toEqual({ applied: [`g_${table}_create_1`], failed: [] });
  // Both in one table, which only its policy keeps apart.
  await insertRecords(own, OWN);
  await insertRecords(other, OTHER);
  await withConn(
    'migrator',
    db().target,
    async (c) => {
      // The local server commits without waiting for its log, and a vacuum takes no row for visible to
      // all whose commit is not in the log yet: a commit that waits, after the rows, brings theirs too.
      await c.query('set synchronous_commit = on');
      await c.query(`analyze tenant."${table}"`);
      await c.query(`vacuum (analyze) tenant."${table}"`);
      await c.query('vacuum (analyze) tenant.record_index_v2');
    },
    db().env,
  );
}, 180_000);

afterAll(async () => {
  await deleteMovedTenants(tenants);
  await scratch?.drop();
}, 60_000);

describe('the indexes of a generated table, asked by the app role', () => {
  it('the role that asks is erp_client: neither the owner nor above row security, which is forced', async () => {
    const [row] = await asClient(own, (c) =>
      c.query(
        `select current_user::text as role, r.rolsuper as super, r.rolbypassrls as bypass,
                pg_has_role(current_user, c.relowner, 'member') as owns,
                c.relrowsecurity as rls, c.relforcerowsecurity as forced
           from pg_class c, pg_roles r
          where c.oid = ('tenant.' || $1)::regclass and r.rolname = current_user`,
        [table],
      ),
    );
    expect(row).toEqual({
      role: 'erp_client',
      super: false,
      bypass: false,
      owns: false,
      rls: true,
      forced: true,
    });
  });

  it('under forced row security the value is an index condition for every kind but a number', async () => {
    const [one, two] = [OWN[7], OWN[4711]] as [Values, Values];
    const lookups: {
      index: string;
      match: string;
      params: unknown[];
      /** What the plan compares in the condition of the index. */
      value: string;
      operators: string;
      found: string[];
    }[] = [
      {
        index: 'i1',
        match: MD5,
        params: [one.url],
        value: `md5(${bare('url')})`,
        operators: '=',
        found: [one.id],
      },
      {
        index: 'i1',
        match: MD5_IN,
        params: [JSON.stringify([one.url, two.url, 'x'])],
        value: `md5(${bare('url')})`,
        operators: '=',
        found: [one.id, two.id],
      },
      {
        index: 'i1u',
        match: whole('url', '= $3::text'),
        params: [one.url],
        value: bare('url'),
        operators: '=',
        found: [one.id],
      },
      {
        index: 'i1u',
        match: whole('url', `= ${each('v')}`),
        params: [JSON.stringify([one.url, two.url, 'x'])],
        value: bare('url'),
        operators: '=',
        found: [one.id, two.id],
      },
      {
        index: 'i2u',
        match: whole('status', '= $3::text'),
        params: ['opt-1'],
        value: bare('status'),
        operators: '=',
        found: idsIn(OWN, (v) => v.status === 'opt-1'),
      },
      {
        index: 'i2u',
        match: whole('status', `= ${each('v')}`),
        params: [JSON.stringify(['opt-1', 'opt-3'])],
        value: bare('status'),
        operators: '=',
        found: idsIn(OWN, (v) => v.status === 'opt-1' || v.status === 'opt-3'),
      },
      {
        index: 'i4',
        match: `${inEuro} and ${f('price')} = $3::bigint`,
        params: [one.price],
        value: bare('price'),
        operators: '=',
        found: [one.id],
      },
      {
        index: 'i4',
        match: `${inEuro} and ${f('price')} >= $3::bigint`,
        params: [1_990_000],
        value: bare('price'),
        operators: '>=',
        found: idsIn(OWN, (v) => v.currency === 'EUR' && Number(v.price) >= 1_990_000),
      },
      {
        index: 'i5',
        match: `${f('day')} is not null and ${f('day')} >= $3::date`,
        params: [dayOf(1980)],
        value: bare('day'),
        operators: '>=',
        found: idsIn(OWN, (v) => v.day !== null && v.day >= dayOf(1980)),
      },
      {
        index: 'i6',
        match: `${f('moment')} is not null and ${f('moment')} < $3::timestamptz`,
        params: [momentOf(300)],
        value: bare('moment'),
        operators: '<',
        found: idsIn(OWN, (v) => v.moment !== null && v.moment < momentOf(300)),
      },
      {
        index: 'i7',
        match: `${f('owner')} = $3::uuid`,
        params: [one.owner],
        value: bare('owner'),
        operators: '=',
        found: idsIn(OWN, (v) => v.owner === one.owner),
      },
    ];
    expect(one.currency).toBe('EUR');
    await asClient(own, async (c) => {
      for (const { index, match, params, value, operators, found } of lookups) {
        const all = [own, PLAN.typeId, ...params];
        const scan = await scanOf(c, over(match), all);
        expect(scan.index, match).toEqual([`${table}_${index}`]);
        expect(scan.cond, match).toMatch(compares(value, operators));
        // Nothing is left to compare on each entry; behind an md5 only the value itself, on the row.
        if (index === 'i1') expect(scan.filter).toMatch(compares(bare('url'), '='));
        else expect(scan.filter.trim(), match).toBe('');
        expect((await idsOf(c, over(match), all)).sort(), match).toEqual([...found].sort());
      }
      const money = await scanOf(c, over(`${inEuro} and ${f('price')} = $3::bigint`), [
        own,
        PLAN.typeId,
        one.price,
      ]);
      expect(money.cond).toMatch(compares(`${bare('price')}_currency`, '='));
    });
  });

  it('a text that many records share is read from the index alone', async () => {
    const found = idsIn(OWN, (v) => v.status === 'opt-2');
    expect(found).toHaveLength(RECORDS / 5);
    await asClient(own, async (c) => {
      for (const [compared, value] of [
        ['= $3::text', 'opt-2'],
        [`= ${each('v')}`, JSON.stringify(['opt-2'])],
      ] as const) {
        const statement = over(whole('status', compared));
        const params = [own, PLAN.typeId, value];
        const scan = await scanOf(c, statement, params, 'analyze, format json');
        expect(scan.nodes).toEqual(['Index Only Scan']);
        expect(scan.index).toEqual([`${table}_i2u`]);
        expect(scan.cond).toMatch(compares(bare('status'), '='));
        expect(scan.heapFetches).toBe(0);
        expect((await idsOf(c, statement, params)).sort()).toEqual(found);
      }
    });
  });

  it('a text of 500 and one of 501 characters are each found through their index', async () => {
    expect([AT_LIMIT.url.length, ABOVE_LIMIT.url.length]).toEqual([500, 501]);
    const byValue = over(whole('url', '= $3::text'));
    await asClient(own, async (c) => {
      const ask = (statement: string, record: Values) =>
        idsOf(c, statement, [own, PLAN.typeId, record.url]);
      expect(await ask(byValue, AT_LIMIT)).toEqual([AT_LIMIT.id]);
      expect(await ask(over(MD5), ABOVE_LIMIT)).toEqual([ABOVE_LIMIT.id]);
      // The md5 finds a text of any length, the whole value none above the limit.
      expect(await ask(over(MD5), AT_LIMIT)).toEqual([AT_LIMIT.id]);
      expect(await ask(byValue, ABOVE_LIMIT)).toEqual([]);
      const short = await scanOf(c, byValue, [own, PLAN.typeId, AT_LIMIT.url]);
      expect(short.index).toEqual([`${table}_i1u`]);
      expect(short.cond).toMatch(compares(bare('url'), '='));
      const long = await scanOf(c, over(MD5), [own, PLAN.typeId, ABOVE_LIMIT.url]);
      expect(long.index).toEqual([`${table}_i1`]);
      expect(long.cond).toMatch(compares(`md5(${bare('url')})`, '='));
    });
  });

  it('a number is read from its index in order and compared as a filter, as in the shared index', async () => {
    const partitions = (
      await withConn(
        'migrator',
        db().target,
        (c) =>
          c.query<{ name: string }>(
            `select c.relname::text as name from pg_inherits h join pg_class c on c.oid = h.inhrelid
              where h.inhparent = 'tenant.record_index_v2_v_num_idx'::regclass`,
          ),
        db().env,
      )
    ).map((r) => r.name);
    expect(partitions).toHaveLength(32);
    const amount = OWN[7]?.amount as number;
    const inOrder = (keep: (n: number) => boolean) =>
      OWN.filter((v) => v.amount !== null && keep(v.amount))
        .sort((a, b) => Number(b.amount) - Number(a.amount))
        .map((v) => v.id);
    const sorted = 'desc limit 2000';
    await asClient(own, async (c) => {
      for (const { compared, value, order, found } of [
        { compared: '=', value: amount, order: '', found: [OWN[7]?.id] },
        { compared: '>=', value: 19_900, order: '', found: inOrder((n) => n >= 19_900) },
        {
          compared: '<=',
          value: 10_000,
          order: sorted,
          found: inOrder((n) => n <= 10_000).slice(0, 2000),
        },
      ]) {
        for (const [statement, column, params, names] of [
          [
            over(
              `${f('amount')} is not null and ${f('amount')} ${compared} $3::numeric`,
              order && `order by ${f('amount')} ${order}`,
            ),
            bare('amount'),
            [own, PLAN.typeId, value],
            [`${table}_i3`],
          ],
          [
            shared(
              `i.v_num is not null and i.v_num ${compared} $4::numeric`,
              order && `order by i.v_num ${order}`,
            ),
            'v_num',
            [own, PLAN.typeId, FIELDS.amount.fieldId, value],
            partitions,
          ],
        ] as const) {
          const scan = await scanOf(c, statement, [...params]);
          expect(scan.nodes, statement).toEqual(['Index Only Scan']);
          expect(names).toContain(scan.index[0]);
          // Not leakproof: held against every entry the index hands over, never its condition.
          expect(scan.filter, statement).toMatch(compares(column, compared));
          expect(scan.cond, statement).not.toMatch(compares(column, '=|<|>|<=|>='));
          const ids = await idsOf(c, statement, [...params]);
          if (order) expect(ids).toEqual(found);
          else expect(ids.sort()).toEqual([...found].sort());
        }
      }
      // A sort alone compares nothing and takes the first entries.
      const first = await scanOf(
        c,
        over(`${f('amount')} is not null`, `order by ${f('amount')} ${sorted}`),
        [own, PLAN.typeId],
      );
      expect(first).toMatchObject({ nodes: ['Index Only Scan'], index: [`${table}_i3`] });
      expect(first.filter.trim()).toBe('');
    });
  });

  it('rows of another tenant are never found through an index', async () => {
    // Record 7 is in both tenants, with the same values.
    const both = OTHER[7] as Values;
    const { id: _own, ...ownValues } = OWN[7] as Values;
    const { id: _other, ...otherValues } = both;
    expect(ownValues).toEqual(otherValues);
    const kinds: {
      name: FieldName;
      index: string;
      /** What narrows the records to those the index has. */
      only?: string;
      value: string;
      cast: string;
      has?: (v: Values) => boolean;
    }[] = [
      {
        name: 'url',
        index: 'i1u',
        only: `500 >= length(${f('url')})`,
        value: `${f('url')} collate "C"`,
        cast: 'text',
        has: (v) => v.url.length <= 500,
      },
      {
        name: 'status',
        index: 'i2u',
        only: `500 >= length(${f('status')})`,
        value: `${f('status')} collate "C"`,
        cast: 'text',
      },
      { name: 'amount', index: 'i3', value: f('amount'), cast: 'numeric' },
      {
        name: 'price',
        index: 'i4',
        only: inEuro,
        value: f('price'),
        cast: 'bigint',
        has: (v) => v.currency === 'EUR',
      },
      { name: 'day', index: 'i5', value: f('day'), cast: 'date' },
      { name: 'moment', index: 'i6', value: f('moment'), cast: 'timestamptz' },
      { name: 'owner', index: 'i7', value: f('owner'), cast: 'uuid' },
    ];
    /** No word of a tenant in the statement: the policy alone keeps them apart. `$1` is the type. */
    const plain = (match: string, tail = ''): string =>
      `select i.id::text as id from tenant."${table}" i
        where i.type_id = $1::uuid and i.deleted_at is null and ${match} ${tail}`;
    const order = (a: string | number, b: string | number) => (a < b ? -1 : a > b ? 1 : 0);
    const cases = kinds.flatMap(({ name, index, only, value, cast, has = () => true }) => {
      const wanted = both[name] as string | number;
      const live = `${only ? `${only} and ` : ''}${value} is not null`;
      const kept = (records: readonly Values[]) =>
        records.filter((v) => v[name] !== null && has(v));
      const at = (v: Values) => v[name] as string | number;
      return [
        {
          index,
          statement: plain(`${live} and ${value} = $2::${cast}`),
          params: [PLAN.typeId, wanted],
          found: (all: readonly Values[]) => idsIn(kept(all), (v) => at(v) === wanted),
          sorted: false,
        },
        {
          index,
          statement: plain(`${live} and ${value} <= $2::${cast}`),
          params: [PLAN.typeId, wanted],
          found: (all: readonly Values[]) => idsIn(kept(all), (v) => at(v) <= wanted),
          sorted: false,
        },
        {
          index,
          statement: plain(live, `order by ${value}, i.id limit 3000`),
          params: [PLAN.typeId],
          found: (all: readonly Values[]) =>
            kept(all)
              .sort((a, b) => order(at(a), at(b)) || order(a.id, b.id))
              .slice(0, 3000)
              .map((v) => v.id),
          sorted: true,
        },
      ];
    });
    cases.push({
      index: 'i1',
      statement: plain(`md5(${f('url')}) = md5($2::text) and ${f('url')} = $2::text`),
      params: [PLAN.typeId, both.url],
      found: (all) => idsIn(all, (v) => v.url === both.url),
      sorted: false,
    });
    for (const [tenantId, records] of [
      [own, OWN],
      [other, OTHER],
    ] as const) {
      await asClient(tenantId, async (c) => {
        for (const { index, statement, params, found, sorted } of cases) {
          const expected = found(records);
          expect(expected.length).toBeGreaterThan(0);
          const ids = await idsOf(c, statement, params);
          expect(sorted ? ids : ids.sort(), statement).toEqual(expected);
          const scan = await scanOf(c, statement, params);
          expect(scan.index, statement).toEqual([`${table}_${index}`]);
          expect(scan.cond, statement).toContain('tenant_id = ');
        }
      });
    }
    for (const unset of [null, '']) {
      await asClient(unset, async (c) => {
        for (const { statement, params } of cases) {
          expect(await idsOf(c, statement, params), statement).toEqual([]);
        }
      });
    }
  });
});
