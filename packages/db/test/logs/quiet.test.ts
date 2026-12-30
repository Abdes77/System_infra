// The rows a tenant's own readers of the audit log do not get (TUP5S06; autobuild/SPEC.md Q47.14,
// docs/design/part-47.md D11): what a colleague changed of their own app, and what another part
// wrote about a call of a `personal.*` procedure. `readAuditPage` leaves them out in the statement,
// in both branches of its union and in both log tables, unless staff ask. Every "is not there"
// stands beside the staff reading that shows the row.
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  type AuditPageFilter,
  type AuditReader,
  auditListQuery,
  commitChange,
  decodeAuditCursor,
  getTenantDb,
  type Json,
  readAuditPage,
  uuid7Floor,
} from '../../src/index.ts';
import { hiddenFromTenant } from '../../src/logs.ts';
import { createTestTenant, purgeTenant, useTestLogFlag, withConn } from '../../src/testing.ts';
import { type AuditName, asAdmin, countsWhere } from './support.ts';

const TABLES: readonly AuditName[] = ['tenant.audit_log', 'tenant.audit_log_v2'];

interface Seed {
  action: string;
  detail?: unknown;
  table?: AuditName;
  id?: string;
  at?: string;
  user?: string;
  kind?: string;
}

/** A UUID version 7 made at `at`, as `newId()` makes them then. */
const idAt = (at: string): string =>
  `${uuid7Floor(Date.parse(at)).slice(0, 14)}${newId().slice(14)}`;

/** Inserts rows of `t` in the order given; answers their ids. */
async function seed(t: TestTenant, rows: readonly Seed[]): Promise<string[]> {
  return asAdmin(t, async (q) => {
    const ids: string[] = [];
    for (const r of rows) {
      const id = r.id ?? (r.at ? idAt(r.at) : newId());
      await q(
        `insert into ${r.table ?? 'tenant.audit_log_v2'} (tenant_id, id, at, actor_user_id, action,
           object_kind, object_id, detail, request_id)
         values ($1::uuid, $2::uuid, coalesce($3::timestamptz, now()), $4::uuid, $5, $6, $2,
           $7::jsonb, 'quiet')`,
        [
          t.tenantId,
          id,
          r.at ?? null,
          r.user ?? newId(),
          r.action,
          r.kind ?? 'thing',
          JSON.stringify(r.detail === undefined ? {} : r.detail),
        ],
      );
      ids.push(id);
    }
    return ids;
  });
}

/** The ids of every page, `limit` rows each; `options` as the caller of the reader gives them. */
async function idsOf(
  t: TestTenant,
  options?: { reader?: AuditReader },
  filter: AuditPageFilter = {},
  limit = 100,
): Promise<string[]> {
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const position = cursor === null ? null : decodeAuditCursor(cursor);
    const page = await getTenantDb(t.tenantId).read((tx) =>
      options === undefined
        ? readAuditPage(tx, filter, position, limit)
        : readAuditPage(tx, filter, position, limit, options),
    );
    // Only the last page is shorter: a short one before it would tell of rows left out.
    if (page.nextCursor !== null) expect(page.rows).toHaveLength(limit);
    seen.push(...page.rows.map((r) => r.id));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return seen;
}

const made: TestTenant[] = [];
async function newTenant(): Promise<TestTenant> {
  const t = await createTestTenant();
  made.push(t);
  return t;
}

/** Seeds `rows` in each log table of a new tenant and says which the tenant's reader still gets. */
async function keptOf(rows: readonly Seed[]): Promise<boolean[][]> {
  const out: boolean[][] = [];
  for (const table of TABLES) {
    const t = await newTenant();
    const ids = await seed(
      t,
      rows.map((r) => ({ ...r, table })),
    );
    expect([...(await idsOf(t, { reader: 'staff' }))].sort(), table).toEqual([...ids].sort());
    const kept = await idsOf(t, { reader: 'tenant' });
    out.push(ids.map((id) => kept.includes(id)));
  }
  return out;
}
/** The same answer in both log tables. */
const inBoth = (kept: readonly boolean[]) => [[...kept], [...kept]];

afterEach(() => useTestLogFlag(null));
afterAll(async () => {
  for (const t of made) await purgeTenant(t.tenantId);
});

describe('hiddenFromTenant', () => {
  it('quiet rule: a change of the own app is hidden whatever its detail; no other action is by its name', async () => {
    const hidden = [{}, null, [], 'text', { did: 'mark' }, { procedure: 'records.update' }];
    // The exceptions are of the second part of the rule: they do not bring a `personal.changed` back.
    const excepted = { procedure: 'personal.pages.share' };
    const kept = [
      'personal.reset',
      'personal.shared',
      'personal.unshared',
      'personal.changedx',
      'record.update',
    ];
    const rows = [
      ...[...hidden, excepted].map((detail) => ({ action: 'personal.changed', detail })),
      ...kept.map((action) => ({ action })),
    ];
    const want = rows.map((r) => r.action !== 'personal.changed');
    expect(want.filter(Boolean)).toHaveLength(kept.length);
    expect(await keptOf(rows)).toEqual(inBoth(want));
  });

  it('quiet rule: a row of another part about a personal procedure is hidden, whatever its action', async () => {
    const rows = [
      { action: 'ai.action_confirm', detail: { procedure: 'personal.fields.create' } },
      { action: 'ai.action_auto', detail: { procedure: 'personal.layout.change', more: 1 } },
      { action: 'ai.action_later', detail: { procedure: 'personal.pages.create' } },
      { action: 'anything.at_all', detail: { procedure: 'personal.' } },
    ];
    expect(await keptOf(rows)).toEqual(inBoth(rows.map(() => false)));
  });

  it("quiet rule: an admin's reset and the sharing of a page stay, and nothing that only looks like them", async () => {
    const kept = ['personal.admin.reset', 'personal.pages.share', 'personal.pages.unshare'];
    const hidden = ['personal.admin.resets', 'personal.pages.shared', 'personal.pages'];
    const rows = [...kept, ...hidden].map((procedure) => ({
      action: 'ai.action_confirm',
      detail: { procedure },
    }));
    expect(await keptOf(rows)).toEqual(inBoth([true, true, true, false, false, false]));
  });

  it('quiet rule: a row whose detail names no procedure is an ordinary row and stays', async () => {
    // Without the coalesce the condition is null for each of them, and `not null` drops the row.
    const rows = [{}, null, { procedure: null }, { other: 'personal.fields.create' }].map(
      (detail) => ({ action: 'record.update', detail }),
    );
    expect(await keptOf(rows)).toEqual(inBoth(rows.map(() => true)));
  });

  it('quiet rule: a detail that is no object, or whose procedure is no text, stays', async () => {
    const rows = [
      [],
      ['personal.fields.create'],
      [{ procedure: 'personal.fields.create' }],
      'personal.fields.create',
      7,
      true,
      { procedure: 7 },
      { procedure: false },
      { procedure: { name: 'personal.fields.create' } },
      { procedure: ['personal.fields.create'] },
      { nested: { procedure: 'personal.fields.create' } },
    ].map((detail) => ({ action: 'record.update', detail }));
    expect(await keptOf(rows)).toEqual(inBoth(rows.map(() => true)));
  });

  it('quiet rule: only the group personal is meant: a procedure of another group stays', async () => {
    const rows = [
      'personalSwitch.set',
      'personal',
      'personal_users',
      'Personal.fields.create',
      ' personal.fields.create',
      'records.personal.create',
      'ai.confirm',
    ].map((procedure) => ({ action: 'ai.action_confirm', detail: { procedure } }));
    expect(await keptOf(rows)).toEqual(inBoth(rows.map(() => true)));
  });

  it('quiet rule: the condition is true or false for every row, never null, on any alias', async () => {
    const details = [
      undefined,
      null,
      [],
      'x',
      1,
      {},
      { procedure: null },
      { procedure: 1 },
      { procedure: {} },
    ];
    const t = await newTenant();
    const rows = await asAdmin(t, (q) =>
      q<{ hidden: boolean | null }>(
        `select ${hiddenFromTenant('row_of')} as hidden
           from (select 'record.update' as action, d.value as detail
                   from unnest($1::jsonb[]) as d(value)) row_of`,
        [details.map((d) => (d === undefined ? null : JSON.stringify(d)))],
      ),
    );
    expect(rows.map((r) => r.hidden)).toEqual(details.map(() => false));
  });

  it('quiet rule: whoever names no reader reads as the tenant; the statement and the page alike', async () => {
    const t = await newTenant();
    const [hidden, kept] = await seed(t, [{ action: 'personal.changed' }, { action: 'x.y' }]);
    expect(await idsOf(t)).toEqual([kept]);
    expect(await idsOf(t, {})).toEqual([kept]);
    expect(await idsOf(t, { reader: undefined } as never)).toEqual([kept]);
    // A value that is neither, from code the compiler did not check, is not staff.
    expect(await idsOf(t, { reader: 'Staff' } as never)).toEqual([kept]);
    expect(await idsOf(t, { reader: 'staff' })).toEqual([kept, hidden]);
    const text = (...options: [{ reader?: AuditReader }?]) =>
      auditListQuery(t.tenantId, {}, null, 10, ...options).text;
    expect(text()).toBe(text({ reader: 'tenant' }));
    expect(text()).toContain(hiddenFromTenant('a'));
    expect(text({ reader: 'staff' })).not.toContain('personal');
  });

  it('quiet rule: with dates both branches leave the rows out: ids of their time and copied ids', async () => {
    for (const table of TABLES) {
      const t = await newTenant();
      const at = '2026-06-15T10:00:00Z';
      const window = { from: '2026-06-15T00:00:00Z', to: '2026-06-16T00:00:00Z' };
      const confirm = {
        action: 'ai.action_confirm',
        detail: { procedure: 'personal.fields.create' },
      };
      // Ids of version 7 made at the time: the branch of the id window.
      const inside = await seed(
        t,
        [{ action: 'personal.changed' }, confirm, { action: 'x.y' }].map((r) => ({
          ...r,
          table,
          at,
        })),
      );
      // Ids of another version, as the switch may have copied them: the branch outside the window,
      // for which they are made to lie outside it.
      const copied = () => `ffffffff${crypto.randomUUID().slice(8)}`;
      const outside = await seed(
        t,
        [{ action: 'personal.changed' }, confirm, { action: 'x.y' }].map((r) => ({
          ...r,
          table,
          at,
          id: copied(),
        })),
      );
      for (const filter of [window, { from: window.from }, { to: window.to }]) {
        const staff = await idsOf(t, { reader: 'staff' }, filter);
        expect([...staff].sort(), table).toEqual([...inside, ...outside].sort());
        const tenant = await idsOf(t, { reader: 'tenant' }, filter);
        expect([...tenant].sort(), table).toEqual([inside[2], outside[2]].sort());
      }
    }
  });

  it('quiet rule: rows a save writes, into the old table and into the new one, are left out of pages and cursor', async () => {
    const t = await newTenant();
    const db = getTenantDb(t.tenantId);
    const save = (action: string, detail: Json) =>
      commitChange(db, {
        actor: { userId: newId(), staffId: null, requestId: 'quiet' },
        action,
        object: { kind: 'personal', id: newId() },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => detail,
        events: () => [{ topic: 'quiet.test', payload: {} }],
      });
    for (const flag of ['legacy', 'v2'] as const) {
      useTestLogFlag(flag);
      for (let i = 0; i < 5; i++) {
        await save('personal.changed', {});
        await save('quiet.ordinary', { i });
        await save('ai.action_auto', { procedure: 'personal.pages.create' });
      }
    }
    const counts = await countsWhere(t, { audit: `request_id = 'quiet'`, outbox: 'true' }, []);
    expect([counts['tenant.audit_log'], counts['tenant.audit_log_v2']]).toEqual([15, 15]);
    const all = await idsOf(t, { reader: 'staff' });
    expect(all).toHaveLength(30);
    for (const limit of [1, 3, 10, 100]) {
      const seen = await idsOf(t, { reader: 'tenant' }, {}, limit);
      expect(seen, `${limit}`).toHaveLength(10);
      expect(seen, `${limit}`).toEqual(
        await idsOf(t, { reader: 'staff' }, { action: 'quiet.ordinary' }),
      );
    }
    expect(await idsOf(t, { reader: 'tenant' }, { action: 'personal.changed' })).toEqual([]);
  });
});

interface PlanNode {
  'Node Type': string;
  'Relation Name'?: string;
  'Index Name'?: string;
  Alias?: string;
  Plans?: PlanNode[];
}

describe('a page behind 10,000 hidden rows', () => {
  const HIDDEN = 10_000;
  /** Rows of `t` in `table`, a second apart: `hidden` ones, the newest, then `kept` ordinary ones. */
  const fill = (t: TestTenant, table: AuditName, hidden: number, kept: number) =>
    asAdmin(t, (q) =>
      q(
        `insert into ${table} (tenant_id, id, at, actor_user_id, action, object_kind, object_id,
           detail, request_id)
         select $1::uuid, x.id, now() - x.n * interval '1 second', $1::uuid,
                case when x.n > $3 then 'quiet.ordinary' else 'personal.changed' end,
                'personal', $1, '{}'::jsonb, 'quiet'
           from unnest($2::uuid[]) with ordinality x(id, n)`,
        [t.tenantId, Array.from({ length: hidden + kept }, () => newId()), hidden],
      ),
    );

  it('quiet plan: the page is read along (tenant_id, at, id), and no table in sequence', async () => {
    const t = await newTenant();
    // More rows of another tenant beside them, as in any database with customers: a table that is
    // half one tenant's is read whole with good reason.
    const neighbour = await newTenant();
    for (const table of TABLES) {
      await fill(neighbour, table, 0, 4 * HIDDEN);
      await fill(t, table, table === 'tenant.audit_log_v2' ? HIDDEN : 0, 100);
    }
    // So that the planner knows of the rows; only the owner may.
    await withConn('migrator', t.target, async (c) => {
      for (const table of TABLES) await c.query(`analyze ${table}`);
    });
    const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
    for (const filter of [{}, { from: day(-2), to: day(2) }]) {
      const query = auditListQuery(t.tenantId, filter, null, 50, { reader: 'tenant' });
      const { plan, rows, holding } = await getTenantDb(t.tenantId).read(async (tx) => ({
        plan: await tx.query(`explain (format json) ${query.text}`, query.params),
        rows: await tx.query(query.text, query.params),
        holding: await tx.query<{ name: string }>(
          `select c.relname::text as name from pg_catalog.pg_class c
            where c.oid in (select tableoid from tenant.audit_log where tenant_id = $1::uuid
                            union select tableoid from tenant.audit_log_v2 where tenant_id = $1::uuid)
            order by name`,
          [tx.tenantId],
        ),
      }));
      expect(rows).toHaveLength(51);
      // The old table, and the month of the new one that holds the hidden rows.
      const [old, month, ...more] = holding.map((r) => r.name);
      expect([old, more]).toEqual(['audit_log', []]);
      const nodes: PlanNode[] = [];
      const walk = (node: PlanNode): void => {
        nodes.push(node);
        for (const child of node.Plans ?? []) walk(child);
      };
      const [explained] = plan.map((row) => row['QUERY PLAN'] as [{ Plan: PlanNode }]);
      if (!explained) throw new Error('explain returned no plan');
      walk(explained[0].Plan);
      // The planner may read an empty month whole: nothing is there to skip.
      const inSequence = nodes
        .filter((n) => n['Node Type'].includes('Seq Scan'))
        .map((n) => n['Relation Name']);
      expect(inSequence.filter((name) => name === old || name === month)).toEqual([]);
      if (Object.keys(filter).length > 0) continue;
      // Read in the order of the page (the alias of the new table), so it ends with its last row.
      const read = nodes.filter((n) => n['Relation Name'] === month && /^v/.test(n.Alias ?? ''));
      expect(read.map((n) => [n['Node Type'], n['Index Name']])).toEqual([
        ['Index Scan', `${month}_tenant_id_at_id_idx`],
      ]);
    }
  }, 120_000);
});
