// TS9CS05a (design part 32, 2.14 and 2.15): a report export on a real PostgreSQL hot standby. Run
// only by `pnpm test:replica`, which starts the standby, hands its `erp_client` URL to this file as
// the reporting copy of `main` and runs the file that promotes the standby after this one. No probe
// is injected: the state is the real measurement of the standby's replay.
import { resetLoaderCaches } from '@erp/config/server';
import type { TenantReadTx } from '@erp/db';
import { endReportingPools, reportingStandInEnv, setReportingProbeForTests } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { formatDateTime } from '@erp/print/format';
import type * as RecordsModule from '@erp/records';
import type { RecordStoreDeps } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATCH_UP_MS, caughtUp, onStandby } from '../../../db/test/replica-support.ts';
import { exportReport } from '../../src/reports/export.ts';
import { accessOf, type PrintWorkspace } from '../print/support.ts';
import { LIMITED_ROLE, ROLE_IDS } from '../procedures/support.ts';
import {
  AMOUNT,
  CLOSE,
  DEAL,
  exportWorkspace,
  MARK,
  NAME,
  PROBABILITY,
  type ReadSheet,
  readXlsx,
  reportEnv,
  requestReport,
  STAGE,
} from './support.ts';

/** Where each transaction of the export's store on the reporting handle ran, and its `tx.asOf`. */
interface Run {
  recovery: boolean;
  source: TenantReadTx['source'];
}
const { runs, times } = vi.hoisted(() => ({ runs: [] as Run[], times: [] as number[] }));
vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof RecordsModule>();
  return {
    ...real,
    createRecordStore: (deps: RecordStoreDeps) => {
      if (deps.db.copy === undefined) return real.createRecordStore(deps);
      const db: typeof deps.db = {
        ...deps.db,
        read: (fn) =>
          deps.db.read(async (tx) => {
            const [row] = await tx.query<{ recovery: boolean }>(
              'select pg_is_in_recovery() as recovery',
            );
            runs.push({ recovery: row?.recovery === true, source: tx.source });
            times.push(tx.asOf?.getTime() ?? Number.NaN);
            return fn(tx);
          }),
      };
      return real.createRecordStore({ ...deps, db });
    },
  };
});

/** The variable of the reporting copy of `main` (its name from the helper, never written here). */
const COPY_URL = Object.keys(reportingStandInEnv('main'))[0] as string;
const standby = process.env[COPY_URL];
const stubEnv = reportEnv();
const year = new Date().getUTCFullYear();
let ws: PrintWorkspace;

beforeAll(async () => {
  expect(standby, 'run pnpm test:replica').toBeTruthy();
  stubEnv();
  ws = await exportWorkspace();
  const admin = await accessOf(ws, ws.members.admin.userId);
  for (const [i, stage] of ['lead', 'won', 'lead'].entries()) {
    await admin.store.create(DEAL, {
      values: {
        [NAME]: `${MARK} ${i}`,
        [STAGE]: stage,
        [AMOUNT]: { amount: 10_000 + i, currency: 'EUR' },
        [PROBABILITY]: 50,
        [CLOSE]: `${year}-06-15`,
      },
    });
  }
}, 60_000);
beforeEach(() => stubEnv());
afterEach(() => vi.unstubAllEnvs());
afterAll(async () => {
  setReportingProbeForTests(null);
  await endReportingPools();
});

const seedActor = { userId: null, staffId: null, requestId: 'report-replica-seed' };
/** Whether a cell of the file holds `text`. */
const shows = (sheets: ReadSheet[], text: string): boolean =>
  sheets.some((s) => [...s.rows.values()].some((c) => [...c.values()].some((v) => v.v === text)));

describe('a report export on a real hot standby', () => {
  it(
    'replica-export: a spreadsheet read in recovery equals the one of the database itself but for the line',
    async () => {
      const row = await requestReport(ws, ws.members.admin.userId, { format: 'xlsx' });
      const now = new Date();
      const made = async (): Promise<ReadSheet[]> => {
        runs.length = 0;
        return readXlsx((await exportReport(ws.db, { outputId: row.id, now })).bytes).sheets;
      };
      vi.stubEnv(COPY_URL, '');
      const plain = await made();
      expect(runs.length).toBeGreaterThan(0);
      for (const run of runs) expect(run).toEqual({ recovery: false, source: 'main' });
      expect(JSON.stringify(plain.map((s) => [...s.rows].map(([, c]) => [...c])))).toContain(
        `${MARK} 2`,
      );

      vi.stubEnv(COPY_URL, standby);
      await caughtUp();
      const copied = await made();
      expect(runs.length).toBeGreaterThan(0);
      for (const run of runs) expect(run).toEqual({ recovery: true, source: 'reporting' });

      // "Parameters" is the first sheet, the line its last row.
      const [params] = copied;
      const [number, cells] = [...(params?.rows ?? [])].at(-1) ?? [0, new Map()];
      expect(params?.name).toBe('Parameters');
      expect(cells.get('A')?.v).toBe('Data as of');
      expect(cells.get('B')?.v).toContain(String(year));
      params?.rows.delete(number);
      expect(copied).toEqual(plain);
    },
    CATCH_UP_MS + 30_000,
  );

  it(
    'replica-rights: a role taken away counts at once, a record change not replayed yet shows the old value, and "Data as of" says up to when',
    async () => {
      const { sales, admin } = ws.members;
      const store = (await accessOf(ws, admin.userId)).store;
      const { rows } = await store.list({ typeId: DEAL, limit: 200 });
      const deal = rows.find((r) => r.values[NAME] === `${MARK} 0`);
      if (!deal) throw new Error('no deal');
      const made = async (): Promise<ReadSheet[]> => {
        const row = await requestReport(ws, sales.userId, { format: 'xlsx' });
        runs.length = 0;
        times.length = 0;
        return readXlsx((await exportReport(ws.db, { outputId: row.id })).bytes).sheets;
      };
      await setUserRoles(ws.db, seedActor, sales.userId, [ROLE_IDS.sales]);
      resetLoaderCaches();
      vi.stubEnv(COPY_URL, standby);
      vi.stubEnv('REPORTING_MAX_LAG_SECONDS', '');
      await caughtUp();
      // Control: with the role the amount is in the file.
      const whole = await made();
      expect(shows(whole, `${MARK} 0`)).toBe(true);
      expect(shows(whole, '100.00')).toBe(true);

      await onStandby('select pg_wal_replay_pause()');
      try {
        await vi.waitFor(async () => {
          const [row] = await onStandby('select pg_get_wal_replay_pause_state() as state');
          expect(row?.state).toBe('paused');
        }, 5_000);
        const pausedAt = Date.now();
        // Both written on the database itself, neither replayed.
        await setUserRoles(ws.db, seedActor, sales.userId, [LIMITED_ROLE]);
        resetLoaderCaches();
        await store.update(DEAL, deal.id, {
          expectedVersion: deal.version,
          values: { [NAME]: `${MARK} moved` },
        });
        // The state is measured again: the standby is behind, within the limit.
        setReportingProbeForTests(null);
        const file = await made();

        expect(runs.length).toBeGreaterThan(0);
        for (const run of runs) expect(run).toEqual({ recovery: true, source: 'reporting' });
        for (const at of times) expect(at).toBeLessThanOrEqual(pausedAt);
        // Today's rights: the amount is gone. The record as it was before the pause.
        expect(shows(file, '100.00')).toBe(false);
        expect(shows(file, `${MARK} 0`)).toBe(true);
        expect(shows(file, `${MARK} moved`)).toBe(false);
        const line = [...(file[0]?.rows ?? [])].at(-1)?.[1];
        expect(line?.get('A')?.v).toBe('Data as of');
        const earliest = new Date(Math.min(...times)).toISOString();
        expect(line?.get('B')?.v).toBe(formatDateTime(earliest, 'en', 'UTC'));
      } finally {
        await onStandby('select pg_wal_replay_resume()');
        await setUserRoles(ws.db, seedActor, sales.userId, [ROLE_IDS.sales]);
        resetLoaderCaches();
      }
      // Replayed: the file has the change.
      await caughtUp();
      expect(shows(await made(), `${MARK} moved`)).toBe(true);
    },
    CATCH_UP_MS * 2 + 30_000,
  );
});
