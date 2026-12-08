// pnpm staff:owner (tools/staff/owner.mjs): the first owner of the platform, one command.
// Other test files create owners in the same database, so nothing here relies on there being
// none, and nothing here bans or deletes a user it did not create.
import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { authDb } from '../../../packages/db/src/index.ts';
import { ensureStaffUser } from '../../../packages/server-admin/src/auth/index.ts';
import { adminAddress, databaseOf, runStaffOwner, USAGE } from '../owner.mjs';

const unique = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}@owner-cmd.test`;

interface Run {
  code: number;
  out: string[];
  err: string[];
}

async function run(argv: string[], ownerCount?: () => Promise<number>): Promise<Run> {
  const out: string[] = [];
  const err: string[] = [];
  const code = (await runStaffOwner(argv, {
    log: (l: string) => out.push(l),
    error: (l: string) => err.push(l),
    ...(ownerCount ? { ownerCount } : {}),
  })) as number;
  return { code, out, err };
}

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
