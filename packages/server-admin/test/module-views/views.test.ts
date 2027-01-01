// The first two views of the staff app (autobuild/SPEC.md Q60.26, Q60.27) beside the procedures they
// stand for: `tenants.all` beside `tenants.list`, `plans.all` beside `plans.list`. Who may ask, that
// a call leaves no row in the log of the staff, that no customer is counted, and the plan of the
// statement over 5,000 customers. In a database of this file: then nobody makes a customer between
// the two questions, and no other test gets a plan made for so many rows.
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { encodeCursor } from '@erp/records/query';
import { seedTenant, signInAs, testApp } from '@erp/server/testing';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { SCRATCH_TIMEOUT_MS } from '../../../db/test/dated/scratch.ts';
import {
  compareTwins,
  decoded,
  type Input,
  prng,
  type Statement,
} from '../../../server/test/module-views/support.ts';
import { staffApp } from '../../src/testing.ts';
import { type Colleague, colleague, onPlatform, ownDatabase, ROLES } from './support.ts';

const log = vi.hoisted(() => ({ statements: [] as { text: string; params: unknown[] }[] }));
/** Every statement on the platform's connection, also inside a transaction. */
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  const kept = <T extends import('@erp/db').SqlRunner>(runner: T): T => ({
    ...runner,
    query: (text: string, params: readonly unknown[] = []) => {
      log.statements.push({ text, params: [...params] });
      return runner.query(text, params);
    },
  });
  const authDb: typeof real.authDb = (...args) => {
    const db = real.authDb(...args);
    return { ...kept(db), transaction: (fn) => db.transaction((tx) => fn(kept(tx))) };
  };
  return { ...real, authDb };
});

const SEED = 6026;
const TENANTS = 'views.tenants.all';
const PLANS = 'views.plans.all';
const app = staffApp();
const start = ownDatabase('erp_staffviews_');

type Row = Record<string, unknown>;
let owner: Colleague;
const PLAN_KEYS = ['basis', 'basis-plus', 'basis_2', 'basis1', 'zeta', 'old'];
const STATES = ['ok', 'watch', 'bad'] as const;

beforeAll(async () => {
  await start();
  const rnd = prng(SEED);
  for (const [i, key] of PLAN_KEYS.entries()) {
    await onPlatform(
      `insert into platform.plans (key, name, description, status, public, sort, seat_min, seat_max,
         limits, billing_policy)
       values ($1, $2, '{"en":"Text"}'::jsonb, $3, $4, $5, $6, $7, '{"seats": 5}'::jsonb, $8)`,
      // Four of them share one place.
      [
        key,
        `Plan ${key}`,
        key === 'old' ? 'retired' : 'active',
        i % 2 === 0,
        i < 4 ? 7 : 7 - i,
        i,
        i % 3 === 0 ? null : i + 10,
        i === 1 ? 'default' : null,
      ],
    );
    for (const feature of ['core', 'audit.log'].slice(0, i % 3)) {
      await onPlatform('insert into platform.features (key) values ($1) on conflict do nothing', [
        feature,
      ]);
      await onPlatform(
        'insert into platform.plan_features (plan_key, feature_key) values ($1, $2)',
        [key, feature],
      );
    }
  }
  const names = ['Émile', 'émile', 'alpha', 'ALPHA', 'beta|gamma', 'Zulu', "o'x", 'ångström', '1'];
  const times = [
    '2021-03-04 05:06:07.123401+00',
    '2021-03-04 05:06:07.123402+00',
    '2021-03-04 05:06:08+00',
    '2020-01-01 00:00:00+00',
    '2022-06-01 12:00:00.5+00',
  ];
  for (let i = 0; i < 60; i++) {
    const { tenantId } = await createTestTenant({
      planKey: rnd.pick(PLAN_KEYS.slice(0, 5)),
      status: rnd.next() < 0.25 ? 'closed' : 'active',
    });
    await onPlatform(
      'update platform.tenants set name = $2, created_at = $3::timestamptz where id = $1::uuid',
      [tenantId, rnd.next() < 0.6 ? rnd.pick(names) : `Firm ${i}`, rnd.pick(times)],
    );
    if (rnd.next() < 0.7) {
      await onPlatform(
        `insert into platform.tenant_health (tenant_id, refreshed_at, state, reasons, last_active_day)
         values ($1::uuid, now(), $2, '[{"code":"inactive","value":3}]'::jsonb, '1999-01-01')`,
        [tenantId, rnd.pick(STATES)],
      );
    }
    for (const [day, metric] of [
      ['2026-01-02', 'api_calls'],
      ['2026-02-03', 'api_calls'],
      ['2026-03-04', 'api_errors'],
    ]) {
      if (rnd.next() < 0.5) {
        await onPlatform(
          'insert into platform.usage_daily (tenant_id, day, metric, value) values ($1::uuid, $2::date, $3, 1)',
          [tenantId, day, metric],
        );
      }
    }
  }
  owner = await colleague(app, 'owner');
}, SCRATCH_TIMEOUT_MS);

const tenantRows = (data: unknown) =>
  (data as { tenants: Row[] }).tenants.map((t) => ({
    id: String(t.id),
    version: undefined,
    values: {
      name: t.name,
      subdomain: t.subdomain,
      status: t.status,
      planKey: t.planKey,
      region: t.region,
      databaseId: t.databaseId,
      health: (t.health as { state: string } | null)?.state ?? null,
      createdAt: t.createdAt,
      lastActiveDay: t.lastActiveDay ?? null,
    },
  }));

const eq = (field: string, value: unknown) => ({ op: 'eq', left: { field }, right: { value } });
const ORDERS = {
  created_desc: [{ column: 'createdAt', dir: 'desc' }],
  name_asc: [{ column: 'name', dir: 'asc' }],
} as const;

/** One random question, as each of the two is asked it. */
function question(rnd: ReturnType<typeof prng>): { view: Input; twin: Input; asked: string[] } {
  const twin: Input = {};
  const args: unknown[] = [];
  const add = (name: string, values: readonly string[], chance: number) => {
    if (rnd.next() >= chance) return;
    const value = rnd.pick(values);
    twin[name] = value;
    const node = eq(name, value);
    const other = rnd.pick(['', '', 'turned', 'in', 'or', 'not ne']);
    if (other === 'turned') args.push({ op: 'eq', left: node.right, right: node.left });
    else if (other === 'in') args.push({ op: 'in', left: node.left, right: [node.right] });
    else if (other === 'or') args.push({ op: 'or', args: [node] });
    else if (other === 'not ne') args.push({ op: 'not', arg: { ...node, op: 'ne' } });
    else args.push(node);
  };
  add('status', ['active', 'closed'], 0.3);
  add('planKey', [...PLAN_KEYS, "x' or '1'='1"], 0.35);
  add('region', ['eu', 'us', 'none'], 0.2);
  add('databaseId', ['main', 'main', 'none'], 0.2);
  add('health', STATES, 0.4);
  const sort = rnd.pick([undefined, 'created_desc', 'name_asc', 'name_asc'] as const);
  if (sort) twin.sort = sort;
  const root = args.length === 1 ? args[0] : { op: 'and', args };
  return {
    twin,
    view: {
      ...(args.length > 0 && { filter: { v: 1, root } }),
      ...(sort && { sort: ORDERS[sort] }),
    },
    asked: [sort ?? 'no sort', ...Object.keys(twin).filter((name) => name !== 'sort')],
  };
}

describe('tenants.all beside tenants.list', () => {
  it(`160 random questions, page by page, seed ${SEED}`, async () => {
    const rnd = prng(SEED);
    const seen = new Map<string, number>();
    const count = (what: string) => seen.set(what, (seen.get(what) ?? 0) + 1);
    for (let round = 0; round < 160; round++) {
      const { view, twin, asked } = question(rnd);
      const limit = rnd.pick([1, 3, 10, 25, 100]);
      const result = await compareTwins({
        what: `seed ${SEED}, round ${round}: ${JSON.stringify({ view, twin, limit })}`,
        ask: owner.ask,
        view: { procedure: TENANTS, input: { ...view, limit } },
        twin: { procedure: 'tenants.list', input: { ...twin, limit } },
        rowsOf: tenantRows,
        pages: 100,
      });
      if (!('rows' in result)) throw new Error(`refused: ${result.refused}`);
      if (result.pages > 1) count('later pages');
      count(result.rows === 0 ? 'no rows' : 'rows');
      if (result.rows > 0) for (const what of asked) count(what);
    }
    for (const what of ['rows', 'later pages', 'no rows', 'no sort', 'created_desc', 'name_asc']) {
      expect(seen.get(what) ?? 0, what).toBeGreaterThan(9);
    }
    for (const what of ['status', 'planKey', 'region', 'databaseId', 'health']) {
      expect(seen.get(what) ?? 0, what).toBeGreaterThan(4);
    }
  }, 120_000);

  it('both orders whole, and each turned around', async () => {
    for (const [sort, [key]] of Object.entries(ORDERS)) {
      const whole = await compareTwins({
        what: sort,
        ask: owner.ask,
        view: { procedure: TENANTS, input: { sort: [key], limit: 7 } },
        twin: { procedure: 'tenants.list', input: { sort, limit: 7 } },
        rowsOf: tenantRows,
      });
      expect(whole).toEqual({ rows: 60, pages: 9 });
      const all = await owner.ask('tenants.list', { sort, limit: 100 });
      const back = { sort: [{ ...key, dir: key.dir === 'asc' ? 'desc' : 'asc' }], limit: 100 };
      const turned = await owner.ask(TENANTS, back);
      expect((turned.data as { rows: Row[] }).rows.map((row) => row.id)).toEqual(
        tenantRows(all.data)
          .map(({ id }) => id)
          .reverse(),
      );
    }
  });

  it('a closed customer keeps the health it had, and a filter does not count it', async () => {
    const [closed] = await onPlatform(
      `select t.id::text as id, h.state from platform.tenants t
         join platform.tenant_health h on h.tenant_id = t.id where t.status = 'closed' limit 1`,
    );
    const { id, state } = closed as { id: string; state: string };
    const ask = async (root: unknown) => {
      const answer = await owner.ask(TENANTS, { filter: { v: 1, root }, limit: 100 });
      expect(answer.status, JSON.stringify(answer.data)).toBe(200);
      return (answer.data as { rows: { id: string; values: Row }[] }).rows;
    };
    const shown = (await ask(eq('status', 'closed'))).find((row) => row.id === id);
    expect(shown?.values.health).toBe(state);
    expect((await ask(eq('health', state))).map((row) => row.id)).not.toContain(id);
    // For a filter it has none.
    const none = await ask({ op: 'empty', arg: { field: 'health' } });
    expect(none.map((row) => row.id)).toContain(id);
    const some = await ask({
      op: 'in',
      left: { field: 'health' },
      right: STATES.map((value) => ({ value })),
    });
    expect(none.length + some.length).toBe(60);
  });

  it('refuses what tenants.list has no word for, and a cursor of another question', async () => {
    const refusal = async (input: Input) => {
      const { status, data } = await owner.ask(TENANTS, input);
      expect(status).toBe(422);
      return (data as { data: { issues: unknown } }).data.issues;
    };
    for (const field of ['name', 'subdomain', 'createdAt', 'lastActiveDay', 'branding']) {
      expect(await refusal({ filter: { v: 1, root: eq(field, 'x') } }), field).toEqual([
        { path: 'filter', code: 'unknown_column' },
      ]);
    }
    for (const column of ['health', 'status', 'lastActiveDay', 'branding']) {
      expect(await refusal({ sort: [{ column, dir: 'asc' }] }), column).toEqual([
        { path: 'sort', code: 'unknown_column' },
      ]);
    }
    const first = await owner.ask(TENANTS, { limit: 1 });
    const { nextCursor } = first.data as { nextCursor: string };
    const invalid = [{ path: 'cursor', code: 'invalid_cursor' }];
    expect(await refusal({ cursor: nextCursor, sort: ORDERS.name_asc })).toEqual(invalid);
    expect(await refusal({ cursor: 'x' })).toEqual(invalid);
    expect(await refusal({ tenantId: newId() })).toEqual([{ path: '', code: 'unrecognized_keys' }]);
  });
});

describe('plans.all beside plans.list', () => {
  it('the same plans in the same order, with pages of every length', async () => {
    const twin = await owner.ask('plans.list', {});
    const expected = (twin.data as { plans: (Row & { features: string[] })[] }).plans.map((p) => ({
      id: p.key,
      values: {
        name: p.name,
        key: p.key,
        status: p.status,
        public: p.public,
        seatMin: p.seatMin,
        seatMax: p.seatMax,
        billingPolicy: p.billingPolicy,
        featureCount: p.features.length,
        tenantCount: p.tenantCount,
      },
    }));
    expect(expected.map(({ id }) => id)).toEqual(expect.arrayContaining(PLAN_KEYS));
    expect(new Set(expected.map(({ values }) => values.featureCount)).size).toBe(3);
    for (let limit = 1; limit <= expected.length + 1; limit++) {
      const rows: unknown[] = [];
      let cursor: string | null = null;
      do {
        const input: Input = { limit, ...(cursor !== null && { cursor }) };
        const { status, data } = await owner.ask(PLANS, input);
        expect(status, JSON.stringify(data)).toBe(200);
        const page = data as { rows: unknown[]; nextCursor: string | null; hidden: string[] };
        expect(page.hidden).toEqual([]);
        expect(page.rows.length).toBeGreaterThan(0);
        rows.push(...page.rows);
        cursor = page.nextCursor;
      } while (cursor !== null);
      expect(rows, `limit ${limit}`).toEqual(expected);
    }
  });
});

describe('who may ask', () => {
  const pairs = [
    [TENANTS, 'tenants.list'],
    [PLANS, 'plans.list'],
  ] as const;

  it.each(Object.keys(ROLES))(
    'the role %s gets what it gets from the two of today',
    async (role) => {
      const { ask } = await colleague(app, role);
      const may = (ROLES[role] as readonly string[]).includes('tenants.read');
      for (const [view, twin] of pairs) {
        const [mine, theirs] = [await ask(view, {}), await ask(twin, {})];
        expect(theirs.status, `${twin} as ${role}`).toBe(may ? 200 : 403);
        expect(mine.status, `${view} as ${role}`).toBe(theirs.status);
        // Not a name, not a number: the two refusals are the same to the letter.
        if (!may) expect(mine.data).toEqual(theirs.data);
      }
    },
  );

  it('nobody without a session, nor a member of a customer', async () => {
    const email = `member.${newId().slice(-12)}@example.test`;
    const subdomain = `own${newId().replaceAll('-', '').slice(-10)}`;
    const tenant = await seedTenant({ subdomain, plan: 'basis', users: [email] });
    const { cookie } = await signInAs(email, tenant.host);
    const client = testApp().as({ cookie } as never, tenant.host);
    expect((await client.call('me.get')).status).toBe(200);
    for (const [view, twin] of pairs) {
      for (const who of ['', cookie]) {
        const answer = await app.call(view, {}, who);
        expect(answer.status, view).toBe(401);
        expect(answer).toEqual(await app.call(twin, {}, who));
      }
      // On the customer's own host there is no such name.
      const there = await client.call(view, {});
      expect(there.status, view).toBe(404);
      expect(there).toEqual(await client.call('views.nobody.knows', {}));
    }
  });
});

/** The statements of one call, without those of the session and the gate. */
async function statementsOf(view: string, input: Input): Promise<Statement[]> {
  log.statements.length = 0;
  const answer = await owner.ask(view, input);
  expect(answer.status, JSON.stringify(answer.data)).toBe(200);
  const at = log.statements.findIndex(({ text }) => /platform\.(tenants|plans)\b/.test(text));
  expect(at).toBeGreaterThan(-1);
  return log.statements.slice(at);
}

describe('what a call leaves and costs', () => {
  it('no row in the log of the staff, as the two of today', async () => {
    const rows = () =>
      onPlatform('select action from platform.staff_audit where staff_id = $1::uuid', [
        owner.staffId,
      ]);
    const before = await rows();
    for (const name of [TENANTS, 'tenants.list', PLANS, 'plans.list']) {
      expect((await owner.ask(name, {})).status, name).toBe(200);
    }
    expect(await rows()).toEqual(before);
  });

  it('counts no customers: two statements in a transaction that cannot write', async () => {
    for (const input of [
      {},
      { sort: ORDERS.name_asc, limit: 100 },
      { filter: { v: 1, root: eq('health', 'bad') } },
    ]) {
      log.statements.length = 0;
      expect((await owner.ask(TENANTS, input)).status).toBe(200);
      const texts = log.statements.map(({ text }) => text);
      expect(texts.join('\n')).not.toMatch(/count\s*\(|offset/i);
      const at = texts.indexOf('set transaction isolation level repeatable read, read only');
      expect(at).toBeGreaterThan(-1);
      expect(texts.slice(at + 1)).toHaveLength(2);
      // Looked up for the rows of the page, not for the one more that tells of a next page.
      const { params } = log.statements.at(-1) as Statement;
      expect((params[0] as string[]).length).toBeLessThanOrEqual((input.limit as number) ?? 25);
    }
    // The log sees what it looks for.
    log.statements.length = 0;
    await owner.ask('tenants.list', {});
    expect(log.statements.map(({ text }) => text).join('\n')).toMatch(/count\(/);
  });

  it('asks for the health as tenants.list does, so that an index over the state can serve it', async () => {
    const [page] = await statementsOf(TENANTS, { filter: { v: 1, root: eq('health', 'bad') } });
    expect(page?.text).toMatch(
      /exists \(select 1 from platform\.tenant_health h where \(h\.tenant_id = t\.id and t\.status = 'active'\) and \(\(h\.state\) = \$1::text\)\)/,
    );
    expect(page?.params[0]).toBe('bad');
  });
});

// ---------- the plan ----------

interface PlanNode {
  'Node Type': string;
  'Plan Rows': number;
  'Relation Name'?: string;
  'Index Name'?: string;
  'Index Cond'?: string;
  Filter?: string;
  Plans?: PlanNode[];
}

describe('the plan over 5,000 customers', () => {
  const MANY = 5_000;
  const LIMIT = 25;
  const cases = [
    ['createdAt', 'desc', 'tenants_created_idx', 't.created_at'],
    ['createdAt', 'asc', 'tenants_created_idx', 't.created_at'],
    ['name', 'asc', 'tenants_name_idx', 'lower(t.name)'],
    ['name', 'desc', 'tenants_name_idx', 'lower(t.name)'],
  ] as const;

  /** What is wrong in a plan; `late`: the statement has a cursor. */
  function faultsOf(root: PlanNode, index: string, late: boolean): string[] {
    const faults: string[] = [];
    let served = 0;
    const visit = (node: PlanNode): void => {
      const type = node['Node Type'];
      if (/Sort/.test(type)) {
        for (const child of node.Plans ?? []) {
          if (child['Plan Rows'] > LIMIT + 1) faults.push(`${type} of ${child['Plan Rows']} rows`);
        }
      }
      if (node['Relation Name'] === 'tenants') {
        served += 1;
        if (node['Index Name'] !== index) faults.push(`${type} on ${node['Index Name']}`);
        const place = /ROW\((created_at|lower\(name\)), id\) [<>] ROW\(/;
        if (late && !place.test(node['Index Cond'] ?? '')) faults.push('no place in the index');
        if (node.Filter) faults.push(`filters: ${node.Filter}`);
      }
      for (const child of node.Plans ?? []) visit(child);
    };
    visit(root);
    if (served !== 1) faults.push(`${served} scans of the customers`);
    return faults;
  }

  it('starts in the index of the order, on the first page and on a late one', async () => {
    // The statement of the first page and the fingerprint of the question, from calls of the view.
    const first = new Map<string, { statement: Statement; q: string }>();
    for (const [column, dir] of cases) {
      const input = { sort: [{ column, dir }], limit: LIMIT };
      const [statement] = await statementsOf(TENANTS, input);
      const { data } = await owner.ask(TENANTS, input);
      const { q } = decoded((data as { nextCursor: string }).nextCursor);
      first.set(`${column} ${dir}`, { statement: statement as Statement, q });
    }
    const [unsorted] = await statementsOf(TENANTS, { limit: LIMIT });
    expect(unsorted).toEqual(first.get('createdAt desc')?.statement);

    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `insert into platform.tenants
             (id, name, subdomain, status, region, database_id, plan_key, created_at)
           select x.id, 'Company ' || md5(x.n::text), 'many-' || x.n, 'active', d.region, d.id,
                  'basis', now() - x.n * interval '1 hour'
             from unnest($1::uuid[]) with ordinality x(id, n), platform.databases d
            where d.id = 'main'`,
          [Array.from({ length: MANY }, () => newId())],
        );
        await c.query('analyze platform.tenants');
        const planOf = async ({ text, params }: Statement) => {
          const [found] = (await c.query(`explain (format json) ${text}`, params)) as {
            'QUERY PLAN': [{ Plan: PlanNode }];
          }[];
          return found?.['QUERY PLAN'][0].Plan as PlanNode;
        };
        for (const [column, dir, index, order] of cases) {
          const { statement, q } = first.get(`${column} ${dir}`) as {
            statement: Statement;
            q: string;
          };
          const what = `${column} ${dir}`;
          expect(faultsOf(await planOf(statement), index, false), what).toEqual([]);

          const key =
            column === 'name'
              ? order
              : `to_char(${order} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
          const [row] = (await c.query(
            `select t.id::text as id, ${key} as k from platform.tenants t
              order by ${order} ${dir}, t.id ${dir} offset ${MANY - 500} limit 1`,
          )) as { id: string; k: string }[];
          const cursor = encodeCursor(q, { k: [row?.k], id: row?.id as string });
          // The view sees only what is committed: its answer says nothing here, its statement does.
          const input = { sort: [{ column, dir }], limit: LIMIT, cursor };
          const [late] = await statementsOf(TENANTS, input);
          const plan = await planOf(late as Statement);
          expect(faultsOf(plan, index, true), `${what}, late`).toEqual([]);

          // The test sees an order the index does not have.
          const { text, params } = late as Statement;
          const nulls = dir === 'asc' ? 'nulls first' : 'nulls last';
          const other = text.replace(` ${dir}, (t.id)`, ` ${dir} ${nulls}, (t.id)`);
          expect(other).not.toBe(text);
          expect(faultsOf(await planOf({ text: other, params }), index, true), what).not.toEqual(
            [],
          );
        }
      } finally {
        await c.query('rollback');
      }
    });
    const [left] = await onPlatform(
      `select count(*)::int as n from platform.tenants where subdomain like 'many-%'`,
    );
    expect(left).toEqual({ n: 0 });
  }, 60_000);
});
