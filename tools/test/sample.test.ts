// Sample test of the `node` project: the local roles exist, connect and are not privileged.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

function query(url: string, sql: string): string {
  const r = spawnSync('psql', ['-X', '-At', '-d', url, '-c', sql], { encoding: 'utf8' });
  expect(r.stderr).toBe('');
  return r.stdout.trim();
}

describe('local test database', () => {
  for (const role of ['MIGRATOR', 'CLIENT', 'ADMIN']) {
    it(`${role} connects without superuser or BYPASSRLS`, () => {
      const url = process.env[`${role}_PLATFORM_DATABASE_URL`] ?? '';
      expect(url).toContain('/erp_test');
      expect(
        query(
          url,
          'select current_user, rolsuper, rolbypassrls from pg_roles where rolname = current_user',
        ),
      ).toMatch(/^erp_(migrator|client|admin)\|f\|f$/);
    });
  }
});
