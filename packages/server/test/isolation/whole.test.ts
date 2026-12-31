// `fingerprint` (world.ts) fails by itself when it does not hold every tenant table of the catalog,
// and `changed` compares nothing that was not checked so (whole.ts). The database is a stand-in
// here: a runner that answers the catalog and the one statement over every table, or leaves tables
// out of the answer, as a fingerprint does that returns before they are read.
import type { SqlRunner } from '@erp/db';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  catalog: [] as string[],
  read: [] as string[],
  drop: '',
  platform: true,
  named: [] as string[],
  /** How many migrations the ledger of the tenant database has. */
  migrations: 1,
}));

vi.mock('../../../db/test/held-conn.ts', () => ({
  heldConn: (_role: string, target: string) => ({
    close: () => {},
    run: <T>(fn: (c: SqlRunner) => Promise<T>): Promise<T> => {
      const texts = new Map<string, string>();
      const query = async (text: string) => {
        const made = /^prepare (\w+) as ([\s\S]*)$/.exec(text);
        if (made?.[1]) texts.set(made[1], String(made[2]));
        const sql = texts.get(/^execute (\w+)$/.exec(text)?.[1] ?? '') ?? text;
        if (made) return [];
        if (target === 'platform' && sql.includes('pg_attribute'))
          return db.named.map((name) => ({ name }));
        if (/pg_tables|pg_class/.test(sql)) {
          const names = db.catalog.map((name) => ({ name }));
          // A table another test file drops: it is in the catalog of the first reading only.
          db.catalog = db.catalog.filter((name) => name !== db.drop);
          return names;
        }
        // The platform rows: one row for every entry, or none when that reading is dropped.
        if (target === 'platform')
          return db.platform
            ? [...sql.matchAll(/select (\d+) as i, \(select/g)].map((m) => ({
                i: Number(m[1]),
                v: '',
              }))
            : [];
        if (sql.includes(`from ${LEDGER}`)) return [{ n: db.migrations, last: 'then' }];
        if (!sql.includes('from tenant.')) return [];
        return [...sql.matchAll(/select (\d+) as i,[\s\S]*?from tenant\."(\w+)"/g)]
          .filter((m) => db.read.includes(String(m[2])))
          .map((m) => ({ i: Number(m[1]), n: 1, h: 'hash' }));
      };
      return fn({ query } as unknown as SqlRunner);
    },
  }),
}));

const { changed, fingerprint, partOf } = await import('./world.ts');
const { LEDGER, NOT_COMPARED } = await import('./whole.ts');
type Tenant = import('./world.ts').Tenant;

const id = '00000000-0000-4000-8000-000000000001';
const b = { ids: { tenantId: id, ownerId: id } } as Tenant;

beforeEach(() => {
  Object.assign(db, { catalog: ['files', 'records', 'users'], drop: '', platform: true });
  db.migrations = 1;
  db.read = [...db.catalog];
  db.named = ['auth.member', 'platform.ads_alarms', 'platform.ads_pace_tenants'];
});

describe('fingerprint holds every tenant table', () => {
  it('passes with an entry for each, and two of them are compared', async () => {
    const one = await fingerprint(b);
    expect(Object.keys(one)).toEqual(
      expect.arrayContaining(['tenant.files', 'tenant.records', 'tenant.users']),
    );
    expect(changed(one, await fingerprint(b))).toEqual([]);
  });

  it('throws when it returns before the tenant tables are read, naming them', async () => {
    db.read = [];
    await expect(fingerprint(b)).rejects.toThrow('3 of 3 tenant tables: files, records, users');
  });

  it('throws when one table is missing, naming it', async () => {
    db.read = ['files', 'users'];
    await expect(fingerprint(b)).rejects.toThrow('1 of 3 tenant tables: records');
  });

  it('throws when the catalog names no table', async () => {
    db.catalog = [];
    await expect(fingerprint(b)).rejects.toThrow('the catalog names no tenant table');
  });

  it('throws when the platform rows are not read', async () => {
    db.platform = false;
    await expect(fingerprint(b)).rejects.toThrow(
      'compares nothing of auth.organization, platform.tenants',
    );
  });

  it('throws when a platform table that names a tenant has no entry, naming it', async () => {
    db.named = [...db.named, 'platform.zz_new', 'platform.aa_new'];
    await expect(fingerprint(b)).rejects.toThrow(
      'compares nothing of platform.aa_new, platform.zz_new',
    );
  });

  it('leaves out the platform tables with a reason, and compares none of them', async () => {
    db.named = [...db.named, ...Object.keys(NOT_COMPARED)];
    const one = await fingerprint(b);
    expect(Object.keys(one).filter((name) => Object.hasOwn(NOT_COMPARED, name))).toEqual([]);
  });

  it('throws when the catalog names no platform table', async () => {
    db.named = [];
    await expect(fingerprint(b)).rejects.toThrow('the catalog names no platform table');
  });

  it('does not ask for a table another file dropped while it was read', async () => {
    db.drop = 'users';
    db.read = ['files', 'records'];
    expect(Object.keys(await fingerprint(b))).toContain('tenant.records');
  });
});

describe('changed compares checked fingerprints only', () => {
  it('throws for entries nothing checked, on either side', async () => {
    const one = await fingerprint(b);
    expect(() => changed({}, {})).toThrow('"before" is no fingerprint');
    expect(() => changed(one, { ...one })).toThrow('"after" is no fingerprint');
  });

  it('names the ledger beside what differs when a migration came in between, and never alone', async () => {
    const one = await fingerprint(b);
    db.migrations = 2;
    const two = await fingerprint(b);
    expect(changed(one, two)).toEqual([]);
    // The migration of another checkout made a table.
    db.catalog.push('zz_new');
    db.read.push('zz_new');
    expect(changed(one, await fingerprint(b))).toEqual([LEDGER, 'tenant.zz_new']);
    // Without one a table that is new is named by itself.
    expect(changed(two, await fingerprint(b))).toEqual(['tenant.zz_new']);
  });

  it('takes a part of a checked one, with at least one entry', async () => {
    const one = await fingerprint(b);
    const part = partOf(one, (name) => name === 'tenant.files');
    expect(part).toEqual({ 'tenant.files': '1:hash' });
    expect(
      changed(
        part,
        partOf(one, (name) => name === 'tenant.files'),
      ),
    ).toEqual([]);
    expect(() => partOf(one, () => false)).toThrow('no entry');
    expect(() => partOf({ ...one }, () => true)).toThrow('not a checked fingerprint');
  });
});
