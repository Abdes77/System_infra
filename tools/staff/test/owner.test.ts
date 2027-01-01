// pnpm staff:owner (tools/staff/owner.mjs): the first owner of the platform, one command.
// Other test files create owners in the same database, so nothing here relies on there being
// none, and nothing here bans or deletes a user it did not create.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { DbEnvError, localDbEnv } from '../../../packages/db/src/env.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { authDb } from '../../../packages/db/src/index.ts';
import { closeConnections, restoreProcessEnv, withConn } from '../../../packages/db/src/testing.ts';
import {
  ensureStaffUser,
  staffAuthRouter,
  totpCode,
  totpSecretOf,
} from '../../../packages/server-admin/src/auth/index.ts';
import {
  signInWithEmailCode,
  staffApp,
  staffAuthRequest,
  staffTestAuth,
  verifyAuthenticatorCode,
} from '../../../packages/server-admin/src/testing.ts';
import { adminAddress, databaseOf, ownerEnv, runStaffOwner, USAGE } from '../owner.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const unique = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}@owner-cmd.test`;

interface Run {
  code: number;
  out: string[];
  err: string[];
}

async function run(
  argv: string[],
  ownerCount?: () => Promise<number>,
  env?: Record<string, string | undefined>,
): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = (await runStaffOwner(argv, {
    log: (l: string) => out.push(l),
    error: (l: string) => err.push(l),
    ...(ownerCount ? { ownerCount } : {}),
    ...(env ? { env } : {}),
  })) as number;
  return { code, out, err };
}

const sessionCount = async (staffId: string) =>
  Number(
    (
      await authDb('admin').query(
        `select count(*)::int as n from staff.session where user_id = $1::uuid`,
        [staffId],
      )
    )[0]?.n,
  );

const userOf = async (email: string) =>
  (
    await authDb('admin').query<{ id: string; role_key: string; two_factor_enabled: boolean }>(
      `select id, role_key, two_factor_enabled from staff."user" where email = $1`,
      [email],
    )
  )[0];

const auditOf = (target: string) =>
  authDb('admin').query<{ staff_id: string | null; action: string; detail: { another: boolean } }>(
    `select staff_id, action, detail from platform.staff_audit where target = $1`,
    [target],
  );

// Only the rows of this command: other test files write staff_audit rows at the same time.
const auditCount = async () =>
  Number(
    (
      await authDb('admin').query(
        `select count(*)::int as n from platform.staff_audit where action = 'staff:owner'`,
      )
    )[0]?.n,
  );

describe('staff:owner', () => {
  it('refuses when an active owner exists, and writes nothing', async () => {
    await ensureStaffUser({
      email: unique('present'),
      name: 'Present',
      roleKey: 'owner',
      totpSecret: null,
    });
    const email = unique('refused');
    const before = await auditCount();
    const r = await run(['--', '--email', email, '--name', 'Refused']);
    expect(r.code).toBe(1);
    expect(r.err).toEqual(['a staff owner exists already; use --another to add one more']);
    expect(r.out).toEqual([]);
    expect(await userOf(email)).toBeUndefined();
    expect(await auditCount()).toBe(before);
  });

  it('--another creates an owner without an authenticator and writes one audit row', async () => {
    const email = unique('another');
    const r = await run(['--email', email, '--name', 'Another', '--another']);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    const user = await userOf(email);
    expect(user?.role_key).toBe('owner');
    expect(user?.two_factor_enabled).toBe(false);
    const text = r.out.join('\n');
    expect(text).toContain(user?.id);
    expect(text).toContain(adminAddress(process.env));
    expect(text).toContain('https://admin.erp.test');
    expect(text).toContain('authenticator app is set up at the first sign-in');
    const db = databaseOf(process.env);
    expect(r.out).toContain(`database: ${db.host}/${db.name}`);
    expect(db.host).toContain('localhost');
    expect(text).not.toContain('erp_admin_local');
    const rows = await auditOf(`staff:${user?.id}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      staff_id: null,
      action: 'staff:owner',
      detail: { another: true },
    });
  });

  it('creates the owner when none exists (the count answers 0)', async () => {
    const email = unique('first');
    const r = await run(['--email', email, '--name', 'First'], async () => 0);
    expect(r.code).toBe(0);
    const user = await userOf(email);
    expect(user?.role_key).toBe('owner');
    const rows = await auditOf(`staff:${user?.id}`);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.detail).toEqual({ another: false });
  });

  it('brings an existing staff user to owner and unbans them', async () => {
    const email = unique('recover');
    await ensureStaffUser({ email, name: 'Recover', roleKey: 'support', totpSecret: null });
    await authDb('admin').query(`update staff."user" set banned = true where email = $1`, [email]);
    const r = await run(['--email', email, '--name', 'Recover', '--another']);
    expect(r.code).toBe(0);
    const rows = await authDb('admin').query<{ role_key: string; banned: boolean | null }>(
      `select role_key, banned from staff."user" where email = $1`,
      [email],
    );
    expect(rows[0]?.role_key).toBe('owner');
    expect(rows[0]?.banned).toBeFalsy();
  });

  it('ends the staff sessions of a staff user it brings to owner', async () => {
    // A session opened while the person was `support`, with an authenticator the run removes,
    // must not go on as an owner's session: a role change ends the sessions (design 2.3).
    const email = unique('sessions');
    const staffId = await ensureStaffUser({
      email,
      name: 'Sessions',
      roleKey: 'support',
      totpSecret: null,
    });
    const other = await ensureStaffUser({
      email: unique('bystander'),
      name: 'Bystander',
      roleKey: 'support',
      totpSecret: null,
    });
    for (const userId of [staffId, staffId, other]) {
      await authDb('admin').query(
        `insert into staff.session (id, expires_at, token, created_at, updated_at, user_id)
         values ($1, now() + interval '12 hours', $2, now(), now(), $3::uuid)`,
        [newId(), `owner-cmd-${crypto.randomUUID()}`, userId],
      );
    }
    expect(await sessionCount(staffId)).toBe(2);
    const r = await run(['--email', email, '--name', 'Sessions', '--another']);
    expect(r.err).toEqual([]);
    expect(r.code).toBe(0);
    expect(r.out).toContain(`staff id: ${staffId}`);
    expect((await userOf(email))?.role_key).toBe('owner');
    expect(await sessionCount(staffId)).toBe(0);
    // Nobody else's session is touched.
    expect(await sessionCount(other)).toBe(1);
    await authDb('admin').query('delete from staff.session where user_id = $1::uuid', [other]);
  });

  // docs/RUNBOOK.md, "A staff member without an authenticator": the only staff account whose time to
  // set one up is over. Both ways are on the database; nothing over the network opens it.
  describe('the way back for the only staff account', () => {
    /** An owner without an authenticator whose time is over: the emailed code opens nothing. */
    async function lockedOut(prefix: string): Promise<string> {
      const email = unique(prefix);
      await ensureStaffUser({ email, name: 'Only', roleKey: 'owner', totpSecret: null });
      await authDb('admin').query(
        `update staff."user" set enrol_until = now() - interval '9 days' where email = $1`,
        [email],
      );
      const first = await signInWithEmailCode(email);
      expect(first.res.status).toBe(403);
      expect(first.body).toMatchObject({ code: 'ENROLMENT_CLOSED' });
      return email;
    }
    /** Signs in with the emailed code, sets an authenticator up and uses the staff API. */
    async function enrols(email: string): Promise<void> {
      const { cookie } = await signInWithEmailCode(email);
      const enable = await staffAuthRouter(staffTestAuth()).fetch(
        staffAuthRequest('POST /two-factor/enable', { method: 'totp' }, cookie),
      );
      expect(enable.status).toBe(200);
      const secret = totpSecretOf(((await enable.json()) as { totpURI: string }).totpURI);
      const done = await verifyAuthenticatorCode(totpCode(secret), cookie);
      const me = await staffApp().call('staff.me', undefined, done.cookie);
      expect(me).toMatchObject({ status: 200, data: { roleKey: 'owner' } });
    }

    it('the command gives the days anew, and the person signs in and enrols', async () => {
      const email = await lockedOut('only');
      const r = await run(['--email', email, '--name', 'Only', '--another']);
      expect(r.err).toEqual([]);
      expect(r.code).toBe(0);
      await enrols(email);
    });

    it('so does the statement of the runbook, run by the role that owns the tables', async () => {
      const email = await lockedOut('only-sql');
      const text = readFileSync(new URL('../../../docs/RUNBOOK.md', import.meta.url), 'utf8');
      const statement = /update staff\."user" u set enrol_until = [^;]+;/.exec(text)?.[0];
      expect(statement).toContain("'you@yourcompany.com'");
      await withConn('migrator', 'platform', (c) =>
        c.query((statement as string).replace('you@yourcompany.com', email)),
      );
      await enrols(email);
    });
  });

  it('refuses --target naming another database than process.env, and writes nowhere', async () => {
    // `ensureStaffUser` writes to the database of process.env: with `--target` alone (the default
    // environment, as a call in-process) the count and the audit row would go to another one.
    const here = databaseOf(process.env).name;
    const target = (['e2e', 'dev'] as const).find((t) => databaseOf(localDbEnv(t)).name !== here);
    expect(target).toBeDefined();
    const email = unique('elsewhere');
    const before = await auditCount();
    const r = await run([
      '--target',
      String(target),
      '--email',
      email,
      '--name',
      'Else',
      '--another',
    ]);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([
      'the given environment differs from process.env; apply it before the command runs',
    ]);
    expect(r.out).toEqual([]);
    expect(await userOf(email)).toBeUndefined();
    expect(await auditCount()).toBe(before);
  });

  it('refuses an admin database URL that the fallback to dev would replace', async () => {
    // PLATFORM_DATABASE_URL forgotten: the hosted URL of the admin role must not turn into the
    // local dev database without a word.
    const hosted = 'postgres://erp_admin:hosted-password@db.hosted.test:5432/erp';
    const env = { ADMIN_PLATFORM_DATABASE_URL: hosted, ADMIN_TENANT_DATABASE_URL: hosted };
    expect(() => ownerEnv([], env)).toThrow(DbEnvError);
    const email = unique('forgotten');
    const r = await run(['--email', email, '--name', 'Forgotten', '--another'], undefined, {
      ...env,
      ADMIN_AUTH_SECRET: process.env.ADMIN_AUTH_SECRET,
      APP_DOMAIN: 'erp.test',
    });
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toContain('PLATFORM_DATABASE_URL');
    expect(r.err[0]).not.toContain('hosted-password');
    expect(r.out).toEqual([]);
    expect(await userOf(email)).toBeUndefined();

    // Unchanged: no URL at all is the dev target, a named target wins over the environment, and
    // an environment with PLATFORM_DATABASE_URL is used as it is.
    const dev = localDbEnv('dev').ADMIN_PLATFORM_DATABASE_URL;
    expect(ownerEnv([], {}).ADMIN_PLATFORM_DATABASE_URL).toBe(dev);
    expect(ownerEnv([], { ADMIN_PLATFORM_DATABASE_URL: dev }).ADMIN_PLATFORM_DATABASE_URL).toBe(
      dev,
    );
    expect(ownerEnv(['--', '--target', 'test'], env).ADMIN_PLATFORM_DATABASE_URL).toBe(
      localDbEnv('test').ADMIN_PLATFORM_DATABASE_URL,
    );
    const full = { ...env, PLATFORM_DATABASE_URL: hosted, TENANT_DATABASE_URL: hosted };
    expect(ownerEnv([], full)).toEqual(full);
  });

  it('never takes a flag as the value of --email or --name', async () => {
    const email = unique('flagname');
    // `--name --another` has no name: it is not an owner called "--another".
    const r = await run(['--email', email, '--name', '--another'], async () => 0);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([USAGE]);
    expect(r.out).toEqual([]);
    expect(await userOf(email)).toBeUndefined();
    const r2 = await run(['--email', '--name', 'No Email', '--another'], async () => 0);
    expect(r2.code).toBe(1);
    expect(r2.err).toEqual([USAGE]);
    // A value given with `=` is taken as it is.
    const named = unique('inline');
    const r3 = await run([`--email=${named}`, '--name=--dash', '--another']);
    expect(r3.code).toBe(0);
    const rows = await authDb('admin').query<{ name: string }>(
      `select name from staff."user" where email = $1`,
      [named],
    );
    expect(rows[0]?.name).toBe('--dash');
  });

  it('refuses an address with a control character, and does not print it raw', async () => {
    const email = `esc\u001b[31m-${unique('control')}`;
    const r = await run(['--email', email, '--name', 'Control', '--another']);
    expect(r.code).toBe(1);
    expect(r.err).toHaveLength(1);
    expect(r.err[0]).toContain('is not an email address');
    expect(r.err[0]).not.toMatch(/\p{Cc}/u);
    expect(r.out).toEqual([]);
    expect(await userOf(email)).toBeUndefined();
  });

  it('answers a missing --email or --name with the usage line', async () => {
    for (const argv of [['--name', 'No Email'], ['--email', unique('noname')], []]) {
      const r = await run(argv);
      expect(r.code).toBe(1);
      expect(r.err).toEqual([USAGE]);
      expect(r.out).toEqual([]);
    }
  });

  it('builds the admin address as the staff instance does', () => {
    expect(adminAddress({ APP_DOMAIN: 'localhost:3000' })).toBe('http://admin.localhost:3000');
    expect(adminAddress({})).toBe('http://admin.localhost');
    expect(adminAddress({ APP_DOMAIN: 'x.localhost:8080' })).toBe('http://admin.x.localhost:8080');
    expect(adminAddress({ APP_DOMAIN: 'Example.com:443' })).toBe('https://admin.example.com');
  });

  it('runs as `pnpm staff:owner -- ...` without --target', () => {
    const email = unique('child');
    const child = spawnSync(
      'pnpm',
      ['staff:owner', '--', '--email', email, '--name', 'Child', '--another'],
      { encoding: 'utf8', env: process.env, timeout: 120_000 },
    );
    expect(child.stderr).toBe('');
    expect(child.status).toBe(0);
    expect(child.stdout).toContain('https://admin.erp.test');
    expect(child.stdout).toContain('staff id: ');
  }, 150_000);
});
