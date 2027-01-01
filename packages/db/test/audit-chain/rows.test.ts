// The audit rows as texts (T12IS01, docs/design/part-12-t12i.md section 2): the same row has the
// same texts and hashes read from `audit_log`, from `audit_log_v2` and from a line of an archive
// file (`to_jsonb(row)`); `auditRowsAfter` and `auditRowsByIds` give both tables in id order, a row
// that is in both once, of one tenant only; `auditRowsAfter` reads by the key with 200,000 rows,
// before, during and after the log switch.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Row, TestTenant } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import {
  AUDIT_ROWS_TEXT_MAX,
  type AuditRowText,
  auditLineText,
  auditRowsAfter,
  auditRowsByIds,
  detailHash,
  getTenantDb,
  type LogTx,
  metaHash,
  uuid7Floor,
} from '../../src/index.ts';
import { createTestTenant, purgeTenant } from '../../src/testing.ts';
import { inTenant } from '../contract/support.ts';
import { idAt } from '../dated/parts-support.ts';
import type { AuditName } from '../logs/support.ts';

const OLD: AuditName = 'tenant.audit_log';
const V2: AuditName = 'tenant.audit_log_v2';
const SALT = Buffer.alloc(32, 7);
const NIL = '00000000-0000-0000-0000-000000000000';

const hashes = (row: AuditRowText) =>
  `${metaHash(row).toString('hex')} ${detailHash(SALT, row.detail).toString('hex')}`;

/** Statements as the owner of the tables, in a committed transaction of the tenant. */
const asOwner = <R extends Row = Row>(t: TestTenant, sql: string, params: unknown[] = []) =>
  inTenant('migrator', t.target, t.tenantId, (c) => c.query<R>(sql, params), true);

const client = <T>(t: TestTenant, fn: (tx: LogTx) => Promise<T>) =>
  getTenantDb(t.tenantId).read(fn);

interface Seed {
  at?: string;
  user?: string | null;
  objectId?: string;
  requestId?: string | null;
  /** The text of the JSON, as PostgreSQL gets it; null is a missing detail. */
  detail?: string | null;
}
async function plant(
  t: TestTenant,
  table: AuditName,
  seed: Seed = {},
  id: string = newId(),
): Promise<string> {
  await asOwner(
    t,
    `insert into ${table} (tenant_id, id, at, actor_user_id, action, object_kind, object_id, detail, request_id)
     values ($1::uuid, $2::uuid, $3::text::timestamptz, $4::uuid, 'test.chain', 'test', $5, $6::text::jsonb, $7)`,
    [
      t.tenantId,
      id,
      seed.at ?? '2026-03-01 09:30:00.123456+00',
      seed.user ?? null,
      seed.objectId ?? 'o',
      seed.detail ?? null,
      seed.requestId ?? null,
    ],
  );
  return id;
}

/** The rows of `table` as lines of an archive file, made in a session of another time zone. */
const linesOf = async (t: TestTenant, table: AuditName, zone: string, ids: string[]) =>
  (
    await inTenant('migrator', t.target, t.tenantId, async (c) => {
      await c.query(`select set_config('TimeZone', $1, true)`, [zone]);
      return c.query<{ line: string }>(
        `select to_jsonb(a)::text as line from ${table} a
          where a.tenant_id = $1::uuid and a.id = any($2::uuid[]) order by a.id`,
        [t.tenantId, ids],
      );
    })
  ).map((r) => r.line);

let a: TestTenant;
let b: TestTenant;
beforeAll(async () => {
  [a, b] = await Promise.all([createTestTenant(), createTestTenant()]);
});
afterAll(async () => {
  await Promise.all([purgeTenant(a.tenantId), purgeTenant(b.tenantId)]);
});

describe('one row, one hash', () => {
  const CASES: Record<string, { seed: Seed; at?: string; detail?: string }> = {
    'a time of six digits that ends in zeros': {
      seed: { at: '2026-03-01 09:30:00.120000+00' },
      at: '2026-03-01T09:30:00.120000Z',
    },
    'a time without a fraction, given in another zone': {
      seed: { at: '2026-03-01 01:00:00+05:30' },
      at: '2026-02-28T19:30:00.000000Z',
    },
    'a year before 1': {
      seed: { at: '0044-03-15 12:00:00+00 BC' },
      at: '0044-03-15T12:00:00.000000Z BC',
    },
    'a time without end': { seed: { at: 'infinity' }, at: 'infinity' },
    'a number with 30 digits': {
      seed: { detail: '{"n": 123456789012345678901234567890}' },
      detail: '{"n": 123456789012345678901234567890}',
    },
    '1.0': { seed: { detail: '{"n": 1.0}' }, detail: '{"n": 1.0}' },
    '1': { seed: { detail: '{"n": 1}' }, detail: '{"n": 1}' },
    'an escaped quote': {
      seed: { detail: String.raw`{"q": "a \"b\" \\ \n"}`, objectId: 'a "b" \\ \n' },
      detail: String.raw`{"q": "a \"b\" \\ \n"}`,
    },
    'text outside the basic plane': {
      seed: { detail: String.raw`{"t": "\ud83d\ude00 𐍈"}`, objectId: '\uFEFF😀\uFFFD' },
      detail: '{"t": "😀 𐍈"}',
    },
    'keys in another order': {
      seed: { detail: '{"bb": 1, "a": {"d": 2, "c": 3}}' },
      detail: '{"a": {"c": 3, "d": 2}, "bb": 1}',
    },
    'an empty object': { seed: { detail: '{}' }, detail: '{}' },
    'a detail that is a text': { seed: { detail: '"null"' }, detail: '"null"' },
    'a missing detail': { seed: { detail: null }, detail: 'null' },
    'the JSON value null': { seed: { detail: 'null' }, detail: 'null' },
    'an actor and an empty request id': { seed: { user: NIL, requestId: '' } },
  };

  it('from audit_log, from audit_log_v2 and from a line', async () => {
    const names = Object.keys(CASES);
    const ids: string[] = [];
    for (const name of names) ids.push(await plant(a, OLD, CASES[name]?.seed));

    const fromOld = await client(a, (tx) => auditRowsByIds(tx, ids));
    const oldLines = await linesOf(a, OLD, 'Asia/Kolkata', ids);
    await asOwner(
      a,
      `insert into ${V2} select * from ${OLD} where tenant_id = $1::uuid and id = any($2::uuid[])`,
      [a.tenantId, ids],
    );
    const fromBoth = await client(a, (tx) => auditRowsByIds(tx, ids));
    await asOwner(a, `delete from ${OLD} where tenant_id = $1::uuid and id = any($2::uuid[])`, [
      a.tenantId,
      ids,
    ]);
    const fromV2 = await client(a, (tx) => auditRowsByIds(tx, ids));
    const v2Lines = await linesOf(a, V2, 'UTC', ids);
    // As the archive copy writes and reads them: one file, a line for each row.
    const file = Buffer.from(`${v2Lines.join('\n')}\n`, 'utf8').toString('utf8');
    const fromV2Lines = await client(a, (tx) => auditLineText(tx, file.trimEnd().split('\n')));
    const fromOldLines = await client(a, (tx) => auditLineText(tx, oldLines));

    expect(fromOld.map((r) => r.id)).toEqual(ids);
    for (const rows of [fromBoth, fromV2, fromV2Lines, fromOldLines]) {
      expect(rows).toEqual(fromOld);
      expect(rows.map(hashes)).toEqual(fromOld.map(hashes));
    }
    names.forEach((name, i) => {
      const { at, detail } = CASES[name] ?? {};
      if (at !== undefined) expect(fromOld[i]?.at, name).toBe(at);
      if (detail !== undefined) expect(fromOld[i]?.detail, name).toBe(detail);
    });
    const last = fromOld.at(-1);
    expect([last?.actorUserId, last?.actorStaffId, last?.requestId]).toEqual([NIL, null, '']);
    expect(fromOld[names.indexOf('text outside the basic plane')]?.objectId).toBe('\uFEFF😀\uFFFD');
  });

  it('a change of one microsecond, of one value and of an empty text to null changes it', async () => {
    const id = await plant(a, V2, { requestId: '', detail: '{"k": 1.0, "l": "x"}' });
    const read = async () => {
      const [row] = await client(a, (tx) => auditRowsByIds(tx, [id]));
      if (!row) throw new Error('the row is gone');
      return row;
    };
    const seen = [hashes(await read())];
    for (const set of [
      `at = at + interval '1 microsecond'`,
      `at = at - interval '4052 years'`,
      `detail = '{"k": 1, "l": "x"}'`,
      `detail = '{"k": 1, "l": "y"}'`,
      `request_id = null`,
    ]) {
      await asOwner(a, `update ${V2} set ${set} where tenant_id = $1::uuid and id = $2::uuid`, [
        a.tenantId,
        id,
      ]);
      seen.push(hashes(await read()));
    }
    expect(new Set(seen).size).toBe(seen.length);
    // The same year and day on the other side of year 1 is another text.
    const [ad, bc] = [
      await plant(a, V2, { at: '2026-03-01 00:00:00+00' }),
      await plant(a, V2, { at: '2026-03-01 00:00:00+00 BC' }),
    ];
    const rows = await client(a, (tx) => auditRowsByIds(tx, [ad, bc]));
    expect(rows[0]?.at).not.toBe(rows[1]?.at);
  });
});

describe('auditRowsAfter and auditRowsByIds', () => {
  let t: TestTenant;
  beforeAll(async () => {
    t = await createTestTenant();
  });
  afterAll(async () => {
    await purgeTenant(t.tenantId);
  });
  const objects = (rows: AuditRowText[]) => rows.map((r) => r.objectId);

  it('both tables in id order, a twin once from v2, in pages of every size, one tenant only', async () => {
    const ids = Array.from({ length: 9 }, () => newId());
    // An id that is no version 7, and the lowest there is.
    await plant(t, OLD, { objectId: 'nil' }, NIL);
    const want = ['nil'];
    for (const [i, id] of ids.entries()) {
      const inOld = i % 3 !== 1;
      const inV2 = i % 3 !== 0;
      if (inOld) await plant(t, OLD, { objectId: `old ${i}` }, id);
      if (inV2) await plant(t, V2, { objectId: `v2 ${i}` }, id);
      want.push(inV2 ? `v2 ${i}` : `old ${i}`);
    }
    await plant(b, V2, { objectId: 'other' }, ids[0]);

    for (const limit of [1, 2, 3, 4, 7, 10, AUDIT_ROWS_TEXT_MAX]) {
      const got: AuditRowText[] = [];
      let afterId: string | null = null;
      for (;;) {
        const page: AuditRowText[] = await client(t, (tx) =>
          auditRowsAfter(tx, { afterId, limit }),
        );
        expect(page.length).toBeLessThanOrEqual(limit);
        got.push(...page);
        if (page.length < limit) break;
        afterId = page.at(-1)?.id ?? null;
      }
      expect(objects(got)).toEqual(want);
      expect(got.map((r) => r.id)).toEqual([NIL, ...ids]);
    }
    // `afterId` is left out, and so is `untilId`.
    const part = { afterId: ids[1] ?? '', untilId: ids[5], limit: 100 };
    expect(objects(await client(t, (tx) => auditRowsAfter(tx, part)))).toEqual(want.slice(3, 6));
    // The staff role reads the same.
    const staff = await getTenantDb(t.tenantId, 'admin').read((tx) =>
      auditRowsAfter(tx, { afterId: null, limit: 100 }),
    );
    expect(objects(staff)).toEqual(want);

    const asked = [ids[7], ids[2], newId(), ids[2], ids[0]?.toUpperCase()].map((id) => id ?? '');
    const byIds = await client(t, (tx) => auditRowsByIds(tx, asked));
    expect(objects(byIds)).toEqual(['old 0', 'v2 2', 'v2 7']);
    expect(objects(await client(b, (tx) => auditRowsByIds(tx, ids)))).toEqual(['other']);
    expect(await client(t, (tx) => auditRowsByIds(tx, []))).toEqual([]);
  });

  it('refuse a page, a list or an id out of their limits', async () => {
    await client(t, async (tx) => {
      for (const limit of [0, 1.5, AUDIT_ROWS_TEXT_MAX + 1]) {
        await expect(auditRowsAfter(tx, { afterId: null, limit })).rejects.toThrow(RangeError);
      }
      await expect(auditRowsAfter(tx, { afterId: 'x', limit: 1 })).rejects.toThrow(/UUID/);
      await expect(auditRowsAfter(tx, { afterId: null, untilId: 'x', limit: 1 })).rejects.toThrow(
        /UUID/,
      );
      await expect(auditRowsByIds(tx, ['x'])).rejects.toThrow(/UUID/);
      const many = Array.from({ length: AUDIT_ROWS_TEXT_MAX + 1 }, () => NIL);
      await expect(auditRowsByIds(tx, many)).rejects.toThrow(/at most 5000 ids/);
      await expect(auditLineText(tx, many)).rejects.toThrow(/at most 5000 lines/);
    });
  });
});

describe('auditLineText', () => {
  it('keeps the order of the lines and refuses what is no row of the tenant, naming no value', async () => {
    const ids = [await plant(b, V2, { objectId: '1' }), await plant(b, V2, { objectId: '2' })];
    const lines = (await linesOf(b, V2, 'UTC', ids)).reverse();
    const rows = await client(b, (tx) => auditLineText(tx, lines));
    expect(rows.map((r) => r.objectId)).toEqual(['2', '1']);
    expect(await client(b, (tx) => auditLineText(tx, []))).toEqual([]);

    const good = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
    const bad = [
      'secret-value',
      '"secret-value"',
      '["secret-value"]',
      JSON.stringify({ ...good, at: 'secret-value' }),
      JSON.stringify({ ...good, object_id: 'secret-value\u0000' }),
      JSON.stringify({ ...good, object_id: 'secret-value', action: null }),
      JSON.stringify({ ...good, object_id: 'secret-value', tenant_id: a.tenantId }),
      `${lines[0]},${lines[0]}`,
      // Nested deeper than PostgreSQL reads JSON.
      `{"object_id": "secret-value", "detail": ${'['.repeat(50_000)}${']'.repeat(50_000)}}`,
    ];
    for (const line of bad) {
      const error: Error = await client(b, (tx) => auditLineText(tx, [line])).then(
        () => new Error('was taken'),
        (e) => e,
      );
      expect(error.message, line.slice(0, 200)).toMatch(
        /^auditLineText: (a )?line .*is no audit row/,
      );
      expect(error.cause).toBeUndefined();
      expect(JSON.stringify([error.message, error.stack, error])).not.toContain('secret-value');
    }
  });
});

describe('auditRowsAfter and auditRowsByIds with 200,000 rows of one tenant', () => {
  const ROWS = 200_000;
  const LIMIT = 5_000;
  let t: TestTenant;
  // One row each 25 s from the first of this month: 58 days, so that on every day of the year two
  // parts of v2 hold very many rows and no part a few.
  const STEP_SECONDS = 25;
  const today = new Date();
  const start = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1);
  /** An id in the middle of the log. */
  const middle = uuid7Floor(start + (ROWS / 2) * STEP_SECONDS * 1000);
  beforeAll(async () => {
    t = await createTestTenant();
    await asOwner(
      t,
      `insert into ${OLD} (tenant_id, id, at, action, object_kind, object_id, detail)
       select $1::uuid, ${idAt('s.at')}, s.at, 'test.plan', 'test', s.n::text, jsonb_build_object('n', s.n)
         from (select n, $2::timestamptz + n * make_interval(secs => $4::int) as at
                 from generate_series(1, $3::int) n) s`,
      [t.tenantId, new Date(start).toISOString(), ROWS, STEP_SECONDS],
    );
  }, 120_000);
  afterAll(async () => {
    await purgeTenant(t.tenantId);
  }, 120_000);

  interface PlanNode {
    'Node Type': string;
    'Relation Name'?: string;
    'Index Cond'?: string;
    'Recheck Cond'?: string;
    'Actual Rows': number;
    'Actual Loops': number;
    Plans?: PlanNode[];
  }
  /** Every node of the plan that the statement of `read` ran with, as `erp_client`. */
  async function planOf(read: (tx: LogTx) => Promise<unknown>): Promise<PlanNode[]> {
    const nodes: PlanNode[] = [];
    await client(t, async (tx) => {
      const [who] = await tx.query<{ name: string }>('select current_user::text as name');
      expect(who?.name).toContain('erp_client');
      const explained: LogTx = {
        tenantId: tx.tenantId,
        query: async <R extends Row = Row>(sql: string, params?: readonly unknown[]) => {
          const [row] = await tx.query(`explain (analyze, format json) ${sql}`, params);
          const plan = row?.['QUERY PLAN'];
          const [top] = (typeof plan === 'string' ? JSON.parse(plan) : plan) as [
            { Plan: PlanNode },
          ];
          const walk = (node: PlanNode) => {
            nodes.push(node);
            node.Plans?.forEach(walk);
          };
          walk(top.Plan);
          return [] as R[];
        },
      };
      await read(explained);
    });
    return nodes;
  }

  /** As autovacuum does by itself soon after so many rows: without it the planner sees an empty table. */
  const analyze = () => asOwner(t, `analyze ${OLD}, ${V2}`);

  async function readsByTheKey() {
    await analyze();
    for (const afterId of [null, middle]) {
      const nodes = await planOf((tx) => auditRowsAfter(tx, { afterId, limit: LIMIT }));
      // A table or part without a row of the tenant may be read in any way: there is nothing to sort.
      const reads = nodes.filter(
        (n) => n['Relation Name']?.startsWith('audit_log') && n['Actual Rows'] > 0,
      );
      expect(reads.length).toBeGreaterThan(0);
      for (const read of reads) {
        expect(read['Node Type']).toMatch(/^Index (Only )?Scan$/);
        expect(read['Index Cond']).toContain('tenant_id =');
        if (afterId !== null) expect(read['Index Cond']).toContain('id >');
      }
      // No node, a sort least of all, ever holds more than one page of each table. (A bitmap of an
      // index still counts the rows that the switch deleted until the next vacuum.)
      for (const node of nodes) {
        if (node['Node Type'] === 'Bitmap Index Scan') continue;
        expect(node['Actual Rows'] * node['Actual Loops']).toBeLessThanOrEqual(2 * LIMIT);
      }
      const page = await client(t, (tx) => auditRowsAfter(tx, { afterId, limit: LIMIT }));
      expect(page.length).toBe(LIMIT);
    }
    await idsByTheKey();
  }

  /**
   * Ids from all over the log: a few are read by the key, and the planner knows the list, so that
   * it may hash 5,000 of them. Were the list a subselect (a function scan), a tenant the statistics
   * do not know yet would have every row compared with every id: seconds instead of milliseconds.
   */
  async function idsByTheKey() {
    const ids = (
      await asOwner<{ id: string }>(
        t,
        `select distinct id::text as id
           from (select id, object_id from ${OLD} where tenant_id = $1::uuid
                 union all select id, object_id from ${V2} where tenant_id = $1::uuid) s
          where object_id::int % ${ROWS / LIMIT} = 0`,
        [t.tenantId],
      )
    ).map((r) => r.id);
    expect(ids.length).toBe(LIMIT);
    const all = await planOf((tx) => auditRowsByIds(tx, ids));
    const few = await planOf((tx) => auditRowsByIds(tx, ids.slice(0, 50)));
    for (const nodes of [all, few]) {
      expect(nodes.map((n) => n['Node Type'])).not.toContain('Function Scan');
    }
    const reads = few.filter((n) => n['Relation Name']?.startsWith('audit_log'));
    const found = reads.filter((n) => n['Actual Rows'] > 0);
    expect(found.length).toBeGreaterThan(0);
    for (const read of found)
      expect(read['Index Cond'] ?? read['Recheck Cond']).toContain('id = ANY');
    expect((await client(t, (tx) => auditRowsByIds(tx, ids))).length).toBe(LIMIT);
  }

  it('reads by the key before, during and after the switch', async () => {
    await readsByTheKey();
    await asOwner(t, `insert into ${V2} select * from ${OLD} where tenant_id = $1::uuid`, [
      t.tenantId,
    ]);
    await readsByTheKey();
    await asOwner(t, `delete from ${OLD} where tenant_id = $1::uuid`, [t.tenantId]);
    await readsByTheKey();
  }, 120_000);
});
