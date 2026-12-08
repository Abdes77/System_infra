// One way to change tenant data (docs/contracts/tenancy.md §5.1): `commitChange` is the only
// export of @erp/db that leads to a writable tenant transaction. The test lists what the package
// exports and scans its source, so a new export or a second place that opens a transaction fails.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { TenantDb } from '../../src/contract.ts';
import * as idModule from '../../src/id.ts';
import * as entry from '../../src/index.ts';
import * as tenantDb from '../../src/tenant-db.ts';
import * as testing from '../../src/testing.ts';

const SRC = fileURLToPath(new URL('../../src/', import.meta.url));
const PACKAGE = fileURLToPath(new URL('../../package.json', import.meta.url));
const source = (file: string) => readFileSync(join(SRC, file), 'utf8');
const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((f) =>
  f.endsWith('.ts'),
);
// Code that opens a transaction or reaches the connection pools directly.
const opensTransactions = /\.begin\(|\.unsafe\(|\bpostgres\(|\.reserve\(/;

// Every function the entry point exports today.
const ENTRY_FUNCTIONS = [
  'assertSafeDbRole',
  'authDb',
  'commitChange',
  'getTenantDb',
  // T01AS06: a pure check of a name against the reserved list; it reaches no database.
  'isReservedSubdomain',
  // T01AS08: a pure normalisation of a hostname (lower case, no port, no trailing dot), the one
  // `resolveTenant` uses; the session host is stored with it. It reaches no database.
  'normaliseHost',
  'platformApi',
  'processOutbox',
  'purgeTenantData',
  'registerPreCommitCheck',
  'resolveTenant',
  'setDbRole',
];
const WRITE_NAMES = /transaction|write|begin|pool|sql|connect|conn|tenantDbFor/i;

describe('the write path is the only writable tenant transaction (§5.1)', () => {
  it('lists the functions of the entry point: a new one must be reviewed here', () => {
    const functions = Object.entries(entry)
      .filter(([, value]) => typeof value === 'function' && !/^[A-Z]/.test(value.name))
      .map(([name]) => name)
      .sort();
    expect(functions).toEqual(ENTRY_FUNCTIONS);
  });

  it('exports no function whose name suggests a transaction, or a pool or a connection', () => {
    const names = Object.keys(entry).filter((n) => WRITE_NAMES.test(n));
    expect(names).toEqual([]);
  });

  it('keeps the writable transaction and the pools out of every entry point of the package', () => {
    const exported = JSON.parse(readFileSync(PACKAGE, 'utf8')).exports as Record<string, string>;
    expect(Object.keys(exported).sort()).toEqual(['.', './id', './testing']);
    for (const name of ['runWriteTransaction', 'tenantPool', 'tenantDbFor']) {
      expect(Object.keys(entry)).not.toContain(name);
      expect(Object.keys(testing)).not.toContain(name);
    }
    expect(Object.keys(idModule)).toEqual(['newId']);
  });

  it('opens a transaction only in tenant-db.ts and the platform and test seams, and calls runWriteTransaction only from write-path.ts', () => {
    const opening = files.filter((f) => opensTransactions.test(source(f))).sort();
    expect(opening).toEqual(
      [
        'migrate.ts',
        'online.ts',
        'platform-api.ts',
        'role-safety.ts',
        'tenant-db.ts',
        'testing.ts',
      ].filter((f) => files.includes(f)),
    );
    const writable = files.filter((f) => /read write/.test(source(f)));
    expect(writable).toEqual(['tenant-db.ts']);
    const callers = files.filter((f) => /runWriteTransaction/.test(source(f))).sort();
    expect(callers).toEqual(['tenant-db.ts', 'write-path.ts']);
    expect(Object.keys(tenantDb)).toContain('runWriteTransaction');
  });

  it('gives a tenant handle that only reads, and refuses a handle that did not come from getTenantDb', async () => {
    const db = entry.getTenantDb('00000000-0000-4000-8000-000000000001');
    expect(Object.keys(db).sort()).toEqual(['read', 'tenantId']);
    const forged = { tenantId: db.tenantId, read: db.read } as TenantDb;
    const change = {
      actor: { userId: null, staffId: null, requestId: 'r' },
      action: 'x.y',
      object: { kind: 'x', id: '1' },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => 1,
      audit: () => null,
      events: () => [{ topic: 'x.y', payload: null }],
    };
    await expect(entry.commitChange(forged, change)).rejects.toBeInstanceOf(TypeError);
  });
});
