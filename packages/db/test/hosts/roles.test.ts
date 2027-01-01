// The login roles of a tenant database (TS6BS01, docs/design/part-30.md 2.10 stage 3): the list
// and what is refused before a statement is sent; `assertSafeDbRoleAt`. What `ensureDatabaseRoles`
// does on a server is in `roles.slow.test.ts`.
import { inspect } from 'node:util';
import type { Sql } from 'postgres';
import { describe, expect, it } from 'vitest';
import { roles as localRoles } from '../../../../tools/db/lib.mjs';
import { ROLE_REQUIREMENTS } from '../../../../tools/standby/roles.mjs';
import { commandEnv, loadDbEnv } from '../../src/env.ts';
import {
  DATABASE_ROLES,
  type DatabaseRole,
  DatabaseRolesError,
  ensureDatabaseRoles,
  type LoginFacts,
  loginProblem,
  newRolePassword,
  REPLICATOR_ROLE,
} from '../../src/hosts/roles.ts';
import { UnsafeDbRoleError } from '../../src/index.ts';
import { assertSafeDbRoleAt } from '../../src/role-safety.ts';
import { unsafeDbEnv } from '../../src/testing.ts';

/** An owner connection that fails the test when it is used. */
const unused = {
  begin: () => {
    throw new Error('a statement was sent');
  },
} as unknown as Sql;

const errorOf = (run: Promise<unknown>): Promise<Error> =>
  run.then(
    () => {
      throw new Error('accepted');
    },
    (e: Error) => e,
  );

const role = (name: string): DatabaseRole => {
  const found = DATABASE_ROLES.find((r) => r.name === name);
  if (!found) throw new Error(`no role ${name}`);
  return found;
};

/** The URLs of the run's own login role of `kind`. */
const urlsOf = (kind: 'client' | 'admin' | 'migrator'): string[] => {
  const { platformUrl, tenantUrls } = loadDbEnv(kind, commandEnv(undefined));
  return [platformUrl, ...Object.values(tenantUrls)];
};

describe('DATABASE_ROLES', () => {
  it('is the roles of pnpm db:setup but one and the backup role, each with its credential name', () => {
    // The import of the place catalogue has nothing on a tenant database (tenancy.md §1.10).
    const { erp_finder_import: platformOnly, ...tenantRoles } = localRoles;
    expect(platformOnly).toBeDefined();
    const names = DATABASE_ROLES.map((r) => r.name);
    expect(names).not.toContain('erp_finder_import');
    expect(names.sort()).toEqual([...Object.keys(tenantRoles), 'erp_backup'].sort());
    for (const { name, credential } of DATABASE_ROLES) {
      expect(credential).toMatch(/^[a-z]{2,16}$/);
      // `platform_api` finds the credential by the login name after `erp_`.
      expect(name).toBe(`erp_${credential}`);
    }
  });

  it('has one owner, one role past row security, one optional role and two pooled ones', () => {
    const names = (keep: (r: DatabaseRole) => boolean) =>
      DATABASE_ROLES.filter(keep).map((r) => r.name);
    expect(names((r) => r.ownsDatabase)).toEqual(['erp_migrator']);
    expect(names((r) => r.bypassRls)).toEqual(['erp_backup']);
    expect(names((r) => !r.required)).toEqual(['erp_backup']);
    expect(names((r) => r.memberOf.length > 0)).toEqual(['erp_backup']);
    expect(role('erp_backup').memberOf).toEqual(['pg_read_all_data']);
    expect(names((r) => r.connection === 'pooled')).toEqual(['erp_client', 'erp_admin']);
  });

  // The merge of TS6B and TS7C: the gate of the registry meets the roles of a pair.
  it('the gate knows erp_replicator as standby:check asks for it, and nobody else with its rights', () => {
    const { primary, standby } = ROLE_REQUIREMENTS;
    const groups = [...primary.erp_replicator.memberOf, ...standby.erp_replicator.memberOf];
    expect([...REPLICATOR_ROLE.memberOf]).toEqual([...new Set(groups)].sort());
    expect(DATABASE_ROLES.map((r) => r.name)).not.toContain(REPLICATOR_ROLE.name);

    const plainLogin: LoginFacts = {
      ...{ user: 'x', sessionUser: 'x', superuser: false, bypassRls: false },
      ...{ createRole: false, createDb: false, replication: false, memberOf: [] },
    };
    const pair = { bypassRls: true, replication: true, memberOf: [...REPLICATOR_ROLE.memberOf] };
    const replicator = { ...plainLogin, ...pair };
    expect(loginProblem(replicator, REPLICATOR_ROLE)).toBeNull();
    for (const wrong of [
      { bypassRls: false },
      { superuser: true },
      { createRole: true },
      { createDb: true },
    ]) {
      expect(loginProblem({ ...replicator, ...wrong }, REPLICATOR_ROLE)).toBe('attribute');
    }
    const more = { memberOf: [...pair.memberOf, 'erp_migrator'] };
    expect(loginProblem({ ...replicator, ...more }, REPLICATOR_ROLE)).toBe('member');

    const signals = { ...plainLogin, memberOf: ['pg_signal_backend'] };
    for (const line of DATABASE_ROLES) {
      const own = { bypassRls: line.bypassRls, memberOf: [...line.memberOf] };
      expect(loginProblem({ ...plainLogin, ...own, replication: true }, line)).toBe('attribute');
      // Of these only the migrator may end the sessions of others, for the fence of a switch-over.
      const allowed = line.name === 'erp_migrator' ? null : 'member';
      expect(loginProblem({ ...signals, bypassRls: line.bypassRls }, line)).toBe(allowed);
    }
  });

  it('newRolePassword gives 32 random bytes that the password rule accepts', () => {
    const made = Array.from({ length: 50 }, newRolePassword);
    expect(new Set(made).size).toBe(50);
    for (const password of made) {
      expect(password).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(password, 'base64url')).toHaveLength(32);
    }
  });
});

describe('ensureDatabaseRoles refuses before a statement is sent', () => {
  it.each([
    ['too short', 'Secret1'],
    ['too long', `${'Secret1x'.repeat(16)}x`],
    ['a quote', "Secret1x' superuser --"],
    ['a line break at the end', 'Secret1xyz\n'],
    ['empty', ''],
  ])('a password with a wrong form: %s', async (_what, password) => {
    const error = await errorOf(
      ensureDatabaseRoles(unused, {
        database: 'some_db',
        password: (r) => (r.name === 'erp_client' ? password : newRolePassword()),
      }),
    );
    expect(error).toBeInstanceOf(DatabaseRolesError);
    expect(error).toMatchObject({ code: 'bad_password', role: 'erp_client' });
    expect(error.cause).toBeUndefined();
    if (password) expect(inspect(error, { depth: 9 }) + error.stack).not.toContain(password.trim());
  });

  it.each([
    ['a role', { roles: [{ ...role('erp_client'), name: 'x" superuser --' }] }],
    ['a group', { roles: [{ ...role('erp_client'), memberOf: ['a, b'] }] }],
    ['the database', { database: 'Some-db' }],
  ])('a bad name: %s', async (_what, bad) => {
    const error = await errorOf(
      ensureDatabaseRoles(unused, { database: 'some_db', password: newRolePassword, ...bad }),
    );
    expect(error.message).toMatch(/^not a plain identifier: /);
  });
});

describe('assertSafeDbRoleAt', () => {
  it.each(['client', 'admin'] as const)('passes for the %s URLs of the run', async (kind) => {
    await expect(assertSafeDbRoleAt(kind, urlsOf(kind))).resolves.toBeUndefined();
  });

  it.each(['client', 'admin'] as const)(
    'refuses the superuser and the table owner as %s',
    async (kind) => {
      const superuser = Object.values(unsafeDbEnv('superuser'));
      const refused = await errorOf(assertSafeDbRoleAt(kind, superuser));
      expect(refused).toBeInstanceOf(UnsafeDbRoleError);
      expect(refused).toMatchObject({ reason: 'superuser' });
      expect(await errorOf(assertSafeDbRoleAt(kind, urlsOf('migrator')))).toMatchObject({
        reason: 'owns-tenant-table',
      });
      // One unsafe URL among safe ones is enough.
      expect(
        await errorOf(assertSafeDbRoleAt(kind, [...urlsOf(kind), superuser[0] ?? ''])),
      ).toMatchObject({ reason: 'superuser' });
    },
  );

  it('refuses an empty list, and an error of a URL it cannot check does not hold the URL', async () => {
    expect((await errorOf(assertSafeDbRoleAt('client', []))).message).toMatch(/no database URL/);
    const wrong = new URL(urlsOf('client')[0] ?? '');
    wrong.password = 'WrongSecret1';
    for (const [url, message] of [
      [wrong.toString(), /could not be checked \(SQLSTATE 28P01\)$/],
      ['postgres://u:WrongSecret1@[bad/x', /could not be checked$/],
    ] as const) {
      const error = await errorOf(assertSafeDbRoleAt('client', [url]));
      expect(error.message).toMatch(message);
      expect(inspect(error, { depth: 9 }) + error.stack).not.toContain('WrongSecret1');
    }
  });
});
