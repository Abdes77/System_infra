// TS9CS05a (design part 32, 2.14 and 2.15): a report export on a real PostgreSQL hot standby. Run
// only by `pnpm test:replica`, which starts the standby, hands its `erp_client` URL to this file as
// the reporting copy of `main` and runs the file that promotes the standby after this one. No probe
// is injected: the state is the real measurement of the standby's replay.
import type { TenantReadTx } from '@erp/db';
import { endReportingPools, reportingStandInEnv, setReportingProbeForTests } from '@erp/db/testing';
import type * as RecordsModule from '@erp/records';
import type { RecordStoreDeps } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATCH_UP_MS, caughtUp } from '../../../db/test/replica-support.ts';
import { exportReport } from '../../src/reports/export.ts';
import { accessOf, type PrintWorkspace } from '../print/support.ts';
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

/** Where each transaction of the export's store on the reporting handle ran. */
const runs = vi.hoisted(() => [] as { recovery: boolean; source: TenantReadTx['source'] }[]);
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
});
