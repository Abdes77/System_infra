// TS6DS06c: an export and a deletion of a tenant that moves between two databases while they run
// (docs/design/part-30.md 2.21, Q30.56 and Q30.57), on target `multi`: `erp_multi_a` is `main`,
// `erp_multi_b` is `b`. The test plays the switch of a move between two slices: the hosting row of
// the source becomes `moved`, `platform.tenants.database_id` becomes `b`. An export from a branch
// goes on reading the database its branch was made of; an export from the live database begins
// again on the new one, also when the switch comes after the last table; a deletion that meets an
// open move, or one switched less than 2 minutes ago, waits without touching a row or a file, and
// what refuses a running deletion refuses one that waits past its line (TS6DS11b).
// TS6DS06e: an export from the live database opens nothing until 2 minutes after its tenant's last
// switch, because a process may read the old database by the route it keeps for a minute.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type NeonMock, startNeonMock } from '../../../../tools/neon-mock/server.mjs';
import { createMultiTenant, type MultiTenant, multiEnv } from '../../../db/test/multi.ts';
import { tenantRows } from '../../../db/test/tenant-rows.ts';
import { createExportSource, EXPORT_BRANCH_PREFIX } from '../../src/lifecycle/branch.ts';
import {
  createDeleteRunner,
  DELETE_MOVE_WAIT_MS,
  hasOpenMove,
  MOVE_SETTLE_MS,
} from '../../src/lifecycle/delete.ts';
import { createExportRunner, type ExportSource, exportKeyOf } from '../../src/lifecycle/export.ts';
import {
  cancelOperation,
  createOperation,
  deletionRunning,
  type LifecycleRunner,
  readOperationRow,
} from '../../src/lifecycle/operations.ts';
import { type OpsStore, opsStore, PENDING_SUFFIX } from '../../src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../src/lifecycle/tick.ts';
import { tableRolePermissions } from '../../src/staff-roles.ts';
import { adminTestApp } from '../../src/testing.ts';
import {
  auditCounts,
  auditLog,
  operationRow,
  type PlantedAudit,
  plantAudit,
  platformCount,
  registered,
  retainedLines,
  setStatus,
  stubStores,
} from './delete-support.ts';
import { type Archive, exportedFile, lines, readArchive } from './export-support.ts';

/** Called with the text of each platform statement of the code under test, once it was answered. */
const platform = vi.hoisted(() => ({
  answered: null as ((text: string) => Promise<void>) | null,
}));

vi.mock('@erp/db', async (original) => {
  const real = await original<typeof import('@erp/db')>();
  const authDb: typeof real.authDb = (...args) => {
    const db = real.authDb(...args);
    return {
      ...db,
      async query<R extends Record<string, unknown>>(text: string, params?: readonly unknown[]) {
        const rows = await db.query<R>(text, params);
        await platform.answered?.(text);
        return rows;
      },
    };
  };
  return { ...real, authDb };
});

type DatabaseId = 'main' | 'b';
type Cursor = Record<string, unknown>;

const START = new Date('2026-12-23T09:00:00.000Z');
/** The clock of every run stands still, so no slice ends by its budget. */
const BUDGET_MS = 60_000;

let neon: NeonMock;
let opsDir = '';

const targetOf = (id: DatabaseId) => (id === 'main' ? 'tenant' : 'tenant:b');

/** Statements as the migrator in one tenant database, with the tenant set. */
async function inDatabase<T>(
  id: DatabaseId,
  tenantId: string,
  fn: (q: (sql: string, params?: unknown[]) => Promise<Record<string, unknown>[]>) => Promise<T>,
): Promise<T> {
  return withConn('migrator', targetOf(id), async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const out = await fn((sql, params) => c.query(sql, params ?? []));
    await c.query('commit');
    return out;
  });
}

/** Rows of `tenant.files` with the ids in one database, each with bytes that name the database. */
async function plantFiles(id: DatabaseId, tenantId: string, ids: readonly string[]): Promise<void> {
  await inDatabase(id, tenantId, (q) =>
    q(
      `insert into tenant.files (tenant_id, id, kind, content_type, size, bytes)
       select $1::uuid, f.id, 'test', $2, 4, convert_to($2, 'UTF8')
         from unnest($3::uuid[]) as f(id)`,
      [tenantId, `in ${id}`, ids],
    ),
  );
}

const newIds = (n: number): string[] => Array.from({ length: n }, () => newId());

/** The switch of a move, as the runner of a move makes it: the route first, then the source. */
async function switchToB(tenantId: string): Promise<void> {
  await withConn('migrator', 'platform', (c) =>
    c.query(`update platform.tenants set database_id = 'b' where id = $1::uuid`, [tenantId]),
  );
  await inDatabase('main', tenantId, (q) =>
    q(`select hosting.set_state($1::uuid, 'moved', 'b')`, [tenantId]),
  );
  // Another request of this process: refused by the source, so the kept route is `b` from here on.
  const [row] = await getTenantDb(tenantId, 'admin').read((tx) =>
    tx.query<{ name: string }>('select current_database()::text as name'),
  );
  expect(row?.name).toBe('erp_multi_b');
}

/** `runner` with slices of one checkpoint each; `before` is called ahead of every slice. */
function oneByOne(
  runner: LifecycleRunner,
  before: (cursor: Cursor) => Promise<void>,
): LifecycleRunner {
  return {
    cleanup: (operation) => runner.cleanup(operation),
    async run(operation, ctx) {
      await before(operation.cursor);
      let kept = false;
      return runner.run(operation, {
        ...ctx,
        left: () => (kept ? 0 : ctx.left()),
        checkpoint: async (cursor, progress) => {
          await ctx.checkpoint(cursor, progress);
          kept = true;
        },
      });
    },
  };
}

const store = (): OpsStore => {
  const found = opsStore();
  if (!found) throw new Error('no ops store');
  return found;
};

/** The rows of `tenant.files` in the archive, by id, and the count the manifest gives. */
function filesOf(archive: Archive): { ids: string[]; count: number | undefined; bytes: string[] } {
  const rows = archive.names
    .filter((n) => n.startsWith('tenant/files/'))
    .flatMap((n) => lines(archive.entries.get(n)));
  return {
    ids: rows.map((r) => String(r.id)),
    count: archive.manifest.counts['tenant.files'],
    bytes: archive.names
      .filter((n) => n.startsWith('files/'))
      .map((n) => archive.entries.get(n)?.toString('utf8') ?? ''),
  };
}

/** A row of `platform.tenant_moves` of the tenant. */
async function plantMove(
  tenantId: string,
  state: string,
  switchedAt: Date | null = null,
): Promise<string> {
  const id = newId();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, state, window_at, reason, switched_at)
       values ($1::uuid, $2::uuid, 'b', 'main', $3, now(), 'a test', $4::timestamptz)`,
      [id, tenantId, state, switchedAt?.toISOString() ?? null],
    ),
  );
  return id;
}

/** Rows written of `tenant.files` as a cursor has them. */
const filesWritten = (cursor: Cursor): number =>
  Number((cursor.counts as Record<string, number> | undefined)?.['tenant.files'] ?? 0);

/** Rows a deletion has removed of `tenant.files` as its cursor has them. */
const filesPurged = (cursor: Cursor): number =>
  Number((cursor.rows as Record<string, number> | undefined)?.files ?? 0);

beforeAll(async () => {
  for (const [name, value] of Object.entries(await multiEnv())) vi.stubEnv(name, value);
  opsDir = stubStores().opsDir;
  neon = await startNeonMock({ port: 0 });
  vi.stubEnv('NEON_API_URL', neon.apiUrl);
  vi.stubEnv('NEON_PROJECT_ID', 'move-project-1234');
  // `b` needs a project of its own: `NEON_PROJECT_ID` is the platform's and main's alone.
  vi.stubEnv('NEON_PROJECT_ID_B', 'move-project-1234');
}, 60_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await neon?.close();
});

describe('an export whose tenant moves (TS6DS06c)', () => {
  /** A tenant on `main` with 7 files there; `b` holds the first 3 of them and 4 of its own. */
  async function movingTenant(): Promise<{ t: MultiTenant; inMain: string[]; inB: string[] }> {
    const t = await createMultiTenant(await multiEnv(), 'main');
    const inMain = newIds(7);
    const inB = [...inMain.slice(0, 3), ...newIds(4)];
    await plantFiles('main', t.tenantId, inMain);
    await plantFiles('b', t.tenantId, inB);
    return { t, inMain, inB };
  }

  /** Runs the export in slices of one checkpoint; `before` is called ahead of every slice. */
  const runSlices = (
    id: string,
    before: (cursor: Cursor) => Promise<void>,
    options: Parameters<typeof createExportRunner>[0] = {},
  ) =>
    runOperationInline(id, BUDGET_MS, {
      now: START,
      clock: () => 0,
      seams: {
        runners: {
          export: oneByOne(
            createExportRunner({
              pageRows: 2,
              entryRows: 3,
              source: createExportSource(),
              ...options,
            }),
            before,
          ),
        },
      },
    });

  it('from a branch: has every row of the source and none of the target', async () => {
    vi.stubEnv('NEON_API_KEY', 'move-test-key');
    const { t, inMain } = await movingTenant();
    const op = await createOperation(t.tenantId, 'export', { notBefore: START });
    let moved = false;
    const state = await runSlices(op.id, async (cursor) => {
      if (moved || filesWritten(cursor) !== 3) return;
      moved = true;
      await switchToB(t.tenantId);
    });
    expect(state).toBe('done');
    expect(moved).toBe(true);
    const archive = readArchive(await exportedFile(op.id, store()));
    expect(archive.manifest.snapshot).toBe('branch');
    const files = filesOf(archive);
    expect(files.ids).toEqual([...inMain].sort());
    expect(files.count).toBe(inMain.length);
    expect(files.bytes).toEqual(inMain.map(() => 'in main'));
    const row = await operationRow(op.id);
    expect(row?.cursor.source).toMatchObject({ kind: 'branch', databaseId: 'main' });
    expect(row?.progress).not.toHaveProperty('restarted');
  });

  /** The stand-in's branches of one export, by id. */
  const branchesOf = async (id: string): Promise<string[]> => {
    const response = await fetch(`${neon.url}/_mock/branches`);
    const { branches } = (await response.json()) as { branches: { id: string; name: string }[] };
    return branches.filter((x) => x.name === `${EXPORT_BRANCH_PREFIX}${id}`).map((x) => x.id);
  };
  const readyAfter = (reads: number) =>
    fetch(`${neon.url}/_mock/config`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ readyAfter: reads }),
    });
  /** The branch a cursor names. */
  const branchIn = (cursor: Cursor | undefined): string | undefined =>
    (cursor?.source as { ref?: { ids?: Record<string, string> } } | undefined)?.ref?.ids?.[
      'branch:move-project-1234'
    ];

  it('from a branch not ready at the switch: gives it up and reads one of the target', async () => {
    vi.stubEnv('NEON_API_KEY', 'move-test-key');
    const { t, inB } = await movingTenant();
    const op = await createOperation(t.tenantId, 'export', { notBefore: START });
    await readyAfter(4);
    try {
      // The waits run on a clock of their own: two reads of the branch per slice of 2.6 s.
      let at = Date.now();
      const source = createExportSource({
        now: () => new Date(at),
        sleep: async (ms) => {
          at += ms;
        },
        pollMs: 1_000,
      });
      let first: string | undefined;
      const state = await runOperationInline(op.id, 2_600, {
        now: START,
        clock: () => 0,
        seams: {
          runners: {
            export: oneByOne(createExportRunner({ source }), async (cursor) => {
              if (first !== undefined || branchIn(cursor) === undefined) return;
              first = branchIn(cursor);
              expect(cursor).toMatchObject({ phase: 'source', source: { databaseId: 'main' } });
              await switchToB(t.tenantId);
            }),
          },
        },
      });
      expect(state).toBe('done');
      expect(first).toBeDefined();
      const cursor = (await operationRow(op.id))?.cursor;
      expect(cursor?.source).toMatchObject({ kind: 'branch', databaseId: 'b' });
      expect(branchIn(cursor)).not.toBe(first);
      const files = filesOf(readArchive(await exportedFile(op.id, store())));
      expect(files.ids).toEqual([...inB].sort());
      expect(files.bytes).toEqual(inB.map(() => 'in b'));
      expect(await branchesOf(op.id)).toEqual([]);
    } finally {
      await readyAfter(2);
    }
  });

  it('never reads a branch that a holder who died left from before the switch', async () => {
    vi.stubEnv('NEON_API_KEY', 'move-test-key');
    const { t, inB } = await movingTenant();
    const op = await createOperation(t.tenantId, 'export', { notBefore: START });
    const inner = createExportSource({ pollMs: 1 });
    const dying: ExportSource = {
      ...inner,
      async open(...args) {
        await inner.open(...args);
        throw new Error('the process ended');
      },
    };
    const run = (source: ExportSource, now: Date) =>
      runOperationInline(op.id, BUDGET_MS, {
        now,
        clock: () => 0,
        seams: { runners: { export: createExportRunner({ source }) } },
      });
    expect(await run(dying, START)).toBe('running');
    expect((await operationRow(op.id))?.cursor).toEqual({});
    const left = await branchesOf(op.id);
    expect(left).toHaveLength(1);
    await switchToB(t.tenantId);

    // Another process, once the lease ended.
    const next = createExportSource({ pollMs: 1 });
    expect(await run(next, new Date(START.getTime() + 61_000))).toBe('done');
    const cursor = (await operationRow(op.id))?.cursor;
    expect(cursor?.source).toMatchObject({ kind: 'branch', databaseId: 'b' });
    expect(left).not.toContain(branchIn(cursor));
    const files = filesOf(readArchive(await exportedFile(op.id, store())));
    expect(files.ids).toEqual([...inB].sort());
    expect(await branchesOf(op.id)).toEqual([]);
  });

  it.each(['inside a table', 'after the last table, before the manifest'])(
    'from the live database: begins again on the target when it switches %s',
    async (when) => {
      vi.stubEnv('NEON_API_KEY', '');
      const { t, inB } = await movingTenant();
      const op = await createOperation(t.tenantId, 'export', { notBefore: START });
      const key = exportKeyOf(op);
      let switches = 0;
      let restarts = 0;
      const move = async () => {
        switches += 1;
        // The partial file of the source is there.
        expect((await store().stat(`${key}${PENDING_SUFFIX}`))?.size).toBeGreaterThan(0);
        await switchToB(t.tenantId);
      };
      const state = await runSlices(
        op.id,
        async (cursor) => {
          if (when === 'inside a table' && switches === 0 && filesWritten(cursor) === 3) {
            expect(cursor.source).toEqual({ kind: 'live', databaseId: 'main' });
            await move();
          }
          if (cursor.restarted === 'moved' && cursor.phase === 'source') {
            restarts += 1;
            expect(cursor).toMatchObject({ source: {}, writer: null, counts: {}, entries: {} });
            expect(await store().stat(`${key}${PENDING_SUFFIX}`)).toBeNull();
            expect(await store().stat(key)).toBeNull();
          }
        },
        {
          // In the slice of the platform rows: the next thing the runner does is the manifest.
          afterAppend: async (phase) => {
            if (when !== 'inside a table' && phase === 'platform' && switches === 0) await move();
          },
        },
      );
      expect(state).toBe('done');
      expect([switches, restarts]).toEqual([1, 1]);
      const row = await operationRow(op.id);
      expect(row?.cursor.source).toEqual({ kind: 'live', databaseId: 'b' });
      expect(row?.progress).toMatchObject({ restarted: 'moved' });

      const archive = readArchive(await exportedFile(op.id, store()));
      expect(archive.manifest.snapshot).toBe('live');
      const files = filesOf(archive);
      expect(files.ids).toEqual([...inB].sort());
      expect(files.count).toBe(inB.length);
      expect(files.bytes).toEqual(inB.map(() => 'in b'));
      // Every count is that of the target, and that of the lines in the file.
      const counted = Object.entries(archive.manifest.counts).filter(([k]) =>
        k.startsWith('tenant.'),
      );
      expect(counted.length).toBeGreaterThan(20);
      const inTarget = await inDatabase('b', t.tenantId, (q) =>
        q(
          counted
            .map(([k]) => `select '${k}' as name, count(*)::int as n from ${k}`)
            .join(' union all '),
        ),
      );
      expect(Object.fromEntries(counted)).toEqual(
        Object.fromEntries(inTarget.map((r) => [r.name, r.n])),
      );
      for (const [name, n] of counted) {
        const prefix = `${name.replace('.', '/')}/`;
        const written = archive.names.filter((x) => x.startsWith(prefix));
        expect(written.flatMap((x) => lines(archive.entries.get(x))).length, name).toBe(n);
      }
      expect(archive.manifest.entries['tenant.files']).toBe(3);
      expect(await platformRow(archive)).toBe('b');
    },
  );
});

describe('an export from the live database soon after a switch (TS6DS06e)', () => {
  const later = (ms: number) => new Date(START.getTime() + ms);

  beforeEach(() => {
    vi.stubEnv('NEON_API_KEY', '');
  });

  afterEach(() => {
    platform.answered = null;
    vi.restoreAllMocks();
  });

  /** A tenant on `main` whose 3 files both databases hold; this process keeps its route. */
  async function settledTenant(): Promise<{ tenantId: string; ids: string[] }> {
    const { tenantId } = await createMultiTenant(await multiEnv(), 'main');
    const ids = newIds(3);
    await plantFiles('main', tenantId, ids);
    await plantFiles('b', tenantId, ids);
    expect(await readsFrom(tenantId)).toBe('erp_multi_a');
    return { tenantId, ids };
  }

  /** The database this process reads the tenant from. */
  const readsFrom = async (tenantId: string): Promise<unknown> => {
    const [row] = await getTenantDb(tenantId, 'admin').read((tx) =>
      tx.query<{ name: string }>('select current_database()::text as name'),
    );
    return row?.name;
  };

  /**
   * The platform's transaction of a switch (design 2.21 step 4) and nothing after it: the source
   * does not refuse the tenant yet, so a kept route still reads it.
   */
  const switchRoute = (tenantId: string, to: DatabaseId, at: Date) =>
    withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(`update platform.tenant_moves set state = 'done' where tenant_id = $1::uuid`, [
        tenantId,
      ]);
      await c.query('update platform.tenants set database_id = $2 where id = $1::uuid', [
        tenantId,
        to,
      ]);
      await c.query(
        `insert into platform.tenant_moves
           (id, tenant_id, from_database_id, to_database_id, state, window_at, reason, switched_at)
         values ($1::uuid, $2::uuid, $3, $4, 'switched', now(), 'a test', $5::timestamptz)`,
        [newId(), tenantId, to === 'b' ? 'main' : 'b', to, at.toISOString()],
      );
      await c.query('commit');
    });

  /** Runs the export with the tick's time and the time of the kept routes `ms` after START. */
  async function runAt(
    id: string,
    ms: number,
    before: (cursor: Cursor) => Promise<void> = async () => {},
  ) {
    const real = Date.now.bind(Date);
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => real() + ms);
    try {
      return await runOperationInline(id, BUDGET_MS, {
        now: later(ms),
        clock: () => 0,
        seams: {
          runners: {
            export: oneByOne(
              createExportRunner({ pageRows: 2, entryRows: 3, source: createExportSource() }),
              before,
            ),
          },
        },
      });
    } finally {
      spy.mockRestore();
    }
  }

  /** The attempts an operation used and the lease on it. */
  const holdOf = async (id: string) => {
    const row = await readOperationRow(id);
    return { attempts: row?.attempts, lease: row?.lease_until };
  };

  const archivedFiles = async (id: string) => filesOf(readArchive(await exportedFile(id, store())));

  it('waits while a process may keep the old route, and then has the rows of the target', async () => {
    const { tenantId, ids } = await settledTenant();
    await switchRoute(tenantId, 'b', START);
    const late = newIds(1);
    await plantFiles('b', tenantId, late);
    expect(await readsFrom(tenantId)).toBe('erp_multi_a');
    const op = await createOperation(tenantId, 'export', { notBefore: START });

    const first = await runAt(op.id, 0);
    const waiting = await operationRow(op.id);
    const held = await holdOf(op.id);
    const early = await runAt(op.id, MOVE_SETTLE_MS - 1);
    const last = await runAt(op.id, MOVE_SETTLE_MS);

    expect(last).toBe('done');
    const files = await archivedFiles(op.id);
    expect(files.ids).toEqual([...ids, ...late].sort());
    expect(files.bytes).toEqual([...ids, ...late].map(() => 'in b'));
    expect([first, early]).toEqual(['queued', 'queued']);
    // Back in the queue as a deletion is: no attempt used, no table listed, the reason in sight.
    expect(waiting).toMatchObject({
      state: 'queued',
      not_before: later(MOVE_SETTLE_MS),
      cursor: { phase: 'source', tables: [], key: null, writer: null },
      progress: { phase: 'source', waiting: 'move_open' },
    });
    expect(held).toEqual({ attempts: 0, lease: null });
    expect((await operationRow(op.id))?.progress).not.toHaveProperty('waiting');
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'misses no row when the switch comes right after platform read %i of the export',
    async (n) => {
      const { tenantId, ids } = await settledTenant();
      const late = newIds(1);
      const op = await createOperation(tenantId, 'export', { notBefore: START });
      let reads = 0;
      platform.answered = async (text) => {
        if (!/^\s*select\b/.test(text)) return;
        reads += 1;
        if (reads !== n) return;
        await switchRoute(tenantId, 'b', START);
        await plantFiles('b', tenantId, late);
      };
      const first = await runAt(op.id, 0);
      expect(reads).toBeGreaterThanOrEqual(n);
      expect(await runAt(op.id, MOVE_SETTLE_MS)).toBe('done');
      expect((await archivedFiles(op.id)).ids).toEqual([...ids, ...late].sort());
      expect(first).toBe('queued');
    },
  );

  it('waits as well when it begins again after a switch', async () => {
    const { tenantId, ids } = await settledTenant();
    const late = newIds(1);
    const op = await createOperation(tenantId, 'export', { notBefore: START });
    let moved = false;
    const state = await runAt(op.id, 0, async (cursor) => {
      if (moved || filesWritten(cursor) !== 3) return;
      moved = true;
      await switchRoute(tenantId, 'b', START);
      await plantFiles('b', tenantId, late);
    });
    expect(moved).toBe(true);
    expect(state).toBe('queued');
    expect(await holdOf(op.id)).toEqual({ attempts: 0, lease: null });
    expect(await operationRow(op.id)).toMatchObject({
      not_before: later(MOVE_SETTLE_MS),
      cursor: { phase: 'source', tables: [], restarted: 'moved' },
      progress: { phase: 'source', restarted: 'moved', waiting: 'move_open' },
    });
    expect(await store().stat(`${exportKeyOf(op)}${PENDING_SUFFIX}`)).toBeNull();
    expect(await runAt(op.id, MOVE_SETTLE_MS)).toBe('done');
    expect((await archivedFiles(op.id)).ids).toEqual([...ids, ...late].sort());
  });

  it('waits 2 minutes from the second switch when the tenant is switched again meanwhile', async () => {
    const { tenantId, ids } = await settledTenant();
    await switchRoute(tenantId, 'b', START);
    const op = await createOperation(tenantId, 'export', { notBefore: START });
    expect(await runAt(op.id, 0)).toBe('queued');
    await switchRoute(tenantId, 'main', later(60_000));
    expect(await runAt(op.id, MOVE_SETTLE_MS)).toBe('queued');
    expect(await holdOf(op.id)).toEqual({ attempts: 0, lease: null });
    expect(await operationRow(op.id)).toMatchObject({
      not_before: later(60_000 + MOVE_SETTLE_MS),
      progress: { waiting: 'move_open' },
    });
    expect(await runAt(op.id, 60_000 + MOVE_SETTLE_MS)).toBe('done');
    const files = await archivedFiles(op.id);
    expect(files.ids).toEqual([...ids].sort());
    expect(files.bytes).toEqual(ids.map(() => 'in main'));
  });

  it.each([
    ['whose tenant never moved', null],
    ['beside a move that has not switched', 'copying'],
  ])('does not wait %s', async (_, move) => {
    const { tenantId, ids } = await settledTenant();
    if (move) await plantMove(tenantId, move);
    expect(await hasOpenMove(tenantId)).toBe(move !== null);
    const op = await createOperation(tenantId, 'export', { notBefore: START });
    expect(await runAt(op.id, 0)).toBe('done');
    expect((await archivedFiles(op.id)).ids).toEqual([...ids].sort());
  });

  it('does not wait when it reads a branch, which no kept route leads to', async () => {
    vi.stubEnv('NEON_API_KEY', 'move-test-key');
    const { tenantId, ids } = await settledTenant();
    await switchRoute(tenantId, 'b', START);
    const late = newIds(1);
    await plantFiles('b', tenantId, late);
    expect(await readsFrom(tenantId)).toBe('erp_multi_a');
    const op = await createOperation(tenantId, 'export', { notBefore: START });
    expect(await runAt(op.id, 0)).toBe('done');
    expect((await operationRow(op.id))?.cursor.source).toMatchObject({
      kind: 'branch',
      databaseId: 'b',
    });
    const files = await archivedFiles(op.id);
    expect(files.ids).toEqual([...ids, ...late].sort());
    expect(files.bytes).toEqual([...ids, ...late].map(() => 'in b'));
  });

  it('leaves a waiting export to the tick when a request starts it', async () => {
    const { tenantId } = await settledTenant();
    const switchedAt = new Date();
    await switchRoute(tenantId, 'b', switchedAt);
    const owner = adminTestApp({
      session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
      rolePermissions: tableRolePermissions(),
    });
    const res = await owner.call('tenants.export', { tenantId });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const { operationId } = res.data as { operationId: string };
    expect(res.data).toEqual({ operationId: expect.any(String) });
    expect(await operationRow(operationId)).toMatchObject({
      state: 'queued',
      not_before: new Date(switchedAt.getTime() + MOVE_SETTLE_MS),
      progress: { phase: 'source', waiting: 'move_open' },
    });
  });
});

/** The database id in the archive's row of the tenant. */
const platformRow = async (archive: Archive): Promise<unknown> =>
  lines(archive.entries.get('platform/tenants.jsonl'))[0]?.database_id;

describe('a deletion whose tenant moves (TS6DS06c)', () => {
  const planted = (): PlantedAudit[] =>
    ['2025-03-05', '2025-03-06', '2025-03-07', '2025-04-08', '2025-04-09'].map((day) => ({
      table: 'audit_log_v2',
      id: newId(),
      at: `${day}T10:00:00Z`,
    }));

  /** A closed tenant on `main` with 7 files and 5 audit rows of two months. */
  async function closedTenant(): Promise<string> {
    const { tenantId } = await createMultiTenant(await multiEnv(), 'main');
    await plantFiles('main', tenantId, newIds(7));
    await plantAudit(tenantId, planted());
    await setStatus(tenantId, 'closed');
    return tenantId;
  }

  const endMove = (id: string, state: string) =>
    withConn('migrator', 'platform', (c) =>
      c.query('update platform.tenant_moves set state = $2 where id = $1::uuid', [id, state]),
    );

  /** Every file of the ops store with its size and time, and the tenant's rows and archives. */
  async function everything(tenantId: string): Promise<unknown> {
    const files = readdirSync(opsDir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile())
      .map((f) => join(f.parentPath, f.name))
      .filter((path) => path.includes(tenantId))
      .sort()
      .map((path) => [path, statSync(path).size, statSync(path).mtimeMs]);
    const [rows] = await inDatabase('main', tenantId, (q) =>
      q('select count(*)::int as n from tenant.files'),
    );
    return {
      files,
      rows: rows?.n,
      audit: await auditCounts(tenantId),
      archives: await registered(tenantId),
    };
  }

  const del = createDeleteRunner({
    pageSize: 2,
    batchSize: 3,
    onlyTables: ['files'],
    cancelSubscriptions: false,
  });
  const runDelete = (id: string, now: Date, runner: LifecycleRunner = del) =>
    runOperationInline(id, BUDGET_MS, {
      now,
      clock: () => 0,
      seams: { runners: { delete: runner } },
    });

  /** Nothing of the tenant is left, and the retained files hold each audit row once. */
  async function expectDeleted(tenantId: string, id: string, audit: Map<string, unknown>) {
    expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    expect(await auditCounts(tenantId)).toEqual({ audit_log: 0, audit_log_v2: 0 });
    const kept: string[] = [];
    for (const f of await registered(tenantId)) {
      kept.push(...(await retainedLines(f.object_key)).map((r) => String(r.id)));
    }
    expect(kept.sort()).toEqual([...audit.keys()].sort());
    expect((await operationRow(id))?.progress).not.toHaveProperty('waiting');
  }

  it.each([
    ['retain', (c: Cursor) => (c.retain as { file: unknown } | undefined)?.file != null],
    ['purge', (c: Cursor) => filesPurged(c) === 3],
  ] as const)('waits in %s for an open move and goes on once it is closed', async (phase, at) => {
    const tenantId = await closedTenant();
    const audit = await auditLog(tenantId);
    expect(audit.size).toBe(5);
    const op = await createOperation(tenantId, 'delete', { notBefore: START });
    let move = '';
    let before: unknown;
    const state = await runDelete(
      op.id,
      START,
      oneByOne(del, async (cursor) => {
        if (move !== '' || cursor.phase !== phase || !at(cursor)) return;
        expect(await deletionRunning(tenantId)).toBe(true);
        move = await plantMove(tenantId, 'copying');
        before = await everything(tenantId);
      }),
    );
    expect(state).toBe('queued');
    expect(move).not.toBe('');
    expect(await hasOpenMove(tenantId)).toBe(true);
    const waiting = await operationRow(op.id);
    expect(waiting?.not_before).toEqual(new Date(START.getTime() + DELETE_MOVE_WAIT_MS));
    expect(waiting?.progress).toMatchObject({ phase, waiting: 'move_open' });
    expect(waiting?.cursor.phase).toBe(phase);
    expect(await everything(tenantId)).toEqual(before);

    // Past its line it has begun: no export starts beside it, and nobody cancels it halfway. Before it
    // nothing is removed, and staff may (tried in a transaction that is undone, so that it goes on).
    const begun = phase === 'purge';
    expect(await deletionRunning(tenantId)).toBe(begun);
    const cancelled = withConn('admin', 'platform', async (c) => {
      await c.query('begin');
      try {
        return (await cancelOperation(op.id, 'staff_cancelled', { db: c })).state;
      } finally {
        await c.query('rollback');
      }
    });
    if (begun) await expect(cancelled).rejects.toMatchObject({ code: 'not_cancellable' });
    else expect(await cancelled).toBe('cancelled');

    // An hour later the move is still open.
    const second = new Date(START.getTime() + DELETE_MOVE_WAIT_MS);
    expect(await runDelete(op.id, second)).toBe('queued');
    expect(await everything(tenantId)).toEqual(before);

    await endMove(move, 'aborted');
    expect(await hasOpenMove(tenantId)).toBe(false);
    const third = new Date(second.getTime() + DELETE_MOVE_WAIT_MS);
    expect(await runDelete(op.id, third)).toBe('done');
    await expectDeleted(tenantId, op.id, audit);
  });

  it.each([
    [
      'the retain tail',
      (c: Cursor) => (c.purge as { tailDone?: boolean } | null | undefined)?.tailDone === true,
    ],
    ['the last table', (c: Cursor) => c.phase === 'platform'],
  ] as const)('retains the audit rows written while it waited after %s', async (_, at) => {
    const tenantId = await closedTenant();
    const op = await createOperation(tenantId, 'delete', { notBefore: START });
    const audit = await auditLog(tenantId);
    let move = '';
    const state = await runDelete(
      op.id,
      START,
      oneByOne(del, async (cursor) => {
        if (move !== '' || !at(cursor)) return;
        move = await plantMove(tenantId, 'copying');
      }),
    );
    expect(state).toBe('queued');
    expect(move).not.toBe('');
    // Staff open the tenant during the wait, which its audit log keeps; twice, with a look between.
    const wait = async (minutes: number) => {
      const row: PlantedAudit = {
        table: 'audit_log_v2',
        id: newId(),
        at: new Date(START.getTime() + minutes * 60_000).toISOString(),
      };
      await plantAudit(tenantId, [row]);
      audit.set(row.id, row);
    };
    await wait(10);
    const second = new Date(START.getTime() + DELETE_MOVE_WAIT_MS);
    expect(await runDelete(op.id, second)).toBe('queued');
    await wait(70);
    await endMove(move, 'aborted');
    const third = new Date(second.getTime() + DELETE_MOVE_WAIT_MS);
    expect(await runDelete(op.id, third)).toBe('done');
    await expectDeleted(tenantId, op.id, audit);
  });

  it('waits before it begins, for an open move and for one switched a minute ago', async () => {
    const tenantId = await closedTenant();
    const audit = await auditLog(tenantId);
    const op = await createOperation(tenantId, 'delete', { notBefore: START });
    const switchedAt = new Date(START.getTime() + DELETE_MOVE_WAIT_MS - 60_000);
    const move = await plantMove(tenantId, 'switched', switchedAt);
    const before = await everything(tenantId);
    expect(await runDelete(op.id, START)).toBe('queued');
    expect(await operationRow(op.id)).toMatchObject({
      not_before: new Date(START.getTime() + DELETE_MOVE_WAIT_MS),
      progress: { phase: 'check', waiting: 'move_open' },
    });

    // The move is done, but its switch was a minute ago: a process may still hold the old route.
    await endMove(move, 'done');
    expect(await hasOpenMove(tenantId)).toBe(false);
    expect(await runDelete(op.id, new Date(START.getTime() + DELETE_MOVE_WAIT_MS))).toBe('queued');
    const settled = new Date(switchedAt.getTime() + MOVE_SETTLE_MS);
    expect(await operationRow(op.id)).toMatchObject({
      not_before: settled,
      progress: { phase: 'check', waiting: 'move_open' },
    });
    expect(await everything(tenantId)).toEqual(before);

    // It has not begun, so it is no deletion that runs.
    expect(await deletionRunning(tenantId)).toBe(false);
    expect(await runDelete(op.id, settled)).toBe('done');
    await expectDeleted(tenantId, op.id, audit);
  });

  it('goes on in the database the tenant moved to while it waited in purge', async () => {
    const tenantId = await closedTenant();
    const op = await createOperation(tenantId, 'delete', { notBefore: START });
    let move = '';
    const state = await runDelete(
      op.id,
      START,
      oneByOne(del, async (cursor) => {
        if (move !== '' || filesPurged(cursor) !== 3) return;
        move = await plantMove(tenantId, 'copying');
      }),
    );
    expect(state).toBe('queued');
    await plantFiles('b', tenantId, newIds(4));
    await switchToB(tenantId);
    await endMove(move, 'done');
    // Past the table on the list: it is read again, by the list of the new database.
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_operations set cursor = jsonb_set(cursor, '{purge,index}', '1')
          where id = $1::uuid`,
        [op.id],
      ),
    );
    expect(await runDelete(op.id, new Date(START.getTime() + DELETE_MOVE_WAIT_MS))).toBe('done');
    const [left] = await inDatabase('b', tenantId, (q) =>
      q('select count(*)::int as n from tenant.files'),
    );
    expect(left?.n).toBe(0);
    // The rows counted are those of both databases: 3 before the move, 4 after it.
    expect((await operationRow(op.id))?.cursor).toMatchObject({
      tenant: { databaseId: 'b' },
      rows: { files: 3 + 4 },
    });
  });

  // The first tables a deletion keeps besides the audit log and the documents: written before the line
  // where the tenant lived, compared at the line where it lives then (`kept-tables.ts`).
  describe('with the books of its advertising money, switched between `retain` and the line', () => {
    const BOOKS = ['ads_funds', 'ads_charges', 'ads_refunds'] as const;
    const books = createDeleteRunner({
      pageSize: 2,
      batchSize: 3,
      onlyTables: ['files', ...BOOKS],
      cancelSubscriptions: false,
    });

    /** Three rows of each table on `main`; their ids by table. */
    async function plantBooks(tenantId: string): Promise<Record<string, string[]>> {
      const ids: Record<string, string[]> = {};
      for (const table of BOOKS) {
        const rows = [1, 2, 3].map((n) => ({
          ...tenantRows[table]?.(tenantId).row,
          ...(table === 'ads_charges' && { purpose: 'raise', period: `2030-01#${n}` }),
        }));
        await inDatabase('main', tenantId, async (q) => {
          for (const one of rows) {
            const columns = Object.keys(one).join(', ');
            await q(
              `insert into tenant.${table} (${columns})
               select ${columns} from jsonb_populate_record(null::tenant.${table}, $1::text::jsonb)`,
              [JSON.stringify(one)],
            );
          }
        });
        ids[table] = rows.map((one) => String((one as { id?: unknown }).id)).sort();
      }
      return ids;
    }

    /** The rows as they are, in the other database: what the copy of a move leaves there. */
    async function copyBooks(tenantId: string): Promise<void> {
      for (const table of BOOKS) {
        const rows = await inDatabase('main', tenantId, (q) =>
          q(`select to_jsonb(a)::text as row from tenant.${table} a where tenant_id = $1::uuid`, [
            tenantId,
          ]),
        );
        await inDatabase('b', tenantId, async (q) => {
          for (const { row } of rows) {
            await q(
              `insert into tenant.${table}
               select * from jsonb_populate_record(null::tenant.${table}, $1::text::jsonb)`,
              [row],
            );
          }
        });
      }
    }

    /** The ids in the files of each pass, by table and sorted. */
    async function filesByPass(tenantId: string): Promise<Record<string, string[]>[]> {
      const passes: Record<string, string[]>[] = [];
      for (const { kind, object_key: key } of await registered(tenantId)) {
        const pass = /-rows-(\d+)\./.exec(key)?.[1];
        if (pass === undefined) continue;
        const table = BOOKS.find((name) => name.replace('_', '') === kind) ?? kind;
        const at = Number(pass) - 1;
        passes[at] ??= {};
        const found = passes[at] as Record<string, string[]>;
        const ids = (await retainedLines(key)).map((line) => String(line.id));
        found[table] = [...(found[table] ?? []), ...ids].sort();
      }
      return passes;
    }

    it.each([
      ['an exact copy: each row is kept once', false, 1],
      ['a row changed there since: all are written once more', true, 2],
    ] as const)('%s', async (_, changed, passes) => {
      const { tenantId } = await createMultiTenant(await multiEnv(), 'main');
      const ids = await plantBooks(tenantId);
      await setStatus(tenantId, 'closed');
      const op = await createOperation(tenantId, 'delete', { notBefore: START });
      let move = '';
      const state = await runDelete(
        op.id,
        START,
        oneByOne(books, async (cursor) => {
          if (move !== '' || cursor.phase !== 'documents') return;
          move = await plantMove(tenantId, 'copying');
        }),
      );
      expect(state).toBe('queued');
      expect(move).not.toBe('');
      expect((await operationRow(op.id))?.cursor.removalStartedAt ?? null).toBeNull();
      expect(await filesByPass(tenantId)).toEqual([ids]);

      await copyBooks(tenantId);
      await switchToB(tenantId);
      await endMove(move, 'done');
      if (changed) {
        await inDatabase('b', tenantId, (q) =>
          q(`update tenant.ads_charges set updated_at = now() where id = $1::uuid`, [
            ids.ads_charges?.[0],
          ]),
        );
      }
      const second = new Date(START.getTime() + DELETE_MOVE_WAIT_MS);
      expect(await runDelete(op.id, second, books)).toBe('done');
      expect(await filesByPass(tenantId)).toEqual(Array.from({ length: passes }, () => ids));
      expect((await operationRow(op.id))?.cursor).toMatchObject({
        tenant: { databaseId: 'b' },
        rows: { ads_funds: 3, ads_charges: 3, ads_refunds: 3 },
      });
      expect(await platformCount('platform.tenants where id = $1::uuid', tenantId)).toBe(0);
    });
  });
});
