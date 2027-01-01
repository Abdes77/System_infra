// The hosting state of a moving tenant under its lock (`copy/hosting.ts`, TS6DS06b): `setHosting`
// waits for every write that began before. On target `multi`, with the writes of the client role.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import type { Change, SqlRunner } from '../../src/contract.ts';
import { TenantMovingError } from '../../src/contract.ts';
import { readHosting, setHosting } from '../../src/copy/hosting.ts';
import { type OpenCopySide, openCopySide } from '../../src/copy/open.ts';
import { readTenant } from '../../src/copy/session.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { tenantDbFor } from '../../src/tenant-db.ts';
import { pollUntil } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import { createMultiTenant, multiEnv } from '../multi.ts';

let env: Env;
let side: OpenCopySide;
let lane: SqlRunner;
let watcher: SqlRunner;
beforeAll(async () => {
  env = await multiEnv();
  side = await openCopySide('main', env, 2);
  [lane, watcher] = side.lanes as [SqlRunner, SqlRunner];
});
afterAll(() => side.close());

const newTenant = async (): Promise<string> => (await createMultiTenant(env, 'main')).tenantId;

/** One write of the tenant as the client, a row of `tenant.user_roles`; `hold` runs before its end. */
function write(tenantId: string, hold: () => Promise<void> = async () => {}): Promise<string> {
  const roleId = newId();
  const change: Change<string> = {
    actor: { userId: null, staffId: null, requestId: roleId },
    action: 'test.move',
    object: { kind: 'test', id: roleId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.user_roles (tenant_id, user_id, role_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [tenantId, newId(), roleId],
      );
      await hold();
      return roleId;
    },
    audit: () => ({ roleId }),
    events: () => [{ topic: 'test.move', payload: { roleId } }],
  };
  return commitChange(tenantDbFor(tenantId, 'client', env), change);
}

const rolesOf = (tenantId: string): Promise<string[]> =>
  readTenant(watcher, tenantId, async (tx) =>
    (await tx.query<{ id: string }>('select role_id::text as id from tenant.user_roles')).map(
      ({ id }) => id,
    ),
  );

/** A write that stays open until `end` is called (at the latest when the test ends). */
async function heldWrite(tenantId: string): Promise<{ done: Promise<string>; end: () => void }> {
  let end = (): void => {};
  const ended = new Promise<void>((resolve) => {
    end = resolve;
  });
  let done: Promise<string> | undefined;
  await new Promise<void>((entered, failed) => {
    done = write(tenantId, () => {
      entered();
      return ended;
    });
    done.catch(failed);
  });
  onTestFinished(async () => {
    end();
    await done?.catch(() => {});
  });
  return { done: done as Promise<string>, end };
}

/** Resolves once the lane waits for an advisory lock. */
async function waits(pid: number): Promise<void> {
  await pollUntil(async () => {
    const rows = await watcher.query(
      `select 1 from pg_locks where pid = $1::int and locktype = 'advisory' and not granted`,
      [pid],
    );
    return rows.length > 0;
  }, 4_000);
}

const lanePid = async (): Promise<number> => {
  const [row] = await lane.query<{ pid: number }>('select pg_backend_pid() as pid');
  return row?.pid as number;
};

describe('setHosting and readHosting', () => {
  it('set, change and delete the row of the tenant alone', async () => {
    const [a, b] = [await newTenant(), await newTenant()];
    expect(await readHosting(lane, a)).toBeNull();
    await setHosting(lane, a, 'incoming');
    await setHosting(lane, b, 'moved', 'b');
    expect(await readHosting(lane, a)).toEqual({ state: 'incoming', movedTo: null });
    expect(await readHosting(lane, b)).toEqual({ state: 'moved', movedTo: 'b' });
    await setHosting(lane, a, null);
    expect(await readHosting(lane, a)).toBeNull();
    expect(await readHosting(lane, b)).toEqual({ state: 'moved', movedTo: 'b' });
    // Neither the lock nor its limit outlives the transaction.
    const [after] = await lane.query(
      `select current_setting('lock_timeout') as "limit",
              (select count(*)::int from pg_locks
                where pid = pg_backend_pid() and locktype = 'advisory') as locks`,
    );
    expect(after).toEqual({ limit: '0', locks: 0 });
  });

  it('waits for an open write of the tenant, refuses every later one, and lets others write', async () => {
    const [tenantId, neighbour] = [await newTenant(), await newTenant()];
    const held = await heldWrite(tenantId);
    const pid = await lanePid();
    let returned = false;
    const set = setHosting(lane, tenantId, 'read_only').then(() => {
      returned = true;
    });
    await waits(pid);
    const other = await write(neighbour);
    expect(await rolesOf(neighbour)).toEqual([other]);
    expect(await readHosting(watcher, tenantId)).not.toMatchObject({ state: 'read_only' });
    expect(returned).toBe(false);

    held.end();
    await set;
    // The row is there the moment `setHosting` returns: the write had ended.
    const rows = await rolesOf(tenantId);
    const roleId = await held.done;
    expect(rows).toEqual([roleId]);
    expect(await readHosting(watcher, tenantId)).toEqual({ state: 'read_only', movedTo: null });
    await expect(write(tenantId)).rejects.toBeInstanceOf(TenantMovingError);
    expect(await rolesOf(tenantId)).toEqual([roleId]);
  });

  it('a write that never ends gives window_lock and leaves the state; the tenant writes in the pauses', async () => {
    const tenantId = await newTenant();
    await write(tenantId);
    const before = await readHosting(lane, tenantId);
    expect(before).toEqual({ state: 'active', movedTo: null });
    const held = await heldWrite(tenantId);
    const limits = { lockMs: 200, pauseMs: 200, totalMs: 1_000 };
    const refused = expect(
      setHosting(lane, tenantId, 'read_only', null, limits),
    ).rejects.toMatchObject({ code: 'window_lock' });
    // At the latest it goes on when a wait for the lock ends.
    const beside = await write(tenantId);
    await refused;
    expect(await readHosting(lane, tenantId)).toEqual(before);
    held.end();
    expect(new Set(await rolesOf(tenantId))).toContain(beside);
    await write(tenantId);
    await setHosting(lane, tenantId, 'read_only', null, limits);
    expect(await readHosting(lane, tenantId)).toMatchObject({ state: 'read_only' });
  });

  it('its signal ends the wait with the reason, in a pause and before the start', async () => {
    const tenantId = await newTenant();
    await heldWrite(tenantId);
    const stop = new AbortController();
    const reason = new Error('stopped');
    const options = { signal: stop.signal, lockMs: 50, pauseMs: 60_000, totalMs: 120_000 };
    // The first wait has ended with its rollback, so the pause of a minute begins.
    let pausing = (): void => {};
    const paused = new Promise<void>((resolve) => {
      pausing = resolve;
    });
    const seen: SqlRunner = {
      async query(text, params) {
        const rows = await lane.query(text, params);
        if (text === 'rollback') pausing();
        return rows as never;
      },
    };
    const stopped = expect(setHosting(seen, tenantId, 'read_only', null, options)).rejects.toBe(
      reason,
    );
    await paused;
    stop.abort(reason);
    await stopped;
    await expect(setHosting(lane, tenantId, 'read_only', null, options)).rejects.toBe(reason);
    expect(await readHosting(lane, tenantId)).toBeNull();
  });
});

describe('the one place that changes a hosting state', () => {
  it('is copy/hosting.ts: no other file of the copy engine or of tools/db names the function', () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const naming = ['packages/db/src/copy', 'tools/db'].flatMap((folder) =>
      readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
        .filter((file) => /\.(ts|mjs|js|sql)$/.test(file) && !/\.test\.ts$/.test(file))
        .map((file) => `${folder}/${file}`)
        .filter((file) => /\bset_state\b/.test(readFileSync(join(root, file), 'utf8'))),
    );
    expect(naming).toEqual(['packages/db/src/copy/hosting.ts']);
  });
});
