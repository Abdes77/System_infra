// `pnpm staff:owner` decides under the lock of staff changes (T12AS09, docs/design/part-12.md 2.4
// and 5.4): the command takes `lockStaffChanges` before it counts the active owners and holds it
// until its audit row commits, so two runs at once (or a run and a staff procedure) are decided
// one after the other and a second run without `--another` sees the owner the first one made. The
// command runs as a child process with this run's environment; `PGAPPNAME` names its connections,
// so the test sees exactly that child wait in `pg_locks`. The file makes its own active owner
// first, so the refusal does not depend on other test files having made one (a fresh database).
import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authDb } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lockStaffChanges, STAFF_CHANGE_LOCK_KEY } from '../../src/staff-rules.ts';
import { createStaffUser } from '../../src/testing.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const suffix = Math.random().toString(36).slice(2, 10);
const created: string[] = [];

interface Exit {
  code: number | null;
  stdout: string;
  stderr: string;
}

/** Starts the command with this run's environment; its connections are named `app`. */
function startOwner(args: string[], app: string): { child: ChildProcess; done: Promise<Exit> } {
  const child = spawn(
    join(root, 'node_modules', '.bin', 'tsx'),
    ['tools/staff/owner.mjs', ...args],
    {
      cwd: root,
      env: { ...process.env, PGAPPNAME: app },
    },
  );
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (d) => {
    stdout += String(d);
  });
  child.stderr?.on('data', (d) => {
    stderr += String(d);
  });
  const done = new Promise<Exit>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  return { child, done };
}

/** Polls `pg_locks` until a connection named `app` waits for the lock of staff changes. */
async function waitUntilWaiting(app: string, exited: () => boolean, limitMs = 60_000) {
  const until = Date.now() + limitMs;
  for (;;) {
    const rows = await authDb('admin').query<{ n: number }>(
      `select count(*)::int as n
         from pg_locks l join pg_stat_activity a on a.pid = l.pid
        where a.application_name = $1 and l.locktype = 'advisory' and not l.granted
          and ((l.classid::bigint << 32) | l.objid::bigint) = $2::bigint`,
      [app, STAFF_CHANGE_LOCK_KEY.toString()],
    );
    if ((rows[0]?.n ?? 0) > 0) return;
    if (exited()) throw new Error('the command finished without waiting for the lock');
    if (Date.now() > until) throw new Error('the command was not seen waiting for the lock');
    await new Promise((r) => setTimeout(r, 50));
  }
}

const userOf = async (email: string) =>
  (
    await authDb('admin').query<{ id: string; role_key: string }>(
      `select id::text as id, role_key from staff."user" where email = $1`,
      [email],
    )
  )[0];

const auditCount = async (target: string) =>
  Number(
    (
      await authDb('admin').query<{ n: number }>(
        `select count(*)::int as n from platform.staff_audit
          where action = 'staff:owner' and target = $1`,
        [target],
      )
    )[0]?.n,
  );

/**
 * Holds the lock of staff changes while the command starts; returns once the command was seen
 * waiting for it and had written nothing, then lets it go on.
 */
async function runWhileLocked(args: string[], app: string, email: string): Promise<Exit> {
  let started: { child: ChildProcess; done: Promise<Exit> } | undefined;
  let exited = false;
  await authDb('admin').transaction(async (tx) => {
    await lockStaffChanges(tx);
    started = startOwner(args, app);
    void started.done.then(() => {
      exited = true;
    });
    await waitUntilWaiting(app, () => exited);
    expect(exited).toBe(false);
    expect(await userOf(email)).toBeUndefined();
  });
  if (!started) throw new Error('the command did not start');
  return started.done;
}

beforeAll(async () => {
  // An active owner, so a run without --another must refuse even on a fresh database.
  created.push((await createStaffUser('owner', { enrolled: false })).staffId);
});

afterAll(async () => {
  // Every user of this run's addresses, also one a failed check left behind.
  const mine = `%-${suffix}@owner-lock.test`;
  await authDb('admin').query(
    `delete from staff.session
      where user_id = any($1::uuid[]) or user_id in (select id from staff."user" where email like $2)`,
    [created, mine],
  );
  await authDb('admin').query(
    'delete from staff."user" where id = any($1::uuid[]) or email like $2',
    [created, mine],
  );
});

describe('staff:owner and the lock of staff changes', () => {
  it('counts the owners only once it holds the lock, then refuses', async () => {
    const email = `t12a-wait-${suffix}@owner-lock.test`;
    const app = `t12a-owner-refuse-${suffix}`;
    const exit = await runWhileLocked(['--email', email, '--name', 'Waits'], app, email);
    expect(exit.stderr.trim()).toBe('a staff owner exists already; use --another to add one more');
    expect(exit.code).toBe(1);
    expect(await userOf(email)).toBeUndefined();
  }, 120_000);

  it('with --another writes the owner and its one audit row after the lock is free', async () => {
    const email = `t12a-another-${suffix}@owner-lock.test`;
    const app = `t12a-owner-another-${suffix}`;
    const exit = await runWhileLocked(
      ['--email', email, '--name', 'Another', '--another'],
      app,
      email,
    );
    expect(exit.stderr).toBe('');
    expect(exit.code).toBe(0);
    const user = await userOf(email);
    expect(user?.role_key).toBe('owner');
    if (user) created.push(user.id);
    expect(await auditCount(`staff:${user?.id}`)).toBe(1);
  }, 120_000);
});
