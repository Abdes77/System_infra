// TS10BS01: the exclusive records lock of a tenant and the changes that run behind it
// (src/tenant-lock.ts; docs/design/part-33.md 2.8, "Fence"). A writer of an app role holds the lock
// shared from its prologue, so the tests hold writers open on a gate and watch the lock in
// `pg_locks`; no case waits a fixed time for another session to get somewhere.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Change, TenantDb, TenantWriteTx, TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { commitChange, getTenantDb } from '../src/index.ts';
import {
  type Commit,
  commitFenced,
  commitRetrying,
  FenceNotGrantedError,
  lockTenantRecords,
  recordsLockKey,
} from '../src/storage.ts';
import { createTestTenant, purgeTenant, withConn } from '../src/testing.ts';

const KEY = `select ${recordsLockKey(1)}::text as key`;
// The advisory locks on one 64-bit key: pg_locks splits it into two oids. The test databases share
// the server, so the database is named too.
const LOCKS = `select l.mode, l.granted from pg_locks l
  where l.locktype = 'advisory' and l.objsubid = 1
    and l.database = (select d.oid from pg_database d where d.datname = current_database())
    and l.classid::bigint = (($1::bigint >> 32) & 4294967295)
    and l.objid::bigint = ($1::bigint & 4294967295)`;
const SET_STATE = `insert into tenant.storage_state (tenant_id, key, value, updated_at)
  values ($1::uuid, 'records', $2, now())
  on conflict (tenant_id, key) do update set value = excluded.value, updated_at = now()`;
// The audit rows of one change, in whichever log table the database writes.
const AUDITED = `select (select count(*) from tenant.audit_log a
      where a.tenant_id = $1::uuid and a.object_id = $2)::int
  + (select count(*) from tenant.audit_log_v2 a
      where a.tenant_id = $1::uuid and a.object_id = $2)::int as n`;

const gate = () => {
  let open = (): void => {};
  const opened = new Promise<void>((r) => {
    open = r;
  });
  return { opened, open };
};

type Parts = Partial<Pick<Change<string>, 'authorize' | 'apply'>>;
/** A change of its own object; its audit row and event are what commitChange writes. */
function change(parts: Parts = {}): Change<string> {
  return {
    actor: { userId: null, staffId: null, requestId: 'tenant-lock-test' },
    action: 'test.tenant_lock',
    object: { kind: 'test', id: newId() },
    authorize: parts.authorize ?? (async () => {}),
    validate: async () => {},
    apply: parts.apply ?? (async () => 'done'),
    audit: () => ({}),
    events: () => [{ topic: 'test.tenant_lock', payload: {} }],
  };
}
const via =
  (db: TenantDb): Commit<string> =>
  (c) =>
    commitChange(db, c);

const audited = async (tx: Pick<TenantWriteTx, 'query' | 'tenantId'>, c: Change<string>) =>
  (await tx.query<{ n: number }>(AUDITED, [tx.tenantId, c.object.id]))[0]?.n;

describe('the exclusive records lock of a tenant', () => {
  let a: TestTenant;
  let b: TestTenant;
  beforeAll(async () => {
    a = await createTestTenant();
    b = await createTestTenant();
  });
  afterAll(async () => {
    for (const t of [a, b]) if (t) await purgeTenant(t.tenantId);
  });

  const client = (t: TestTenant) => getTenantDb(t.tenantId, 'client');
  const migrator = (t: TestTenant) => getTenantDb(t.tenantId, 'migrator');
  const committed = (t: TestTenant, c: Change<string>) => migrator(t).read((tx) => audited(tx, c));

  /** Runs `fn` with a watcher of the tenant's lock on a connection of its own. */
  const watching = <T>(
    t: TestTenant,
    fn: (
      seen: (mode: 'ExclusiveLock' | 'ShareLock', granted: boolean) => Promise<void>,
    ) => Promise<T>,
  ): Promise<T> =>
    withConn('migrator', t.target, async (c) => {
      const [row] = await c.query<{ key: string }>(KEY, [t.tenantId]);
      return fn(async (mode, granted) => {
        for (let round = 0; round < 1000; round += 1) {
          const locks = await c.query<{ mode: string; granted: boolean }>(LOCKS, [row?.key]);
          if (locks.some((l) => l.mode === mode && l.granted === granted)) return;
          await new Promise((r) => setTimeout(r, 5));
        }
        throw new Error(`no session has ${mode}, granted ${granted}`);
      });
    });

  /** A client write held open in its `apply`; resolves once it is there. */
  const heldWriter = async (t: TestTenant) => {
    const reached = gate();
    const release = gate();
    const write = change({
      apply: async () => {
        reached.open();
        await release.opened;
        return 'done';
      },
    });
    const ended = commitChange(client(t), write);
    await Promise.race([reached.opened, ended]);
    return { write, ended, release: release.open };
  };

  it('the key is the one the shared form of tenant-db.ts always took', () => {
    expect(recordsLockKey(3)).toBe("hashtextextended('erp.records:' || ($3::uuid)::text, 0)");
  });

  it('a writer that began before the fence has ended when the lock is granted', async () => {
    const writer = await heldWriter(a);
    try {
      let ran = false;
      let found: number | undefined;
      const fence = commitFenced(
        via(migrator(a)),
        change({
          apply: async (tx) => {
            ran = true;
            found = await audited(tx, writer.write);
            return 'fenced';
          },
        }),
      );
      await watching(a, (seen) => seen('ExclusiveLock', false));
      expect(ran).toBe(false);
      writer.release();
      const fenced = await fence;
      expect(fenced.result).toBe('fenced');
      // The writer's row was committed when the fenced change ran.
      expect(found).toBe(1);
      expect(fenced.grantedAt).toBeLessThanOrEqual(performance.now());
      expect(fenced.waitedMs).toBeGreaterThan(0);
      expect(fenced.longestWaitMs).toBeGreaterThanOrEqual(fenced.waitedMs);
    } finally {
      writer.release();
      await writer.ended;
    }
  });

  it('a writer that began after the fence sees the state it committed', async () => {
    const t = await createTestTenant();
    try {
      const before = await client(t).read(async (tx) => tx.storage.records);
      expect(before).not.toBe('copying');
      const held = gate();
      const release = gate();
      const fence = commitFenced(
        via(migrator(t)),
        change({
          apply: async (tx) => {
            await tx.query(SET_STATE, [tx.tenantId, 'copying']);
            held.open();
            await release.opened;
            return 'fenced';
          },
        }),
      );
      await Promise.race([held.opened, fence]);
      let state: string | undefined;
      const writer = commitChange(
        client(t),
        change({
          apply: async (tx) => {
            state = tx.storage.records;
            return 'done';
          },
        }),
      );
      try {
        await watching(t, (seen) => seen('ShareLock', false));
        expect(state).toBeUndefined();
      } finally {
        release.open();
        await Promise.all([fence, writer]);
      }
      expect(state).toBe('copying');
    } finally {
      await purgeTenant(t.tenantId);
    }
  });

  it('gives up after the lock timeout and tries again, and writers go on meanwhile', async () => {
    const writer = await heldWriter(a);
    try {
      let ran = false;
      const fence = commitFenced(
        via(migrator(a)),
        change({
          apply: async () => {
            ran = true;
            return 'fenced';
          },
        }),
      );
      await watching(a, (seen) => seen('ExclusiveLock', false));
      // Queued behind the waiting exclusive lock, this write goes on once that one gives up; the
      // first writer still holds the lock then, so nothing else can have let it through.
      const second = change();
      await commitChange(client(a), second);
      expect(await committed(a, second)).toBe(1);
      expect(ran).toBe(false);
      writer.release();
      const fenced = await fence;
      expect(fenced.result).toBe('fenced');
      expect(fenced.attempts).toBeGreaterThanOrEqual(2);
      // The refused attempt waited its 500 ms (a timer of the server may be a little early).
      expect(fenced.longestWaitMs).toBeGreaterThanOrEqual(450);
    } finally {
      writer.release();
      await writer.ended;
    }
  });

  it('two fenced changes of one tenant at once both end', async () => {
    // Each holds the shared form of its prologue before either asks for the exclusive one, so
    // neither can get it until the other has given up.
    let arrived = 0;
    const both = gate();
    const commit: Commit<string> = (c) =>
      commitChange(client(a), {
        ...c,
        authorize: async (tx) => {
          arrived += 1;
          if (arrived === 2) both.open();
          await both.opened;
          await c.authorize(tx);
        },
      });
    const changes = [change(), change()];
    const done = await Promise.all(changes.map((c) => commitFenced(commit, c)));
    expect(done.map((d) => d.result)).toEqual(['done', 'done']);
    expect(done.reduce((n, d) => n + d.attempts, 0)).toBeGreaterThanOrEqual(3);
    for (const c of changes) expect(await committed(a, c)).toBe(1);
  });

  it('the exclusive lock of A never holds up B', async () => {
    const held = gate();
    const release = gate();
    const fence = commitFenced(
      via(migrator(a)),
      change({
        apply: async () => {
          held.open();
          await release.opened;
          return 'fenced';
        },
      }),
    );
    try {
      await Promise.race([held.opened, fence]);
      await watching(a, (seen) => seen('ExclusiveLock', true));
      const write = change();
      await commitChange(client(b), write);
      expect(await committed(b, write)).toBe(1);
      const other = await commitFenced(via(migrator(b)), change());
      expect(other.attempts).toBe(1);
      // A still holds its lock.
      await watching(a, (seen) => seen('ExclusiveLock', true));
    } finally {
      release.open();
      await fence;
    }
  });

  it('the lock timeout of the transaction is back after the lock', async () => {
    const timeout = async (tx: Pick<TenantWriteTx, 'query'>) =>
      (await tx.query<{ value: string }>(`select current_setting('lock_timeout') as value`))[0]
        ?.value;
    const usual = await migrator(a).read(timeout);
    const seen: (string | undefined)[] = [];
    await commitChange(
      migrator(a),
      change({
        apply: async (tx) => {
          await lockTenantRecords(tx, 'exclusive', { timeoutMs: 250 });
          seen.push(await timeout(tx));
          await tx.query(`set local lock_timeout = '7s'`);
          const { waitedMs } = await lockTenantRecords(tx, 'exclusive');
          expect(waitedMs).toBeGreaterThan(0);
          seen.push(await timeout(tx));
          return 'done';
        },
      }),
    );
    // A fenced change's own `authorize` and `apply` have it back too.
    const own = async (tx: TenantWriteTx) => {
      seen.push(await timeout(tx));
    };
    await commitFenced(
      via(migrator(a)),
      change({ authorize: own, apply: async (tx) => own(tx).then(() => 'done') }),
    );
    expect(seen).toEqual([usual, '7s', usual, usual]);
    // Nor does a refused wait leave its timeout behind: it ends with its transaction.
    const writer = await heldWriter(a);
    try {
      const refused = change({
        apply: async (tx) => {
          await lockTenantRecords(tx, 'exclusive', { timeoutMs: 50 });
          return 'done';
        },
      });
      await expect(commitChange(migrator(a), refused)).rejects.toMatchObject({ code: '55P03' });
      expect(await migrator(a).read(timeout)).toBe(usual);
    } finally {
      writer.release();
      await writer.ended;
    }
  });

  it('refuses a timeout that would wait without end', async () => {
    const lock = (timeoutMs: number) =>
      commitChange(
        migrator(a),
        change({
          apply: async (tx) => {
            await lockTenantRecords(tx, 'exclusive', { timeoutMs });
            return 'done';
          },
        }),
      );
    for (const ms of [0, -1, 1.5, Number.NaN, 2 ** 31]) {
      await expect(lock(ms)).rejects.toBeInstanceOf(TypeError);
    }
    await expect(commitFenced(via(migrator(a)), change(), { maxWaitMs: 0 })).rejects.toBeInstanceOf(
      TypeError,
    );
  });

  it('stops when the signal aborts, nothing written', async () => {
    const writer = await heldWriter(a);
    try {
      const stop = new AbortController();
      const reason = new Error('the worker stops');
      let ran = false;
      const stopped = change({
        apply: async () => {
          ran = true;
          return 'fenced';
        },
      });
      const failure = commitFenced(via(migrator(a)), stopped, { signal: stop.signal }).then(
        () => 'committed',
        (e: unknown) => e,
      );
      await watching(a, (seen) => seen('ExclusiveLock', false));
      stop.abort(reason);
      // It ends while the first writer still holds the lock.
      expect(await failure).toBe(reason);
      expect(ran).toBe(false);
      expect(await committed(a, stopped)).toBe(0);
    } finally {
      writer.release();
      await writer.ended;
    }
  });

  it('writes nothing when the signal aborted before the lock was granted', async () => {
    const writer = await heldWriter(a);
    const stop = new AbortController();
    const reason = new Error('the worker stops');
    const stopped = change();
    const failure = commitFenced(via(migrator(a)), stopped, { signal: stop.signal }).then(
      () => 'committed',
      (e: unknown) => e,
    );
    try {
      await watching(a, (seen) => seen('ExclusiveLock', false));
    } finally {
      stop.abort(reason);
      writer.release();
      await writer.ended;
    }
    expect(await failure).toBe(reason);
    expect(await committed(a, stopped)).toBe(0);
  });

  it('gives up for good after the longest wait, nothing written', async () => {
    const writer = await heldWriter(a);
    try {
      let ran = false;
      const refused = change({
        apply: async () => {
          ran = true;
          return 'fenced';
        },
      });
      const started = performance.now();
      const failure = await commitFenced(via(migrator(a)), refused, { maxWaitMs: 900 }).then(
        () => 'committed',
        (e: unknown) => e,
      );
      const took = performance.now() - started;
      expect(failure).toBeInstanceOf(FenceNotGrantedError);
      const error = failure as FenceNotGrantedError;
      expect(error).toMatchObject({ maxWaitMs: 900, cause: { code: '55P03' } });
      // One wait of 500 ms, a pause, and the rest of the time.
      expect(error.attempts).toBeGreaterThanOrEqual(2);
      expect(took).toBeGreaterThanOrEqual(900);
      expect(ran).toBe(false);
      expect(await committed(a, refused)).toBe(0);
    } finally {
      writer.release();
      await writer.ended;
    }
  });

  it('a retried change without the lock lets writers of the tenant go on', async () => {
    const held = gate();
    const release = gate();
    let attempts = 0;
    const beside = change({
      apply: async (tx) => {
        attempts += 1;
        if (attempts === 1) {
          await tx.query(`do $$ begin raise exception 'broken' using errcode = '40P01'; end $$`);
        }
        held.open();
        await release.opened;
        return 'beside';
      },
    });
    const running = commitRetrying(via(migrator(a)), beside);
    try {
      await Promise.race([held.opened, running]);
      // The change is open now; a write that had to wait for it would never end.
      const write = change();
      await commitChange(client(a), write);
      expect(await committed(a, write)).toBe(1);
      expect(await committed(a, beside)).toBe(0);
    } finally {
      release.open();
    }
    expect(await running).toBe('beside');
    expect(attempts).toBe(2);
    expect(await committed(a, beside)).toBe(1);
  });
});

describe('commitRetrying', () => {
  const failing = (code: string) => Object.assign(new Error(code), { code });
  const pauseMs = () => 0;

  it('runs the change again on 55P03 and 40P01 only', async () => {
    for (const code of ['55P03', '40P01']) {
      let calls = 0;
      const commit: Commit<string> = async () => {
        calls += 1;
        if (calls < 3) throw failing(code);
        return 'done';
      };
      expect(await commitRetrying(commit, change(), { pauseMs })).toBe('done');
      expect(calls).toBe(3);
    }
    for (const error of [failing('23505'), new Error('no code'), null]) {
      let calls = 0;
      const commit: Commit<string> = async () => {
        calls += 1;
        throw error;
      };
      await expect(commitRetrying(commit, change(), { pauseMs })).rejects.toBe(error);
      expect(calls).toBe(1);
    }
  });

  it('ends with the last failure after its attempts, 600 unless given', async () => {
    for (const maxAttempts of [undefined, 1, 4]) {
      let calls = 0;
      const last = failing('55P03');
      const commit: Commit<string> = async () => {
        calls += 1;
        throw last;
      };
      await expect(commitRetrying(commit, change(), { pauseMs, maxAttempts })).rejects.toBe(last);
      expect(calls).toBe(maxAttempts ?? 600);
    }
  });

  it('pauses between 100 and 300 ms, and an abort ends the pause', async () => {
    const at: number[] = [];
    const commit: Commit<string> = async () => {
      at.push(performance.now());
      if (at.length < 3) throw failing('55P03');
      return 'done';
    };
    await commitRetrying(commit, change());
    const [first = 0, second = 0, third = 0] = at;
    // A timer of Node may fire up to 1 ms early.
    for (const ms of [second - first, third - second]) expect(ms).toBeGreaterThanOrEqual(99);

    const stop = new AbortController();
    const reason = new Error('stop');
    let calls = 0;
    const refused: Commit<string> = async () => {
      calls += 1;
      setTimeout(() => stop.abort(reason), 0);
      throw failing('55P03');
    };
    const opts = { signal: stop.signal, pauseMs: () => 600_000 };
    await expect(commitRetrying(refused, change(), opts)).rejects.toBe(reason);
    // Aborted already: the change is not even tried.
    await expect(commitRetrying(refused, change(), opts)).rejects.toBe(reason);
    expect(calls).toBe(1);
  });
});
