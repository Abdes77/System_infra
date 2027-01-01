// The tables of the industry playbooks (TKNW2S02, docs/design/part-37.md section 3,
// autobuild/SPEC.md Q37.21): `tenant.knowledge_playbook_overrides` of tenant migration 3710,
// written as erp_client inside a tenant context, and `platform.knowledge_playbooks` with
// `platform_api.knowledge_playbook_published` of platform migration 3711. Each check refuses a
// bad value; a segment has one published and one generating row; the client role reaches the
// platform table only through the function, which answers the published version and document.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const DENIED = '42501';
type Outcomes = Record<string, number | string>;

// ---------- tenant.knowledge_playbook_overrides ----------

const OVERRIDES = 'knowledge_playbook_overrides';
const SECTIONS = [
  'commonJobs',
  'customerLanguage',
  'urgencySignals',
  'qualificationQuestions',
  'objections',
  'seasonalPatterns',
  'priceNorms',
  'permitsAndRegulations',
  'vocabulary',
];
/** The factory's valid row for `tenant`, with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[OVERRIDES];
  if (make === undefined) throw new Error(`no row factory for ${OVERRIDES}`);
  return { ...make(tenant).row, ...over };
};
/** Inserts `row` in a savepoint: 1 or the SQLSTATE. */
const code = (c: SqlRunner, row: JsonObject) => {
  const { text, params } = insertSql(OVERRIDES, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** An array of one text, exactly `bytes` bytes as `jsonb::text` prints it (4 besides the text). */
const sizedList = (bytes: number): string[] => ['x'.repeat(bytes - 4)];

describe('tenant.knowledge_playbook_overrides', () => {
  it('accepts the factory row and refuses a bad value of each check, as erp_client', async () => {
    const tenant = newTenantId();
    const bad: Record<string, JsonObject> = {
      'the section sources': { section: 'sources' },
      'the section trade': { section: 'trade' },
      'an empty section': { section: '' },
      'version 0': { version: 0 },
      'base_version 0': { base_version: 0 },
      'an object as content': { content: { text: 'a' } },
      'a text as content': { content: 'a' },
      'content over 65,536 bytes': { content: sizedList(65_537) },
    };
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const out: Outcomes = {};
        for (const [what, over] of Object.entries(bad))
          out[what] = await code(c, rowOf(tenant, over));
        out['no content'] = await code(c, rowOf(tenant, { content: null }));
        out.factory = await code(c, rowOf(tenant));
        return out;
      });
      const refused = Object.fromEntries(Object.keys(bad).map((what) => [what, CHECK]));
      expect(got, id).toEqual({ ...refused, 'no content': NOT_NULL, factory: 1 });
    }
  });

  it('accepts the nine sections once each, content at its limit and no base version', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const own = await inTenant('client', target, a, async (c) => {
        const out: (number | string)[] = [];
        for (const section of SECTIONS) {
          out.push(
            await code(c, rowOf(a, { section, base_version: null, content: sizedList(65_536) })),
          );
        }
        out.push(await code(c, rowOf(a, { section: 'commonJobs' })));
        const [row] = await c.query(
          `select version, base_version, updated_by, created_at is not null as created,
                  updated_at is not null as updated
             from tenant.knowledge_playbook_overrides where section = 'vocabulary'`,
        );
        return { out, row };
      });
      expect(own.out, id).toEqual([...SECTIONS.map(() => 1), UNIQUE]);
      expect(own.row, id).toEqual({
        version: 1,
        base_version: null,
        updated_by: null,
        created: true,
        updated: true,
      });
      expect(await inTenant('client', target, b, (c) => code(c, rowOf(b))), id).toBe(1);
    }
  });

  it('starts its primary key with tenant_id, has no foreign key and is protected', async () => {
    for (const { id, target } of tenantDatabases()) {
      const [shape] = await withConn('migrator', target, (c) =>
        c.query(
          `select (select string_agg(a.attname::text, ',' order by k.n) from pg_index i
                     cross join unnest(i.indkey) with ordinality k(attnum, n)
                     join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
                    where i.indrelid = c.oid and i.indisprimary) as key,
                  (select count(*)::int from pg_constraint o
                    where o.conrelid = c.oid and o.contype = 'f') as fks,
                  c.relrowsecurity as rls, c.relforcerowsecurity as forced
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = $1`,
          [OVERRIDES],
        ),
      );
      expect(shape, id).toEqual({ key: 'tenant_id,section', fks: 0, rls: true, forced: true });
    }
  });

  it('a row of tenant A is invisible to tenant B, and B cannot write A’s tenant id', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, a, async (c) => {
        const count = async () =>
          Number((await c.query(`select count(*)::int as n from tenant.${OVERRIDES}`))[0]?.n);
        const written = await code(c, rowOf(a));
        const own = await count();
        await c.query(`select set_config('app.tenant_id', $1, true)`, [b]);
        return { written, own, theirs: await count(), forged: await code(c, rowOf(a)) };
      });
      expect(got, id).toEqual({ written: 1, own: 1, theirs: 0, forged: DENIED });
    }
  });
});

// ---------- platform.knowledge_playbooks and its function ----------

const RUN = newId().replaceAll('-', '').slice(-12);
const segment = (label: string): string => `${label}-${RUN}`;
const [FULL, DRAFT_ONLY, OTHER] = [segment('full'), segment('draft'), segment('other')];
const AT = '2026-12-01T00:00:00Z';
const COLUMNS = `segment, version, status, origin, brief, document, sources, error_code, tokens,
  attempts, lease_until, created_by, published_at, published_by`;

const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
/** A valid draft of `segment('row')`, with `over` set on it. */
const playbook = (over: JsonObject = {}): JsonObject => ({
  segment: segment('row'),
  version: 1,
  status: 'draft',
  origin: 'generated',
  brief: {},
  document: { commonJobs: ['Boiler service'] },
  sources: [],
  tokens: 0,
  attempts: 0,
  ...over,
});
const generating = (over: JsonObject = {}) =>
  playbook({ status: 'generating', document: null, ...over });
const failed = (over: JsonObject = {}) =>
  playbook({ status: 'failed', document: null, error_code: 'no_sources', ...over });
const published = (over: JsonObject = {}) =>
  playbook({ status: 'published', published_at: AT, ...over });
/** Inserts the playbook in a savepoint: 1 or the SQLSTATE. */
const put = (c: SqlRunner, row: JsonObject) =>
  countOrCode(
    c,
    `with i as (insert into platform.knowledge_playbooks (${COLUMNS})
                select ${COLUMNS}
                  from jsonb_populate_record(null::platform.knowledge_playbooks, $1::jsonb)
                returning 1)
     select count(*)::int as n from i`,
    [JSON.stringify(row)],
  );
/** Runs `fn` as erp_admin on the platform database in a transaction that is rolled back. */
const asStaff = <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> =>
  withConn('admin', 'platform', async (c) => {
    await c.query('begin');
    try {
      return await fn(c);
    } finally {
      await c.query('rollback');
    }
  });
/** `{"text": "..."}` of exactly `bytes` bytes as `jsonb::text` prints it (12 besides the text). */
const sized = (bytes: number): JsonObject => ({ text: 'x'.repeat(bytes - 12) });

beforeAll(async () => {
  const staff = newId();
  const rows = [
    published({ segment: FULL, status: 'retired', document: { v: 'one' } }),
    published({
      segment: FULL,
      version: 2,
      document: { v: 'two' },
      brief: { note: 'secret brief' },
      sources: [{ url: 'https://example.test/' }],
      created_by: staff,
      published_by: staff,
    }),
    playbook({ segment: FULL, version: 3, document: { v: 'three' } }),
    generating({ segment: FULL, version: 4, lease_until: AT }),
    failed({ segment: FULL, version: 5 }),
    playbook({ segment: DRAFT_ONLY }),
    published({ segment: OTHER, version: 7, document: { v: 'other' } }),
  ];
  await withConn('admin', 'platform', async (c) => {
    await c.query('begin');
    for (const row of rows) expect(await put(c, row)).toBe(1);
    await c.query('commit');
  });
});
afterAll(async () => {
  await sql(
    'delete from platform.knowledge_playbooks where segment = any($1::text[])',
    [[FULL, DRAFT_ONLY, OTHER]],
    'admin',
  );
});

describe('platform.knowledge_playbooks', () => {
  it('refuses a bad value of each check', async () => {
    const bad: Record<string, JsonObject> = {
      'an empty segment': playbook({ segment: '' }),
      'an upper-case segment': playbook({ segment: 'Plumbing' }),
      'a segment starting with a digit': playbook({ segment: '1plumbing' }),
      'a segment with an underscore': playbook({ segment: 'heat_pumps' }),
      'a segment of 41 characters': playbook({ segment: 's'.repeat(41) }),
      'version 0': playbook({ version: 0 }),
      'an unknown status': playbook({ status: 'archived', document: null }),
      'an unknown origin': playbook({ origin: 'imported' }),
      'a draft without a document': playbook({ document: null }),
      'a published row without a document': published({ document: null }),
      'a retired row without a document': published({ status: 'retired', document: null }),
      'a generating row with a document': generating({ document: { v: 1 } }),
      'a failed row with a document': failed({ document: { v: 1 } }),
      'a failed row without an error code': failed({ error_code: null }),
      'a draft with an error code': playbook({ error_code: 'no_sources' }),
      'an error code with a space': failed({ error_code: 'no sources' }),
      'an error code of 65 characters': failed({ error_code: 'e'.repeat(65) }),
      'a published row without published_at': published({ published_at: null }),
      'a retired row without published_at': published({ status: 'retired', published_at: null }),
      'tokens below 0': playbook({ tokens: -1 }),
      'attempts below 0': playbook({ attempts: -1 }),
      'a document over 262,144 bytes': playbook({ document: sized(262_145) }),
      'a brief over 4,096 bytes': playbook({ brief: sized(4_097) }),
    };
    const got = await asStaff(async (c) => {
      const out: Outcomes = {};
      for (const [what, row] of Object.entries(bad)) out[what] = await put(c, row);
      return out;
    });
    expect(got).toEqual(Object.fromEntries(Object.keys(bad).map((what) => [what, CHECK])));
  });

  it('accepts every status and origin, and each value at its limit', async () => {
    const good = [
      generating({ version: 1, lease_until: AT }),
      playbook({ version: 2, origin: 'edited' }),
      published({ version: 3 }),
      published({ version: 4, status: 'retired' }),
      failed({ version: 5, error_code: 'e'.repeat(64) }),
      playbook({ version: 6, document: sized(262_144), brief: sized(4_096) }),
      playbook({ version: 7, tokens: 3_000_000_000, attempts: 3 }),
      playbook({ segment: `s-${RUN}${'s'.repeat(26)}` }),
    ];
    const got = await asStaff(async (c) => {
      const out: (number | string)[] = [];
      for (const row of good) out.push(await put(c, row));
      return out;
    });
    expect(got).toEqual(good.map(() => 1));
  });

  it('gives the defaults of the design', async () => {
    const row = await asStaff(
      async (c) =>
        (
          await c.query(
            `insert into platform.knowledge_playbooks (segment, version, status, origin)
             values ($1, 1, 'generating', 'generated')
             returning brief, document, sources, error_code, tokens::int as tokens, attempts,
                       lease_until, created_by, created_at is not null as created,
                       updated_at is not null as updated, published_at, published_by`,
            [segment('row')],
          )
        )[0],
    );
    expect(row).toEqual({
      brief: {},
      document: null,
      sources: [],
      error_code: null,
      tokens: 0,
      attempts: 0,
      lease_until: null,
      created_by: null,
      created: true,
      updated: true,
      published_at: null,
      published_by: null,
    });
  });

  it('allows one published and one generating row per segment, any number of the others', async () => {
    const got = await asStaff(async (c) => ({
      published: await put(c, published({ version: 1 })),
      secondPublished: await put(c, published({ version: 2 })),
      generating: await put(c, generating({ version: 3 })),
      secondGenerating: await put(c, generating({ version: 4 })),
      drafts: [await put(c, playbook({ version: 5 })), await put(c, playbook({ version: 6 }))],
      sameVersion: await put(c, playbook({ version: 6 })),
      otherPublished: await put(c, published({ segment: segment('row2') })),
      otherGenerating: await put(c, generating({ segment: segment('row2'), version: 2 })),
    }));
    expect(got).toEqual({
      published: 1,
      secondPublished: UNIQUE,
      generating: 1,
      secondGenerating: UNIQUE,
      drafts: [1, 1],
      sameVersion: UNIQUE,
      otherPublished: 1,
      otherGenerating: 1,
    });
  });

  it('has the index of the generation runner', async () => {
    const rows = await sql(
      `select indexdef from pg_indexes
        where schemaname = 'platform' and tablename = 'knowledge_playbooks'
          and indexname = 'knowledge_playbooks_lease_idx'`,
    );
    expect(rows.map((r) => String(r.indexdef))).toEqual([
      expect.stringContaining('(status, lease_until)'),
    ]);
  });

  it('erp_client gets 42501 for every verb', async () => {
    for (const text of [
      'select 1 from platform.knowledge_playbooks',
      `insert into platform.knowledge_playbooks (segment, version, status, origin)
       values ('cf', 1, 'generating', 'generated')`,
      'update platform.knowledge_playbooks set tokens = tokens',
      'delete from platform.knowledge_playbooks',
    ]) {
      await expect(sql(text, [], 'client'), text).rejects.toMatchObject({ code: DENIED });
    }
  });
});

describe('platform_api.knowledge_playbook_published, as erp_client', () => {
  it('is security definer with pg_temp last, granted to erp_client and erp_admin by name only', async () => {
    const rows = await sql(
      `select p.prosecdef as definer, pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api' and p.proname = 'knowledge_playbook_published'`,
    );
    expect(rows).toEqual([
      {
        definer: true,
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      },
    ]);
  });

  it('answers the published version and document of that segment, and no other column', async () => {
    expect(
      await sql('select * from platform_api.knowledge_playbook_published($1)', [FULL], 'client'),
    ).toEqual([{ version: 2, document: { v: 'two' } }]);
    const api = platformApi('client');
    expect(await api.knowledge_playbook_published(FULL)).toEqual({
      version: 2,
      document: { v: 'two' },
    });
    expect(await api.knowledge_playbook_published(OTHER)).toEqual({
      version: 7,
      document: { v: 'other' },
    });
  });

  it('answers nothing for a segment without a published row, an unknown one or a pattern', async () => {
    const api = platformApi('client');
    for (const s of [DRAFT_ONLY, segment('unknown'), '%', '']) {
      expect(await api.knowledge_playbook_published(s), s).toBeNull();
    }
  });
});
