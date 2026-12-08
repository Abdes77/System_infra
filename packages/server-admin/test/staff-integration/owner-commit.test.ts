// `pnpm staff:owner` writes all of a run in one commit, and decides a run by what the run before
// it committed (T12AS09 second review, docs/design/part-12.md 2.3, 2.4 and 5.4).
//
// 1. One commit. The user row, the end of that person's staff sessions and the `staff:owner` audit
//    row become visible together. The first case stops the command at the end of the sessions (the
//    test holds the row lock of the person's session) and looks from outside: the person is not an
//    owner yet, and their session, opened as `support`, is still a `support` session. Were the user
//    row committed on its own first, that session would be an owner's until the rest committed,
//    and for good when the rest failed.
// 2. Two runs at once on a platform without an owner (a scratch database: the shared one always
//    has owners). Both wait for the lock of staff changes; the one that gets it second must count
//    the owner the first made and refuse. A count taken before the lock would let both create one.
//
// The command runs as a child process, as in `owner-lock.test.ts`; `PGAPPNAME` names its
// connections so the test sees exactly that child wait.
import { type ChildProcess, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { authDb } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { STAFF_CHANGE_LOCK_KEY } from '../../src/staff-rules.ts';
import { signInStaff, staffApp } from '../../src/testing.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const suffix = Math.random().toString(36).slice(2, 10);
const REFUSAL = 'a staff owner exists already; use --another to add one more';

interface Exit {
  code: number | null;
  stdout: string;
  stderr: string;
}
interface Started {
  child: ChildProcess;
  done: Promise<Exit>;
  exited: () => boolean;
}

/** Starts the command with `env`; its connections are named `app`. */
function startOwner(args: string[], app: string, env: NodeJS.ProcessEnv = process.env): Started {
  const child = spawn(
    join(root, 'node_modules', '.bin', 'tsx'),
    ['tools/staff/owner.mjs', ...args],
    { cwd: root, env: { ...env, PGAPPNAME: app } },
  );
  let stdout = '';
  let stderr = '';
  let exited = false;
  child.stdout?.on('data', (d) => {
    stdout += String(d);
  });
  child.stderr?.on('data', (d) => {
    stderr += String(d);
  });
  const done = new Promise<Exit>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      exited = true;
      resolve({ code, stdout, stderr });
    });
  });
  return { child, done, exited: () => exited };
}

/** Polls until `seen()` is true; fails when the command ended first or the time is up. */
async function waitUntil(seen: () => Promise<boolean>, run: Started, what: string): Promise<void> {
  const until = Date.now() + 60_000;
  for (;;) {
    if (await seen()) return;
    if (run.exited()) throw new Error(`the command finished without ${what}`);
    if (Date.now() > until) throw new Error(`the command was not seen ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

describe('staff:owner writes the user, the end of the sessions and the audit row in one commit', () => {
  const staff = staffApp();
  const made: string[] = [];
  const SUPPORT_AS_BEFORE = { role: 'support', twoFactor: true, sessions: 1, audit: 0 };

  afterAll(async () => {
    const db = authDb('admin');
    await db.query('delete from staff.session where user_id = any($1::uuid[])', [made]);
    await db.query('delete from staff.two_factor where user_id = any($1::uuid[])', [made]);
    await db.query('delete from staff."user" where id = any($1::uuid[])', [made]);
  });

  /** A new staff user of the role support, signed in for real, and how the person looks from outside. */
  async function supportPerson() {
    const person = await signInStaff('support');
    made.push(person.staffId);
    const status = async (procedure: string) =>
      (await staff.call(procedure, {}, person.cookie)).status;
    const outside = async () => {
      const db = authDb('admin');
      const user = await db.query<{ role_key: string; two_factor_enabled: boolean }>(
        'select role_key, two_factor_enabled from staff."user" where id = $1::uuid',
        [person.staffId],
      );
      const sessions = await db.query<{ n: number }>(
        'select count(*)::int as n from staff.session where user_id = $1::uuid',
        [person.staffId],
      );
      const audit = await db.query<{ n: number }>(
        `select count(*)::int as n from platform.staff_audit
          where action = 'staff:owner' and target = $1`,
        [`staff:${person.staffId}`],
      );
      return {
        role: user[0]?.role_key,
        twoFactor: user[0]?.two_factor_enabled,
        sessions: Number(sessions[0]?.n),
        audit: Number(audit[0]?.n),
      };
    };
    // Signed in as support: the staff API answers, the staff users are not theirs to read.
    expect(await status('staff.me')).toBe(200);
    expect(await status('staffUsers.list')).toBe(403);
    expect(await outside()).toEqual(SUPPORT_AS_BEFORE);
    return { ...person, status, outside };
  }

  /**
   * Runs the command with `--another` for the person while this test holds the row lock of the
   * person's session, so the command stops where it ends the sessions, after it wrote the user.
   * `stopped` runs once the command's connection is seen waiting for that row (`endConnection`
   * ends that connection); then the lock is let go. Returns how the command ended.
   */
  async function runStoppedAtTheSessions(
    person: { staffId: string; email: string },
    app: string,
    stopped: (run: Started, endConnection: () => Promise<boolean[]>) => Promise<void>,
  ): Promise<Exit> {
    let run: Started | undefined;
    try {
      await authDb('admin').transaction(async (holder) => {
        const me = await holder.query<{ pid: number }>('select pg_backend_pid() as pid');
        const locked = await holder.query(
          'select id from staff.session where user_id = $1::uuid for update',
          [person.staffId],
        );
        expect(locked).toHaveLength(1);
        const started = startOwner(
          ['--email', person.email, '--name', 'Recovered', '--another'],
          app,
        );
        run = started;
        // The backends of the command that wait for a lock this transaction holds.
        const blocked = `select a.pid from pg_stat_activity a
          where a.application_name = $1 and $2::int = any(pg_blocking_pids(a.pid))`;
        const params = [app, Number(me[0]?.pid)];
        await waitUntil(
          async () => (await authDb('admin').query(blocked, params)).length > 0,
          started,
          'waiting for the session row',
        );
        expect(started.exited()).toBe(false);
        await stopped(started, async () => {
          const ended = await authDb('admin').query<{ ended: boolean }>(
            `select pg_terminate_backend(b.pid) as ended from (${blocked}) b`,
            params,
          );
          return ended.map((r) => r.ended);
        });
      });
    } finally {
      // Also when a check above failed: the lock is free now, let the command end.
      await run?.done;
    }
    return (run as Started).done;
  }

  it('shows nothing of a run that has not ended the sessions yet: the old session stays a support session', async () => {
    const person = await supportPerson();
    const exit = await runStoppedAtTheSessions(person, `t12a-owner-commit-${suffix}`, async () => {
      // The run is past the write of the user and cannot end the sessions: nothing of it shows.
      expect(await person.status('staff.me')).toBe(200);
      expect(await person.status('staffUsers.list')).toBe(403);
      expect(await person.outside()).toEqual(SUPPORT_AS_BEFORE);
    });
    expect(exit.stderr).toBe('');
    expect(exit.code).toBe(0);
    expect(exit.stdout).toContain(`staff id: ${person.staffId}`);
    // All of it at once: owner, no authenticator, no session, one audit row.
    expect(await person.outside()).toEqual({
      role: 'owner',
      twoFactor: false,
      sessions: 0,
      audit: 1,
    });
    expect(await person.status('staff.me')).toBe(401);
    expect(await person.status('staffUsers.list')).toBe(401);
  }, 120_000);

  it('leaves nothing of a run whose connection is lost before the commit', async () => {
    const person = await supportPerson();
    const app = `t12a-owner-lost-${suffix}`;
    const exit = await runStoppedAtTheSessions(person, app, async (run, endConnection) => {
      // The connection of the run ends here, after the write of the user and before the audit row.
      expect(await endConnection()).toEqual([true]);
      await run.done;
    });
    expect(exit.code).toBe(1);
    expect(exit.stdout).toBe('');
    // No owner without an audit row, and no owner's session: the person is as before the run.
    expect(await person.outside()).toEqual(SUPPORT_AS_BEFORE);
    expect(await person.status('staff.me')).toBe(200);
    expect(await person.status('staffUsers.list')).toBe(403);
  }, 120_000);
});

describe('two runs of staff:owner at once on a platform without an owner', () => {
  let scratch: ScratchPlatform | undefined;

  beforeAll(() => {
    scratch = createScratchPlatform('ownerrun');
  }, SCRATCH_TIMEOUT_MS);

  afterAll(async () => {
    scratch?.drop();
  }, SCRATCH_TIMEOUT_MS);

  /** This run's environment with every database URL replaced by the scratch database's. */
  function scratchEnv(db: ScratchPlatform): NodeJS.ProcessEnv {
    const env: NodeJS.ProcessEnv = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined && !/^postgres(ql)?:\/\//.test(value)) env[key] = value;
    }
    return { ...env, ...db.env };
  }

  it('makes one owner: the run that gets the lock second counts the first one and refuses', async () => {
    const db = scratch as ScratchPlatform;
    const env = scratchEnv(db);
    const owners = async () =>
      db.admin.query<{ email: string }>(
        `select email from staff."user" where role_key = 'owner' and banned is not true order by email`,
      );
    const waiting = async (app: string) => {
      const rows = await db.admin.query<{ n: number }>(
        `select count(*)::int as n
           from pg_locks l join pg_stat_activity a on a.pid = l.pid
          where a.application_name = $1 and l.locktype = 'advisory' and not l.granted
            and ((l.classid::bigint << 32) | l.objid::bigint) = $2::bigint`,
        [app, STAFF_CHANGE_LOCK_KEY.toString()],
      );
      return Number(rows[0]?.n) > 0;
    };
    expect(await owners()).toEqual([]);

    const emails = [`t12a-first-${suffix}@owner-run.test`, `t12a-second-${suffix}@owner-run.test`];
    const runs: Started[] = [];
    try {
      await db.admin.transaction(async (holder) => {
        // The lock itself, not `lockStaffChanges`: this transaction only has to hold it.
        await holder.query('select pg_advisory_xact_lock($1::bigint)', [
          STAFF_CHANGE_LOCK_KEY.toString(),
        ]);
        for (const [i, email] of emails.entries()) {
          runs.push(
            startOwner(['--email', email, '--name', `Run ${i}`], `t12a-run${i}-${suffix}`, env),
          );
        }
        // Both are at the lock, and neither wrote: whatever each knows, it learned before now.
        for (const [i, run] of runs.entries()) {
          await waitUntil(() => waiting(`t12a-run${i}-${suffix}`), run, 'waiting for the lock');
        }
        expect(runs.map((r) => r.exited())).toEqual([false, false]);
        expect(await owners()).toEqual([]);
      });
    } finally {
      await Promise.all(runs.map((r) => r.done));
    }

    const exits = await Promise.all(runs.map((r) => r.done));
    expect(exits.map((e) => e.code).sort()).toEqual([0, 1]);
    const refused = exits.find((e) => e.code === 1);
    expect(refused?.stderr.trim()).toBe(REFUSAL);
    expect(refused?.stdout).toBe('');
    const winner = emails[exits.findIndex((e) => e.code === 0)];
    expect((await owners()).map((o) => o.email)).toEqual([winner]);
    const users = await db.admin.query<{ n: number }>(
      'select count(*)::int as n from staff."user"',
    );
    expect(Number(users[0]?.n)).toBe(1);
    const audit = await db.admin.query<{ n: number }>(
      `select count(*)::int as n from platform.staff_audit where action = 'staff:owner'`,
    );
    expect(Number(audit[0]?.n)).toBe(1);
  }, 180_000);
});
