// An archived month is never lost (docs/DECISIONS.md, "Keeper, archive files"): a copy made again
// writes under names of its own, nothing goes before the new file is registered, no worker that
// stood still takes a file of a later copy, and a run is `copied` only when each of its files was
// found in the store. As in archive.test.ts the real part of the current month stands for an old one
// under a database id of this file's own, so no part of the shared test database is touched. The
// drop is archive-keep-drop.test.ts and packages/db/test/lifecycle/archive-look.test.ts.
import { readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { AUDIT_TABLES, type DatedPartStatus, datedPartsStatus } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { retryArchiveRun } from '../../../db/src/archive-drop.ts';
import { ARCHIVE_REFUSED_RULE } from '../../src/lifecycle/alert-rules.ts';
import {
  ARCHIVE_LEASE_MS,
  createArchiveSlice,
  createRetainedExpiry,
} from '../../src/lifecycle/archive.ts';
import { deleteTenant } from '../../src/lifecycle/delete.ts';
import {
  createS3OpsStore,
  type OpsStore,
  OpsStoreError,
  opsStore,
  PENDING_SUFFIX,
} from '../../src/lifecycle/ops-store.ts';
import { runLifecycleTick } from '../../src/lifecycle/tick.ts';
import { inTenant, newTenant, plantAudit, stubStores } from './delete-support.ts';
import { type FakeS3, fakeS3 } from './support.ts';

const LABEL = `t11fk_${newId().replaceAll('-', '').slice(-10)}`;
const NOW = new Date();
const month = (k: number) => new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + k, 1));
const NAME = month(-16).toISOString().slice(0, 7);

let stores: ReturnType<typeof stubStores>;
/** Two tenants with rows in the part, in the order the copy takes them. */
let a: string;
let b: string;
let real: DatedPartStatus;
/** Tenants of one case only. */
const more: string[] = [];

/** The key of a tenant's file in copy `n`; the first is the name every copy had before. */
const keyOf = (tenantId: string, n = 1) =>
  `retained/${tenantId}/audit/${NAME}-archive${n > 1 ? `-${n}` : ''}.jsonl.gz`;
const later = (ms: number) => new Date(NOW.getTime() + ms);
const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** Time only goes on: every tick of this file is a minute after the one before. */
let clock = 0;
const local = () => opsStore() as Extract<OpsStore, { kind: 'local' }>;

/** One slice, on a clock that stands still but for what `sleep` adds. */
function slice(
  how: { store?: OpsStore; tenants?: string[]; pageSize?: number; budgetMs?: number } = {},
) {
  clock += ARCHIVE_LEASE_MS + 1_000;
  const now = later(clock);
  let slept = 0;
  const run = createArchiveSlice({
    configuredIds: () => [LABEL],
    status: async () => [{ ...real, lowerAt: month(-16), upperAt: month(-15) }],
    tenantDatabaseId: () => 'main',
    rest: async () => {},
    store: () => how.store ?? opsStore(),
    pageSize: how.pageSize ?? 1_000,
  });
  return {
    sleep: (ms: number) => {
      slept += ms;
    },
    done: () =>
      run({
        now,
        left: () => (how.budgetMs ?? 1_000_000) - slept,
        cursorPrefix: LABEL,
        tenantIds: how.tenants ?? [a, b],
        databaseIds: [LABEL],
      }),
  };
}

const runRow = async () =>
  (
    await sql<{
      state: string;
      error_code: string | null;
      expected: Record<string, number>;
      cursor: Record<string, unknown>;
    }>(
      'select state, error_code, expected, cursor from platform.archive_runs where database_id = $1',
      [LABEL],
    )
  )[0];

/** Slices until the run is not open any more. */
async function toEnd(how: Parameters<typeof slice>[0] = {}): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const { state } = (await runRow()) ?? {};
    if (state !== 'queued' && state !== 'running') return;
    await slice(how).done();
  }
  throw new Error('the run did not end');
}

/** The run as a refused drop leaves it, and the retry of `pnpm db:parts --retry-archive`. */
async function refuseAndRetry(): Promise<void> {
  await sql(
    `update platform.archive_runs set state = 'failed', error_code = 'unexpected_rows'
      where database_id = $1`,
    [LABEL],
  );
  expect(await retryArchiveRun({ env: process.env, databaseId: LABEL, part: real.part })).toBe(
    true,
  );
}

/** The run as the code before the names of their own put it back: nothing says it is a second copy. */
const queuedByOldCode = () =>
  sql(
    `update platform.archive_runs set state = 'queued', expected = '{}', cursor = '{}',
            error_code = null, lease_until = null, copied_at = null where database_id = $1`,
    [LABEL],
  );

const rowsInPart = (tenantId: string): Promise<string[]> =>
  inTenant(tenantId, async (q) =>
    (
      await q(
        `select to_jsonb(v)::text as line from ${AUDIT_TABLES[0]} v
          where v.tenant_id = $1::uuid and v.id >= $2::uuid and v.id < $3::uuid order by v.id`,
        [tenantId, real.lowerId, real.upperId],
      )
    ).map((r) => String(r.line)),
  );

const inForce = (tenantId: string) =>
  sql<{ key: string; bytes: string; rows: string }>(
    `select object_key as key, bytes, rows from platform.retained_archives
      where tenant_id = $1::uuid and source = 'archive' and removed_at is null order by object_key`,
    [tenantId],
  );

async function linesOf(key: string, store: OpsStore = local()): Promise<string[] | null> {
  const bytes = await store.read(key);
  return bytes && gunzipSync(Buffer.from(bytes)).toString('utf8').split('\n').slice(0, -1);
}

/** Every file in the store below the tenant's audit folder. */
const stored = (tenantId: string): string[] => {
  try {
    return readdirSync(join(stores.opsDir, 'retained', tenantId, 'audit')).sort();
  } catch {
    return [];
  }
};

/** The tenants whose month is not whole: one row in force, and the file it names with every row. */
async function lost(store: OpsStore = local(), tenants = [a, b]): Promise<string[]> {
  const out: string[] = [];
  for (const id of tenants) {
    const files = await inForce(id);
    if (files.length !== 1) out.push(`${id}: ${files.length} rows in force`);
    for (const f of files) {
      const lines = await linesOf(f.key, store);
      if (!lines) out.push(`${f.key}: no file`);
      else if (JSON.stringify(lines) !== JSON.stringify(await rowsInPart(id))) {
        out.push(`${f.key}: other rows`);
      } else if (Number(f.bytes) !== (await store.stat(f.key))?.size) out.push(`${f.key}: size`);
    }
  }
  return out;
}

const plant = (tenantId: string, count: number) =>
  plantAudit(
    tenantId,
    Array.from({ length: count }, () => ({
      table: 'audit_log_v2' as const,
      id: newId(),
      at: new Date().toISOString().replace('Z', '123Z'),
    })),
  );

const clean = async (tenants: string[]) => {
  await sql('delete from platform.archive_runs where database_id = $1', [LABEL]);
  await sql('delete from platform.retained_archives where tenant_id = any($1::uuid[])', [tenants]);
};

beforeAll(async () => {
  stores = stubStores();
  await sql(
    `insert into platform.plans (key, name) values ('standard', 'Standard') on conflict do nothing`,
  );
  const made = [
    (await newTenant('aka', 'active')).tenantId,
    (await newTenant('akb', 'active')).tenantId,
  ];
  [a, b] = made.sort() as [string, string];
  const current = (await datedPartsStatus('main')).find(
    (p) => p.parent === AUDIT_TABLES[0] && p.lowerAt?.getTime() === month(0).getTime(),
  );
  if (!current) throw new Error('the test database has no part of the current month');
  real = current;
  await plant(a, 3);
  await plant(b, 2);
}, 30_000);

/** Each case starts with a month copied once, both files in place under the first name. */
beforeEach(async () => {
  await clean([a, b]);
  rmSync(join(stores.opsDir, 'retained'), { recursive: true, force: true });
  await sql(
    `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
     values ($1, $2, $3::timestamptz, $4::timestamptz, 'queued')`,
    [LABEL, real.part, month(-16).toISOString(), month(-15).toISOString()],
  );
  await toEnd();
  expect(await runRow()).toMatchObject({ state: 'copied', cursor: {} });
  expect(await lost()).toEqual([]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await clean([a, b, ...more]);
  rmSync(stores.opsDir, { recursive: true, force: true });
  rmSync(stores.objectsDir, { recursive: true, force: true });
  vi.unstubAllEnvs();
  await closeConnections();
});

describe('a copy made again', () => {
  it('keeps the new files when a worker stood still before it took the old one away', async () => {
    await refuseAndRetry();
    const inner = local();
    let woke: string | null = null;
    const first = slice({
      store: {
        ...inner,
        async remove(key) {
          if (woke === null && !key.endsWith(PENDING_SUFFIX)) {
            // Accepted as the holder a moment ago, it now sleeps past its lease; another worker
            // takes the run over and brings it to its end.
            woke = key;
            await toEnd();
            expect(await runRow()).toMatchObject({ state: 'copied' });
            first.sleep(ARCHIVE_LEASE_MS + 1_000);
          }
          await inner.remove(key);
        },
      },
    });
    const report = await first.done();
    expect(woke).not.toBeNull();
    expect(report.detail).toMatchObject({ stopped: 'lease_lost' });
    expect(await runRow()).toMatchObject({ state: 'copied' });
    expect(await lost()).toEqual([]);
  });

  it('writes under names of its own, and an old file stays until the new one is registered', async () => {
    await refuseAndRetry();
    const inner = local();
    const missing: string[] = [];
    const look = async () => {
      for (const id of [a, b]) {
        const files = await inForce(id);
        const there = await Promise.all(files.map((f) => inner.stat(f.key)));
        if (!there.some(Boolean)) missing.push(id);
      }
    };
    const store = new Proxy(inner, {
      get(target, name) {
        const own = target[name as keyof typeof target];
        if (typeof own !== 'function') return own;
        return async (...args: unknown[]) => {
          const out = await (own as (...x: unknown[]) => unknown).apply(target, args);
          await look();
          return out;
        };
      },
    });
    await toEnd({ store, pageSize: 1 });
    expect(missing).toEqual([]);
    expect(await lost()).toEqual([]);
    for (const id of [a, b]) {
      expect((await inForce(id)).map((f) => f.key)).toEqual([keyOf(id, 2)]);
      expect(stored(id)).toEqual([`${NAME}-archive-2.jsonl.gz`]);
    }
    expect(await runRow()).toMatchObject({ state: 'copied', cursor: { attempt: 2 } });
  });

  it('takes away what no row in force names, and leaves a file that one names', async () => {
    // A: a finished file that was never registered, and a piece of one. B: the same file, named by a
    // row that is not of an earlier copy of this month.
    await sql('delete from platform.retained_archives where tenant_id = $1::uuid', [a]);
    await local().put(`${keyOf(a)}${PENDING_SUFFIX}`, Buffer.from('a piece'));
    await sql(
      `update platform.retained_archives set source = 'deletion' where tenant_id = $1::uuid`,
      [b],
    );
    const named = await linesOf(keyOf(b));
    await refuseAndRetry();
    await toEnd();
    expect(await lost()).toEqual([]);
    expect(stored(a)).toEqual([`${NAME}-archive-2.jsonl.gz`]);
    expect(stored(b)).toEqual([`${NAME}-archive-2.jsonl.gz`, `${NAME}-archive.jsonl.gz`]);
    expect(await linesOf(keyOf(b))).toEqual(named);
  });

  it('does not replace a file that holds more rows than the new one', async () => {
    await sql('update platform.retained_archives set rows = rows + 1 where tenant_id = $1::uuid', [
      a,
    ]);
    await refuseAndRetry();
    await toEnd();
    expect((await inForce(a)).map((f) => f.key)).toEqual([keyOf(a, 2), keyOf(a)]);
    expect(stored(a)).toHaveLength(2);
    expect(await lost(local(), [b])).toEqual([]);
    expect(await runRow()).toMatchObject({ state: 'copied' });
  });

  it('has names of its own each time, also when the one before stopped half way', async () => {
    await refuseAndRetry();
    await toEnd();
    await refuseAndRetry();
    // The third copy finishes A's file and fails with B's begun.
    const inner = local();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(
      slice({
        pageSize: 1,
        store: {
          ...inner,
          async writePending(key, position, bytes) {
            await inner.writePending(key, position, bytes);
            if (key === keyOf(b, 3)) throw new Error('test');
          },
        },
      }).done(),
    ).rejects.toThrow('test');
    expect(stored(b)).toContain(`${NAME}-archive-3.jsonl.gz${PENDING_SUFFIX}`);
    await refuseAndRetry();
    expect(await runRow()).toMatchObject({ state: 'queued', expected: {}, cursor: { attempt: 4 } });
    await toEnd();
    expect(await lost()).toEqual([]);
    for (const id of [a, b]) expect(stored(id)).toEqual([`${NAME}-archive-4.jsonl.gz`]);
  });

  it('leaves no piece and no unregistered file of a tenant deleted meanwhile', async () => {
    const gone = (await newTenant('akd', 'closed')).tenantId;
    more.push(gone);
    await plant(gone, 2);
    await queuedByOldCode();
    await toEnd({ tenants: [a, b, gone] });
    await sql('delete from platform.retained_archives where tenant_id = $1::uuid', [gone]);
    await refuseAndRetry();
    const inner = local();
    let deleted = false;
    await toEnd({
      tenants: [a, b, gone],
      pageSize: 1,
      store: {
        ...inner,
        async writePending(key, position, bytes) {
          await inner.writePending(key, position, bytes);
          if (deleted || !key.includes(gone)) return;
          deleted = true;
          await deleteTenant(gone, undefined, { cancelSubscriptions: false });
          throw new Error('its rows are gone');
        },
      },
    });
    expect(deleted).toBe(true);
    expect(await runRow()).toMatchObject({ state: 'copied' });
    expect(stored(gone).filter((f) => f.includes('-archive'))).toEqual([]);
  });
});

describe('a copy stopped at any point', () => {
  /** The store, which throws at its call `stopAt` (before it is done, or right after). */
  const stopping = (inner: OpsStore, stopAt: number, after: boolean) => {
    const seen = { calls: 0 };
    const store = new Proxy(inner, {
      get(target, name) {
        const own = target[name as keyof typeof target] as unknown;
        if (typeof own !== 'function') return own;
        return async (...args: unknown[]) => {
          seen.calls += 1;
          const mine = seen.calls === stopAt;
          if (mine && !after) throw new Error('test stop');
          const out = await own.apply(target, args);
          if (mine) throw new Error('test stop');
          return out;
        };
      },
    }) as OpsStore;
    return { store, seen };
  };

  const kinds: [string, () => { store: OpsStore; files: () => string[]; empty: () => void }][] = [
    [
      'the local store',
      () => ({
        store: local(),
        files: () => [a, b].flatMap((id) => stored(id)),
        empty: () => rmSync(join(stores.opsDir, 'retained'), { recursive: true, force: true }),
      }),
    ],
    [
      'S3',
      () => {
        const s3: FakeS3 = fakeS3();
        return {
          store: createS3OpsStore({ bucket: 'b', client: s3 }),
          files: () => [...s3.objects.keys()].map((k) => k.split('/').at(-1) as string),
          empty: () => s3.objects.clear(),
        };
      },
    ],
  ];

  it.each(
    kinds.flatMap(([name, make]) => [
      [`${name}, a retry`, make, refuseAndRetry, 2] as const,
      [`${name}, a run queued again by the code before`, make, queuedByOldCode, 1] as const,
    ]),
  )(
    'ends whole and leaves nothing: %s',
    async (_name, make, again, n) => {
      const { store, files, empty } = make();
      for (const after of [false, true]) {
        for (let stopAt = 1; ; stopAt++) {
          // The first copy once more, then the one that is stopped.
          empty();
          await clean([a, b]);
          await sql(
            `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
             values ($1, $2, $3::timestamptz, $4::timestamptz, 'queued')`,
            [LABEL, real.part, month(-16).toISOString(), month(-15).toISOString()],
          );
          await toEnd({ store });
          await again();
          const stopped = stopping(store, stopAt, after);
          const ended = await slice({ store: stopped.store, pageSize: 2 })
            .done()
            .then(
              () => true,
              () => false,
            );
          if (ended && stopped.seen.calls < stopAt) break;
          for (let i = 0; i < 20 && (await runRow())?.state === 'running'; i++) {
            // A resume may say once that it starts a file afresh.
            await slice({ store, pageSize: 2 })
              .done()
              .catch(() => {});
          }
          const where = `stopped ${after ? 'after' : 'before'} call ${stopAt}`;
          expect((await runRow())?.state, where).toBe('copied');
          expect(await lost(store), where).toEqual([]);
          const name = `${NAME}-archive${n > 1 ? `-${n}` : ''}.jsonl.gz`;
          expect(files().sort(), where).toEqual([name, name]);
        }
      }
    },
    120_000,
  );
});

describe('workers of one copy, one of which wakes late', () => {
  /** Slices until the run is not open; one that throws is followed by the next. */
  const onAndOn = async (how: Parameters<typeof slice>[0] = {}): Promise<void> => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    for (let i = 0; i < 20; i++) {
      const { state } = (await runRow()) ?? {};
      if (state !== 'queued' && state !== 'running') return;
      await slice(how)
        .done()
        .catch(() => {});
    }
  };
  /** No copy yet, and nothing in the store. */
  const fresh = async () => {
    await clean([a, b]);
    rmSync(join(stores.opsDir, 'retained'), { recursive: true, force: true });
    await sql(
      `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
       values ($1, $2, $3::timestamptz, $4::timestamptz, 'queued')`,
      [LABEL, real.part, month(-16).toISOString(), month(-15).toISOString()],
    );
  };

  it('does not leave a hole in the file when it starts the pending one afresh', async () => {
    await fresh();
    const inner = local();
    let woke = false;
    await onAndOn({
      pageSize: 1,
      store: {
        ...inner,
        async writePending(key, position, bytes) {
          await inner.writePending(key, position, bytes);
          if (woke) return;
          woke = true;
          // The other worker was about to do this when it stood still.
          await inner.resetPending(key, 0);
        },
      },
    });
    expect(woke).toBe(true);
    expect(await runRow()).toMatchObject({ state: 'copied', error_code: null });
    expect(await lost()).toEqual([]);
  });

  it('does not put the start of a file over the finished one', async () => {
    await fresh();
    const inner = local();
    let slept = false;
    const first = slice({
      store: {
        ...inner,
        async promotePending(...args) {
          if (!slept) {
            slept = true;
            // The next worker ends the copy; a third had begun this file before that and wakes now.
            await onAndOn();
            expect(await runRow()).toMatchObject({ state: 'copied' });
            await inner.resetPending(args[0], 0);
            await inner.writePending(args[0], 0, gzipSync('{"the":"first page"}\n'));
            first.sleep(ARCHIVE_LEASE_MS + 1_000);
          }
          await inner.promotePending(...args);
        },
      },
    });
    await first.done().catch(() => {});
    expect(slept).toBe(true);
    expect(await lost()).toEqual([]);
  });

  it('does not bring back the row of a file that a later copy took away', async () => {
    await fresh();
    const inner = local();
    let slept = false;
    const first = slice({
      store: {
        ...inner,
        async readRange(...args) {
          const bytes = await inner.readRange(...args);
          if (!slept) {
            // The finished file is read back; its registration is next.
            slept = true;
            await onAndOn();
            await refuseAndRetry();
            await onAndOn();
            first.sleep(ARCHIVE_LEASE_MS + 1_000);
          }
          return bytes;
        },
      },
    });
    expect((await first.done()).detail).toMatchObject({ stopped: 'lease_lost' });
    expect((await inForce(a)).map((f) => f.key)).toEqual([keyOf(a, 2)]);
    expect(await lost()).toEqual([]);
  });

  it('does not stop the copy for good when its pieces make the finish fail each time', async () => {
    await fresh();
    const inner = createS3OpsStore({ bucket: 'b', client: fakeS3() });
    let written = 0;
    await onAndOn({
      store: {
        ...inner,
        async put(key, bytes) {
          if (key === `${keyOf(a)}${PENDING_SUFFIX}`) written += 1;
          // As S3 refuses parts that another worker sent again in another size.
          if (key === keyOf(a) && written < 2) {
            throw new OpsStoreError('store_failed', 'complete upload failed: InvalidPart (400)');
          }
          await inner.put(key, bytes);
        },
      },
    });
    expect(await runRow()).toMatchObject({ state: 'copied', error_code: null });
    expect(await lost(inner)).toEqual([]);
  });

  it.each(['local', 's3'] as const)(
    'does not stop the copy for good when it leaves another start of the file (%s)',
    async (kind) => {
      await fresh();
      const store: OpsStore =
        kind === 's3' ? createS3OpsStore({ bucket: 'b', client: fakeS3() }) : local();
      const pending = `${keyOf(a)}${PENDING_SUFFIX}`;
      let older: Uint8Array | null = null;
      // Stopped once two pages are saved.
      const reads = { budgetMs: 10_000 };
      const two = slice({
        ...reads,
        pageSize: 1,
        store: new Proxy(store, {
          get(target, name) {
            const own = target[name as keyof typeof target] as unknown;
            if (typeof own !== 'function') return own;
            return async (...args: unknown[]) => {
              const out = await own.apply(target, args);
              if (name === 'put' || name === 'writePending') {
                if (older) two.sleep(9_000);
                older ??= await store.read(pending);
              }
              return out;
            };
          },
        }),
      });
      await two.done();
      expect(await runRow()).toMatchObject({ state: 'running', cursor: { file: { rows: 2 } } });
      await store.put(pending, older as unknown as Uint8Array);
      await onAndOn({ store });
      expect(await runRow()).toMatchObject({ state: 'copied', error_code: null });
      expect(await lost(store)).toEqual([]);
    },
  );
});

describe('a run of the code before', () => {
  /** The local store, which says when a page was written. */
  const pausing = (written: () => void): OpsStore => {
    const inner = local();
    return {
      ...inner,
      async writePending(...args) {
        await inner.writePending(...args);
        written();
      },
    };
  };

  /** What that code saved right before it removed the file that stood under the name. */
  const begunByOldCode = async () => {
    await queuedByOldCode();
    const expiresAt = new Date(month(-15));
    expiresAt.setUTCFullYear(expiresAt.getUTCFullYear() + 7);
    await sql(
      `update platform.archive_runs
          set state = 'running', cursor = $2::text::jsonb, lease_until = $3::timestamptz
        where database_id = $1`,
      [
        LABEL,
        JSON.stringify({
          after: null,
          tenant: a,
          file: {
            key: keyOf(a),
            kind: 'audit',
            source: 'archive',
            periodFrom: month(-16).toISOString(),
            periodTo: month(-15).toISOString(),
            expiresAt: expiresAt.toISOString(),
            rows: 0,
            after: null,
            writer: null,
          },
        }),
        later(clock).toISOString(),
      ],
    );
  };

  it('is finished so that its holder, waking late, removes no file of the month', async () => {
    await begunByOldCode();
    await toEnd();
    // The removal it had been about to do when it stood still.
    await local().remove(keyOf(a));
    expect(await runRow()).toMatchObject({ state: 'copied' });
    expect(await lost()).toEqual([]);
  });

  it.each([
    ['nothing was written', false],
    ['a page was written', true],
  ])(
    'is finished so that a second holder that removes the old file late does not matter: %s',
    async (_name, page) => {
      await begunByOldCode();
      await local().remove(keyOf(a));
      if (page) {
        // The second holder wrote on under the old name; it knew no number.
        const writing = slice({
          pageSize: 1,
          budgetMs: 10_000,
          store: pausing(() => writing.sleep(9_000)),
        });
        await sql(
          `update platform.archive_runs set cursor = '{}', state = 'queued' where database_id = $1`,
          [LABEL],
        );
        await writing.done();
        await sql(
          `update platform.archive_runs set cursor = cursor - 'attempt' where database_id = $1`,
          [LABEL],
        );
        expect(await runRow()).toMatchObject({ cursor: { tenant: a, file: { key: keyOf(a) } } });
      }
      await toEnd();
      expect(await runRow()).toMatchObject({ state: 'copied' });
      // The first holder, which stood still before this very removal.
      await local().remove(keyOf(a));
      expect(await lost()).toEqual([]);
      for (const id of [a, b])
        expect((await inForce(id)).map((f) => f.key)).toEqual([keyOf(id, 2)]);
    },
  );

  it('that lost its number goes on under one that no copy had', async () => {
    await refuseAndRetry();
    await toEnd();
    await refuseAndRetry();
    await toEnd();
    // The code before took the third copy over and kept no number.
    await begunByOldCode();
    await toEnd();
    expect(await lost()).toEqual([]);
    for (const id of [a, b]) expect((await inForce(id)).map((f) => f.key)).toEqual([keyOf(id, 4)]);
  });

  it('that it queued again replaces each file in one step: there is one at every moment', async () => {
    await queuedByOldCode();
    const inner = local();
    const gone: string[] = [];
    await toEnd({
      pageSize: 1,
      store: {
        ...inner,
        async writePending(key, position, bytes) {
          await inner.writePending(key, position, bytes);
          for (const id of [a, b]) if (!(await linesOf(keyOf(id)))) gone.push(id);
        },
      },
    });
    expect(gone).toEqual([]);
    expect(await lost()).toEqual([]);
    for (const id of [a, b]) expect(stored(id)).toEqual([`${NAME}-archive.jsonl.gz`]);
  });
});

describe('the look before a run is copied', () => {
  /** The second copy up to the look, before which `before` runs. */
  const copyAgain = async (before: () => Promise<unknown>, look?: () => Promise<never>) => {
    await refuseAndRetry();
    const inner = local();
    let copied = false;
    await toEnd({
      store: {
        ...inner,
        async stat(key) {
          // The last file is counted once its earlier copy is gone: the next call is the look's.
          if (!copied && (await inner.stat(keyOf(b))) === null && stored(b).length === 1) {
            copied = true;
            await before();
          }
          if (copied && look) await look();
          return inner.stat(key);
        },
      },
    });
    expect(copied).toBe(true);
  };

  it('ends the run failed when a file is missing, and a retry brings it to its end', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    await copyAgain(() => local().remove(keyOf(a, 2)));
    expect(await runRow()).toMatchObject({ state: 'failed', error_code: 'archive_file_missing' });
    expect(String(said.mock.calls.at(-1)?.[0])).toContain(`${keyOf(a, 2)} is not in the ops store`);
    const alerts = await ARCHIVE_REFUSED_RULE.evaluate({ now: NOW, databaseIds: [LABEL] });
    expect(alerts.map((x) => x.params)).toEqual([{ databaseId: LABEL, month: NAME }]);
    expect(await retryArchiveRun({ env: process.env, databaseId: LABEL, part: real.part })).toBe(
      true,
    );
    await toEnd();
    expect(await runRow()).toMatchObject({ state: 'copied', cursor: { attempt: 3 } });
    expect(await lost()).toEqual([]);
  });

  it('ends the run failed when a file has another size', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    await copyAgain(() => local().put(keyOf(b, 2), Buffer.from('short')));
    expect(await runRow()).toMatchObject({ state: 'failed', error_code: 'archive_file_size' });
    expect(String(said.mock.calls.at(-1)?.[0])).toContain(
      `${keyOf(b, 2)} has 5 bytes in the ops store`,
    );
  });

  it('waits when the store does not answer', async () => {
    const away = async (): Promise<never> => {
      throw Object.assign(new Error('away'), { code: 'store_failed' });
    };
    await expect(copyAgain(async () => {}, away)).rejects.toThrow('away');
    expect(await runRow()).toMatchObject({ state: 'running', error_code: 'store_failed' });
    await toEnd();
    expect(await runRow()).toMatchObject({ state: 'copied', error_code: null });
    expect(await lost()).toEqual([]);
  });
});

describe('files under both kinds of name', () => {
  it('outlive the deletion of their workspace, and the expiry finds and removes each', async () => {
    const [plain, numbered] = [
      (await newTenant('ake', 'active')).tenantId,
      (await newTenant('akf', 'active')).tenantId,
    ];
    more.push(plain, numbered);
    await plant(plain, 1);
    await plant(numbered, 2);
    await queuedByOldCode();
    await toEnd({ tenants: [plain, numbered] });
    await refuseAndRetry();
    await toEnd({ tenants: [numbered] });
    const files = [keyOf(plain), keyOf(numbered, 2)];
    const both = [plain, numbered];
    expect((await Promise.all(both.map(inForce))).flat().map((f) => f.key)).toEqual(files);

    for (const id of both) {
      await sql(`update platform.tenants set status = 'closed' where id = $1::uuid`, [id]);
      await deleteTenant(id, undefined, { cancelSubscriptions: false });
    }
    expect((await Promise.all(both.map(inForce))).flat().map((f) => f.key)).toEqual(files);
    for (const key of files) expect(await linesOf(key)).not.toBeNull();

    const over = new Date(NOW);
    over.setUTCFullYear(over.getUTCFullYear() + 8);
    await createRetainedExpiry()({
      now: over,
      left: () => 100_000,
      cursorPrefix: LABEL,
      tenantIds: both,
    });
    expect((await Promise.all(both.map(inForce))).flat()).toEqual([]);
    expect(both.flatMap(stored)).toEqual([]);
  });
});

describe('the lease of a slice, on the time of its tick', () => {
  /** How long the row's lease goes on after `at`, in milliseconds. */
  const leaseAfter = async (at: Date): Promise<number> => {
    const [row] = await sql<{ lease_until: Date }>(
      'select lease_until from platform.archive_runs where database_id = $1',
      [LABEL],
    );
    if (!row) throw new Error('the run is gone');
    return new Date(row.lease_until).getTime() - at.getTime();
  };
  const parts = (): DatedPartStatus[] => [{ ...real, lowerAt: month(-16), upperAt: month(-15) }];

  it('a slice of the archive that starts late in a tick holds its run for the whole lease', async () => {
    await refuseAndRetry();
    clock += ARCHIVE_LEASE_MS + 1_000;
    const now = later(clock);
    let passed = 0;
    const held: number[] = [];
    const tick = await runLifecycleTick({
      budgetMs: 1_000_000,
      now,
      clock: () => passed,
      seams: {
        cursorPrefix: LABEL,
        tenantIds: [a, b],
        databaseIds: [LABEL],
        runners: {},
        hourly: {},
        perTick: [
          {
            name: 'before',
            run: async () => {
              passed += 40_000;
              return { ran: true, units: 1 };
            },
          },
          {
            name: 'archiveSlice',
            run: createArchiveSlice({
              configuredIds: () => [LABEL],
              // Asked right after the claim.
              status: async () => {
                held.push(await leaseAfter(later(clock + passed)));
                return parts();
              },
              tenantDatabaseId: () => 'main',
              rest: async () => {},
            }),
          },
        ],
      },
    });
    expect(held).toEqual([ARCHIVE_LEASE_MS]);
    expect(tick.errors).toEqual({});
    expect(tick.perTick.archiveSlice).toMatchObject({ ran: true, detail: { copied: 1 } });
    expect(await lost()).toEqual([]);
  });

  it('a worker of the archive that stood still before its claim saves before it writes', async () => {
    await refuseAndRetry();
    clock += ARCHIVE_LEASE_MS + 1_000;
    const now = later(clock);
    let slept = 0;
    const inner = local();
    const held: number[] = [];
    const run = createArchiveSlice({
      configuredIds: async () => {
        slept += ARCHIVE_LEASE_MS + 10_000;
        return [LABEL];
      },
      // Between the claim and the first write it stands still for more than half its lease.
      status: async () => {
        slept += ARCHIVE_LEASE_MS / 2 + 1_000;
        return parts();
      },
      tenantDatabaseId: () => 'main',
      rest: async () => {},
      store: () => ({
        ...inner,
        async writePending(...args) {
          held.push(await leaseAfter(later(clock + slept)));
          await inner.writePending(...args);
        },
      }),
    });
    const report = await run({
      now,
      left: () => 1_000_000 - slept,
      cursorPrefix: LABEL,
      tenantIds: [a, b],
      databaseIds: [LABEL],
    });
    // No other worker can take the run over while this one writes.
    expect(held.length).toBeGreaterThan(0);
    expect(held.filter((ms) => ms !== ARCHIVE_LEASE_MS)).toEqual([]);
    expect(report.detail).toMatchObject({ copied: 1 });
    expect(await lost()).toEqual([]);
  });
});
