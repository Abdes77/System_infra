// The table of the tenant's Google Business Profile (TADQS04, migration 4195, Q41.1542):
// `tenant.ads_business_profiles`, written as erp_client inside a tenant context. Each check refuses
// a bad value by its own name and accepts the value at its limit; every row that the states of the
// reading job make can be stored; one row per tenant, which no other tenant reads or changes.
import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { TENANT_TABLES } from '../src/tenant-tables.ts';
import { newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, DENIED, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const TABLE = 'ads_business_profiles';
const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const STATES = ['listing', 'choose', 'ready', 'not_verified', 'closed', 'lost', 'failed'];
const AT = '2026-12-01T09:00:00Z';

type Conn = Parameters<typeof countOrCode>[0];

/** The factory's valid row for `tenant` (`ready`, facts, every time), with `over` set on it. */
const rowOf = (tenant: string, over: JsonObject = {}): JsonObject => {
  const make = tenantRows[TABLE];
  if (make === undefined) throw new Error(`no row factory for ${TABLE}`);
  return { ...make(tenant).row, ...over };
};
const code = (c: Conn, row: JsonObject) => {
  const { text, params } = insertSql(TABLE, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** Runs one statement as the client; `stored`, or the code and the constraint it broke. */
const outcome = (target: Parameters<typeof inTenant>[1], tenant: string, row: JsonObject) =>
  inTenant('client', target, tenant, (c) => {
    const { text, params } = insertSql(TABLE, row);
    return c.query(text, params).then(
      () => 'stored',
      (e: unknown) => {
        const { code, constraint_name } = e as { code?: string; constraint_name?: string };
        return { code, constraint_name };
      },
    );
  });

/** An object that PostgreSQL prints in `bytes` bytes: `{"x": "…"}` is 9 besides the text. */
const objectOf = (bytes: number, letter = 'x') => {
  const each = Buffer.byteLength(letter);
  const room = bytes - 9;
  return { x: letter.repeat(Math.floor(room / each)) + 'x'.repeat(room % each) };
};
const LIST = {
  items: [{ id: '4711000000000000001', title: 'Harbour Bikes', city: 'Portland', verified: true }],
  cursor: null,
};
const PLACE = {
  items: [],
  cursor: {
    accounts: ['100000000000000000001'],
    at: 0,
    token: 'page-2',
    accountsToken: null,
    requests: 1,
  },
};
const FACTS = { title: 'Harbour Bikes' };
/** What a line of the table "States" calls "drop", and no location. */
const DROPPED = { facts: null, candidates: null, missing_at: null };
const LISTING = { ...DROPPED, state: 'listing', location_id: null, candidates: LIST };
const CHOOSE = { ...LISTING, state: 'choose' };
/** Neither a location nor a list nor facts nor any time. */
const BARE = {
  ...DROPPED,
  location_id: null,
  listed_at: null,
  read_at: null,
  next_read_at: null,
  asked_at: null,
  tried_at: null,
};

describe('the checks of tenant.ads_business_profiles', () => {
  // Each bad value with the check that names it: where a row breaks two, PostgreSQL reports the
  // one whose name comes first.
  const bad: [string, string, JsonObject][] = [
    ['a location id of 26 digits', 'location_id_check', { location_id: '1'.repeat(26) }],
    ['an empty location id', 'location_id_check', { location_id: '' }],
    ['a location id with its path', 'location_id_check', { location_id: 'locations/4711' }],
    ['a location id ending in a newline', 'location_id_check', { location_id: '4711\n' }],
    ['a location id of other digits', 'location_id_check', { location_id: '٤٧١١' }],
    ['an unknown state', 'state_check', { state: 'expired', facts: null }],
    ['a state in upper case', 'state_check', { state: 'READY', facts: null }],
    ['an empty state', 'state_check', { state: '', facts: null }],
    ['an error code of 65 characters', 'error_code_check', { error_code: 'e'.repeat(65) }],
    ['an empty error code', 'error_code_check', { error_code: '' }],
    ['a text as the error code', 'error_code_check', { error_code: 'Not found: Harbour Bikes' }],
    ['an error code ending in a newline', 'error_code_check', { error_code: 'http_404\n' }],
    ['version 0', 'version_check', { version: 0 }],
    ['a negative version', 'version_check', { version: -1 }],
    ['candidates that are a list', 'candidates_object', { ...LISTING, candidates: LIST.items }],
    ['candidates that are a text', 'candidates_object', { ...LISTING, candidates: 'Harbour' }],
    ['candidates of 65,537 bytes', 'candidates_size', { ...LISTING, candidates: objectOf(65_537) }],
    [
      'candidates of 65,537 bytes in fewer characters',
      'candidates_size',
      { ...LISTING, candidates: objectOf(65_537, 'é') },
    ],
    ['candidates without listed_at', 'candidates_state', { ...LISTING, listed_at: null }],
    ...STATES.filter((s) => s !== 'listing' && s !== 'choose').map(
      (state): [string, string, JsonObject] => [
        `candidates in ${state}`,
        'candidates_state',
        { ...LISTING, state },
      ],
    ),
    ['candidates beside a location', 'candidates_location', { ...LISTING, location_id: '4711' }],
    ['choose without candidates', 'choose_candidates', { ...CHOOSE, candidates: null }],
    ['choose with a place to go on', 'choose_candidates', { ...CHOOSE, candidates: PLACE }],
    ['facts that are a list', 'facts_object', { facts: [FACTS] }],
    ['facts that are a text', 'facts_object', { facts: 'Harbour Bikes' }],
    ['facts of 32,769 bytes', 'facts_size', { facts: objectOf(32_769) }],
    ['facts of 32,769 bytes in fewer characters', 'facts_size', { facts: objectOf(32_769, 'é') }],
    ['facts without read_at', 'facts_state', { read_at: null }],
    ...STATES.filter((s) => s !== 'ready' && s !== 'failed').map(
      (state): [string, string, JsonObject] => [
        `facts in ${state}`,
        state === 'choose' ? 'choose_candidates' : 'facts_state',
        { state },
      ],
    ),
    ['facts without a location', 'facts_location', { location_id: null }],
    ['ready without facts', 'ready_facts', { facts: null }],
    ['closed without a location', 'state_location', { ...BARE, state: 'closed' }],
    ['lost with a location', 'state_location', { ...BARE, state: 'lost', location_id: '4711' }],
  ];
  it.each(bad)('refuse %s (%s)', async (_what, name, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      expect(await outcome(target, tenant, rowOf(tenant, over)), id).toEqual({
        code: CHECK,
        constraint_name: `ads_business_profiles_${name}`,
      });
    }
  });

  // A JSON null is a value of the column and no missing one: it is neither facts nor a list.
  it.each([
    ['candidates', 'listing', null],
    ['facts', 'ready', '4711'],
  ])('refuse a JSON null as %s', async (column, state, location) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, (c) =>
        countOrCode(
          c,
          `with i as (insert into tenant.ads_business_profiles
               (tenant_id, connection_id, state, location_id, listed_at, read_at, ${column})
             values ($1::uuid, $2::uuid, $3, $4, now(), now(), 'null'::jsonb) returning 1)
           select count(*)::int as n from i`,
          [tenant, newId(), state, location],
        ),
      );
      expect(got, id).toBe(CHECK);
    }
  });

  const good: [string, JsonObject][] = [
    ['the factory row', {}],
    ['a location id of 1 digit', { location_id: '0' }],
    ['a location id of 25 digits', { location_id: '9'.repeat(25) }],
    ['an error code of 64 characters', { error_code: `http_404_${'e'.repeat(55)}` }],
    ['an error code of 1 character', { error_code: '_' }],
    ['version 1', { version: 1 }],
    ['the largest version', { version: 2_147_483_647 }],
    ['candidates of 65,536 bytes', { ...LISTING, candidates: objectOf(65_536) }],
    ['candidates of 65,536 bytes, two each', { ...LISTING, candidates: objectOf(65_536, 'é') }],
    ['facts of 32,768 bytes', { facts: objectOf(32_768) }],
    ['facts of 32,768 bytes, two each', { facts: objectOf(32_768, 'é') }],
    ['a list to choose from without the member `cursor`', { ...CHOOSE, candidates: { items: [] } }],
    // The least that each state asks for.
    ['the least of listing', { ...BARE, state: 'listing' }],
    ['the least of choose', { ...BARE, state: 'choose', candidates: LIST, listed_at: AT }],
    ['the least of ready', { ...BARE, location_id: '4711', facts: FACTS, read_at: AT }],
    ['the least of not_verified', { ...BARE, state: 'not_verified' }],
    ['the least of closed', { ...BARE, state: 'closed', location_id: '4711' }],
    ['the least of lost', { ...BARE, state: 'lost' }],
    ['the least of failed', { ...BARE, state: 'failed' }],
  ];
  it.each(good)('accept %s', async (_what, over) => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      expect(await outcome(target, tenant, rowOf(tenant, over)), id).toBe('stored');
    }
  });

  it('hold for an update as for an insert', async () => {
    const tenant = newTenantId();
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const set = (what: string) =>
          countOrCode(
            c,
            `with u as (update tenant.ads_business_profiles set ${what}
                where tenant_id = $1::uuid returning 1) select count(*)::int as n from u`,
            [tenant],
          );
        return [
          await code(c, rowOf(tenant)),
          await set(`state = 'closed'`),
          await set('read_at = null'),
          await set(`candidates = '{}'`),
          // Line T4: facts that are too old go together with the state, never alone.
          await set('facts = null'),
          await set(`state = 'failed', error_code = 'expired', facts = null`),
        ];
      });
      expect(got, id).toEqual([1, CHECK, CHECK, CHECK, CHECK, 1]);
    }
  });
});

describe('the states of the reading job', () => {
  // One row per line of the table "States" (autobuild/steps/TADQ-common.md, section 3) that leaves
  // a row of its own shape; the lines that write nothing or only `tried_at` have none.
  const lines: [string, JsonObject][] = [
    [
      'new',
      {
        ...LISTING,
        candidates: null,
        listed_at: null,
        read_at: null,
        next_read_at: null,
        tried_at: null,
      },
    ],
    ['L1', { ...LISTING, candidates: PLACE, read_at: null, tried_at: null }],
    ['L2', { ...DROPPED, state: 'listing', read_at: null, tried_at: null }],
    ['L3', { ...LISTING, state: 'choose', more: true, read_at: null }],
    ['L4', { ...DROPPED, state: 'not_verified', location_id: null, more: true, read_at: null }],
    ['L5', { ...DROPPED, state: 'failed', location_id: null, error_code: 'http_403' }],
    ['R1', { missing_at: null }],
    ['R2', { ...DROPPED, state: 'closed' }],
    ['R3', { ...DROPPED, state: 'not_verified' }],
    ['R4', { missing_at: AT, tried_at: AT }],
    ['R4 in failed', { state: 'failed', error_code: 'invalid_answer', missing_at: AT }],
    ['R5', { ...DROPPED, state: 'lost', location_id: null, error_code: 'http_404' }],
    ['R7', { state: 'failed', error_code: 'response_too_large' }],
    ['C1', { ...DROPPED, state: 'lost', location_id: null, error_code: 'oauth_refresh_failed' }],
    ['C5', { ...LISTING, candidates: null, listed_at: null, read_at: null, tried_at: null }],
    ['T4', { state: 'failed', facts: null, error_code: 'expired' }],
    ['T5', { ...LISTING, candidates: null, tried_at: null }],
  ];
  it.each(lines)('%s can be stored and reads back as it was written', async (_line, over) => {
    const tenant = newTenantId();
    const row = rowOf(tenant, over);
    for (const { id, target } of tenantDatabases()) {
      const got = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql(TABLE, row);
        await c.query(text, params);
        // The stored row holds every member of the written one, the times as moments.
        return c.query(
          `select p.state, p.facts, p.candidates, p.location_id, p.error_code,
                  (p.listed_at, p.read_at, p.next_read_at, p.asked_at, p.tried_at, p.missing_at)
                    is not distinct from
                  (r.listed_at, r.read_at, r.next_read_at, r.asked_at, r.tried_at, r.missing_at)
                    as times
             from tenant.ads_business_profiles p,
                  jsonb_populate_record(null::tenant.ads_business_profiles, $1::jsonb) r`,
          params,
        );
      });
      const { state, facts = null, candidates = null, location_id, error_code = null } = row;
      expect(got, id).toEqual([{ state, facts, candidates, location_id, error_code, times: true }]);
    }
  });
});

describe('the columns and keys of tenant.ads_business_profiles', () => {
  it('give the defaults: only `more`, `version` and the two times of the row have one', async () => {
    const tenant = newTenantId();
    const connection = newId();
    for (const { id, target } of tenantDatabases()) {
      const rows = await inTenant('client', target, tenant, async (c) => {
        const { text, params } = insertSql(TABLE, {
          tenant_id: tenant,
          connection_id: connection,
          state: 'listing',
        });
        await c.query(text, params);
        return c.query(
          `select to_jsonb(p) - 'created_at' - 'updated_at' as row,
                  created_at = now() and updated_at = now() as at
             from tenant.ads_business_profiles p`,
        );
      });
      expect(rows, id).toEqual([
        {
          row: {
            tenant_id: tenant,
            connection_id: connection,
            location_id: null,
            state: 'listing',
            candidates: null,
            more: false,
            listed_at: null,
            facts: null,
            read_at: null,
            next_read_at: null,
            asked_at: null,
            tried_at: null,
            missing_at: null,
            error_code: null,
            version: 1,
          },
          at: true,
        },
      ]);
    }
  });

  it('refuse a null in every required column', async () => {
    const tenant = newTenantId();
    const columns = ['connection_id', 'state', 'more', 'version', 'created_at', 'updated_at'];
    for (const { id, target } of tenantDatabases()) {
      for (const column of columns) {
        const got = await inTenant('client', target, tenant, (c) =>
          code(c, rowOf(tenant, { state: 'closed', facts: null, [column]: null })),
        );
        expect(got, `${id}: ${column}`).toBe(NOT_NULL);
      }
    }
  });

  it('every time has its zone, the key is the tenant alone, and there is no foreign key', async () => {
    for (const { id, target } of tenantDatabases()) {
      const { indexes, fks, times } = await withConn('migrator', target, async (c) => ({
        indexes: await c.query<{ name: string; def: string }>(
          `select indexname::text as name, indexdef::text as def from pg_indexes
            where schemaname = 'tenant' and tablename = 'ads_business_profiles'`,
        ),
        fks: await c.query(
          `select conname::text from pg_constraint
            where contype = 'f' and 'tenant.ads_business_profiles'::regclass in (conrelid, confrelid)`,
        ),
        times: await c.query<{ type: string; n: number }>(
          `select format_type(atttypid, null) as type, count(*)::int as n from pg_attribute
            where attrelid = 'tenant.ads_business_profiles'::regclass and attnum > 0
              and attname like '%\\_at' group by 1`,
        ),
      }));
      expect(
        indexes.map((r) => [r.name, r.def.replace(/^.* USING /, '')]),
        id,
      ).toEqual([['ads_business_profiles_pkey', 'btree (tenant_id)']]);
      expect(fks, id).toEqual([]);
      expect(times, id).toEqual([{ type: 'timestamp with time zone', n: 8 }]);
    }
  });

  it('a restore never rewinds it', () => {
    expect(TENANT_TABLES[TABLE]).toEqual({ restore: 'keep' });
  });
});

describe('the isolation of tenant.ads_business_profiles', () => {
  it('one row per tenant, which no other tenant reads, changes, deletes or writes', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    // Two tenants may show the same location through the same outside account.
    const same = { connection_id: newId() };
    for (const { id, target } of tenantDatabases()) {
      const purge = (tenant: string) =>
        inTenant(
          'migrator',
          target,
          tenant,
          (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]),
          true,
        );
      /** The whole row of `tenant` as text, seen by itself. */
      const own = (tenant: string) =>
        inTenant('client', target, tenant, (c) =>
          c.query(
            'select tenant_id::text as tenant, p::text as row from tenant.ads_business_profiles p',
          ),
        );
      const statement = (tenant: string | null, text: string, params: unknown[]) =>
        inTenant('client', target, tenant, (c) => countOrCode(c, text, params), true);
      try {
        for (const tenant of [a, b]) {
          const put = await inTenant(
            'client',
            target,
            tenant,
            (c) => code(c, rowOf(tenant, same)),
            true,
          );
          expect(put, id).toBe(1);
        }
        const before = { a: await own(a), b: await own(b) };
        expect(before.a, id).toEqual([{ tenant: a, row: expect.stringContaining(a) }]);
        expect(before.b, id).toEqual([{ tenant: b, row: expect.stringContaining(b) }]);
        // Without a tenant nothing is seen; a second row of a tenant is refused, whatever it holds.
        const read = 'select count(*)::int as n from tenant.ads_business_profiles';
        expect(await statement(null, read, []), id).toBe(0);
        const second = rowOf(a, { ...LISTING, connection_id: newId() });
        expect(await inTenant('client', target, a, (c) => code(c, second)), id).toBe(UNIQUE);
        // B asks for A's row by its key, then with no condition at all (its own row only).
        const update = `with u as (update tenant.ads_business_profiles set more = true
          where tenant_id = $1::uuid returning 1) select count(*)::int as n from u`;
        const remove = `with d as (delete from tenant.ads_business_profiles
          where tenant_id = $1::uuid returning 1) select count(*)::int as n from d`;
        expect(await statement(b, `${read} where tenant_id = $1::uuid`, [a]), id).toBe(0);
        expect(await statement(b, update, [a]), id).toBe(0);
        expect(await statement(b, remove, [a]), id).toBe(0);
        // It can neither write a row for A nor give its own row to A.
        expect(await inTenant('client', target, b, (c) => code(c, rowOf(a))), id).toBe(DENIED);
        const give = `with u as (update tenant.ads_business_profiles set tenant_id = $1::uuid
          returning 1) select count(*)::int as n from u`;
        expect(await statement(b, give, [newTenantId()]), id).toBe(DENIED);
        expect({ a: await own(a), b: await own(b) }, id).toEqual(before);
        const all = `with d as (delete from tenant.ads_business_profiles returning 1)
          select count(*)::int as n from d`;
        expect(await statement(b, all, []), id).toBe(1);
        expect({ a: await own(a), b: await own(b) }, id).toEqual({ a: before.a, b: [] });
      } finally {
        await purge(a);
        await purge(b);
      }
    }
  });
});
