// The export and the deletion of a tenant with a record type that has a table of its own, or moves
// while the export runs (TS10BS28; docs/design/part-33.md 2.12). The moves are the product's own, stage
// by stage. A generated table may exist in no shared test database, so everything is in a scratch layout
// of this file. The export reads small pages, and the test stops it between two of them.
import { generatedTableName } from '@erp/db';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { cleanMoved, ensureRecordIndexFields, fillRecordIndex, revertType } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createDeleteRunner } from '../../src/lifecycle/delete.ts';
import {
  createExportRunner,
  type ExportRunnerOptions,
  liveSource,
} from '../../src/lifecycle/export.ts';
import { EXPORT_RULE } from '../../src/lifecycle/export-columns.ts';
import {
  type ClaimedOperation,
  createOperation,
  LifecycleError,
} from '../../src/lifecycle/operations.ts';
import { opsStore } from '../../src/lifecycle/ops-store.ts';
import {
  operationRow,
  quietly,
  runToEnd,
  setStatus,
  stubStores,
} from '../lifecycle/delete-support.ts';
import {
  type Archive,
  exportedFile,
  lines,
  readArchive,
  runExport,
} from '../lifecycle/export-support.ts';
import {
  addRecords,
  createTable,
  LATER,
  type Mover,
  moveWhole,
  moving,
  newMover,
  placementOf,
  rawRows,
  runStage,
  SHARED,
  setState,
  toCopying,
  toMoved,
  toReady,
} from '../restore/moved-support.ts';
import {
  createScratchLayout,
  SCRATCH_LAYOUT_TIMEOUT_MS,
  type ScratchLayout,
} from '../restore/scratch.ts';
import { onTenant } from '../restore/swap-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  vi.unstubAllEnvs();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const LABEL = `mx${(process.env.ERP_TEST_ENV ?? 'one').replaceAll(/[^a-z]/g, '').slice(0, 8)}`;
const CASE_MS = 120_000;
/** Records of a type, and rows of a page: the shared table takes several pages. */
const RECORDS = 9;
const PAGE = 2;

let layout: ScratchLayout | undefined;

beforeAll(async () => {
  layout = createScratchLayout(LABEL);
  Object.assign(process.env, layout.env);
  stubStores();
}, SCRATCH_LAYOUT_TIMEOUT_MS);

afterAll(async () => {
  await closeConnections();
  layout?.drop();
}, SCRATCH_LAYOUT_TIMEOUT_MS);

/**
 * An export of the tenant to its end, page by page; its archive, and how often it began: 1 for one that
 * never started over.
 */
async function exported(
  m: Mover,
  afterAppend?: ExportRunnerOptions['afterAppend'],
): Promise<Archive & { runs: number; begun: number; operationId: string }> {
  const start = new Date();
  const operation = await createOperation(m.tenantId, 'export', { notBefore: start });
  let begun = 0;
  const source: typeof liveSource = {
    ...liveSource,
    open: (...args) => {
      begun += 1;
      return liveSource.open(...args);
    },
  };
  const runner = createExportRunner({
    ...{ source, pageRows: PAGE, entryRows: PAGE },
    ...{ objects: () => null, afterAppend },
  });
  const { state, runs } = await runExport(operation.id, { runner, start });
  expect(state).toBe('done');
  const store = opsStore();
  if (!store) throw new Error('no ops store');
  const archive = readArchive(await exportedFile(operation.id, store));
  return { ...archive, runs, begun, operationId: operation.id };
}

/** The ids of the records of the type in the archive, in whatever record table they stand. */
function idsIn(archive: Archive, m: Mover): { shared: string[]; own: string[] } {
  const of = (table: string) =>
    archive.names
      .filter((name) => name.startsWith(`tenant/${table}/`))
      .flatMap((name) => lines(archive.entries.get(name)))
      .filter((row) => row.type_id === m.type.id)
      .map((row) => String(row.id))
      .sort();
  return { shared: of(SHARED), own: of(m.table) };
}

/** Every text of the archive. */
const textOf = (archive: Archive): string =>
  [...archive.names, ...[...archive.entries.values()].map((e) => e.toString('utf8'))].join('\n');

/** Runs `change` once in the middle of the shared table, then stops the slice as a dead process would. */
function between(change: () => Promise<void>): ExportRunnerOptions['afterAppend'] {
  let done = false;
  return async (phase, _unit, operationId) => {
    if (done || phase !== 'tables') return;
    const { tables, table, after } = ((await operationRow(operationId))?.cursor ?? {}) as {
      tables: string[];
      table: number;
      after: string[] | null;
    };
    // The checkpoint before this unit: some pages of the table are kept, others not read yet.
    if (tables[table] !== SHARED || after === null) return;
    done = true;
    await change();
    throw new Error('test stop between two pages');
  };
}

const idsOf = async (m: Mover, table: string) =>
  (await rawRows(m, table)).map((r) => String(r.id)).sort();

describe('the export of a tenant with a moved record type', () => {
  it(
    'the archive holds every record of a moved type once',
    async () => {
      const m = await newMover('xm', RECORDS);
      const ids = await idsOf(m, SHARED);
      await moveWhole(m);
      // What the move left behind is still in the shared table.
      expect(await idsOf(m, SHARED)).toEqual(ids);
      const archive = await exported(m);
      expect(idsIn(archive, m)).toEqual({ shared: [], own: ids });
      expect(archive.manifest.counts).toMatchObject({
        ...{ [`tenant.${m.table}`]: RECORDS, [`tenant.${SHARED}`]: 0 },
      });
      expect(archive.manifest.movedTypes).toEqual([
        { table: `tenant.${m.table}`, typeId: m.type.id },
      ]);
      expect(JSON.stringify(archive.manifest.leftOut)).not.toContain('rt_m_');
    },
    CASE_MS,
  );

  it(
    'a type that moves, or moves back, while the export runs is in the archive once',
    async () => {
      // Moves: the export goes on with the shared table, which keeps the rows for days.
      const there = await newMover('xt', RECORDS);
      const ids = await idsOf(there, SHARED);
      await toCopying(there);
      await toReady(there);
      const moves = between(() => toMoved(there));
      const first = await quietly(() => exported(there, moves));
      expect(await placementOf(there)).toMatchObject({ state: 'moved' });
      expect(first.runs).toBeGreaterThan(1);
      expect(idsIn(first, there)).toEqual({ shared: ids, own: [] });
      expect(first.manifest).not.toHaveProperty('movedTypes');
      expect(textOf(first)).toContain(`"table_name":"${there.table}"`);

      // Moves back: the export goes on with the type's own table, which keeps its rows.
      const back = await newMover('xb', RECORDS);
      const others = await idsOf(back, SHARED);
      await moveWhole(back);
      // A second type of the tenant that stays: the export has pages of the shared table to stop in.
      const { type } = await newMover('xs');
      const stays = { ...back, type, schema: { types: [type] } };
      const stayed = (await addRecords(stays, RECORDS)).sort();
      const reverts = between(async () => {
        await revertType({ tenantId: back.tenantId, typeId: back.type.id });
      });
      const second = await quietly(() => exported(back, reverts));
      expect(await placementOf(back)).toMatchObject({ state: 'reverted' });
      expect(second.runs).toBeGreaterThan(1);
      expect(idsIn(second, back)).toEqual({ shared: [], own: others });
      expect(idsIn(second, stays).shared).toEqual(stayed);
    },
    2 * CASE_MS,
  );

  it(
    'an export under which the rows left behind are deleted starts over and holds every record once',
    async () => {
      const m = await newMover('xc', RECORDS);
      const ids = await idsOf(m, SHARED);
      await toCopying(m);
      await toReady(m);
      const cleans = between(async () => {
        await toMoved(m);
        await runStage(moving(m, LATER), cleanMoved);
      });
      const archive = await quietly(() => exported(m, cleans));
      // Once: from then on the type is read from its own table, whatever the cleaning goes on with.
      expect(archive.begun).toBe(2);
      expect(await idsOf(m, SHARED)).toEqual([]);
      expect(idsIn(archive, m)).toEqual({ shared: [], own: ids });
      expect(archive.manifest.movedTypes).toHaveLength(1);
    },
    CASE_MS,
  );

  it(
    'an export starts over once when a type moved, was cleaned and is moving back under it',
    async () => {
      const m = await newMover('xr', RECORDS);
      const ids = await idsOf(m, SHARED);
      await toCopying(m);
      await toReady(m);
      const changes = between(async () => {
        await toMoved(m);
        await runStage(moving(m, LATER), cleanMoved);
        await setState(m, 'reverting');
      });
      // It is back in the shared table, whole, before the export ends: only the page that met the
      // type on its way back can tell that rows were missing.
      let back = false;
      const archive = await quietly(() =>
        exported(m, async (phase, unit, operationId) => {
          await changes?.(phase, unit, operationId);
          if (phase !== 'platform' || back) return;
          back = true;
          await revertType({ tenantId: m.tenantId, typeId: m.type.id });
        }),
      );
      expect(await placementOf(m)).toMatchObject({ state: 'reverted' });
      expect(archive.begun).toBe(2);
      expect(idsIn(archive, m)).toEqual({ shared: [], own: ids });
    },
    CASE_MS,
  );

  it(
    'an export starts over once when a type moved back under it and its own table is emptied',
    async () => {
      const m = await newMover('xf', RECORDS);
      const ids = await idsOf(m, SHARED);
      await moveWhole(m);
      const { type } = await newMover('xg');
      const stays = { ...m, type, schema: { types: [type] } };
      const stayed = (await addRecords(stays, RECORDS)).sort();
      const changes = between(async () => {
        await revertType({ tenantId: m.tenantId, typeId: m.type.id });
        // Asked for again and cancelled, which empties the table, then asked for once more: the state
        // is one that a type has before its table is ever touched.
        for (const state of ['flagged', 'planned', 'cancelled']) await setState(m, state);
        await onTenant(m.tenantId, (q) =>
          q(`delete from tenant."${m.table}" where tenant_id = $1::uuid`, [m.tenantId]),
        );
        await setState(m, 'flagged');
      });
      const archive = await quietly(() => exported(m, changes));
      expect(archive.begun).toBe(2);
      expect(idsIn(archive, m)).toEqual({ shared: ids, own: [] });
      expect(idsIn(archive, stays).shared).toEqual(stayed);
      expect(archive.manifest).not.toHaveProperty('movedTypes');
    },
    2 * CASE_MS,
  );

  it(
    'an export that starts over never takes a finished file, its own or another one',
    async () => {
      const m = await newMover('xl', RECORDS);
      const other = await newMover('xk', 3);
      await moveWhole(m);
      await runStage(moving(m, LATER), cleanMoved);
      const [mine, theirs] = [await exported(m), await exported(other)];
      const store = opsStore();
      if (!store) throw new Error('no ops store');

      // A worker that stood still so long that another one took the operation over and finished it. It
      // goes on from what it knew: the type in the shared table. Its checkpoint is refused.
      const row = await operationRow(mine.operationId);
      for (const phase of ['tables', 'manifest']) {
        const late = {
          ...{ id: mine.operationId, tenantId: m.tenantId, kind: 'export' },
          cursor: {
            ...{
              phase,
              rule: EXPORT_RULE,
              key: `exports/${m.tenantId}/${mine.operationId}.tar.gz`,
            },
            ...{ exportedAt: new Date().toISOString(), tables: [SHARED], table: 0, moved: [] },
          },
        } as unknown as ClaimedOperation;
        const refused = async () => {
          throw new LifecycleError('lease_lost');
        };
        const run = createExportRunner({ source: liveSource, objects: () => null }).run(late, {
          ...{ now: new Date(), deadline: new Date(Date.now() + 60_000), left: () => 60_000 },
          ...{ databaseNow: async () => new Date(), checkpoint: refused, checkpointOn: refused },
        });
        await expect(run, phase).rejects.toMatchObject({ code: 'lease_lost' });
        expect(await exportedFile(mine.operationId, store), phase).toEqual(mine.bytes);
      }
      expect(await operationRow(mine.operationId)).toEqual(row);

      // The next export of the tenant starts over, for another type; both finished files stay.
      const { type } = await newMover('xj');
      const table = generatedTableName(m.tenantId, type.id);
      const next: Mover = { ...m, type, schema: { types: [type] }, table };
      const ids = (await addRecords(next, RECORDS)).sort();
      await toCopying(next);
      await toReady(next);
      const cleans = between(async () => {
        await toMoved(next);
        await runStage(moving(next, LATER), cleanMoved);
      });
      const second = await quietly(() => exported(next, cleans));
      expect(second.begun).toBe(2);
      expect(idsIn(second, next)).toEqual({ shared: [], own: ids });
      expect(await exportedFile(mine.operationId, store)).toEqual(mine.bytes);
      expect(await exportedFile(theirs.operationId, store)).toEqual(theirs.bytes);
    },
    2 * CASE_MS,
  );

  it(
    'no generated table of another tenant is named in it',
    async () => {
      const [mine, other] = [await newMover('xa', 3), await newMover('xo', 3)];
      await moveWhole(other);
      const without = await exported(mine);
      // A table of this tenant that is not in use yet is not named either, but for its placement.
      await createTable(mine);
      const created = await exported(mine);
      for (const archive of [without, created]) {
        expect(textOf(archive)).not.toContain(other.table);
        expect(textOf(archive)).not.toContain(other.tenantId);
        expect(JSON.stringify(archive.manifest)).not.toContain('rt_m_');
        expect(archive.manifest).not.toHaveProperty('movedTypes');
        expect(idsIn(archive, mine).shared).toHaveLength(3);
      }
    },
    CASE_MS,
  );
});

describe('the deletion of a tenant with a moved record type', () => {
  it(
    'a purge of the tenant empties its generated table',
    async () => {
      const [m, other] = [await newMover('xd', RECORDS), await newMover('xe', 3)];
      await ensureRecordIndexFields(m.db, m.schema);
      await fillRecordIndex(
        m.db,
        m.schema,
        { remainingMs: () => 60_000, expired: () => false },
        { now: () => new Date(Date.now() + 3_600_000) },
      );
      await moveWhole(m);
      await moveWhole(other);
      const counts = async (tenantId: string) => {
        const out: Record<string, number> = {};
        for (const table of [
          ...[m.table, other.table, SHARED, 'record_index_v2'],
          ...['record_type_placements', 'record_type_columns', 'record_type_move_dirty'],
        ]) {
          const [row] = await onTenant(tenantId, (q) =>
            q(`select count(*)::int as n from tenant."${table}" where tenant_id = $1::uuid`, [
              tenantId,
            ]),
          );
          out[table] = Number(row?.n);
        }
        return out;
      };
      // Rows left behind, and entries of them in the shared index.
      expect(await counts(m.tenantId)).toMatchObject({
        ...{ [m.table]: RECORDS, [SHARED]: RECORDS, record_index_v2: RECORDS },
        ...{ record_type_placements: 1, record_type_columns: 4 },
      });
      const others = await counts(other.tenantId);
      expect(others).toMatchObject({ [other.table]: 3, [SHARED]: 3 });

      await setStatus(m.tenantId, 'closed');
      const operation = await createOperation(m.tenantId, 'delete');
      const { state } = await runToEnd(operation.id, {
        runner: createDeleteRunner({ cancelSubscriptions: false }),
      });
      expect(state).toBe('done');
      // Its tenant row is gone, so the rows are read by the tenant's id in the one database of `main`.
      const [left] = await withConn('migrator', 'tenant', async (c) => {
        await c.query('begin');
        await c.query(`select set_config('app.tenant_id', $1, true)`, [m.tenantId]);
        const rows = await c.query<{ n: number }>(
          `select (select count(*) from tenant."${m.table}" where tenant_id = $1::uuid)::int
                + (select count(*) from tenant.${SHARED} where tenant_id = $1::uuid)::int
                + (select count(*) from tenant.record_index_v2 where tenant_id = $1::uuid)::int
                + (select count(*) from tenant.record_type_placements where tenant_id = $1::uuid)::int
                + (select count(*) from tenant.record_type_columns where tenant_id = $1::uuid)::int
                + (select count(*) from tenant.record_type_move_dirty where tenant_id = $1::uuid)::int
                  as n`,
          [m.tenantId],
        );
        await c.query('rollback');
        return rows;
      });
      expect(left?.n).toBe(0);
      expect(await counts(other.tenantId)).toEqual(others);
    },
    CASE_MS,
  );
});
