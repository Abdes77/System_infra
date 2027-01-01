// The tables of consent and visits (migrations 4520 to 4525, step TWS3S02; autobuild/SPEC.md
// Q45.301), written as erp_client inside a tenant context: each takes its factory row, each check,
// unique rule, foreign key and trigger has a value on both sides of its border, two tenants whose
// site, visitor and day have the very same ids never reach each other's rows, and
// `tenant_fn.purge_tenant` deletes a tenant with rows in all six and nothing of its neighbour.
// What `insertBeacon` writes is in write-path/site-beacons.test.ts.
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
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
  'site_visitors',
  'site_consents',
  'site_beacons',
  'site_visits',
  'site_days',
  'site_steps',
];
const ALL = ['sites', ...TABLES];

const tenants: string[] = [];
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
/** Inserts the factory row of `table` with its site and `over` set on it; the answer. */
const put = async (c: SqlRunner, table: string, tenant: string, over: JsonObject = {}) => {
  const { parents = [], row } = make(table, tenant);
  for (const parent of parents) expect(await code(c, parent.table, parent.row)).toBe(1);
  return code(c, table, { ...row, ...over });
};
/** A change as a statement that answers how many rows it reached. */
const counted = (change: string) =>
  `with x as (${change} returning 1) select count(*)::int as n from x`;
/** A list with one text, and an object with one, that PostgreSQL writes with exactly `bytes`. */
const list = (bytes: number) => ['x'.repeat(bytes - 4)];
const object = (bytes: number) => ({ k: 'x'.repeat(bytes - 9) });

/** A column, and values on both sides of the border of its check. */
const borders: [string, string, JsonObject[], JsonObject[]][] = [
  [
    'site_visitors',
    'token_hash',
    [{ token_hash: '0123456789abcdef'.repeat(4) }],
    [
      { token_hash: 'a'.repeat(63) },
      { token_hash: 'a'.repeat(65) },
      { token_hash: 'A'.repeat(64) },
      { token_hash: 'g'.repeat(64) },
    ],
  ],
  [
    'site_visitors',
    'basis',
    ['yes', 'yes_over_signal', 'not_asked'].map((basis) => ({ basis })),
    ['no', 'signal', 'on_request', 'unasked', ''].map((basis) => ({ basis })),
  ],
  [
    'site_visitors',
    'landing',
    [{ landing: null }, { landing: 'l'.repeat(2000) }],
    [{ landing: 'l'.repeat(2001) }],
  ],
  [
    'site_visitors',
    'referrer_host',
    [{ referrer_host: null }, { referrer_host: 'h'.repeat(253) }],
    [{ referrer_host: '' }, { referrer_host: 'h'.repeat(254) }],
  ],
  [
    'site_visitors',
    'country',
    [{ country: null }, { country: 'SE' }],
    ['', 'se', 'S', 'SWE'].map((country) => ({ country })),
  ],
  [
    'site_visitors',
    'stage',
    [{ stage: {} }, { stage: object(4000) }],
    [{ stage: object(4001) }, { stage: [] }, { stage: 'new' }],
  ],
  [
    'site_visitors',
    'skipped',
    [{ skipped: [] }, { skipped: list(4000) }],
    [{ skipped: list(4001) }, { skipped: {} }],
  ],
  [
    'site_consents',
    'basis',
    ['yes', 'yes_over_signal', 'no', 'not_asked', 'signal', 'on_request'].map((basis) => ({
      basis,
    })),
    ['over', 'unasked', 'company', ''].map((basis) => ({ basis })),
  ],
  [
    'site_consents',
    'marketing',
    [
      { statistics: true, marketing: true },
      { statistics: true, marketing: false },
      { statistics: false, marketing: false, basis: 'no', visitor_id: null },
    ],
    [{ statistics: false, marketing: true }],
  ],
  ['site_consents', 'wording', [{ wording: 1 }], [{ wording: 0 }]],
  [
    'site_consents',
    'language',
    [{ language: 'l' }, { language: 'l'.repeat(35) }],
    [{ language: '' }, { language: 'l'.repeat(36) }],
  ],
  [
    'site_consents',
    'country',
    [{ country: null }, { country: 'US' }],
    [{ country: 'us' }, { country: 'USA' }],
  ],
  [
    'site_beacons',
    'page_key',
    [{ page_key: 'p' }, { page_key: 'p'.repeat(100) }],
    [{ page_key: '' }, { page_key: 'p'.repeat(101) }],
  ],
  [
    'site_beacons',
    'events',
    [{ events: [] }, { events: list(4000) }],
    [{ events: list(4001) }, { events: {} }, { events: 'view' }],
  ],
  [
    'site_beacons',
    'source',
    [
      { source: null },
      { source: object(14_000) },
      // The longest source there is, in the characters that take the most room.
      { source: { from: '\u0001'.repeat(2000), ref: 'h'.repeat(253) } },
    ],
    [{ source: object(14_001) }, { source: [] }, { source: '/' }],
  ],
  [
    'site_visits',
    'ended_at',
    [{ ended_at: '2026-12-01T10:00:00Z' }],
    [{ ended_at: '2026-12-01T09:59:59.999999Z' }],
  ],
  ['site_visits', 'pages', [{ pages: 0 }], [{ pages: -1 }]],
  [
    'site_visits',
    'first_page',
    [{ first_page: 'p'.repeat(100) }],
    [{ first_page: '' }, { first_page: 'p'.repeat(101) }],
  ],
  [
    'site_visits',
    'landing_page',
    [{ landing_page: null }, { landing_page: 'l'.repeat(2000) }],
    [{ landing_page: 'l'.repeat(2001) }],
  ],
  [
    'site_visits',
    'landing',
    [{ landing: null }, { landing: 'l'.repeat(2000) }],
    [{ landing: 'l'.repeat(2001) }],
  ],
  [
    'site_visits',
    'counted',
    [{ counted: {} }, { counted: object(65_536) }],
    [{ counted: object(65_537) }, { counted: [] }],
  ],
  [
    'site_visits',
    'utm',
    [{ utm: {} }, { utm: object(6500) }],
    [{ utm: object(6501) }, { utm: [] }],
  ],
  [
    'site_visits',
    'platform',
    [{ platform: null }, { platform: 'p'.repeat(40) }],
    [{ platform: '' }, { platform: 'p'.repeat(41) }],
  ],
  [
    'site_visits',
    'channel',
    [null, 'ads', 'campaign', 'search', 'link', 'direct'].map((channel) => ({ channel })),
    ['', 'email'].map((channel) => ({ channel })),
  ],
  [
    'site_visits',
    'referrer_host',
    [{ referrer_host: null }, { referrer_host: 'h'.repeat(253) }],
    [{ referrer_host: '' }, { referrer_host: 'h'.repeat(254) }],
  ],
  [
    'site_visits',
    'outcome',
    [null, 'lead', 'booking', 'sale', 'signup', 'first_use', 'payment', 'renewal', 'cancelled'].map(
      (outcome) => ({ outcome }),
    ),
    ['', 'chat'].map((outcome) => ({ outcome })),
  ],
  [
    'site_days',
    'page_key',
    [{ page_key: 'p'.repeat(100) }],
    [{ page_key: '' }, { page_key: 'p'.repeat(101) }],
  ],
  [
    'site_days',
    'kind',
    ['visit', 'arrival', 'view', 'seen', 'depth', 'click', 'form', 'sent', 'outcome'].map(
      (kind) => ({ kind }),
    ),
    ['', 'lead'].map((kind) => ({ kind })),
  ],
  ['site_days', 'ref', [{ ref: '' }, { ref: 'r'.repeat(100) }], [{ ref: 'r'.repeat(101) }]],
  ['site_days', 'n', [{ n: 0 }, { n: 5_000_000_000 }], [{ n: -1 }]],
  [
    'site_steps',
    'kind',
    ['signup', 'first_use', 'payment', 'renewal', 'cancelled'].map((kind) => ({ kind })),
    ['', 'lead', 'visit'].map((kind) => ({ kind })),
  ],
  [
    'site_steps',
    'amount_minor',
    [
      { amount_minor: null, currency: null },
      { amount_minor: 5_000_000_000, currency: 'EUR' },
      { site_id: null },
    ],
    [
      { amount_minor: 1000 },
      { currency: 'EUR' },
      { amount_minor: 1000, currency: 'eur' },
      { amount_minor: 1000, currency: 'EU' },
    ],
  ],
];

describe.each(tenantDatabases())('the tables of consent and visits, database $id', ({ target }) => {
  it('take the factory row of each table as erp_client, with the defaults of the design', async () => {
    const tenant = newTenantId();
    await inTenant('client', target, tenant, async (c) => {
      for (const table of TABLES) expect(await put(c, table, tenant), table).toBe(1);
      const read = async (columns: string, table: string) =>
        (await c.query(`select ${columns} from tenant.${table}`))[0];
      expect(
        await read(
          'stage, skipped, landing, landed_at = now() and created_at = now() as dated',
          'site_visitors',
        ),
      ).toEqual({ stage: {}, skipped: [], landing: null, dated: true });
      expect(await read('at = now() as dated, country', 'site_consents')).toEqual({
        dated: true,
        country: null,
      });
      expect(await read('at = now() as dated, source', 'site_beacons')).toEqual({
        dated: true,
        source: null,
      });
      expect(await read('pages, counted, utm, channel, outcome', 'site_visits')).toEqual({
        pages: 0,
        counted: {},
        utm: {},
        channel: null,
        outcome: null,
      });
      expect(await read('ref, n::int as n', 'site_days')).toEqual({ ref: '', n: 1 });
      expect(await read('at = now() as dated, visitor_id, currency', 'site_steps')).toEqual({
        dated: true,
        visitor_id: null,
        currency: null,
      });
    });
  });

  it.each(borders)(
    '%s.%s takes what is allowed and refuses what is not',
    async (table, _, good, bad) => {
      const tenant = newTenantId();
      await inTenant('client', target, tenant, async (c) => {
        for (const over of good) {
          expect(await put(c, table, tenant, over), JSON.stringify(over).slice(0, 80)).toBe(1);
        }
        for (const over of bad) {
          expect(await put(c, table, tenant, over), JSON.stringify(over).slice(0, 80)).toBe(CHECK);
        }
      });
    },
  );

  it('limit every text and json column, by a check or a closed list', async () => {
    // A column a stranger could fill without an end would be found here, not by a reader.
    const unlimited = await withConn('migrator', target, (c) =>
      c.query<{ name: string }>(
        `select c.relname || '.' || a.attname as name
           from pg_attribute a
           join pg_class c on c.oid = a.attrelid
          where c.oid = any ($1::regclass[]) and a.attnum > 0 and not a.attisdropped
            and format_type(a.atttypid, a.atttypmod) in ('text', 'jsonb')
            and not exists (
              select from pg_constraint k
               where k.conrelid = c.oid and k.contype = 'c' and a.attnum = any (k.conkey)
                 and pg_get_constraintdef(k.oid) ~ '(char_length|octet_length|~ ''|ANY)')
          order by 1`,
        [`{${TABLES.map((t) => `tenant.${t}`).join(',')}}`],
      ),
    );
    expect(unlimited).toEqual([]);
  });

  it('refuse a row without a required value', async () => {
    const required: [string, string][] = [
      [
        'site_visitors',
        'id site_id token_hash basis scripted marketing landed_at stage skipped created_at',
      ],
      ['site_consents', 'id site_id at basis statistics marketing wording language'],
      ['site_beacons', 'id site_id visitor_id version_id page_key at events'],
      [
        'site_visits',
        'id site_id visitor_id started_at ended_at pages first_page version_id counted utm',
      ],
      ['site_days', 'site_id day version_id page_key kind ref n'],
      ['site_steps', 'id kind source_id subject_id at'],
    ];
    const tenant = newTenantId();
    await inTenant('client', target, tenant, async (c) => {
      for (const [table, columns] of required) {
        for (const column of columns.split(' ')) {
          const got = await put(c, table, tenant, { [column]: null });
          expect(got, `${table}.${column}`).toBe(NOT_NULL);
        }
      }
    });
  });

  it('refuse a second token of a site, a second sum of a key and a second step of a source', async () => {
    const tenant = newTenantId();
    await inTenant('client', target, tenant, async (c) => {
      const [one, two] = [make('sites', tenant).row, make('sites', tenant).row];
      for (const site of [one, two]) await code(c, 'sites', site);
      const visitor = { ...make('site_visitors', tenant).row, site_id: one.id as string };
      const again = { ...visitor, id: newId() };
      expect(await code(c, 'site_visitors', visitor)).toBe(1);
      expect(await code(c, 'site_visitors', again)).toBe(UNIQUE);
      expect(await code(c, 'site_visitors', { ...again, site_id: two.id as string })).toBe(1);

      const day = { ...make('site_days', tenant).row, site_id: one.id as string };
      expect(await code(c, 'site_days', day)).toBe(1);
      expect(await code(c, 'site_days', { ...day, n: 2 })).toBe(UNIQUE);
      for (const other of [
        { site_id: two.id as string },
        { day: '2026-12-02' },
        { version_id: newId() },
        { page_key: 'contact' },
        { kind: 'seen' },
        { ref: 'hero' },
      ]) {
        expect(await code(c, 'site_days', { ...day, ...other }), JSON.stringify(other)).toBe(1);
      }

      const step = { ...make('site_steps', tenant).row, site_id: one.id as string };
      const next = { ...step, id: newId(), subject_id: newId() };
      expect(await code(c, 'site_steps', step)).toBe(1);
      expect(await code(c, 'site_steps', next)).toBe(UNIQUE);
      expect(await code(c, 'site_steps', { ...next, kind: 'payment' })).toBe(1);
      expect(await code(c, 'site_steps', { ...next, id: newId(), source_id: newId() })).toBe(1);
    });
  });

  it('name a site that exists, and nothing else by a foreign key', async () => {
    const tenant = newTenantId();
    await inTenant('client', target, tenant, async (c) => {
      for (const table of TABLES) {
        expect(await put(c, table, tenant, { site_id: newId() }), table).toBe(FOREIGN_KEY);
      }
      const keys = await c.query(
        `select conrelid::regclass::text as of, confrelid::regclass::text as to, confdeltype::text as on_delete
           from pg_constraint where contype = 'f' and conrelid = any ($1::regclass[])`,
        [`{${TABLES.map((t) => `tenant.${t}`).join(',')}}`],
      );
      expect(keys).toHaveLength(TABLES.length);
      for (const key of keys) expect(key).toMatchObject({ to: 'tenant.sites', on_delete: 'a' });
      expect(new Set(keys.map((k) => k.of))).toEqual(new Set(TABLES.map((t) => `tenant.${t}`)));
    });
  });

  /** What a statement is refused with, its word included; null when it is not. */
  const refusal = async (c: SqlRunner, text: string, params: unknown[] = []) => {
    await c.query('savepoint refused');
    try {
      await c.query(text, params);
      return null;
    } catch (error) {
      const { code: state, message } = error as { code?: string; message?: string };
      return `${state} ${message}`;
    } finally {
      await c.query('rollback to savepoint refused');
    }
  };
  const FIXED = `${DENIED} SITE_ROW_FIXED`;

  it('a consent is never changed, and deleted only when it is 25 months old by the clock of the database', async () => {
    for (const role of ['client', 'admin'] as const) {
      const tenant = newTenantId();
      await inTenant(role, target, tenant, async (c) => {
        const row = make('site_consents', tenant);
        const site = row.parents?.[0]?.row as JsonObject;
        expect(await code(c, 'sites', site)).toBe(1);
        /** A consent of that age by `now()`, the time of this transaction, which the trigger reads. */
        const aged = (at: string) =>
          c.query(
            `insert into tenant.site_consents
               (tenant_id, id, site_id, at, basis, statistics, marketing, wording, language)
             values ($1::uuid, $2::uuid, $3::uuid, ${at}, 'no', false, false, 1, 'en')`,
            [tenant, newId(), site.id],
          );
        const border = "now() - interval '25 months'";
        for (const at of ['now()', border, `${border} + interval '1 microsecond'`]) await aged(at);
        const all = 'select count(*)::int as n from tenant.site_consents';
        expect((await c.query(all))[0]?.n).toBe(3);
        for (const change of [
          'marketing = true',
          "basis = 'yes'",
          'visitor_id = null',
          "at = now() - interval '30 months'",
          'id = id',
        ]) {
          const text = `update tenant.site_consents set ${change}`;
          expect(await refusal(c, text), `${role}: ${change}`).toBe(FIXED);
        }
        expect(await refusal(c, 'delete from tenant.site_consents'), role).toBe(FIXED);
        const upsert = `insert into tenant.site_consents select * from tenant.site_consents
            on conflict (tenant_id, id) do update set marketing = true`;
        expect(await refusal(c, upsert), role).toBe(FIXED);
        // On both sides of the border: the one a microsecond younger stays, the exact age goes.
        const nearly = `delete from tenant.site_consents where at = ${border} + interval '1 microsecond'`;
        expect(await refusal(c, nearly), role).toBe(FIXED);
        const old = `delete from tenant.site_consents where at = ${border} returning 1`;
        expect(await c.query(old), role).toHaveLength(1);
        expect((await c.query(all))[0]?.n).toBe(2);
      });
    }
  });

  it('a page view is never changed, but deleted and locked', async () => {
    for (const role of ['client', 'admin'] as const) {
      const tenant = newTenantId();
      await inTenant(role, target, tenant, async (c) => {
        expect(await put(c, 'site_beacons', tenant)).toBe(1);
        for (const change of [
          "events = '[]'",
          "source = '{}'",
          'visitor_id = gen_random_uuid()',
          'at = now()',
        ]) {
          const text = `update tenant.site_beacons set ${change}`;
          expect(await refusal(c, text), `${role}: ${change}`).toBe(FIXED);
        }
        // The fold takes its rows like this.
        const held = 'select 1 from tenant.site_beacons for update skip locked';
        expect(await c.query(held)).toHaveLength(1);
        expect(await c.query('delete from tenant.site_beacons returning 1')).toHaveLength(1);
      });
    }
  });

  /** Every column of every row of `tenant` in its sites and the six tables, as the owner reads them. */
  const rowsOf = (tenant: string) =>
    inTenant('migrator', target, tenant, async (c) => {
      const out: Record<string, unknown[]> = {};
      for (const table of ALL) {
        const rows = await c.query(
          `select to_jsonb(t)::text as row from tenant.${table} t order by to_jsonb(t)::text`,
        );
        out[table] = rows.map((r) => r.row);
      }
      return out;
    });

  /** Two tenants with a row in each table; every id of the one is an id of the other. */
  const twins = async (): Promise<[string, string]> => {
    const ids = {
      site: newId(),
      visitor: newId(),
      visit: newId(),
      version: newId(),
      row: newId(),
      source: newId(),
      hash: 'b'.repeat(64),
    };
    const of = async (name: string): Promise<string> => {
      const tenant = newTenantId();
      tenants.push(tenant);
      const same: [string, JsonObject][] = [
        ['sites', { id: ids.site, name }],
        ['site_visitors', { id: ids.visitor, token_hash: ids.hash, referrer_host: name }],
        ['site_consents', { id: ids.row, visitor_id: ids.visitor }],
        ['site_beacons', { id: ids.row, visitor_id: ids.visitor, version_id: ids.version }],
        ['site_visits', { id: ids.visit, visitor_id: ids.visitor, version_id: ids.version }],
        ['site_days', { version_id: ids.version }],
        [
          'site_steps',
          {
            id: ids.row,
            source_id: ids.source,
            subject_id: ids.row,
            visitor_id: ids.visitor,
            visit_id: ids.visit,
          },
        ],
      ];
      await inTenant(
        'client',
        target,
        tenant,
        async (c) => {
          for (const [table, over] of same) {
            const site = table === 'sites' ? {} : { site_id: ids.site };
            const row = { ...make(table, tenant).row, ...site, ...over };
            expect(await code(c, table, row), table).toBe(1);
          }
        },
        true,
      );
      return tenant;
    };
    return [await of('a.example.test'), await of('b.example.test')];
  };

  it('keep two tenants with the very same ids apart: nothing read, changed, deleted, added or moved', async () => {
    const [a, b] = await twins();
    const before = await rowsOf(b);
    for (const table of ALL) expect(before[table], table).toHaveLength(1);
    for (const role of ['client', 'admin'] as const) {
      await inTenant(role, target, a, async (c) => {
        const n = (text: string, params: unknown[]) => countOrCode(c, text, params);
        const where = 'where tenant_id = $1::uuid';
        for (const table of TABLES) {
          const what = `${role} ${table}`;
          const all = `select count(*)::int as n from tenant.${table}`;
          expect(await n(all, []), what).toBe(1);
          expect(await n(`${all} ${where}`, [b]), what).toBe(0);
          const same = `update tenant.${table} set tenant_id = tenant_id ${where}`;
          expect(await n(counted(same), [b]), what).toBe(0);
          expect(await n(counted(`delete from tenant.${table} ${where}`), [b]), what).toBe(0);
          expect(await code(c, table, make(table, b).row), what).toBe(DENIED);
          const move = `update tenant.${table} set tenant_id = $2::uuid ${where}`;
          expect(await n(move, [a, b]), what).toBe(DENIED);
        }
        // By the shared ids alone, without the tenant: only the own row changes.
        const sum = counted('update tenant.site_days set n = n + 1');
        expect(await n(sum, []), role).toBe(1);
        const visitors = counted('delete from tenant.site_visitors');
        expect(await n(visitors, []), role).toBe(1);
      });
    }
    expect(await rowsOf(b)).toEqual(before);
    // A site that only the neighbour has is refused as one that is not there.
    const only = make('sites', b).row;
    await inTenant(
      'client',
      target,
      b,
      async (c) => expect(await code(c, 'sites', only)).toBe(1),
      true,
    );
    await inTenant('client', target, a, async (c) => {
      for (const table of TABLES) {
        const got = await put(c, table, a, { site_id: only.id as string });
        expect(got, table).toBe(FOREIGN_KEY);
      }
    });
  });

  it('reach no row without a tenant', async () => {
    await twins();
    for (const role of ['client', 'admin', 'migrator'] as const) {
      await inTenant(role, target, null, async (c) => {
        for (const table of TABLES) {
          const all = `select count(*)::int as n from tenant.${table}`;
          expect(await countOrCode(c, all), `${role} ${table}`).toBe(0);
        }
      });
    }
  });

  it('are emptied by purge_tenant for one tenant, not for its neighbour with the same ids', async () => {
    const [gone, stays] = await twins();
    const before = await rowsOf(stays);
    const purge = (role: 'client' | 'admin') =>
      withConn(role, target, (c) => c.query('select tenant_fn.purge_tenant($1::uuid)', [gone]));
    // Not a way round the triggers for the app: it may not call it.
    await expect(purge('client')).rejects.toMatchObject({ code: DENIED });
    for (const rows of Object.values(await rowsOf(gone))) expect(rows).toHaveLength(1);
    // Nor for staff while the company is in use: a deletion closes it before it removes anything.
    await expect(purge('admin')).rejects.toMatchObject({ message: 'not_closed_for_deletion' });
    await withConn('admin', target, (c) =>
      c.query('select tenant_fn.close_tenant_writes($1::uuid)', [gone]),
    );
    await purge('admin');
    expect(await rowsOf(gone)).toEqual(Object.fromEntries(ALL.map((t) => [t, []])));
    expect(await rowsOf(stays)).toEqual(before);
  });
});
