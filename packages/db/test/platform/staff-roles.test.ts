// Migration platform/1200: the five new columns of staff.roles, the rows `owner` and `support`,
// and that running the file again cannot undo an edit. Test files share one database and other
// files read `owner` and `support`, so the edit happens in a transaction that is rolled back.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { STAFF_PERMISSIONS, STAFF_ROLES } from '../../../api-contract-admin/src/roles.ts';
import { withConn } from '../../src/testing.ts';

const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));
const MIGRATION = readFileSync(
  new URL('../../migrations/platform/1200_staff_roles_data.sql', import.meta.url),
  'utf8',
);
const sorted = (xs: readonly string[]) => [...xs].sort();
/**
 * The names added to `STAFF_PERMISSIONS` after the roles became rows that only `owner` holds: the
 * gate and `staffRoles.list` give `owner` every name by definition (docs/HOWTO.md "Add a staff
 * permission", step 1), so no migration writes them into its informative row (`tenants.restore`
 * of track TRST1, `design.manage` of track TDSNS, `totals.manage` of track TS9B, the three of the
 * tests with real visitors of track TAB1, `advertising.money` of track TADH, `intake.profiles` of
 * TIMPL1, `payments.refunds` of TWS9-F1, `recordTypeMoves.read` and `recordTypeMoves.manage` of track TS10S,
 * `automations.read` and `automations.manage` of track TSI1, `posts.read` and
 * `posts.manage` of track TPO1, docs/DECISIONS.md).
 */
const OWNER_BY_DEFINITION: readonly string[] = [
  'tenants.restore',
  'design.manage',
  'totals.manage',
  'experiments.read',
  'experiments.manage',
  'experiments.limits',
  'advertising.money',
  'intake.profiles',
  'recordTypeMoves.read',
  'recordTypeMoves.manage',
  'payments.refunds',
  'automations.read',
  'automations.manage',
  'posts.read',
  'posts.manage',
];
/** The names the migrations write into the row `owner`. */
const OWNER_ROW = STAFF_PERMISSIONS.filter((p) => !OWNER_BY_DEFINITION.includes(p));

describe('staff.roles as data (migration 1200)', () => {
  it('has the five columns with their defaults', async () => {
    const cols = await sql(
      `select column_name, data_type, is_nullable, column_default
         from information_schema.columns
        where table_schema = 'staff' and table_name = 'roles'
          and column_name in ('name', 'description', 'version', 'updated_at', 'updated_by')
        order by column_name`,
    );
    expect(cols.map((c) => [c.column_name, c.data_type, c.is_nullable])).toEqual([
      ['description', 'text', 'NO'],
      ['name', 'text', 'NO'],
      ['updated_at', 'timestamp with time zone', 'NO'],
      ['updated_by', 'uuid', 'YES'],
      ['version', 'integer', 'NO'],
    ]);
    const by = Object.fromEntries(cols.map((c) => [c.column_name, String(c.column_default)]));
    expect(by.name).toContain("''");
    expect(by.description).toContain("''");
    expect(by.version).toBe('1');
    expect(by.updated_at).toContain('now()');
    expect(by.updated_by).toBe('null');
  });

  it('holds owner with every permission, support with the seeded list, and their names', async () => {
    const rows = await sql(
      `select key, name, permissions from staff.roles where key in ('owner', 'support')`,
    );
    const role = (key: string) => rows.find((r) => r.key === key);
    expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(OWNER_ROW));
    expect(sorted(role('support')?.permissions as string[])).toEqual(sorted(STAFF_ROLES.support));
    expect(role('owner')?.name).toBe('Owner');
    expect(role('support')?.name).toBe('Support');
  });

  it('can run twice and leaves an edit and a single staff.manage intact', async () => {
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        await c.query(MIGRATION);
        await c.query(
          `update staff.roles set permissions = '{usage.read}', name = 'Help desk'
            where key = 'support'`,
        );
        await c.query(MIGRATION);
        return await c.query(
          `select key, name, permissions,
                  (select count(*) from unnest(permissions) p where p = 'staff.manage')::int
                    as manage
             from staff.roles where key in ('owner', 'support')`,
        );
      } finally {
        await c.query('rollback');
      }
    });
    const role = (key: string) => result.find((r) => r.key === key);
    expect(role('support')?.permissions).toEqual(['usage.read']);
    expect(role('support')?.name).toBe('Help desk');
    expect(role('owner')?.manage).toBe(1);
    expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(OWNER_ROW));
  });

  // The state the old seed left on a database made before this migration: `owner` with the eleven
  // names of that time and no display names. The committed rows of the test database already hold
  // `staff.manage` and their names, so only this case reaches the two updates of the file.
  it('gives an owner seeded before staff.manage that one name more, and names the unnamed rows', async () => {
    const eleven = STAFF_PERMISSIONS.filter((p) => p !== 'staff.manage');
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // First, as in the case above: its first statement takes the table's exclusive lock.
        await c.query(MIGRATION);
        const [support] = await c.query(
          `select permissions from staff.roles where key = 'support'`,
        );
        await c.query(
          `update staff.roles set permissions = $1::text[], name = '' where key = 'owner'`,
          [eleven],
        );
        await c.query(`update staff.roles set name = '' where key = 'support'`);
        await c.query(MIGRATION);
        const once = await c.query(
          `select key, name, permissions from staff.roles where key in ('owner', 'support')`,
        );
        await c.query(MIGRATION);
        const twice = await c.query(
          `select key, name, permissions from staff.roles where key in ('owner', 'support')`,
        );
        return { support: support?.permissions as string[], once, twice };
      } finally {
        await c.query('rollback');
      }
    });
    expect(eleven).toHaveLength(STAFF_PERMISSIONS.length - 1);
    for (const rows of [result.once, result.twice]) {
      const role = (key: string) => rows.find((r) => r.key === key);
      const owner = role('owner')?.permissions as string[];
      // Every name the row held stays, `staff.manage` is there once, nothing else is added.
      expect(sorted(owner)).toEqual(sorted(STAFF_PERMISSIONS));
      expect(owner.filter((p) => p === 'staff.manage')).toHaveLength(1);
      expect(role('owner')?.name).toBe('Owner');
      expect(role('support')?.name).toBe('Support');
      // `support` never gains `staff.manage`: its list is what it was.
      expect(role('support')?.permissions).toEqual(result.support);
      expect(role('support')?.permissions).not.toContain('staff.manage');
    }
  });
});

// Migration platform/1201: the names `main` added to `STAFF_PERMISSIONS` while roles became rows
// (`credits.*` of T11C, `jobs.*` of T02A) reach the rows of a database made before them.
const MIGRATION_1201 = readFileSync(
  new URL('../../migrations/platform/1201_staff_roles_main_permissions.sql', import.meta.url),
  'utf8',
);
const MAIN_NAMES = ['credits.read', 'credits.manage', 'jobs.read', 'jobs.manage'];
// Migration platform/1205 (track T11D): `fleet.read` and `alerts.manage` for `owner` and `support`.
const MIGRATION_1205 = readFileSync(
  new URL('../../migrations/platform/1205_fleet_staff_permissions.sql', import.meta.url),
  'utf8',
);
const FLEET_NAMES = ['fleet.read', 'alerts.manage'];
// Migration platform/3310 (track TS10S): `recordTypeMoves.read` for `support` only.
const MIGRATION_3310 = readFileSync(
  new URL(
    '../../migrations/platform/3310_record_type_moves_staff_permissions.sql',
    import.meta.url,
  ),
  'utf8',
);
const MOVES_READ = 'recordTypeMoves.read';
const MOVES_MANAGE = 'recordTypeMoves.manage';
// Migration platform/4302 (track TAB1): `experiments.read` for `support`.
const MIGRATION_4302 = readFileSync(
  new URL('../../migrations/platform/4302_experiments_staff_permissions.sql', import.meta.url),
  'utf8',
);
// Migration platform/5807 (track TPO1): `posts.read` for `support`.
const MIGRATION_5807 = readFileSync(
  new URL('../../migrations/platform/5807_posts_staff_permissions.sql', import.meta.url),
  'utf8',
);
const POSTS_READ = 'posts.read';
const POSTS_MANAGE = 'posts.manage';
// Migration platform/3901 (track TLFC): `advertising.read` for `owner` and `support`,
// `advertising.manage` for `owner`. The file first creates a table, which cannot run again: these
// cases run its end, the two statements of the grant.
const GRANT_3901 = (() => {
  const file = readFileSync(
    new URL('../../migrations/platform/3901_finder_changes.sql', import.meta.url),
    'utf8',
  );
  const start = file.indexOf('update staff.roles');
  if (start < 0) throw new Error('migration 3901 does not update staff.roles');
  return file.slice(start);
})();
const ADVERTISING_NAMES = ['advertising.read', 'advertising.manage'];
// Migration platform/4101 (track TADH): `advertising.read` for `support`. The file also makes a
// table, so the tests run only its statement on `staff.roles`, cut out of it.
const GRANT_4101 = (() => {
  const file = readFileSync(
    new URL('../../migrations/platform/4101_ads_managers.sql', import.meta.url),
    'utf8',
  );
  const found = file.match(/^update staff\.roles\b[^;]*;/gm) ?? [];
  if (found.length !== 1) throw new Error('migration 4101 does not update staff.roles once');
  return String(found[0]);
})();

describe('staff.roles after the merge of main (migration 1201)', () => {
  it('gives owner the four names and support credits.read and jobs.read, once, keeping an edit', async () => {
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // The rows as migration 1200 wrote them before the merge, `support` edited by staff.
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 3 where key = 'owner'`,
          [STAFF_PERMISSIONS.filter((p) => !MAIN_NAMES.includes(p))],
        );
        await c.query(
          `update staff.roles set permissions = '{tenants.read,usage.read,jobs.read}', version = 5
            where key = 'support'`,
        );
        const read = () =>
          c.query(
            `select key, permissions, version from staff.roles where key in ('owner', 'support')`,
          );
        await c.query(MIGRATION_1201);
        const once = await read();
        await c.query(MIGRATION_1201);
        const twice = await read();
        return { once, twice };
      } finally {
        await c.query('rollback');
      }
    });
    for (const rows of [result.once, result.twice]) {
      const role = (key: string) => rows.find((r) => r.key === key);
      expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(STAFF_PERMISSIONS));
      expect(role('owner')?.version).toBe(4);
      // Only added: the edit stays, `credits.read` is added, `jobs.read` is not doubled.
      expect(sorted(role('support')?.permissions as string[])).toEqual(
        sorted(['tenants.read', 'usage.read', 'jobs.read', 'credits.read']),
      );
      expect(role('support')?.version).toBe(6);
      expect(role('support')?.permissions).not.toContain('credits.manage');
      expect(role('support')?.permissions).not.toContain('jobs.manage');
    }
  });

  // The rows of a database of the track before the merge, exactly as migration 1200 inserts them:
  // read from that file, so the test follows what 1200 really writes.
  const insertedBy1200 = (key: string): string[] => {
    const found = new RegExp(`\\('${key}', '\\{([^}]*)\\}'\\)`).exec(MIGRATION);
    if (!found?.[1]) throw new Error(`migration 1200 does not insert ${key}`);
    return found[1].split(',');
  };

  it('brings the rows migration 1200 inserted to the lists of the code', async () => {
    const twelve = insertedBy1200('owner');
    const six = insertedBy1200('support');
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        for (const [key, permissions] of [
          ['owner', twelve],
          ['support', six],
        ] as const) {
          await c.query(
            `update staff.roles set permissions = $2::text[], version = 1 where key = $1`,
            [key, permissions],
          );
        }
        // The files after 1200, in name order.
        await c.query(MIGRATION_1201);
        await c.query(MIGRATION_1205);
        await c.query(MIGRATION_3310);
        await c.query(GRANT_3901);
        await c.query(GRANT_4101);
        await c.query(MIGRATION_4302);
        await c.query(MIGRATION_5807);
        return await c.query(
          `select key, permissions, version from staff.roles where key in ('owner', 'support')`,
        );
      } finally {
        await c.query('rollback');
      }
    });
    // What 1200 wrote lacks exactly the four names of 1201, the two of 1205, the two of 3901 (`support`:
    // one) and, for `support`, the one of 3310, of 4302 and of 5807, so this case reaches every update of these files.
    // 4101 gives `support` the name 3901 gave it before, so it changes nothing here.
    expect(twelve).toHaveLength(
      OWNER_ROW.length - MAIN_NAMES.length - FLEET_NAMES.length - ADVERTISING_NAMES.length,
    );
    expect(six).toHaveLength(STAFF_ROLES.support.length - 2 - FLEET_NAMES.length - 4);
    const role = (key: string) => result.find((r) => r.key === key);
    const owner = role('owner')?.permissions as string[];
    const support = role('support')?.permissions as string[];
    expect(sorted(owner)).toEqual(sorted(OWNER_ROW));
    expect(new Set(owner).size).toBe(owner.length);
    // The row and `STAFF_ROLES.support` agree: the gate reads the row, the seed and tests the code.
    expect(sorted(support)).toEqual(sorted(STAFF_ROLES.support));
    expect(new Set(support).size).toBe(support.length);
    expect(role('owner')?.version).toBe(4);
    expect(role('support')?.version).toBe(7);
  });

  // A database of `main` before the track: its seed wrote every name of that time into `owner`
  // (no `staff.manage` yet) and the eight of `support`; then 1200 and 1201 run in file order.
  it('leaves rows the seed of main wrote as they are, after 1200 gave owner staff.manage', async () => {
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // First, as in the cases of 1200 above: its first statement takes the table's lock.
        await c.query(MIGRATION);
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 1 where key = 'owner'`,
          [STAFF_PERMISSIONS.filter((p) => p !== 'staff.manage')],
        );
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 1 where key = 'support'`,
          [[...STAFF_ROLES.support]],
        );
        await c.query(MIGRATION);
        const read = () =>
          c.query(
            `select key, permissions, version, updated_at from staff.roles
              where key in ('owner', 'support') order by key`,
          );
        const before = await read();
        await c.query(MIGRATION_1201);
        return { before, after: await read() };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.after).toEqual(result.before);
    const role = (key: string) => result.after.find((r) => r.key === key);
    expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(STAFF_PERMISSIONS));
    expect(sorted(role('support')?.permissions as string[])).toEqual(sorted(STAFF_ROLES.support));
  });

  // Only the keys `owner` and `support` are named: a role staff made is never given a name it did
  // not hold, whatever it holds already and however its key resembles a seeded one.
  it('never changes a custom role', async () => {
    const suffix = Math.random().toString(36).slice(2, 10);
    const custom: [string, string[]][] = [
      [`support-${suffix}`, ['tenants.read', 'usage.read']],
      [`owner-${suffix}`, ['staff.manage', 'tenants.read']],
      [`t12a-half-${suffix}`, ['credits.read', 'jobs.manage']],
      [`t12a-none-${suffix}`, []],
    ];
    const keys = custom.map(([key]) => key);
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        for (const [key, permissions] of custom) {
          await c.query(
            `insert into staff.roles (key, name, permissions, version, updated_at)
             values ($1, $1, $2::text[], 3, now() - interval '1 day')`,
            [key, permissions],
          );
        }
        // The seeded rows lack the names, so both updates of the file write something.
        // In the order every case of this file takes the two rows: `owner`, then `support`.
        for (const key of ['owner', 'support']) {
          await c.query(`update staff.roles set permissions = '{tenants.read}' where key = $1`, [
            key,
          ]);
        }
        const read = () =>
          c.query(
            `select key, permissions, version, updated_at from staff.roles
              where key = any($1::text[]) order by key`,
            [keys],
          );
        const before = await read();
        await c.query(MIGRATION_1201);
        const once = await read();
        await c.query(MIGRATION_1201);
        const twice = await read();
        const seeded = await c.query(
          `select key, permissions from staff.roles where key in ('owner', 'support')`,
        );
        return { before, once, twice, seeded };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.before).toHaveLength(custom.length);
    expect(result.once).toEqual(result.before);
    expect(result.twice).toEqual(result.before);
    for (const [key, permissions] of custom) {
      expect(result.once.find((r) => r.key === key)?.permissions, key).toEqual(permissions);
    }
    // The file did write in this run: the seeded rows got their names.
    const seeded = (key: string) => result.seeded.find((r) => r.key === key)?.permissions;
    expect(sorted(seeded('owner') as string[])).toEqual(sorted(['tenants.read', ...MAIN_NAMES]));
    expect(sorted(seeded('support') as string[])).toEqual(
      sorted(['tenants.read', 'credits.read', 'jobs.read']),
    );
  });

  it('leaves rows that hold the names already untouched', async () => {
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        const read = () =>
          c.query(
            `select key, permissions, version, updated_at from staff.roles
              where key in ('owner', 'support') order by key`,
          );
        const before = await read();
        await c.query(MIGRATION_1201);
        return { before, after: await read() };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.after).toEqual(result.before);
  });
});

// Migration platform/1205 (T11DS04): `fleet.read` and `alerts.manage` reach the rows `owner` and
// `support` of a database migrated from `main` (rows as 1201 left them), only added, once; a fresh
// database gets them by running every file (the test database: last case).
describe('staff.roles and the fleet names (migration 1205)', () => {
  it('adds both names to owner and support once, keeps an edit and never changes a custom role', async () => {
    const custom = `t11d-custom-${Math.random().toString(36).slice(2, 10)}`;
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // In the order every case of this file takes the rows: `owner`, then `support`.
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 4 where key = 'owner'`,
          [OWNER_ROW.filter((p) => !FLEET_NAMES.includes(p))],
        );
        // `support` as main left it, edited by staff: `audit.read` taken away.
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 7 where key = 'support'`,
          [STAFF_ROLES.support.filter((p) => !FLEET_NAMES.includes(p) && p !== 'audit.read')],
        );
        await c.query(
          `insert into staff.roles (key, name, permissions, version) values ($1, $1, '{fleet.read}', 2)`,
          [custom],
        );
        const read = () =>
          c.query<{ key: string; permissions: string[]; version: number }>(
            `select key, permissions, version from staff.roles
              where key = any($1::text[]) order by key`,
            [['owner', 'support', custom]],
          );
        await c.query(MIGRATION_1205);
        const once = await read();
        await c.query(MIGRATION_1205);
        return { once, twice: await read() };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.twice).toEqual(result.once);
    const role = (key: string) => result.once.find((r) => r.key === key);
    expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(OWNER_ROW));
    expect(role('owner')?.version).toBe(5);
    expect(sorted(role('support')?.permissions as string[])).toEqual(
      sorted(STAFF_ROLES.support.filter((p) => p !== 'audit.read')),
    );
    expect(role('support')?.version).toBe(8);
    expect(role(custom)).toEqual({ key: custom, permissions: ['fleet.read'], version: 2 });
  });

  it('the test database, after every migration, gives owner and support both names', async () => {
    const rows = (await sql(
      `select key, permissions from staff.roles where key in ('owner', 'support')`,
    )) as { key: string; permissions: string[] }[];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.permissions, row.key).toEqual(expect.arrayContaining(FLEET_NAMES));
    }
    expect(STAFF_ROLES.support).toEqual(expect.arrayContaining(FLEET_NAMES));
  });
});

// Migration platform/4302 (TAB1S09): `experiments.read` reaches the row `support`, only added, once.
describe('staff.roles and the tests with real visitors (migration 4302)', () => {
  it('adds the name to support once, keeps an edit, and changes no other row', async () => {
    const custom = `tab1-custom-${Math.random().toString(36).slice(2, 10)}`;
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // In the order every case of this file takes the rows: `owner`, then `support`.
        await c.query(`update staff.roles set version = 4 where key = 'owner'`);
        await c.query(
          `update staff.roles set permissions = '{tenants.read,usage.read}', version = 7
            where key = 'support'`,
        );
        await c.query(
          `insert into staff.roles (key, name, permissions, version) values ($1, $1, '{usage.read}', 2)`,
          [custom],
        );
        const read = () =>
          c.query<{ key: string; permissions: string[]; version: number }>(
            `select key, permissions, version from staff.roles
              where key = any($1::text[]) order by key`,
            [['owner', 'support', custom]],
          );
        await c.query(MIGRATION_4302);
        const once = await read();
        await c.query(MIGRATION_4302);
        return { once, twice: await read() };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.twice).toEqual(result.once);
    const role = (key: string) => result.once.find((r) => r.key === key);
    expect(sorted(role('support')?.permissions ?? [])).toEqual(
      sorted(['tenants.read', 'usage.read', 'experiments.read']),
    );
    expect(role('support')?.version).toBe(8);
    expect(sorted(role('owner')?.permissions ?? [])).toEqual(sorted(OWNER_ROW));
    expect(role('owner')?.version).toBe(4);
    expect(role(custom)).toEqual({ key: custom, permissions: ['usage.read'], version: 2 });
  });
});

// Migration platform/3901 (TLFCS06): only the grant at its end; the table of the same file is the
// subject of finder-changes.test.ts.
describe('staff.roles and the advertising names (migration 3901)', () => {
  it('gives owner both names and support advertising.read, once, keeps an edit and never changes a custom role', async () => {
    const custom = `tlfc-custom-${Math.random().toString(36).slice(2, 10)}`;
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // In the order every case of this file takes the rows: `owner`, then `support`.
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 4 where key = 'owner'`,
          [OWNER_ROW.filter((p) => !ADVERTISING_NAMES.includes(p))],
        );
        // `support` as edited by staff: `audit.read` taken away, `credits.manage` given.
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 7 where key = 'support'`,
          [
            [
              ...STAFF_ROLES.support.filter(
                (p) => !ADVERTISING_NAMES.includes(p) && p !== 'audit.read',
              ),
              'credits.manage',
            ],
          ],
        );
        await c.query(
          `insert into staff.roles (key, name, permissions, version)
           values ($1, $1, '{advertising.read}', 2)`,
          [custom],
        );
        const read = () =>
          c.query<{ key: string; permissions: string[]; version: number; updated_at: Date }>(
            `select key, permissions, version, updated_at from staff.roles
              where key = any($1::text[]) order by key`,
            [['owner', 'support', custom]],
          );
        await c.query(GRANT_3901);
        const once = await read();
        await c.query(GRANT_3901);
        return { once, twice: await read() };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.twice).toEqual(result.once);
    const role = (key: string) => result.once.find((r) => r.key === key);
    expect(sorted(role('owner')?.permissions as string[])).toEqual(sorted(OWNER_ROW));
    expect(role('owner')?.version).toBe(5);
    expect(sorted(role('support')?.permissions as string[])).toEqual(
      sorted([...STAFF_ROLES.support.filter((p) => p !== 'audit.read'), 'credits.manage']),
    );
    expect(role('support')?.version).toBe(8);
    expect(role('support')?.permissions).not.toContain('advertising.manage');
    expect(role(custom)).toMatchObject({ permissions: ['advertising.read'], version: 2 });
  });

  it('the test database, after every migration, holds them as STAFF_ROLES does', async () => {
    const rows = (await sql(
      `select key, permissions from staff.roles where key in ('owner', 'support')`,
    )) as { key: 'owner' | 'support'; permissions: string[] }[];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const wanted = ADVERTISING_NAMES.filter((name) =>
        (STAFF_ROLES[row.key] as readonly string[]).includes(name),
      );
      expect(
        ADVERTISING_NAMES.filter((name) => row.permissions.includes(name)),
        row.key,
      ).toEqual(wanted);
    }
    expect(STAFF_ROLES.owner).toEqual(expect.arrayContaining(ADVERTISING_NAMES));
    expect(STAFF_ROLES.support).toContain('advertising.read');
    expect(STAFF_ROLES.support).not.toContain('advertising.manage');
  });
});

// Migration platform/4101 (TADHS07): `advertising.read` reaches the row `support`, only added, once;
// `advertising.money` reaches no row (`owner` holds it by definition).
describe('staff.roles and the advertising names (migration 4101)', () => {
  it('adds advertising.read to support once, keeps an edit and changes no other role', async () => {
    const custom = `tadh-custom-${Math.random().toString(36).slice(2, 10)}`;
    const result = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // `support` as 1205 left it, edited by staff: `audit.read` taken away.
        await c.query(
          `update staff.roles set permissions = $1::text[], version = 7 where key = 'support'`,
          [STAFF_ROLES.support.filter((p) => p !== 'advertising.read' && p !== 'audit.read')],
        );
        await c.query(
          `insert into staff.roles (key, name, permissions, version)
           values ($1, $1, '{tenants.read}', 2)`,
          [custom],
        );
        const read = () =>
          c.query<{ key: string; permissions: string[]; version: number }>(
            `select key, permissions, version, updated_at from staff.roles
              where key = any($1::text[]) order by key`,
            [['owner', 'support', custom]],
          );
        const before = await read();
        await c.query(GRANT_4101);
        const once = await read();
        await c.query(GRANT_4101);
        return { before, once, twice: await read() };
      } finally {
        await c.query('rollback');
      }
    });
    expect(result.twice).toEqual(result.once);
    const others = (rows: { key: string }[]) => rows.filter((r) => r.key !== 'support');
    expect(others(result.once)).toHaveLength(2);
    expect(others(result.once)).toEqual(others(result.before));
    const support = result.once.find((r) => r.key === 'support');
    expect(sorted(support?.permissions ?? [])).toEqual(
      sorted(STAFF_ROLES.support.filter((p) => p !== 'audit.read')),
    );
    expect(support?.version).toBe(8);
  });

  it('the test database gives support advertising.read, and advertising.money to neither row', async () => {
    const rows = await sql(
      `select key, 'advertising.read' = any(permissions) as read,
              'advertising.money' = any(permissions) as money
         from staff.roles where key in ('owner', 'support') order by key`,
    );
    expect(rows).toEqual([
      { key: 'owner', read: true, money: false },
      { key: 'support', read: true, money: false },
    ]);
  });
});

// Migration platform/3310 (TS10SS01): `recordTypeMoves.read` reaches the row `support` of a database
// that exists already, only added, once. `owner` holds both names by definition and is not written.
describe('staff.roles and recordTypeMoves.read (migration 3310)', () => {
  type Row = { key: string; name: string; permissions: string[]; version: number; at: string };
  const custom = `ts10s-custom-${Math.random().toString(36).slice(2, 10)}`;
  const BEFORE = STAFF_ROLES.support.filter((p) => p !== MOVES_READ);

  /**
   * The rows `owner`, `support` and one custom role before, after one run and after two runs of
   * 3310, in a transaction that is rolled back. `support` starts with `permissions`, the display
   * name `name` and version 7; every row was last changed a day ago.
   */
  const run = (permissions: readonly string[], name = 'Support') =>
    withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // In the order every case of this file takes the rows: `owner`, then `support`.
        await c.query(
          `update staff.roles set version = 4, updated_at = now() - interval '1 day'
            where key = 'owner'`,
        );
        await c.query(
          `update staff.roles set permissions = $1::text[], name = $2, version = 7,
                  updated_at = now() - interval '1 day'
            where key = 'support'`,
          [permissions, name],
        );
        await c.query(
          `insert into staff.roles (key, name, permissions, version, updated_at)
           values ($1, $1, '{tenants.read}', 2, now() - interval '1 day')`,
          [custom],
        );
        const read = async () => {
          const rows = await c.query<Row>(
            `select key, name, permissions, version, updated_at::text as at from staff.roles
              where key = any($1::text[])`,
            [['owner', 'support', custom]],
          );
          return (key: string) => rows.find((r) => r.key === key);
        };
        const before = await read();
        await c.query(MIGRATION_3310);
        const once = await read();
        await c.query(MIGRATION_3310);
        return { before, once, twice: await read() };
      } finally {
        await c.query('rollback');
      }
    });

  it('migration 3310 gives support the read name once, and a second run changes nothing', async () => {
    const { before, once, twice } = await run(BEFORE);
    expect(before('support')?.permissions).not.toContain(MOVES_READ);
    expect(sorted(once('support')?.permissions ?? [])).toEqual(sorted(STAFF_ROLES.support));
    expect(once('support')?.version).toBe(8);
    expect(once('support')?.at).not.toBe(before('support')?.at);
    expect(twice('support')).toEqual(once('support'));
  });

  it('migration 3310 keeps an edit of support', async () => {
    // Edited by staff: `audit.read` taken away, `templates.write` given, another display name.
    const edited = [...BEFORE.filter((p) => p !== 'audit.read'), 'templates.write'];
    const { once } = await run(edited, 'Help desk');
    expect(sorted(once('support')?.permissions ?? [])).toEqual(sorted([...edited, MOVES_READ]));
    expect(once('support')?.name).toBe('Help desk');
    expect(once('support')?.version).toBe(8);
    // A row staff gave the name already is untouched, its version and time included.
    const held = await run([MOVES_READ, 'usage.read'], 'Help desk');
    expect(held.before('support')?.permissions).toEqual([MOVES_READ, 'usage.read']);
    expect(held.once('support')).toEqual(held.before('support'));
  });

  it('migration 3310 leaves owner and a custom role unchanged', async () => {
    const { before, once, twice } = await run(BEFORE);
    // The file did write in this run.
    expect(once('support')?.permissions).toContain(MOVES_READ);
    for (const key of ['owner', custom]) {
      expect(before(key), key).toBeDefined();
      expect(once(key), key).toEqual(before(key));
      expect(twice(key), key).toEqual(before(key));
    }
  });

  it('the test database gives support read and not manage', async () => {
    const [support] = await sql(`select permissions from staff.roles where key = 'support'`);
    expect(support?.permissions).toContain(MOVES_READ);
    expect(support?.permissions).not.toContain(MOVES_MANAGE);
  });
});

// Migration platform/5807 (TPO1S10): `posts.read` reaches the row `support` of a database that exists
// already, only added, once. `owner` holds both names by definition and is not written.
describe('staff.roles and posts.read (migration 5807)', () => {
  type Row = { key: string; name: string; permissions: string[]; version: number; at: string };
  const custom = `tpo1-custom-${Math.random().toString(36).slice(2, 10)}`;
  const BEFORE = STAFF_ROLES.support.filter((p) => p !== POSTS_READ);

  /**
   * The rows `owner`, `support` and one custom role before, after one run and after two runs of
   * 5807, in a transaction that is rolled back. `support` starts with `permissions`, the display
   * name `name` and version 7; every row was last changed a day ago.
   */
  const run = (permissions: readonly string[], name = 'Support') =>
    withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(`set local lock_timeout = '5s'`);
        // In the order every case of this file takes the rows: `owner`, then `support`.
        await c.query(
          `update staff.roles set version = 4, updated_at = now() - interval '1 day'
            where key = 'owner'`,
        );
        await c.query(
          `update staff.roles set permissions = $1::text[], name = $2, version = 7,
                  updated_at = now() - interval '1 day'
            where key = 'support'`,
          [permissions, name],
        );
        await c.query(
          `insert into staff.roles (key, name, permissions, version, updated_at)
           values ($1, $1, '{tenants.read}', 2, now() - interval '1 day')`,
          [custom],
        );
        const read = async () => {
          const rows = await c.query<Row>(
            `select key, name, permissions, version, updated_at::text as at from staff.roles
              where key = any($1::text[])`,
            [['owner', 'support', custom]],
          );
          return (key: string) => rows.find((r) => r.key === key);
        };
        const before = await read();
        await c.query(MIGRATION_5807);
        const once = await read();
        await c.query(MIGRATION_5807);
        return { before, once, twice: await read() };
      } finally {
        await c.query('rollback');
      }
    });

  it('migration 5807 gives support the read name once, and a second run changes nothing', async () => {
    const { before, once, twice } = await run(BEFORE);
    expect(before('support')?.permissions).not.toContain(POSTS_READ);
    expect(sorted(once('support')?.permissions ?? [])).toEqual(sorted(STAFF_ROLES.support));
    expect(once('support')?.version).toBe(8);
    expect(once('support')?.at).not.toBe(before('support')?.at);
    expect(twice('support')).toEqual(once('support'));
  });

  it('migration 5807 keeps an edit of support', async () => {
    // Edited by staff: `audit.read` taken away, `templates.write` given, another display name.
    const edited = [...BEFORE.filter((p) => p !== 'audit.read'), 'templates.write'];
    const { once } = await run(edited, 'Help desk');
    expect(sorted(once('support')?.permissions ?? [])).toEqual(sorted([...edited, POSTS_READ]));
    expect(once('support')?.name).toBe('Help desk');
    expect(once('support')?.version).toBe(8);
    // A row staff gave the name already is untouched, its version and time included.
    const held = await run([POSTS_READ, 'usage.read'], 'Help desk');
    expect(held.before('support')?.permissions).toEqual([POSTS_READ, 'usage.read']);
    expect(held.once('support')).toEqual(held.before('support'));
  });

  it('migration 5807 leaves owner and a custom role unchanged', async () => {
    const { before, once, twice } = await run(BEFORE);
    // The file did write in this run.
    expect(once('support')?.permissions).toContain(POSTS_READ);
    for (const key of ['owner', custom]) {
      expect(before(key), key).toBeDefined();
      expect(once(key), key).toEqual(before(key));
      expect(twice(key), key).toEqual(before(key));
    }
  });

  it('the test database gives support read and not manage', async () => {
    const [support] = await sql(`select permissions from staff.roles where key = 'support'`);
    expect(support?.permissions).toContain(POSTS_READ);
    expect(support?.permissions).not.toContain(POSTS_MANAGE);
  });
});
