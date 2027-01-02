// The tables of the websites (migrations 4502 to 4508, step TWS1S02, and 4510, step TWS8S01a; docs/design/part-45.md section
// 4), written as erp_client inside a tenant context: each takes its factory row, each check, unique
// rule and foreign key refuses a bad value, two tenants never reach each other's rows, and
// `tenant_fn.purge_tenant` deletes a tenant with a live website whole and nothing of its neighbour.
// What the triggers refuse is in sites-yes.test.ts, and for the entries in
// packages/server/test/sites/entries/store.test.ts.
import { afterAll, describe, expect, it } from 'vitest';
import type { DbTarget, JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { countOrCode, insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

const CHECK = '23514';
const UNIQUE = '23505';
const NOT_NULL = '23502';
const FOREIGN_KEY = '23503';
const DENIED = '42501';
const TABLES = [
  'sites',
  'site_versions',
  'site_approvals',
  'site_previews',
  'site_outcomes',
  'site_images',
  'site_flags',
  'site_entries',
];
const HEX = 'a'.repeat(64);

const tenants: string[] = [];
const newTenant = (): string => {
  const tenant = newTenantId();
  tenants.push(tenant);
  return tenant;
};
afterAll(async () => {
  for (const tenant of tenants) await purgeTenant(tenant);
});

const make = (table: string, tenant: string) => {
  const factory = tenantRows[table];
  if (factory === undefined) throw new Error(`no row factory for ${table}`);
  return factory(tenant);
};
/** 1, or the SQLSTATE the insert is refused with. */
const code = (c: SqlRunner, table: string, row: JsonObject) => {
  const { text, params } = insertSql(table, row);
  return countOrCode(c, `with i as (${text} returning 1) select count(*)::int as n from i`, params);
};
/** Inserts the factory row of `table` with its parents and `over` set on it; the answer. */
const put = async (c: SqlRunner, table: string, tenant: string, over: JsonObject = {}) => {
  const { parents = [], row } = make(table, tenant);
  for (const parent of parents) expect(await code(c, parent.table, parent.row)).toBe(1);
  return code(c, table, { ...row, ...over });
};
const YES = { decision: 'yes', purpose: 'go_live', sha256: HEX, feedback: null };

describe.each(tenantDatabases())('the tables of the websites, database $id', ({ target }) => {
  it('take the factory row of each table as erp_client in a tenant context', async () => {
    const tenant = newTenantId();
    const got = await inTenant('client', target, tenant, async (c) => {
      const out: (number | string)[] = [];
      for (const table of TABLES) out.push(await put(c, table, tenant));
      return out;
    });
    expect(got).toEqual(TABLES.map(() => 1));
  });

  it('give the defaults of the design', async () => {
    const tenant = newTenantId();
    const got = await inTenant('client', target, tenant, async (c) => {
      await put(c, 'site_outcomes', tenant);
      const [site] = await c.query(
        `select status, live_approval_id, previous_approval_id, stopped_code, rev,
                created_at = now() and updated_at = now() as dated from tenant.sites`,
      );
      const [outcome] = await c.query(
        'select state, record_id, amount_minor, customer_at from tenant.site_outcomes',
      );
      return { site, outcome };
    });
    expect(got).toEqual({
      site: {
        status: 'new',
        live_approval_id: null,
        previous_approval_id: null,
        stopped_code: null,
        rev: 1,
        dated: true,
      },
      outcome: { state: 'counted', record_id: null, amount_minor: null, customer_at: null },
    });
  });

  // Written as the migrator, whom the triggers let through: here the checks of the table answer.
  const bad: [string, string, JsonObject][] = [
    ['sites', 'an empty name', { name: '' }],
    ['sites', 'a name of 121 characters', { name: 'n'.repeat(121) }],
    ['sites', 'an unknown status', { status: 'online' }],
    ['sites', 'live without an approval', { status: 'live' }],
    ['sites', 'stopped without a code', { status: 'stopped' }],
    ['sites', 'a stopped_code while it is not stopped', { stopped_code: 'fake_bank' }],
    ['sites', 'a stopped_code that is a text', { status: 'stopped', stopped_code: 'Fake bank' }],
    ['sites', 'a rev of 0', { rev: 0 }],
    ['site_versions', 'a number of 0', { number: 0 }],
    ['site_versions', 'an unknown origin', { origin: 'import' }],
    ['site_versions', 'a doc that is a list', { doc: [] }],
    ['site_versions', 'a doc over 1 MB', { doc: { name: 'd'.repeat(1_048_576) } }],
    ['site_versions', 'a hash of 63 characters', { sha256: 'a'.repeat(63) }],
    ['site_versions', 'a hash in upper case', { sha256: 'A'.repeat(64) }],
    ['site_approvals', 'an unknown decision', { decision: 'maybe', feedback: null }],
    ['site_approvals', 'a yes without a purpose', { ...YES, purpose: null }],
    ['site_approvals', 'a yes with an unknown purpose', { ...YES, purpose: 'show' }],
    ['site_approvals', 'a yes without a hash', { ...YES, sha256: null }],
    ['site_approvals', 'a yes with a hash that is not hex', { ...YES, sha256: 'z'.repeat(64) }],
    ['site_approvals', 'a yes without a person', { ...YES, user_id: null }],
    ['site_approvals', 'a yes with a feedback', { ...YES, feedback: 'Nice.' }],
    ['site_approvals', 'a feedback without its text', { feedback: null }],
    ['site_approvals', 'a feedback with an empty text', { feedback: '' }],
    ['site_approvals', 'a feedback of 4001 characters', { feedback: 'f'.repeat(4001) }],
    ['site_approvals', 'a feedback with a purpose', { purpose: 'test' }],
    ['site_approvals', 'a feedback with a hash', { sha256: HEX }],
    ['site_approvals', 'a withdrawal with a text', { decision: 'withdrawn' }],
    [
      'site_approvals',
      'a clearing with a hash',
      { decision: 'staff_cleared', feedback: null, sha256: HEX },
    ],
    ['site_previews', 'a token_hash of 63 characters', { token_hash: 'a'.repeat(63) }],
    ['site_previews', 'a token_hash that is not hex', { token_hash: 'g'.repeat(64) }],
    ['site_outcomes', 'an empty page_key', { page_key: '' }],
    ['site_outcomes', 'a section_id of 101 characters', { section_id: 's'.repeat(101) }],
    ['site_outcomes', 'an unknown via', { via: 'phone' }],
    ['site_outcomes', 'an unknown kind', { kind: 'visit' }],
    ['site_outcomes', 'an unknown consent', { consent: 'yes' }],
    ['site_outcomes', 'an unknown state', { state: 'gone' }],
    ['site_outcomes', 'a landing of 2001 characters', { landing: 'l'.repeat(2001) }],
    ['site_outcomes', 'an amount without a currency', { amount_minor: 1000 }],
    ['site_outcomes', 'a currency without an amount', { currency: 'EUR' }],
    ['site_outcomes', 'a currency in lower case', { amount_minor: 1000, currency: 'eur' }],
    ['site_outcomes', 'a customer amount without a currency', { customer_minor: 1000 }],
    ['site_outcomes', 'a customer currency without an amount', { customer_currency: 'EUR' }],
    [
      'site_outcomes',
      'a customer currency of two letters',
      { customer_minor: 1000, customer_currency: 'EU' },
    ],
    ['site_images', 'a hash that is not hex', { sha256: 'g'.repeat(64) }],
    ['site_images', 'a width of 0', { width: 0 }],
    ['site_images', 'a height of 0', { height: 0 }],
    ['site_images', 'sizes that are no list', { sizes: {} }],
    ['site_images', 'a source with a space', { source: 'own upload' }],
    ['site_images', 'a source of 41 characters', { source: 's'.repeat(41) }],
    ['site_images', 'a source_url of 2001 characters', { source_url: 'u'.repeat(2001) }],
    ['site_flags', 'no codes', { codes: [] }],
    ['site_flags', 'a code that is null', { codes: ['asks_card_number', null] }],
    ['site_flags', 'codes of 4001 bytes', { codes: ['c'.repeat(4001)] }],
    ['site_flags', 'an unknown source', { source: 'person' }],
    ['site_entries', 'an empty page_key', { page_key: '' }],
    ['site_entries', 'a section_id of 101 characters', { section_id: 's'.repeat(101) }],
    ['site_entries', 'an unknown kind', { kind: 'chat' }],
    ['site_entries', 'an empty reference', { reference: '' }],
    ['site_entries', 'a reference of 101 characters', { reference: 'r'.repeat(101) }],
    ['site_entries', 'answers that are a list', { answers: [] }],
    ['site_entries', 'answers over 64 kB', { answers: { items: 'a'.repeat(65_536) } }],
    ['site_entries', 'an unknown state', { state: 'new' }],
    ['site_entries', 'three person keys', { person_keys: [HEX, HEX, HEX] }],
    ['site_entries', 'a person key that is not hex', { person_keys: ['g'.repeat(64)] }],
    ['site_entries', 'a person key of 63 characters', { person_keys: [HEX, 'a'.repeat(63)] }],
    ['site_entries', 'a person key that is null', { person_keys: [HEX, null] }],
    ['site_entries', 'two keys in one element', { person_keys: [`${HEX},${HEX}`] }],
    ['site_entries', 'a person key without answers', { answers: null, person_keys: [HEX] }],
    ['site_entries', 'a landing of 2001 characters', { landing: 'l'.repeat(2001) }],
    ['site_entries', 'an unknown consent', { consent: 'yes' }],
    ...[
      'https://www.example.test/offer',
      '//www.example.test/offer',
      '/offer?gclid=Click987',
      '/offer?utm_source=paper&gclid=Click987',
      '/offer?utm_=paper',
      '/offer#part',
      '/of fer',
      'offer',
      '',
    ].map((landing): [string, string, JsonObject] => [
      'site_entries',
      `a denied one with the landing "${landing}"`,
      { consent: 'denied', landing },
    ]),
    ['site_entries', 'a type without a record', { type_id: newId() }],
    ['site_entries', 'a record without a type', { record_id: newId() }],
    ['site_entries', 'an outcome while it is held', { state: 'held', outcome_id: newId() }],
    ['site_entries', 'an error_code that is a text', { error_code: 'No lead' }],
    ['site_entries', 'an error_code of 41 characters', { error_code: 'e'.repeat(41) }],
    ['site_entries', 'a failed one that says granted', { state: 'failed', consent: 'granted' }],
    ['site_entries', 'a failed one that says unknown', { state: 'failed' }],
    [
      'site_entries',
      'a failed one with a visitor',
      { state: 'failed', consent: 'denied', visitor_id: newId() },
    ],
    [
      'site_entries',
      'a failed one with a landing',
      { state: 'failed', consent: 'denied', landing: '/offer' },
    ],
  ];
  it.each(bad)('%s refuses %s', async (table, _what, over) => {
    const tenant = newTenantId();
    expect(await inTenant('migrator', target, tenant, (c) => put(c, table, tenant, over))).toBe(
      CHECK,
    );
  });

  // Their guard lets an insert through, so the checks answer the app's own roles too.
  it.each(['client', 'admin'] as const)('refuse the same of an entry to erp_%s', async (role) => {
    const tenant = newTenantId();
    await inTenant(role, target, tenant, async (c) => {
      for (const [table, what, over] of bad) {
        if (table !== 'site_entries') continue;
        expect(await put(c, table, tenant, over), what).toBe(CHECK);
      }
    });
  });

  it('refuse a row without a required value', async () => {
    const tenant = newTenantId();
    const required: [string, string[]][] = [
      ['sites', ['name', 'status', 'rev']],
      ['site_versions', ['site_id', 'number', 'origin', 'doc', 'sha256']],
      ['site_approvals', ['site_id', 'version_id', 'decision', 'at']],
      ['site_previews', ['token_hash', 'version_id', 'expires_at']],
      [
        'site_outcomes',
        [
          'site_id',
          'version_id',
          'page_key',
          'section_id',
          'via',
          'source_id',
          'kind',
          'at',
          'consent',
          'state',
        ],
      ],
      ['site_images', ['site_id', 'sha256', 'width', 'height', 'sizes', 'source']],
      ['site_flags', ['site_id', 'version_id', 'codes', 'source', 'at']],
      [
        'site_entries',
        [
          'site_id',
          'version_id',
          'page_key',
          'section_id',
          'kind',
          'command_id',
          'state',
          'suspect',
          'person_keys',
          'consent',
          'created_at',
        ],
      ],
    ];
    await inTenant('migrator', target, tenant, async (c) => {
      for (const [table, columns] of required) {
        for (const column of columns) {
          const got = await put(c, table, tenant, { [column]: null });
          expect(got, `${table}.${column}`).toBe(NOT_NULL);
        }
      }
    });
  });

  it('accept every valid value at its limit', async () => {
    const tenant = newTenantId();
    const good: [string, JsonObject][] = [
      ['sites', { name: 'n'.repeat(120) }],
      ['sites', { status: 'paused' }],
      ['sites', { status: 'stopped', stopped_code: 'c'.repeat(64) }],
      ['sites', { status: 'live', live_approval_id: newId() }],
      ...['automation', 'person', 'test'].map((origin): [string, JsonObject] => [
        'site_versions',
        { origin, based_on: newId() },
      ]),
      ['site_approvals', { ...YES }],
      ['site_approvals', { ...YES, purpose: 'test' }],
      ['site_approvals', { feedback: 'f'.repeat(4000) }],
      ['site_approvals', { decision: 'withdrawn', feedback: null }],
      ['site_approvals', { decision: 'staff_cleared', feedback: null, user_id: null }],
      ...['form', 'booking', 'shop', 'chat'].map((via): [string, JsonObject] => [
        'site_outcomes',
        { via },
      ]),
      ...['lead', 'booking', 'sale'].map((kind): [string, JsonObject] => [
        'site_outcomes',
        { kind },
      ]),
      ...['granted', 'denied', 'unknown'].map((consent): [string, JsonObject] => [
        'site_outcomes',
        { consent, state: 'taken_back', landing: 'l'.repeat(2000) },
      ]),
      [
        'site_outcomes',
        {
          amount_minor: 5_000_000_000,
          currency: 'EUR',
          customer_at: '2026-12-01T00:00:00Z',
          customer_minor: 0,
          customer_currency: 'USD',
        },
      ],
      ['site_images', { source: 's'.repeat(40), source_url: 'u'.repeat(2000), sizes: [] }],
      ['site_flags', { codes: ['asks_card_number', 'known_bank'], source: 'nightly' }],
      ...['form', 'booking', 'order'].map((kind): [string, JsonObject] => [
        'site_entries',
        { kind, reference: 'r'.repeat(100), landing: 'l'.repeat(2000), visitor_id: newId() },
      ]),
      // `{"i": "…"}` is 9 characters around the text.
      ['site_entries', { answers: { i: 'a'.repeat(65_536 - 9) }, person_keys: [HEX, HEX] }],
      ['site_entries', { answers: null, person_keys: [], state: 'done', consent: 'granted' }],
      ['site_entries', { state: 'held', suspect: true, error_code: 'e'.repeat(40) }],
      ...[null, '/', '/offer', '/a//b/%C3%A5?UTM_Source=&utm_id=1%262'].map(
        (landing): [string, JsonObject] => ['site_entries', { consent: 'denied', landing }],
      ),
      ['site_entries', { state: 'failed', consent: 'denied', error_code: 'person_erased' }],
      [
        'site_entries',
        {
          type_id: newId(),
          record_id: newId(),
          lead_command_id: newId(),
          outcome_id: newId(),
          told_at: '2026-12-01T00:00:00Z',
        },
      ],
    ];
    await inTenant('migrator', target, tenant, async (c) => {
      for (const [table, over] of good) {
        expect(await put(c, table, tenant, over), `${table} ${JSON.stringify(over)}`).toBe(1);
      }
    });
  });

  it('refuse a second number, picture, outcome or token, not in another site or tenant', async () => {
    const [a, b] = [newTenantId(), newTenantId()];
    const token = { token_hash: HEX };
    const outcome = { via: 'form', source_id: newId() };
    const command = { command_id: newId() };
    const own = await inTenant('client', target, a, async (c) => {
      const version = make('site_versions', a).row;
      const image = make('site_images', a).row;
      const [one, two] = [make('sites', a).row, make('sites', a).row];
      for (const site of [one, two]) await code(c, 'sites', site);
      const of = (row: JsonObject, site: JsonObject, over: JsonObject = {}): JsonObject => ({
        ...row,
        id: newId(),
        site_id: site.id as string,
        ...over,
      });
      return {
        versions: [
          await code(c, 'site_versions', of(version, one)),
          await code(c, 'site_versions', of(version, one)),
          await code(c, 'site_versions', of(version, one, { number: 2 })),
          await code(c, 'site_versions', of(version, two)),
        ],
        images: [
          await code(c, 'site_images', of(image, one)),
          await code(c, 'site_images', of(image, one)),
          await code(c, 'site_images', of(image, two)),
        ],
        outcomes: [
          await put(c, 'site_outcomes', a, outcome),
          await put(c, 'site_outcomes', a, outcome),
          await put(c, 'site_outcomes', a, { ...outcome, via: 'chat' }),
        ],
        previews: [
          await put(c, 'site_previews', a, token),
          await put(c, 'site_previews', a, token),
        ],
        entries: [
          await put(c, 'site_entries', a, command),
          await put(c, 'site_entries', a, command),
        ],
      };
    });
    expect(own).toEqual({
      versions: [1, UNIQUE, 1, 1],
      images: [1, UNIQUE, 1],
      outcomes: [1, UNIQUE, 1],
      previews: [1, UNIQUE],
      entries: [1, UNIQUE],
    });
    const theirs = await inTenant('client', target, b, async (c) => [
      await put(c, 'site_outcomes', b, outcome),
      await put(c, 'site_previews', b, token),
      await put(c, 'site_entries', b, command),
    ]);
    expect(theirs).toEqual([1, 1, 1]);
  });

  it('name a site and a version that exist, except based_on and a preview', async () => {
    const tenant = newTenantId();
    await inTenant('migrator', target, tenant, async (c) => {
      const nowhere: [string, string][] = [
        ['site_versions', 'site_id'],
        ['site_approvals', 'site_id'],
        ['site_approvals', 'version_id'],
        ['site_outcomes', 'site_id'],
        ['site_images', 'site_id'],
        ['site_flags', 'site_id'],
        ['site_flags', 'version_id'],
        ['site_entries', 'site_id'],
      ];
      for (const [table, column] of nowhere) {
        const got = await put(c, table, tenant, { [column]: newId() });
        expect(got, `${table}.${column}`).toBe(FOREIGN_KEY);
      }
      expect(await put(c, 'site_versions', tenant, { based_on: newId() })).toBe(1);
      expect(await put(c, 'site_previews', tenant)).toBe(1);
      const cascading = await c.query(
        `select conname::text as name from pg_constraint
          where contype = 'f' and confdeltype <> 'a' and conrelid = any ($1::regclass[])`,
        [`{${TABLES.map((t) => `tenant.${t}`).join(',')}}`],
      );
      expect(cascading).toEqual([]);
    });
  });

  /** Every column of every row of `tenant` in the tables, as the owner reads them. */
  const rowsOf = (tenant: string) =>
    inTenant('migrator', target, tenant, async (c) => {
      const out: Record<string, unknown[]> = {};
      for (const table of TABLES) {
        const rows = await c.query(
          `select to_jsonb(t)::text as row from tenant.${table} t order by to_jsonb(t)::text`,
        );
        out[table] = rows.map((r) => r.row);
      }
      return out;
    });

  /** A tenant as it is in use: a live site agreed to by a person, with something in each table. */
  const inUse = async (): Promise<string> => {
    const tenant = newTenant();
    const site = make('sites', tenant).row;
    const siteId = site.id as string;
    const { row: version } = make('site_versions', tenant);
    const of = (table: string, over: JsonObject = {}): JsonObject => ({
      ...make(table, tenant).row,
      site_id: siteId,
      ...over,
    });
    const versionId = version.id as string;
    const next = { ...version, id: newId(), site_id: siteId, number: 2, based_on: versionId };
    const yes = of('site_approvals', {
      ...YES,
      version_id: versionId,
      sha256: version.sha256 as string,
    });
    const rows: [string, JsonObject][] = [
      ['sites', site],
      ['site_versions', { ...version, site_id: siteId }],
      ['site_versions', next],
      ['site_approvals', yes],
      ['site_approvals', of('site_approvals', { version_id: next.id })],
      ['site_previews', { ...make('site_previews', tenant).row, version_id: next.id }],
      ['site_outcomes', of('site_outcomes', { version_id: versionId })],
      ['site_images', of('site_images')],
      ['site_entries', of('site_entries', { version_id: versionId })],
    ];
    await inTenant(
      'client',
      target,
      tenant,
      async (c) => {
        for (const [table, row] of rows) expect(await code(c, table, row), table).toBe(1);
        await c.query(
          `update tenant.sites set status = 'live', live_approval_id = $1::uuid,
                                   previous_approval_id = $1::uuid`,
          [yes.id],
        );
        // Flagged while it is online, by the nightly look.
        const flag = of('site_flags', { version_id: versionId, source: 'nightly' });
        expect(await code(c, 'site_flags', flag)).toBe(1);
      },
      true,
    );
    return tenant;
  };

  it('keep two tenants apart: nothing read, changed, deleted, added or moved', async () => {
    const [a, b] = [await inUse(), await inUse()];
    const before = await rowsOf(b);
    for (const table of TABLES) expect(before[table]?.length, table).toBeGreaterThan(0);
    for (const role of ['client', 'admin'] as const) {
      await inTenant(role, target, a, async (c) => {
        const n = (text: string, params: unknown[]) => countOrCode(c, text, params as string[]);
        for (const table of TABLES) {
          const what = `${role} ${table}`;
          const where = 'where tenant_id = $1::uuid';
          const all = `select count(*)::int as n from tenant.${table}`;
          expect(await n(`${all} ${where}`, [b]), what).toBe(0);
          expect(await n(`${all} where tenant_id <> $1::uuid`, [a]), what).toBe(0);
          expect(await n(`${all} ${where}`, [a]), what).toBeGreaterThan(0);
          const same = `with x as (update tenant.${table} set tenant_id = tenant_id ${where} returning 1)
                        select count(*)::int as n from x`;
          expect(await n(same, [b]), what).toBe(0);
          const gone = `with x as (delete from tenant.${table} ${where} returning 1)
                        select count(*)::int as n from x`;
          expect(await n(gone, [b]), what).toBe(0);
          expect(await code(c, table, make(table, b).row), what).toBe(DENIED);
          const move = `update tenant.${table} set tenant_id = $2::uuid ${where}`;
          expect(await n(move, [a, b]), what).toBe(DENIED);
        }
      });
    }
    // A row of A that names B's site or version is refused as one that names nothing.
    const [theirs] = await inTenant('client', target, b, (c) =>
      c.query<{ site: string; version: string }>(
        'select site_id::text as site, id::text as version from tenant.site_versions limit 1',
      ),
    );
    await inTenant('client', target, a, async (c) => {
      const site = { site_id: theirs?.site as string };
      for (const table of ['site_versions', 'site_outcomes', 'site_images', 'site_entries']) {
        expect(await put(c, table, a, site), table).toBe(FOREIGN_KEY);
      }
      const both = { ...site, version_id: theirs?.version as string };
      for (const table of ['site_approvals', 'site_flags']) {
        expect(await put(c, table, a, both), table).toBe(DENIED);
      }
    });
    expect(await rowsOf(b)).toEqual(before);
  });

  /** As the deletion of a company does it before it removes anything. */
  const closeForDeletion = (tenant: string) =>
    withConn('admin', target, (c) =>
      c.query('select tenant_fn.close_tenant_writes($1::uuid)', [tenant]),
    );

  it('keep their rows while the tenant is in use, and give them up in parts once it is being deleted', async () => {
    const [gone, stays] = [await inUse(), await inUse()];
    const before = await rowsOf(stays);
    const all = await rowsOf(gone);
    const batch = (table: string) =>
      withConn('admin', target, async (c) => {
        const [row] = await c.query<{ n: number }>(
          'select tenant_fn.purge_tenant_batch($1::uuid, $2::text, 1) as n',
          [gone, table],
        );
        return row?.n;
      });
    for (const table of TABLES) {
      await expect(batch(table), table).rejects.toMatchObject({
        message: 'not_closed_for_deletion',
      });
    }
    expect(await rowsOf(gone)).toEqual(all);
    await closeForDeletion(gone);
    for (const table of ['site_flags', 'site_approvals']) {
      // One more call than rows: the last finds none.
      const rows = all[table]?.length ?? 0;
      expect(rows, table).toBeGreaterThan(0);
      for (let n = 0; n < rows; n += 1) expect(await batch(table), table).toBe(1);
      expect(await batch(table), table).toBe(0);
    }
    expect(await rowsOf(stays)).toEqual(before);
  });

  it('are emptied by purge_tenant for a tenant with a live, flagged site, and only for it', async () => {
    const [gone, stays] = [await inUse(), await inUse()];
    const before = await rowsOf(stays);
    const purge = (role: 'client' | 'admin', db: DbTarget) =>
      withConn(role, db, (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [gone]));
    // Not a way round the triggers for the app: it may not call it.
    await expect(purge('client', target)).rejects.toMatchObject({ code: DENIED });
    expect((await rowsOf(gone)).sites).toHaveLength(1);
    await closeForDeletion(gone);
    await purge('admin', target);
    expect(await rowsOf(gone)).toEqual(Object.fromEntries(TABLES.map((t) => [t, []])));
    expect(await rowsOf(stays)).toEqual(before);
  });
});
