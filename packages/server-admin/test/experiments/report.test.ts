// The report of a platform test and its kept verdicts (TAB2S04c): the cases both homes share.
import { authDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, vi } from 'vitest';
import { dying } from '../../../server/test/experiments/faulty-db.ts';
import {
  measuredKinds,
  useMeasuredKinds,
} from '../../../server/test/experiments/measured-kinds.ts';
import { idFromAhead } from '../../../server/test/experiments/planted-tests.ts';
import {
  changePlatformTest,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import { type ReportHome, tellReportCases } from '../../../server/test/experiments/report-cases.ts';
import {
  figuresOf,
  keepVerdict,
  measurePlatformSlice,
  openForVerdict,
  putPlatformTotals,
  readPlatformTest,
  reportOf,
  stopPlatformTest,
} from '../../src/experiments/index.ts';
import { iso } from './figure-stories/home.ts';
import {
  dbWith,
  deleteFigures,
  deleteUnits,
  eventsOf,
  plantUnits,
  STOPPED,
} from './figures-platform-home.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  await closeConnections();
  vi.resetModules();
});

const db = authDb('admin');
const made: string[] = [];
let undoKinds = (): void => {};
beforeAll(() => {
  undoKinds = useMeasuredKinds();
});
afterAll(async () => {
  undoKinds();
  await deleteFigures(made);
});

const asOwner = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

const home: ReportHome = {
  measured: measuredKinds().platform.key,
  async open(over) {
    const id = newId();
    made.push(id);
    await storedPlatformTest({ ...over, id });
    return id;
  },
  read: (id) => readPlatformTest(db, id),
  change: changePlatformTest,
  plant: plantUnits,
  async plantMany(id, n) {
    await asOwner(
      `insert into platform.experiment_units (test_id, unit, version, stage, share, seen_at, due_at)
       select $1::uuid, 'visitor:' || i, case when i % 2 = 0 then 'a' else 'b' end, 1, 5000,
              $2::timestamptz + i * interval '1 second', $2::timestamptz + interval '20 days'
         from generate_series($3::int - 1, 0, -1) i`,
      [id, iso(1), n],
    );
  },
  async plantTotal(id, { goal, stage, version, n, sum, squares, hits }) {
    await asOwner(
      `insert into platform.experiment_totals
         (test_id, goal, stage, version, source, n, sum, squares, hits)
       values ($1::uuid, $2, $3, $4, 'units', $5, $6, $7, $8)`,
      [id, goal, stage, version, n, sum, squares, hits],
    );
  },
  put: (testId, source, rows) =>
    db.transaction((tx) => putPlatformTotals(tx, { testId, source, seq: 1, rows })),
  slice: async (id, now, size) =>
    (await measurePlatformSlice(id, now, size === undefined ? {} : { size })).settled,
  report: (id, now, between) =>
    reportOf(id, {
      now,
      ...(between && {
        db: {
          ...db,
          query: async (text, params) => {
            const rows = await db.query(text, params);
            await between();
            return rows as never;
          },
        },
      }),
    }),
  figures: (id) => figuresOf(id),
  keep: (id, now, { dies = false } = {}) =>
    keepVerdict(id, now, dies ? { db: dbWith((tx, work) => work(dying(tx))) } : {}),
  openFor: (now) => openForVerdict(now),
  events: eventsOf,
  async plantVerdict(id, detail, when) {
    await asOwner(
      `insert into platform.experiment_events (id, test_id, event, detail, origin, at)
       values ($1::uuid, $2::uuid, 'verdict', $3::text::jsonb, 'watch', $4::timestamptz)`,
      [idFromAhead(), id, JSON.stringify(detail), when],
    );
  },
  stop: (id, now) =>
    db.transaction((tx) => stopPlatformTest(tx, id, STOPPED, { origin: 'kind' }, now)),
  async purge(id) {
    await deleteUnits(id);
  },
};

tellReportCases(() => home);
