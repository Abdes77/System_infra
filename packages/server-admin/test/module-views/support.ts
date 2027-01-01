// What the tests of the staff's views share: a database of the file's own, in which nobody else makes
// tenants meanwhile, the roles of the staff in it, and a call of the staff API as one of them.
import { STAFF_ROLES } from '@erp/api-contract-admin';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, vi } from 'vitest';
import { type ScratchDb, scratchDatabases } from '../../../db/test/dated/scratch.ts';
import type { Ask } from '../../../server/test/module-views/support.ts';
import { clearStaffRoleCache } from '../../src/index.ts';
import { signInStaff, type staffApp } from '../../src/testing.ts';

type Rows = Record<string, unknown>[];

export const onPlatform = (text: string, params: unknown[] = []): Promise<Rows> =>
  withConn('migrator', 'platform', (c) => c.query(text, params)) as Promise<Rows>;

/** Every permission but `tenants.read`, and that one alone. */
export const ROLES: Readonly<Record<string, readonly string[]>> = {
  ...STAFF_ROLES,
  'all-but-tenants': STAFF_ROLES.owner.filter((permission) => permission !== 'tenants.read'),
  'tenants-only': ['tenants.read'],
};

/**
 * Registers the end of the database: call it once at the top of a file, then what it returns in
 * `beforeAll`. Every connection of the process goes to the new database from then on. `language`: see
 * `create` of `scratchDatabases`; such a database is migrated from empty, which takes longer.
 */
export function ownDatabase(prefix: string, language?: string): () => Promise<ScratchDb> {
  const scratch = scratchDatabases(prefix);
  // Registered after the drop of `scratchDatabases`, so it runs before it.
  afterAll(async () => {
    vi.unstubAllEnvs();
    clearStaffRoleCache();
    await closeConnections();
  });
  return async () => {
    const db = language ? scratch.create(language) : await scratch.createMigrated();
    if (language) await db.migrate();
    for (const [name, url] of Object.entries(db.env)) vi.stubEnv(name, url);
    clearStaffRoleCache();
    for (const [key, permissions] of Object.entries(ROLES)) {
      await onPlatform(
        `insert into staff.roles (key, permissions) values ($1, $2::text[])
         on conflict (key) do update set permissions = excluded.permissions`,
        [key, [...permissions]],
      );
    }
    return db;
  };
}

export interface Colleague {
  role: string;
  staffId: string;
  cookie: string;
  ask: Ask;
}

/** Somebody of the staff with the role, signed in for real. */
export async function colleague(
  app: Pick<ReturnType<typeof staffApp>, 'call'>,
  role: string,
): Promise<Colleague> {
  const { staffId, cookie } = await signInStaff(role);
  return { role, staffId, cookie, ask: (name, input) => app.call(name, input, cookie) };
}
