// What a migrate run in state B says of a file that names `erp_admin` (T12H repair 8, migrate.ts):
// whether the file may take a right from that role. One that may and is not said to would hide a right
// that `erp_ops` keeps, so a `revoke` whose roles the text does not show counts as one.
import { describe, expect, it } from 'vitest';
import {
  defaultMigrationsDir,
  namesAdmin,
  readMigrationFiles,
  takesFromAdmin,
} from '../../src/migrate.ts';

const takes = (sql: string) => takesFromAdmin({ sql });

describe('takesFromAdmin', () => {
  it.each([
    'revoke delete on tenant.a from erp_admin;',
    'revoke delete on tenant.a from erp_client, erp_admin;',
    'REVOKE ALL ON tenant.a\n  FROM "erp_admin", erp_client CASCADE;',
    `do $$ begin execute 'revoke delete on tenant.a from erp_admin'; end $$;`,
    `do $$ declare r name := 'erp_admin'; begin
       execute format('revoke delete on tenant.a from %I', r); end $$;`,
    'revoke delete on tenant.a from public; revoke update on tenant.a from erp_admin',
  ])('yes: %s', (sql) => expect(takes(sql)).toBe(true));

  it.each([
    'grant select on tenant.a to erp_admin;',
    'revoke all on function f() from public;\ngrant execute on function f() to erp_admin;',
    'revoke delete on tenant.a from erp_client, "erp_dispatch" restrict; grant select on a to erp_admin;',
    '-- revoke delete on tenant.a from erp_admin;\ngrant select on tenant.a to erp_admin;',
    // No file that names erp_admin at all.
    'revoke delete on tenant.a from erp_client;',
  ])('no: %s', (sql) => expect(takes(sql)).toBe(false));

  it('of the files of the checkout: the restore rule takes nothing, the narrowed ones do', () => {
    const files = readMigrationFiles(defaultMigrationsDir, 'tenant');
    const says = (pattern: RegExp) =>
      files.filter((f) => pattern.test(f.name)).map((f) => [namesAdmin(f), takesFromAdmin(f)]);
    expect(says(/^381[1-5]_/)).toEqual(Array(5).fill([true, false]));
    expect(says(/^(?:151[1-3]|3810|4105|4301|4305|453[1-3])_/)).toEqual(
      Array(10).fill([true, true]),
    );
  });
});
