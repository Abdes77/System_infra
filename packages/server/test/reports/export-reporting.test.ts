// TS9CS05a (design part 32, 2.14): a report export reads its records on the tenant's reporting copy
// when one is configured and usable, through a store of the person's export access (`exportAccess`:
// what they may read and export) that differs only in its `db`, and its file says "Data as of";
// everything it writes is written on the database itself. "Today's file" is the one `buildPrint`
// makes with the person's export access on the database itself. The stand-in for the copy is the
// test database itself under this run's `application_name` (`reportingStandInEnv`). Seams: the
// record store (where each read ran, a recovery conflict and the refusals of a copy that is still
// preparing) and `commitChange` (where each write ran).
//
// TS9CS05b: with `totals.rollups` the totals of the file come from stored totals, for the person's
// own export rule, on the copy and on the database itself (the cases `stored-*`, on `STORED_PAGE`
// and one live, synced rollup).
//
// TS9CS05c: a copy that is slow, hung or late with a refusal never costs an export its file: the
// document is built on the database itself beside the copy's (the last block of this file, on
// `LIST_PAGE`). The seam holds a chosen read until the test lets it go (`holding`).
//
// TS9CS05e: a refusal by the tenant's work limit gives no file with an empty table, whoever holds the
// places (`copy-cap-other:`), and both builds of one export cover one moment (`one-now:`).
//
// TS9CS09: an error of the second build's own is the error of the export, also when the work limit
// refused the one of the copy (`copy-cap-last-word:`); a time limit of the database that ends a read
// after the deadline is the deadline's error (`late-time-limit:`).
import { inflateSync } from 'node:zlib';
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import type * as DbModule from '@erp/db';
import {
  getTenantDb,
  setTenantWorkLimit,
  TenantBusyError,
  type TenantDb,
  type TenantReadTx,
  TransactionTimeoutError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  endReportingPools,
  reportingStandInEnv,
  setReportingProbeForTests,
  setTenantWorkWaitMs,
  withConn,
} from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { PrintLimitError } from '@erp/print';
import { formatDateTime } from '@erp/print/format';
import { buildXlsx } from '@erp/print/xlsx';
import type * as RecordsModule from '@erp/records';
import type { RecordStore, RecordStoreDeps } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildAll,
  definition,
  horizonPast,
  runPass,
  startRollup,
} from '../../../records/test/rollup/support.ts';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { TOTALS_ROLLUPS_FEATURE } from '../../src/context.ts';
import { registerServerJobs } from '../../src/index.ts';
import type * as EntityNamesModule from '../../src/money/entity-names.ts';
import { exportAccess } from '../../src/print/access.ts';
import type * as BuildModule from '../../src/print/build.ts';
import { type BuildNotice, buildPrint } from '../../src/print/build.ts';
import { type OutputFormat, readOutput } from '../../src/print/outputs.ts';
import { trackingAsOf } from '../../src/reporting-as-of.ts';
import { exportReport } from '../../src/reports/export.ts';
import { testApp } from '../../src/testing.ts';
import { accessOf, dealField, grantFeatures, type PrintWorkspace } from '../print/support.ts';
import { LIMITED_ROLE, type Member, ROLE_IDS } from '../procedures/support.ts';
import {
  AMOUNT,
  block,
  CLOSE,
  DEAL,
  exportWorkspace,
  fileRowOf,
  MARK,
  NAME,
  notificationsOf,
  OWNER,
  PROBABILITY,
  REPORTS,
  type ReadSheet,
  type ReportRequest,
  readXlsx,
  reportEnv,
  reportPage,
  requestReport,
  STAGE,
  setFeatures,
} from './support.ts';

/** One transaction of a read of a store on a reporting handle. */
interface Run {
  app: string;
  source: TenantReadTx['source'];
  asOf: number;
  ok: boolean;
}
const READS = ['list', 'get', 'totals', 'labels', 'getMany', 'computed'] as const;
type Read = (typeof READS)[number];
/** Which read is held: `nth` (from 1) of the export's stores on that handle, and where. */
interface HoldSpec {
  on: 'copy' | 'own';
  at: 'before' | 'inside';
  nth: number;
}
interface Hold extends HoldSpec {
  taken: boolean;
  /** The read has come to where it is held. */
  arrived: Promise<void>;
  arrive: () => void;
  /** Resolves once the test lets the read go: on, or with the error it fails with. */
  gate: Promise<unknown>;
  letGo: (failure?: unknown) => void;
  /** The held read has ended, whichever way. */
  settled: Promise<void>;
  settle: () => void;
}

const seam = vi.hoisted(() => ({
  /** The transactions of the stores on a reporting handle. */
  runs: [] as Run[],
  /** The reads asked of the stores on the database itself. */
  own: [] as string[],
  /** The totals the stores answered: by which fields, and the time of a stored figure. */
  totals: [] as { by: string[]; computedAt: string | undefined }[],
  /** The `application_name` of each change, and whether its handle was a reporting one. */
  writes: [] as { app: string; copy: boolean }[],
  /** The transactions on the copy to cancel with a recovery conflict. */
  conflicts: 0,
  /** What a store refuses, and how. */
  refuse: null as null | { by: 'copy' | 'both'; reads: readonly string[]; how: string },
  holds: [] as Hold[],
  /** The reads asked, for `HoldSpec.nth`: of the reporting handle, and of the stores by handle. */
  asked: { handle: 0, copy: 0, own: 0 },
  /** The instant each build was given, in the order they began; undefined when it took its own. */
  nows: [] as (Date | undefined)[],
  /** The policy each build was given, in that order: what its loader reads beside the store. */
  policies: [] as unknown[],
  /** The build (from 1) whose document, once everything is read, is over a limit of paper. */
  overLimit: 0,
  /** The names of companies, which a build reads without a store, are refused by the work limit. */
  namesBusy: false,
  /** The statements that a reporting handle was given, wherever they ran. */
  statements: 0,
  /** When the export under test began (ms since the epoch). */
  startedAt: 0,
  /** The hold for this read, taken once. */
  take(on: Hold['on'], at: Hold['at'], nth: number): Hold | undefined {
    const hold = this.holds.find((h) => !h.taken && h.on === on && h.at === at && h.nth === nth);
    if (hold) hold.taken = true;
    return hold;
  },
  async pass(hold: Hold): Promise<void> {
    hold.arrive();
    const failure = await hold.gate;
    if (failure !== undefined) throw failure;
  },
}));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof DbModule>();
  const commitChange: typeof real.commitChange = (db, change) => {
    // As the job's own wrapper: `change` may hold its members on its prototype.
    const watched: typeof change = Object.create(change);
    watched.apply = async (tx) => {
      const [row] = await tx.query<{ app: string }>(
        `select current_setting('application_name') as app`,
      );
      seam.writes.push({ app: row?.app ?? '', copy: db.copy !== undefined });
      return change.apply(tx);
    };
    return real.commitChange(db, watched);
  };
  // The reporting handle as the export gets it: a read may be held before its transaction, as one
  // that waits for a place, a connection or `begin` is, and its statements are counted.
  const getTenantDb: typeof real.getTenantDb = (tenantId, role, opts) => {
    const handle = real.getTenantDb(tenantId, role, opts);
    if (opts?.copy !== 'reporting') return handle;
    return {
      ...handle,
      read: async (fn) => {
        seam.asked.handle += 1;
        const hold = seam.take('copy', 'before', seam.asked.handle);
        try {
          if (hold) await seam.pass(hold);
          return await handle.read((tx) =>
            fn({
              ...tx,
              query: (text, params) => {
                seam.statements += 1;
                return tx.query(text, params);
              },
            }),
          );
        } finally {
          hold?.settle();
        }
      },
    };
  };
  return { ...real, commitChange, getTenantDb };
});

vi.mock('@erp/records', async (importOriginal) => {
  const real = await importOriginal<typeof RecordsModule>();
  const watched = (db: RecordStoreDeps['db']): RecordStoreDeps['db'] => ({
    ...db,
    read: (fn) =>
      db.read(async (tx) => {
        const [row] = await tx.query<{ app: string }>(
          `select current_setting('application_name') as app`,
        );
        const run: Run = {
          app: row?.app ?? '',
          source: tx.source,
          asOf: tx.asOf?.getTime() ?? 0,
          ok: false,
        };
        seam.runs.push(run);
        if (run.source === 'reporting' && seam.conflicts > 0) {
          seam.conflicts -= 1;
          throw Object.assign(new Error('canceling statement due to conflict with recovery'), {
            code: '40001',
          });
        }
        const result = await fn(tx);
        run.ok = true;
        return result;
      }),
  });
  /** `db` with the reads of its stores held as the test asks. */
  const holdable = (on: Hold['on'], db: TenantDb): TenantDb => ({
    ...db,
    read: async (fn) => {
      seam.asked[on] += 1;
      const nth = seam.asked[on];
      const before = on === 'own' ? seam.take(on, 'before', nth) : undefined;
      const inside = seam.take(on, 'inside', nth);
      let first = true;
      try {
        if (before) await seam.pass(before);
        return await db.read(async (tx) => {
          if (inside && first) {
            first = false;
            await seam.pass(inside);
          }
          return fn(tx);
        });
      } finally {
        before?.settle();
        inside?.settle();
      }
    },
  });
  return {
    ...real,
    createRecordStore: (deps: RecordStoreDeps): RecordStore => {
      const onCopy = deps.db.copy !== undefined;
      // Only while a case holds reads: a wrapped handle of the database itself cannot write.
      const holds = seam.holds.length > 0;
      const own = holds ? holdable('own', deps.db) : deps.db;
      const db = onCopy ? watched(holdable('copy', deps.db)) : own;
      const store = real.createRecordStore({ ...deps, db });
      const wrap = (name: Read) => {
        const read = store[name] as (...args: unknown[]) => Promise<unknown>;
        return async (...args: unknown[]) => {
          if (!onCopy) seam.own.push(name);
          const refuse = seam.refuse;
          if (refuse?.reads.includes(name) && (onCopy || refuse.by === 'both')) {
            // Refused inside a transaction, as the store does.
            await db.read(async () => {
              if (refuse.how === 'field') throw new real.FieldNotReadyError(NAME);
              if (refuse.how === 'busy') throw new TenantBusyError();
              if (refuse.how === 'unexpected') throw new Error('an unexpected error');
              const code = refuse.how === 'index' ? 'FILTER_INDEX_FILLING' : 'QUERY_TOO_SLOW';
              throw new real.QueryLimitError(code, DEAL);
            });
          }
          const answer = await read(...args);
          if (name === 'totals') {
            const [q] = args as Parameters<RecordStore['totals']>;
            const by = [q.groupBy, q.thenBy].flatMap((g) => (g ? [g.field] : []));
            const { computedAt } = answer as Awaited<ReturnType<RecordStore['totals']>>;
            seam.totals.push({ by, computedAt });
          }
          return answer;
        };
      };
      return { ...store, ...Object.fromEntries(READS.map((name) => [name, wrap(name)])) };
    },
  };
});

vi.mock('../../src/print/build.ts', async (importOriginal) => {
  const real = await importOriginal<typeof BuildModule>();
  const buildPrint: typeof real.buildPrint = async (input) => {
    const nth = seam.nows.push(input.now);
    seam.policies.push(input.access.policy);
    const built = await real.buildPrint(input);
    if (nth === seam.overLimit) throw new PrintLimitError('nodes', 1);
    return built;
  };
  return { ...real, buildPrint };
});

vi.mock('../../src/money/entity-names.ts', async (importOriginal) => {
  const real = await importOriginal<typeof EntityNamesModule>();
  const entityNames: typeof real.entityNames = async (...args) => {
    if (seam.namesBusy) throw new TenantBusyError();
    return real.entityNames(...args);
  };
  return { ...real, entityNames };
});

/** This run's `application_name` of the stand-in: a transaction with it ran on the copy. */
const APP = `erp_rep_report_${newId().replaceAll('-', '').slice(-12)}`;
const FORMATS: OutputFormat[] = ['xlsx', 'pdf'];
/** The instant of every build: the files of one case differ in nothing but what is tested. */
const NOW = new Date();
const year = NOW.getUTCFullYear();

/** The amount again, as a formula: hidden from whoever may not see the amount. */
const AGAIN = newId();
/** Reads the deals with a probability of at least 50; never sees the amount. */
const CONDITIONAL_ROLE = newId();
const conditionalRole = {
  id: CONDITIONAL_ROLE,
  kind: 'role',
  key: 'x_report_conditional',
  rev: 1,
  body: {
    name: { en: 'Conditional reader' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: { v: 1, root: { op: 'gte', left: { field: PROBABILITY }, right: { value: 50 } } },
        },
        fields: { [AMOUNT]: 'hidden' },
      },
    },
  },
} as ConfigObject;
/** Reads every deal; may export the won ones only. */
const EXPORT_WON_ROLE = newId();
const exportWonRole = {
  id: EXPORT_WON_ROLE,
  kind: 'role',
  key: 'x_report_export_won',
  rev: 1,
  body: {
    name: { en: 'Exports won' },
    grants: {},
    rules: {
      [DEAL]: {
        read: { allow: true },
        actions: {
          export: {
            allow: true,
            when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'won' } } },
          },
        },
      },
    },
  },
} as ConfigObject;
/** Reads every deal with every field; may export none. */
const EXPORT_NONE_ROLE = newId();
const exportNoneRole = {
  id: EXPORT_NONE_ROLE,
  kind: 'role',
  key: 'x_report_export_none',
  rev: 1,
  body: {
    name: { en: 'Exports nothing' },
    grants: {},
    rules: { [DEAL]: { read: { allow: true }, actions: { export: { allow: false } } } },
  },
} as ConfigObject;
/** Reads the leads only, a rule by choice that stored totals can follow; never sees the amount. */
const LEADS_ROLE = newId();
const leadsRole = {
  id: LEADS_ROLE,
  kind: 'role',
  key: 'x_report_leads',
  rev: 1,
  body: {
    name: { en: 'Reads leads' },
    grants: {},
    rules: {
      [DEAL]: {
        read: {
          allow: true,
          when: { v: 1, root: { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } } },
        },
        fields: { [AMOUNT]: 'hidden' },
      },
    },
  },
} as ConfigObject;
/** Two tables the rollup of this file holds, by one and by two of its dimensions; no list. */
const STORED_PAGE = newId();
const storedPage = () =>
  reportPage(STORED_PAGE, 'x_report_stored', 'Stored report', [
    block('report.table', {
      typeId: DEAL,
      title: { en: 'One key' },
      groupBy: { field: STAGE },
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'total', fn: 'sum', field: AMOUNT },
        { key: 'chance', fn: 'avg', field: PROBABILITY },
      ],
      totalRow: true,
    }),
    block('report.table', {
      typeId: DEAL,
      title: { en: 'Two keys' },
      groupBy: { field: OWNER },
      thenBy: { field: STAGE },
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'total', fn: 'sum', field: AMOUNT },
      ],
      totalRow: true,
    }),
    block('report.export', { formats: ['pdf', 'xlsx'] }),
  ]);
/** Totals and a list with the amount and the field computed from it; no parameters. */
const HIDDEN_PAGE = newId();
const hiddenPage = () =>
  reportPage(HIDDEN_PAGE, 'x_report_hidden', 'Hidden report', [
    block('report.table', {
      typeId: DEAL,
      title: { en: 'Sums' },
      groupBy: { field: STAGE },
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'total', fn: 'sum', field: AMOUNT },
        { key: 'again', fn: 'sum', field: AGAIN },
      ],
    }),
    block('report.list', {
      typeId: DEAL,
      title: { en: 'Rows' },
      sort: [{ field: NAME, dir: 'asc' }],
      columns: [NAME, PROBABILITY, AMOUNT, AGAIN],
    }),
    block('report.export', { formats: ['pdf', 'xlsx'] }),
  ]);

/** A list first, so that a read refused there would be an empty table, and then a total. */
const LIST_PAGE = newId();
const listPage = () =>
  reportPage(LIST_PAGE, 'x_report_list_first', 'List first', [
    block('report.list', {
      typeId: DEAL,
      title: { en: 'Rows' },
      sort: [{ field: NAME, dir: 'asc' }],
      columns: [NAME, AMOUNT, PROBABILITY],
    }),
    block('report.table', {
      typeId: DEAL,
      title: { en: 'Sums' },
      groupBy: { field: STAGE },
      measures: [
        { key: 'n', fn: 'count' },
        { key: 'total', fn: 'sum', field: AMOUNT },
      ],
    }),
    block('report.export', { formats: ['pdf', 'xlsx'] }),
  ]);

/** A list and no total: the loader takes its refused read for an empty table and ends no build. */
const LIST_ONLY_PAGE = newId();
const listOnlyPage = () =>
  reportPage(LIST_ONLY_PAGE, 'x_report_list_only', 'List only', [
    block('report.list', {
      typeId: DEAL,
      title: { en: 'Rows' },
      sort: [{ field: NAME, dir: 'asc' }],
      columns: [NAME, AMOUNT, PROBABILITY],
    }),
    block('report.export', { formats: ['pdf', 'xlsx'] }),
  ]);

const stubEnv = reportEnv();
const seedActor = { userId: null, staffId: null, requestId: 'report-reporting-seed' };
let ws: PrintWorkspace;

const withCopy = (): void => {
  for (const [name, value] of Object.entries(reportingStandInEnv('main', APP))) {
    vi.stubEnv(name, value);
  }
};
const withoutCopy = (): void => {
  for (const name of Object.keys(reportingStandInEnv('main', APP))) vi.stubEnv(name, '');
};
/** The copy answers with the instants of `asOf`, one a read, the last one from then on. */
const copyAsOf = (...asOf: Date[]): void => {
  let at = 0;
  const probe = () => {
    // Asked again for each read (the state is otherwise kept 10 s).
    setReportingProbeForTests(probe);
    const given = asOf[Math.min(at, asOf.length - 1)] as Date;
    at += 1;
    return { usable: true, lagSeconds: 60, asOf: given };
  };
  setReportingProbeForTests(probe);
};
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

interface File {
  /** The HTML of a PDF; the bytes of a spreadsheet as text. */
  raw: string;
  sheets: ReadSheet[];
  notices: BuildNotice[];
}
type Asked = ReportRequest & { format: OutputFormat };

/**
 * The export of a new output of `userId`; the seam then holds what it did. With `now` null the
 * export is given no instant.
 */
async function exported(
  userId: string,
  request: Asked,
  deadlineMs?: number,
  now: Date | null = NOW,
): Promise<File> {
  const row = await requestReport(ws, userId, request);
  const before = readFakePdfs().length;
  seam.runs = [];
  seam.own = [];
  seam.totals = [];
  seam.writes = [];
  seam.asked = { handle: 0, copy: 0, own: 0 };
  seam.nows = [];
  seam.policies = [];
  seam.statements = 0;
  seam.startedAt = Date.now();
  const result = await exportReport(ws.db, { outputId: row.id, now: now ?? undefined, deadlineMs });
  if (request.format === 'pdf') {
    const [made] = readFakePdfs().slice(before);
    return { raw: made?.html ?? '', sheets: [], notices: result.notices };
  }
  const raw = Buffer.from(result.bytes).toString('latin1');
  return { raw, sheets: readXlsx(result.bytes).sheets, notices: result.notices };
}

/** Today's file: built with the person's export access on the database itself, no other option. */
async function todays(userId: string, request: Asked): Promise<File> {
  const person = await accessOf(ws, userId);
  const actor = { userId, staffId: null, requestId: `report-todays-${newId()}` };
  const exporting = exportAccess(ws.db, person.access, actor);
  const built = await buildPrint({
    access: { ...person.access, policy: exporting.policy },
    store: exporting.store,
    db: ws.db,
    tenantId: ws.tenantId,
    userId,
    pageId: request.pageId ?? REPORTS.main,
    vars: request.vars ?? {},
    lang: request.lang ?? 'en',
    timeZone: request.timeZone ?? 'UTC',
    root: 'report',
    format: request.format,
    now: NOW,
  });
  if (request.format === 'pdf') {
    return { raw: built.document?.html ?? '', sheets: [], notices: built.notices };
  }
  const bytes = buildXlsx(built.sheets ?? []);
  return {
    raw: Buffer.from(bytes).toString('latin1'),
    sheets: readXlsx(bytes).sheets,
    notices: built.notices,
  };
}

const LINE = 'Data as of';
const textOf = (file: File): string =>
  file.sheets.length > 0 ? JSON.stringify(cellsOf(file.sheets)) : file.raw;
const cellsOf = (sheets: ReadSheet[]) =>
  sheets.map((s) => ({
    name: s.name,
    rows: [...s.rows.entries()].map(([r, cells]) => [r, ...cells.entries()]),
  }));

/** The time the line of `file` says, and the file without it (null: no line). */
function split(file: File, format: OutputFormat): { time: string; rest: unknown } | null {
  if (format === 'pdf') {
    // The first node of the body: one table of one label and one value.
    const line =
      /(<body><div[^>]*>)<table[^>]*><tbody><tr[^>]*><th[^>]*>Data as of<\/th><td[^>]*>([^<]*)<\/td><\/tr><\/tbody><\/table>/;
    const found = line.exec(file.raw);
    if (!found) return null;
    return { time: found[2] ?? '', rest: file.raw.replace(line, '$1') };
  }
  const [first, ...others] = file.sheets;
  const last = [...(first?.rows.entries() ?? [])].at(-1);
  if (!first || !last || last[1].get('A')?.v !== LINE) return null;
  expect(first.name).toBe('Parameters');
  expect(last[1].get('B')?.t).toBe('s');
  expect(last[1].size).toBe(2);
  const rows = new Map([...first.rows].filter(([r]) => r !== last[0]));
  // Made for the line alone: only its header is left.
  const kept = rows.size > 1 ? [{ ...first, rows }, ...others] : others;
  return { time: last[1].get('B')?.v ?? '', rest: cellsOf(kept) };
}
const wholeOf = (file: File, format: OutputFormat): unknown =>
  format === 'pdf' ? file.raw : cellsOf(file.sheets);

/** `file` is `plain` and one line more, which says `asOf`. */
function expectOnlyTheLine(file: File, plain: File, request: Asked, asOf: number): void {
  expect(textOf(plain)).not.toContain(LINE);
  expect(textOf(file).split(LINE)).toHaveLength(2);
  const parts = split(file, request.format);
  expect(parts?.time).toBe(
    formatDateTime(new Date(asOf).toISOString(), request.lang ?? 'en', request.timeZone ?? 'UTC'),
  );
  expect(parts?.rest).toEqual(wholeOf(plain, request.format));
  expect(file.notices).toEqual(plain.notices);
}
/** `file` is exactly `plain`: no line, no additional sheet, the same bytes. */
function expectTheSame(file: File, plain: File): void {
  expect(textOf(file)).not.toContain(LINE);
  expect(file.sheets.map((s) => s.name)).toEqual(plain.sheets.map((s) => s.name));
  expect(file.raw).toBe(plain.raw);
  expect(file.notices).toEqual(plain.notices);
}
const earliestAnswer = () => Math.min(...seam.runs.filter((r) => r.ok).map((r) => r.asOf));
/** Every record read ran on the stand-in, and no store on the database itself was asked. */
const expectAllOnCopy = () => {
  expect(seam.runs.length).toBeGreaterThan(0);
  for (const run of seam.runs) expect(run).toMatchObject({ app: APP, source: 'reporting' });
  expect(seam.own).toEqual([]);
};

// ---------- stored totals ----------

/** Switches `totals.rollups` of the tenant. */
const storedTotals = (on: boolean) =>
  on
    ? grantFeatures(ws.tenantId, [TOTALS_ROLLUPS_FEATURE])
    : setFeatures(ws.tenantId, { [TOTALS_ROLLUPS_FEATURE]: false });

/** One live rollup of the deals with two dimensions, and nothing pending. */
async function buildRollup(): Promise<void> {
  const { access } = await accessOf(ws, ws.members.admin.userId);
  const deal = access.schema.types.find((t) => t.id === DEAL);
  if (!deal) throw new Error('no deals');
  const def = definition(deal, { dims: [OWNER, STAGE], measures: [AMOUNT, PROBABILITY] });
  const id = await startRollup(ws.db, def);
  await buildAll(ws.db, id, deal);
  await horizonPast(ws.db);
  await runPass(ws.db, id, deal);
}

const FIGURES = 'Figures as of ';
/** The times the blocks of `file` say for their figures, and the file without those lines. */
function withoutTimes(file: File, format: OutputFormat): { times: string[]; file: File } {
  const times: string[] = [];
  if (format === 'pdf') {
    const line = new RegExp(`<([a-z]+)[^>]*>${FIGURES}([^<]*)</\\1>`, 'g');
    const raw = file.raw.replace(line, (_all, _tag, time: string) => {
      times.push(time);
      return '';
    });
    return { times, file: { ...file, raw } };
  }
  const sheets = file.sheets.map((sheet) => {
    const rows = [...sheet.rows].filter(([, cells]) => {
      const text = cells.get('A')?.v ?? '';
      if (!text.startsWith(FIGURES)) return true;
      times.push(text.slice(FIGURES.length));
      return false;
    });
    return { ...sheet, rows: new Map(rows) };
  });
  return { times, file: { ...file, sheets } };
}
const minuteOf = (at: Date | number) => formatDateTime(new Date(at).toISOString(), 'en', 'UTC');

/**
 * `file` has the figures of `live` (made with the feature off), a time of its figures in each of
 * the two tables, all among `times`, and says "Data as of" `data`, or nothing of it.
 */
function expectStored(
  file: File,
  live: File,
  format: OutputFormat,
  { times, data }: { times: string[]; data: string | null },
): void {
  expect(textOf(live)).not.toContain(FIGURES);
  const own = withoutTimes(file, format);
  expect(own.times).toHaveLength(2);
  for (const time of own.times) expect(times).toContain(time);
  expect(textOf(own.file)).not.toContain(FIGURES);
  const [stored, plain] = [split(own.file, format), split(live, format)];
  expect(stored?.time ?? null).toBe(data);
  if (data === null) expect(textOf(file)).not.toContain(LINE);
  expect(stored?.rest ?? wholeOf(own.file, format)).toEqual(plain?.rest ?? wholeOf(live, format));
  expect(file.notices).toEqual(live.notices);
}

/** The lines of text in a PDF of the fake renderer (`fakePdf` of ../../src/adapters/pdf.ts). */
function pdfLines(bytes: Uint8Array): string[] {
  const file = Buffer.from(bytes);
  const from = file.indexOf('stream\n') + 'stream\n'.length;
  const content = inflateSync(file.subarray(from)).toString('latin1');
  return [...content.matchAll(/<([0-9a-f]*)> Tj/g)].map((m) =>
    Buffer.from(m[1] ?? '', 'hex').toString('latin1'),
  );
}

/** The file `m` downloads: asked for by `reports.export`, made by its job. */
async function downloaded(m: Member, pageId: string, format: OutputFormat): Promise<File> {
  const client = testApp().as(m.session, ws.host);
  const input = { pageId, vars: {}, format, lang: 'en', timeZone: 'UTC' };
  const asked = await client.call('reports.export', input);
  expect(asked.status, JSON.stringify(asked.data)).toBe(200);
  const { outputId } = asked.data as { outputId: string };
  const before = readFakePdfs().length;
  seam.runs = [];
  seam.own = [];
  seam.totals = [];
  seam.writes = [];
  const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  expect(ran.filter((r) => r.job === `reports.export.${format}`).map((r) => r.outcome)).toEqual([
    'done',
  ]);
  const link = await client.call('print.outputDownload', { outputId });
  expect(link.status, JSON.stringify(link.data)).toBe(200);
  const got = await client.get((link.data as { url: string }).url);
  expect(got.status).toBe(200);
  const bytes = new Uint8Array(await got.arrayBuffer());
  if (format === 'xlsx') {
    const raw = Buffer.from(bytes).toString('latin1');
    return { raw, sheets: readXlsx(bytes).sheets, notices: [] };
  }
  const [made, ...more] = readFakePdfs().slice(before);
  expect(more).toEqual([]);
  // The HTML is that of the file downloaded: what it says of its times is in the PDF.
  const raw = made?.html ?? '';
  const said = (text: string) => text.split(FIGURES).length - 1;
  expect(said(pdfLines(bytes).join('\n'))).toBe(said(raw));
  return { raw, sheets: [], notices: [] };
}

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await exportWorkspace([
    dealField(AGAIN, 'x_amount_again', { type: 'money', computed: { formula: 'amount' } }),
    conditionalRole,
    exportWonRole,
    exportNoneRole,
    hiddenPage(),
    listPage(),
    listOnlyPage(),
    leadsRole,
    storedPage(),
  ]);
  const admin = await accessOf(ws, ws.members.admin.userId);
  const deals: [string, string, number, number, string][] = [
    ['Alpha', 'lead', 123450, 40, `${year}-06-15`],
    ['Beta', 'won', 10000, 75, `${year}-02-10`],
    ['Gamma', 'lead', 55500, 60, '2020-03-10'],
  ];
  for (const [name, stage, amount, probability, close] of deals) {
    await admin.store.create(DEAL, {
      values: {
        [NAME]: `${MARK} ${name}`,
        [STAGE]: stage,
        [AMOUNT]: { amount, currency: 'EUR' },
        [PROBABILITY]: probability,
        [CLOSE]: close,
        [OWNER]: ws.members.sales.userId,
      },
    });
  }
  await setUserRoles(ws.db, seedActor, ws.mover.userId, [CONDITIONAL_ROLE]);
  // The jobs of the setup (the records' events) run before the cases.
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  await buildRollup();
}, 240_000);

beforeEach(() => {
  stubEnv();
  withoutCopy();
  seam.refuse = null;
  seam.namesBusy = false;
  seam.overLimit = 0;
  seam.conflicts = 0;
});
afterEach(async () => {
  await storedTotals(false);
  // No change of any case ran through the copy.
  for (const write of seam.writes) {
    expect(write.app).not.toBe(APP);
    expect(write.copy).toBe(false);
  }
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  await endReportingPools();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

describe.each(FORMATS)('a report export on the reporting copy: %s', (format) => {
  const admin = () => ws.members.admin.userId;

  it.each([
    ['with parameters', REPORTS.main],
    ['without parameters', REPORTS.zone],
  ])(
    'copy-equal: the file (%s) has the figures, rows and notices of the one without a copy and one line more; every record read ran on the copy, no write did',
    async (_what, pageId) => {
      const asked: Asked = { format, pageId };
      const plain = await todays(admin(), asked);
      withCopy();
      const file = await exported(admin(), asked);
      expectAllOnCopy();
      expect(seam.writes).toEqual([]);
      expectOnlyTheLine(file, plain, asked, earliestAnswer());
      if (pageId === REPORTS.main) expect(textOf(file)).toContain(`${MARK} Alpha`);
    },
  );

  it('copy-none: without a reporting variable the file is exactly the one of today: no line, no additional sheet', async () => {
    for (const pageId of [REPORTS.main, REPORTS.zone]) {
      const asked: Asked = { format, pageId };
      const plain = await todays(admin(), asked);
      expectTheSame(await exported(admin(), asked), plain);
      expect(seam.runs.length).toBeGreaterThan(0);
      for (const run of seam.runs) expect(run.source).toBe('main');
      if (format === 'xlsx' && pageId === REPORTS.zone) {
        expect(plain.sheets.map((s) => s.name)).toEqual(['Created']);
      }
    }
  });

  it.each(['lag', 'error'] as const)(
    'copy-unusable: the copy says %s: the export succeeds with exactly the file of today',
    async (reason) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      withCopy();
      setReportingProbeForTests(() => ({
        usable: false,
        lagSeconds: reason === 'lag' ? 900 : null,
        asOf: minutesAgo(15),
        reason,
      }));
      const plain = await todays(admin(), { format });
      expectTheSame(await exported(admin(), { format }), plain);
      expect(seam.runs.length).toBeGreaterThan(0);
      for (const run of seam.runs) {
        expect(run.source).toBe('main');
        expect(run.app).not.toBe(APP);
      }
    },
  );

  it('copy-rerun: every read cancelled on the copy and run again on the database itself: exactly the file of today, no line', async () => {
    const plain = await todays(admin(), { format });
    withCopy();
    copyAsOf(minutesAgo(5));
    seam.conflicts = Number.POSITIVE_INFINITY;
    expectTheSame(await exported(admin(), { format }), plain);
    const [cancelled, answered] = [false, true].map((ok) => seam.runs.filter((r) => r.ok === ok));
    expect(cancelled?.length).toBeGreaterThan(1);
    expect(answered).toHaveLength(cancelled?.length ?? 0);
    for (const run of cancelled ?? []) expect(run.source).toBe('reporting');
    for (const run of answered ?? []) expect(run.source).toBe('main');
  });

  it('copy-rerun: only the first read cancelled: the line, with the earliest time of the runs that gave a result', async () => {
    const plain = await todays(admin(), { format });
    withCopy();
    // The cancelled run is the oldest of all: it must not count.
    copyAsOf(minutesAgo(50), minutesAgo(10), minutesAgo(30), minutesAgo(20));
    seam.conflicts = 1;
    const file = await exported(admin(), { format });
    expect(seam.runs.slice(0, 2)).toMatchObject([
      { ok: false, source: 'reporting', asOf: minutesAgo(50).getTime() },
      { ok: true, source: 'main' },
    ]);
    expect(earliestAnswer()).toBe(minutesAgo(30).getTime());
    expectOnlyTheLine(file, plain, { format }, minutesAgo(30).getTime());
  });

  it.each([
    ['a computed field', 'field', READS],
    ['an index', 'index', READS],
    ['a computed field, only the list', 'field', ['list']],
    ['an index, only the totals', 'index', ['totals']],
  ] as const)(
    'copy-preparing: the copy says that %s is still being prepared: the file of the database itself, no line, no notice',
    async (_what, how, reads) => {
      const plain = await todays(admin(), { format });
      withCopy();
      seam.refuse = { by: 'copy', reads, how };
      const file = await exported(admin(), { format });
      expectTheSame(file, plain);
      const keys = file.notices.map((n) => n.key);
      expect(keys).not.toContain('reports:notice.refused');
      expect(keys).not.toContain('reports:notice.tooSlow');
      // The copy was asked, and the whole document then read on the database itself.
      expect(seam.runs.some((r) => r.source === 'reporting')).toBe(true);
      expect(seam.own).toEqual(expect.arrayContaining(['list', 'totals']));
      // Nothing is read on the copy after its refusal.
      expect(seam.runs.filter((r) => !r.ok)).toHaveLength(1);
      expect(seam.runs.at(-1)?.ok).toBe(false);
    },
  );

  it('copy-preparing: any other refusal of the copy stays as it was: an empty block with its notice, read once', async () => {
    withCopy();
    seam.refuse = { by: 'copy', reads: ['list'], how: 'slow' };
    const file = await exported(admin(), { format });
    expect(file.notices).toContainEqual({ key: 'reports:notice.tooSlow', count: 1 });
    expect(textOf(file)).toContain(LINE);
    expect(seam.own).toEqual([]);
  });

  it('copy-preparing: without a usable copy the refusal is the last word of the database itself, read once', async () => {
    seam.refuse = { by: 'both', reads: ['list'], how: 'field' };
    const plain = await todays(admin(), { format });
    const file = await exported(admin(), { format });
    expectTheSame(file, plain);
    expect(file.notices).toContainEqual({ key: 'reports:notice.refused', count: 1 });
    expect(seam.own).toEqual([]);
  });

  it('copy-time: the earliest of the changing times of the copy, in the language and the time zone of the row', async () => {
    const asked: Asked = { format, lang: 'de', timeZone: 'Pacific/Kiritimati' };
    const plain = await todays(admin(), asked);
    withCopy();
    const earliest = new Date('2026-01-31T10:30:00.000Z');
    copyAsOf(new Date('2026-01-31T11:45:00.000Z'), earliest, new Date('2026-01-31T12:15:00.000Z'));
    const file = await exported(admin(), asked);
    expect(new Set(seam.runs.map((r) => r.asOf)).size).toBe(3);
    expectOnlyTheLine(file, plain, asked, earliest.getTime());
    // 14 hours ahead of UTC: the next day.
    expect(textOf(file)).toContain('01.02.2026, 00:30');
  });

  it('copy-writes: through the job, the output, its file row and its notification are written on the database itself', async () => {
    withCopy();
    const row = await requestReport(ws, admin(), { format, queue: true });
    seam.runs = [];
    seam.own = [];
    seam.writes = [];
    const ran = await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    expect(ran.filter((r) => r.job === `reports.export.${format}`).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expectAllOnCopy();
    // The claim and the final commit of the export, at least.
    expect(seam.writes.length).toBeGreaterThanOrEqual(2);
    for (const write of seam.writes) {
      expect(write.app).not.toBe(APP);
      expect(write.copy).toBe(false);
    }
    const done = await readOutput(ws.db, row.id);
    expect(done).toMatchObject({ state: 'done', error: null });
    const fileId = done?.fileId as string;
    expect(await fileRowOf(ws, fileId)).toMatchObject({ kind: 'report_export', status: 'clean' });
    const told = (await notificationsOf(ws, 'report.ready')).filter(
      (n) => (n.subject as { outputId?: string }).outputId === row.id,
    );
    expect(told.map((n) => n.user_id)).toEqual([admin()]);
    const bytes = (await objectStore()?.read({ tenantId: ws.tenantId, fileId })) as Uint8Array;
    if (format === 'xlsx') {
      expect(JSON.stringify(cellsOf(readXlsx(bytes).sheets))).toContain(LINE);
    } else {
      expect(readFakePdfs().at(-1)?.html).toContain(LINE);
    }
  });

  it('copy-roles: roles changed after asking: the file of the roles held when it is made', async () => {
    const sales = ws.members.sales.userId;
    withCopy();
    const row = await requestReport(ws, sales, { format });
    const asSales = await exported(sales, { format });
    expect(textOf(asSales)).toContain(format === 'pdf' ? '1,234.50' : '1234.5');
    await setUserRoles(ws.db, seedActor, sales, [LIMITED_ROLE]);
    resetLoaderCaches();
    try {
      const plain = await todays(sales, { format });
      const before = readFakePdfs().length;
      seam.runs = [];
      seam.own = [];
      const result = await exportReport(ws.db, { outputId: row.id, now: NOW });
      expectAllOnCopy();
      const file: File =
        format === 'pdf'
          ? { raw: readFakePdfs()[before]?.html ?? '', sheets: [], notices: result.notices }
          : { raw: '', sheets: readXlsx(result.bytes).sheets, notices: result.notices };
      expect(textOf(file)).toContain(`${MARK} Alpha`);
      expect(textOf(file)).not.toContain(format === 'pdf' ? '1,234.50' : '1234.5');
      // Nothing says that something is hidden.
      expect(JSON.stringify(file.notices)).not.toContain('notice.hidden');
      expectOnlyTheLine(file, plain, { format }, earliestAnswer());
    } finally {
      await setUserRoles(ws.db, seedActor, sales, [ROLE_IDS.sales]);
      resetLoaderCaches();
    }
  });

  it.each([
    ['a list and totals', LIST_PAGE, 2],
    ['a list alone', LIST_ONLY_PAGE, 1],
    // Each table asks twice: its groups and its row of totals.
    ['totals that are stored', STORED_PAGE, 4],
  ] as const)(
    'export-none: %s of a type the person reads but may not export: no row, no figure, and at most the notice that parts could not be read',
    async (_what, pageId, parts) => {
      const viewer = ws.members.viewer.userId;
      const asked: Asked = { format, pageId };
      const told = [`${MARK} Alpha`, `${MARK} Beta`, `${MARK} Gamma`, 'Lead', 'Won'];
      const figures = format === 'pdf' ? ['1,234.50', '555.00', '1,789.50'] : ['1234.5', '1789.5'];
      const texts = [...told, ...figures];
      await storedTotals(pageId === STORED_PAGE);
      await setUserRoles(ws.db, seedActor, viewer, [EXPORT_NONE_ROLE]);
      resetLoaderCaches();
      try {
        // They read all of it on the screen.
        const { store } = await accessOf(ws, viewer);
        const { rows } = await store.list({ typeId: DEAL });
        expect(rows.filter((r) => r.values[AMOUNT] !== undefined)).toHaveLength(3);
        // The words looked for are those of a file that has the rows.
        const full = textOf(await exported(admin(), asked));
        expect(texts.filter((text) => full.includes(text)).length).toBeGreaterThan(2);
        for (const copy of [false, true]) {
          if (copy) withCopy();
          const file = await exported(viewer, asked);
          const text = textOf(file);
          expect(texts.filter((one) => text.includes(one))).toEqual([]);
          if (format === 'xlsx') {
            const cells = file.sheets.flatMap((s) =>
              [...s.rows.values()].flatMap((r) => [...r.values()]),
            );
            expect(cells.filter((c) => c.t === 'n')).toEqual([]);
          }
          expect(file.notices).toEqual([{ key: 'reports:notice.refused', count: parts }]);
        }
      } finally {
        await setUserRoles(ws.db, seedActor, viewer, [ROLE_IDS.viewer]);
        resetLoaderCaches();
      }
    },
  );

  it('copy-hidden: a hidden measure, a read condition and a computed measure over a hidden field: the same empty columns and rows as without the copy', async () => {
    const asked: Asked = { format, pageId: HIDDEN_PAGE };
    const plain = await todays(ws.mover.userId, asked);
    const full = await todays(admin(), asked);
    withCopy();
    const file = await exported(ws.mover.userId, asked);
    expectAllOnCopy();
    expectOnlyTheLine(file, plain, asked, earliestAnswer());
    const text = textOf(await exported(ws.mover.userId, asked));
    // The rows of the condition only, without the amount and the field computed from it.
    expect(text).not.toContain(`${MARK} Alpha`);
    expect(text).toContain(`${MARK} Beta`);
    expect(text).toContain(`${MARK} Gamma`);
    const amounts = format === 'pdf' ? ['100.00', '555.00'] : ['"100.00"', '"555.00"'];
    for (const amount of amounts) {
      expect(text).not.toContain(amount);
      // Whoever may see them gets each in both columns of the list.
      expect(textOf(full).split(amount).length).toBeGreaterThan(2);
    }
    // Nothing says that something is hidden.
    expect(JSON.stringify(file.notices)).not.toContain('notice.hidden');
  });

  it.each([
    ['read on the copy', null],
    [
      'built again on the database itself after the copy says "still being prepared"',
      { by: 'copy', reads: ['list'], how: 'field' },
    ],
  ] as const)(
    'copy-export: a record the person reads but may not export is in no row and no figure, %s',
    async (_what, refuse) => {
      const { userId } = ws.members.viewer;
      const asked: Asked = { format, pageId: HIDDEN_PAGE };
      /** The sum of the two leads, 1,234.50 and 555.00, which only a file of every deal shows. */
      const leads = format === 'pdf' ? '1,789.50' : '1789.5';
      const full = textOf(await todays(admin(), asked));
      for (const shown of [`${MARK} Alpha`, `${MARK} Gamma`, leads]) expect(full).toContain(shown);
      await setUserRoles(ws.db, seedActor, userId, [EXPORT_WON_ROLE]);
      resetLoaderCaches();
      try {
        // Control: they read all three.
        const reader = await accessOf(ws, userId);
        const read = await reader.store.list({ typeId: DEAL, limit: 200 });
        expect(read.rows.map((r) => r.values[NAME])).toEqual(
          expect.arrayContaining([`${MARK} Alpha`, `${MARK} Beta`, `${MARK} Gamma`]),
        );
        const plain = await todays(userId, asked);
        withCopy();
        seam.refuse = refuse;
        const file = await exported(userId, asked);
        // Every build and its loader go by the export policy, not by what the person may read.
        const actor = { userId, staffId: null, requestId: 'report-export-policy' };
        const { policy } = exportAccess(ws.db, reader.access, actor);
        expect(policy).not.toEqual(reader.access.policy);
        expect(seam.policies).toEqual(refuse ? [policy, policy] : [policy]);
        const text = textOf(file);
        expect(text).toContain(`${MARK} Beta`);
        expect(text).not.toContain(`${MARK} Alpha`);
        expect(text).not.toContain(`${MARK} Gamma`);
        expect(text).not.toContain(leads);
        if (refuse) {
          // The copy was asked first, then the database itself.
          expect(seam.runs.some((r) => r.source === 'reporting')).toBe(true);
          expect(seam.own).toEqual(expect.arrayContaining(['list', 'totals']));
          expectTheSame(file, plain);
        } else {
          expectAllOnCopy();
          expectOnlyTheLine(file, plain, asked, earliestAnswer());
        }
      } finally {
        await setUserRoles(ws.db, seedActor, userId, [ROLE_IDS.viewer]);
        resetLoaderCaches();
      }
    },
  );
});

describe.each(FORMATS)('a report export from stored totals: %s', (format) => {
  const admin = () => ws.members.admin;
  const asked: Asked = { format, pageId: STORED_PAGE };
  /** The sums of the leads, of the won deal and of all. */
  const SUMS = { leads: '1,789.50', won: '100.00', all: '1,889.50' };
  /** Whether `file` shows a sum (with its currency in a PDF) or the name of a group. */
  const shows = (file: File, text: string) =>
    format === 'pdf'
      ? file.raw.includes(/\d/.test(text) ? text : `>${text}<`)
      : file.sheets.some((s) =>
          [...s.rows.values()].some((cells) =>
            [...cells.values()].some((c) =>
              c.t === 'n' ? Number(c.v) === Number(text.replace(',', '')) : c.v === text,
            ),
          ),
        );
  /** The times of the runs that gave a result, as a file says them. */
  const answeredAt = () => seam.runs.filter((r) => r.ok).map((r) => minuteOf(r.asOf));

  it('stored-export: the file downloaded from reports.export has the figures of the one made with the feature off, by one key and by two, and says "Figures as of" and "Data as of"', async () => {
    withCopy();
    const asOf = minutesAgo(3);
    copyAsOf(asOf);
    // Sales reads every deal; the admin has more than 10 unfinished exports of the cases above.
    const { sales } = ws.members;
    const live = await downloaded(sales, STORED_PAGE, format);
    expectAllOnCopy();
    expect(split(live, format)?.time).toBe(minuteOf(asOf));
    for (const sum of Object.values(SUMS)) expect(shows(live, sum), sum).toBe(true);

    await storedTotals(true);
    copyAsOf(asOf);
    const file = await downloaded(sales, STORED_PAGE, format);
    expectAllOnCopy();
    // A stored figure read on the copy is never newer than the copy.
    expectStored(file, live, format, { times: [minuteOf(asOf)], data: minuteOf(asOf) });
  });

  it('stored-no-copy: without a copy the same figures and "Figures as of", no "Data as of"; a store of `exportAccess` without the option stays live', async () => {
    const live = await exported(admin().userId, asked);
    await storedTotals(true);
    const file = await exported(admin().userId, asked);
    expect(new Set(seam.runs.map((r) => r.source))).toEqual(new Set(['main']));
    expectStored(file, live, format, { times: answeredAt(), data: null });
    // Every other caller of `exportAccess` passes no option.
    expectTheSame(await todays(admin().userId, asked), live);
  });

  it.each([
    ['reads the leads only and never sees the amount', LEADS_ROLE, 'Lead', 'Won'],
    ['reads every deal and may export the won ones only', EXPORT_WON_ROLE, 'Won', 'Lead'],
  ])(
    'stored-hidden: a person who %s gets the figures of the live file from stored totals',
    async (_who, role, own, other) => {
      const { userId } = ws.members.viewer;
      withCopy();
      await storedTotals(true);
      // Control: the whole file has the groups and sums of both.
      const whole = await exported(admin().userId, asked);
      for (const text of [own, other, ...Object.values(SUMS)]) {
        expect(shows(whole, text), text).toBe(true);
      }
      await storedTotals(false);
      await setUserRoles(ws.db, seedActor, userId, [role]);
      resetLoaderCaches();
      try {
        const live = await exported(userId, asked);
        await storedTotals(true);
        const file = await exported(userId, asked);
        expectAllOnCopy();
        expectStored(file, live, format, {
          times: answeredAt(),
          data: minuteOf(earliestAnswer()),
        });
        expect(shows(file, own)).toBe(true);
        expect(shows(file, other)).toBe(false);
        expect(shows(file, SUMS.leads)).toBe(false);
        expect(shows(file, SUMS.all)).toBe(false);
        expect(shows(file, SUMS.won)).toBe(role === EXPORT_WON_ROLE);
        // Nothing says that something is hidden, to the role without the amount either.
        expect(JSON.stringify(file.notices)).not.toContain('notice.hidden');
      } finally {
        await setUserRoles(ws.db, seedActor, userId, [ROLE_IDS.viewer]);
        resetLoaderCaches();
      }
    },
  );

  it.each([
    ['reads every deal', 'sales', ROLE_IDS.sales],
    ['reads the leads only and never sees the amount', 'viewer', LEADS_ROLE],
    ['reads every deal and may export the won ones only', 'viewer', EXPORT_WON_ROLE],
  ] as const)(
    'stored-each: for a person who %s, every single total of the file is a stored one, the grouped one and the total row of each table',
    async (_who, name, role) => {
      const { userId } = ws.members[name];
      withCopy();
      await setUserRoles(ws.db, seedActor, userId, [role]);
      resetLoaderCaches();
      try {
        const every = ['', '', `${OWNER},${STAGE}`, STAGE].sort();
        const readBy = () => seam.totals.map((t) => t.by.join()).sort();
        await exported(userId, asked);
        expect(readBy()).toEqual(every);
        expect(seam.totals.filter((t) => t.computedAt !== undefined)).toEqual([]);

        await storedTotals(true);
        await exported(userId, asked);
        expectAllOnCopy();
        expect(readBy()).toEqual(every);
        expect(seam.totals.filter((t) => t.computedAt === undefined)).toEqual([]);
      } finally {
        await setUserRoles(ws.db, seedActor, userId, [ROLE_IDS[name]]);
        resetLoaderCaches();
      }
    },
  );

  it('stored-copy-rerun: read again on the database itself after the copy cancelled it: no "Data as of", and the figures have the time of the second run', async () => {
    const live = await exported(admin().userId, asked);
    withCopy();
    await storedTotals(true);
    const old = minutesAgo(50);
    copyAsOf(old);
    seam.conflicts = Number.POSITIVE_INFINITY;
    const file = await exported(admin().userId, asked);
    const cancelled = seam.runs.filter((r) => !r.ok);
    expect(cancelled.length).toBeGreaterThan(1);
    for (const run of cancelled) {
      expect(run).toMatchObject({ source: 'reporting', asOf: old.getTime() });
    }
    expect(answeredAt()).toHaveLength(cancelled.length);
    expect(answeredAt()).not.toContain(minuteOf(old));
    expectStored(file, live, format, { times: answeredAt(), data: null });
  });

  it('stored-copy-rerun: built again on the database itself after the copy says "still being prepared": from stored totals too, no "Data as of"', async () => {
    const live = await exported(admin().userId, asked);
    withCopy();
    await storedTotals(true);
    const old = minutesAgo(50);
    copyAsOf(old);
    seam.refuse = { by: 'copy', reads: ['totals'], how: 'field' };
    const from = Date.now();
    const file = await exported(admin().userId, asked);
    expect(seam.runs.some((r) => r.source === 'reporting')).toBe(true);
    expect(seam.own).toContain('totals');
    expectStored(file, live, format, {
      times: [minuteOf(from), minuteOf(Date.now())],
      data: null,
    });
  });
});

// ---------- TS9CS05c: the copy never costs an export its file ----------

/** The time of an export of these cases: its part on the copy is a third of it. */
const EXPORT_MS = 7_500;
/** The limit of a case: its exports, and the reads it holds. */
const CASE_MS = 40_000;
const later = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, Math.max(0, ms)));
/** Until `ms` after the export under test began. */
const untilExportAt = (ms: number) => later(seam.startedAt + ms - Date.now());

/** A promise and what resolves it. */
function latch<T>(): { promise: Promise<T>; open: (value: T) => void } {
  let open: (value: T) => void = () => {};
  const promise = new Promise<T>((resolve) => {
    open = resolve;
  });
  return { promise, open };
}

/**
 * `run` with the reads of `specs` held; every one is let go and has ended when this returns,
 * whatever `run` did, and nothing was rejected unhandled meanwhile.
 */
async function holding<T>(specs: HoldSpec[], run: (...holds: Hold[]) => Promise<T>): Promise<T> {
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on('unhandledRejection', onUnhandled);
  // The worker's limit: the one of a test process would end a transaction held inside.
  vi.stubEnv('TENANT_TX_LIMIT_MS', '30000');
  const holds = specs.map((spec): Hold => {
    const arrived = latch<void>();
    const gate = latch<unknown>();
    const settled = latch<void>();
    return {
      ...spec,
      taken: false,
      arrived: arrived.promise,
      arrive: arrived.open,
      gate: gate.promise,
      letGo: gate.open,
      settled: settled.promise,
      settle: settled.open,
    };
  });
  seam.holds = holds;
  try {
    return await run(...holds);
  } finally {
    for (const hold of holds) hold.letGo();
    await Promise.all(holds.filter((h) => h.taken).map((h) => h.settled));
    seam.holds = [];
    // What waits for the end of a read has run.
    await later(20);
    process.off('unhandledRejection', onUnhandled);
    expect(unhandled).toEqual([]);
  }
}

describe('a report export and a copy that is slow, hung or late: xlsx', () => {
  const admin = () => ws.members.admin.userId;
  const asked: Asked = { format: 'xlsx', pageId: LIST_PAGE };
  const lostConnection = () => Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });

  it(
    'copy-late-refusal: the copy says "still being prepared" at its last read, 50 ms before the deadline: the file of the database itself, no line',
    async () => {
      const main: Asked = { format: 'xlsx' };
      const plain = await todays(admin(), main);
      withCopy();
      await exported(admin(), main);
      const last = seam.runs.length;
      expect(last).toBeGreaterThan(3);
      const { FieldNotReadyError } = await import('@erp/records');
      const file = await holding(
        [
          { on: 'copy', at: 'inside', nth: last },
          { on: 'own', at: 'inside', nth: last },
        ],
        async (read, second) => {
          let ended = false;
          const making = exported(admin(), main, EXPORT_MS).finally(() => {
            ended = true;
          });
          // Awaited below; an early failure is no unhandled rejection meanwhile.
          making.catch(() => {});
          await read.arrived;
          await untilExportAt(EXPORT_MS - 50);
          // The second build is at its last read when the refusal comes: begun only now, it would
          // have had 50 ms for all of them.
          expect(second.taken).toBe(true);
          expect(ended).toBe(false);
          // The export's clock stands at 50 ms before its deadline from here on, so that a loaded
          // machine does not take from the second build what is left of its time.
          const clock = vi.spyOn(Date, 'now').mockReturnValue(seam.startedAt + EXPORT_MS - 50);
          try {
            read.letGo(new FieldNotReadyError(NAME));
            await read.settled;
            // The build of the copy ends on its refusal, and that ends no export.
            await later(50);
            expect(ended).toBe(false);
            second.letGo();
            return await making;
          } finally {
            clock.mockRestore();
          }
        },
      );
      expect(seam.runs.some((r) => r.source === 'reporting' && r.ok)).toBe(true);
      expectTheSame(file, plain);
    },
    CASE_MS,
  );

  it(
    'copy-refused-late: the copy says "still being prepared" at its last read about half way, while the second build is held: the file of the database itself, no line',
    async () => {
      const plain = await todays(admin(), asked);
      withCopy();
      await exported(admin(), asked);
      const last = seam.runs.length;
      expect(last).toBeGreaterThan(1);
      const { FieldNotReadyError } = await import('@erp/records');
      const file = await holding(
        [
          { on: 'copy', at: 'inside', nth: last },
          { on: 'own', at: 'inside', nth: 1 },
        ],
        async (read, second) => {
          let ended = false;
          const making = exported(admin(), asked, EXPORT_MS).finally(() => {
            ended = true;
          });
          making.catch(() => {});
          await Promise.all([read.arrived, second.arrived]);
          await untilExportAt(EXPORT_MS / 2);
          read.letGo(new FieldNotReadyError(NAME));
          await read.settled;
          // The build of the copy has ended on its refusal; the export waits for the second one.
          await later(200);
          expect(ended).toBe(false);
          expect(Date.now() - seam.startedAt).toBeLessThan(EXPORT_MS);
          second.letGo();
          return making;
        },
      );
      // Every read of the copy before the refused one gave its result.
      expect(seam.runs).toHaveLength(last - 1);
      for (const run of seam.runs) expect(run).toMatchObject({ source: 'reporting', ok: true });
      expect(seam.own).toEqual(expect.arrayContaining(['list', 'totals']));
      expectTheSame(file, plain);
    },
    CASE_MS,
  );

  it.each([
    ['inside its transaction', 'inside'],
    ['before its transaction', 'before'],
  ] as const)(
    'copy-slow: a read of the copy held %s outlasts the time of the export: the file of the database itself, no line, within the time',
    async (_where, at) => {
      const plain = await todays(admin(), asked);
      withCopy();
      const nth = at === 'inside' ? 2 : 1;
      await holding([{ on: 'copy', at, nth }], async (read) => {
        void read.arrived.then(() => untilExportAt(EXPORT_MS + 500)).then(() => read.letGo());
        const file = await exported(admin(), asked, EXPORT_MS);
        expect(Date.now() - seam.startedAt).toBeLessThan(EXPORT_MS);
        expect(read.taken).toBe(true);
        expectTheSame(file, plain);
        expect(seam.own).toEqual(expect.arrayContaining(['list', 'totals']));
      });
    },
    CASE_MS,
  );

  it(
    'copy-little-slow: a read of the copy ends after its part, while the second build is held: the file is the one of the copy, whole, with the line',
    async () => {
      const plain = await todays(admin(), asked);
      withCopy();
      const asOf = minutesAgo(5);
      copyAsOf(asOf);
      await holding(
        [
          { on: 'copy', at: 'inside', nth: 1 },
          { on: 'own', at: 'inside', nth: 1 },
        ],
        async (read, second) => {
          void second.arrived.then(() => read.letGo());
          const file = await exported(admin(), asked, EXPORT_MS);
          const took = Date.now() - seam.startedAt;
          // Longer than the part of the copy, and the second build was under way.
          expect(took).toBeGreaterThan(EXPORT_MS / 3 - 50);
          expect(took).toBeLessThan(EXPORT_MS);
          expect(second.taken).toBe(true);
          expect(seam.own).toEqual(['list']);
          for (const run of seam.runs) {
            expect(run).toMatchObject({ app: APP, source: 'reporting', ok: true });
          }
          expectOnlyTheLine(file, plain, asked, asOf.getTime());
        },
      );
      // The build given up asked nothing more once its read was let go.
      expect(seam.own).toEqual(['list']);
    },
    CASE_MS,
  );

  it.each([
    ['held inside its transaction, goes on', 'inside', undefined],
    ['held inside its transaction, loses its connection', 'inside', lostConnection],
    ['held before its transaction, goes on', 'before', undefined],
  ] as const)(
    'copy-given-up: the read that was given up, %s: no statement more; until it has ended the next export asks no copy',
    async (_what, at, failure) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const plain = await todays(admin(), asked);
      withCopy();
      await holding([{ on: 'copy', at, nth: 1 }], async (read) => {
        expectTheSame(await exported(admin(), asked, EXPORT_MS), plain);
        const once = [...seam.own];
        expect(read.taken).toBe(true);

        // While it is held: no read of the copy, no check of it, one build, no wait for the part.
        let checks = 0;
        setReportingProbeForTests(() => {
          checks += 1;
          return { usable: true, lagSeconds: 0, asOf: new Date() };
        });
        const next = await exported(admin(), asked, EXPORT_MS);
        expect(Date.now() - seam.startedAt).toBeLessThan(EXPORT_MS / 3);
        expectTheSame(next, plain);
        expect(seam.asked.handle).toBe(0);
        expect(checks).toBe(0);
        expect(seam.own).toEqual(once);

        seam.runs = [];
        const before = seam.statements;
        read.letGo(failure?.());
        await read.settled;
        await later(50);
        expect(seam.statements).toBe(before);
        expect(seam.runs).toEqual([]);
        expect(seam.own).toEqual(once);
      });
      // It has ended: the copy is read again.
      setReportingProbeForTests(null);
      const file = await exported(admin(), asked);
      expectAllOnCopy();
      expectOnlyTheLine(file, plain, asked, earliestAnswer());
    },
    CASE_MS,
  );

  /** `run` while the tenant has one place for its database work, and waits 300 ms for it. */
  async function withOnePlace(run: () => Promise<void>): Promise<void> {
    setTenantWorkWaitMs(300);
    setTenantWorkLimit(ws.tenantId, { max: 1, enforce: true });
    try {
      await run();
    } finally {
      setTenantWorkLimit(ws.tenantId, { max: 4, enforce: false });
      setTenantWorkWaitMs(null);
    }
  }

  /**
   * A total that is refused ends its build by itself; after a refused list alone the build gives a
   * document with an empty table, which only the export's own check keeps out of the file.
   */
  const CAPPED: [string, Asked][] = [
    ['a list and a total', asked],
    ['a list only', { format: 'xlsx', pageId: LIST_ONLY_PAGE }],
  ];

  it.each(CAPPED)(
    'copy-cap: %s: a read of the copy keeps the one place of the tenant: the export fails with TenantBusyError at its deadline, never a file with an empty table',
    async (_what, capped) => {
      withCopy();
      await withOnePlace(() =>
        holding([{ on: 'copy', at: 'inside', nth: 1 }], async (read) => {
          await expect(exported(admin(), capped, EXPORT_MS)).rejects.toBeInstanceOf(
            TenantBusyError,
          );
          const took = Date.now() - seam.startedAt;
          expect(read.taken).toBe(true);
          expect(took).toBeGreaterThan(EXPORT_MS - 50);
          expect(took).toBeLessThan(EXPORT_MS + 1_500);
          // Refused at its list, the second build asked nothing more.
          expect(seam.own).toEqual(['list']);
        }),
      );
    },
    CASE_MS,
  );

  it.each(CAPPED)(
    'copy-cap: %s: the second build keeps the one place, so the list of the copy is refused: the build of the copy gives no document, the file is the one of the database itself',
    async (_what, capped) => {
      const plain = await todays(admin(), capped);
      withCopy();
      await withOnePlace(() =>
        holding(
          [
            { on: 'copy', at: 'before', nth: 1 },
            { on: 'own', at: 'inside', nth: 1 },
          ],
          async (read, second) => {
            void second.arrived.then(async () => {
              read.letGo();
              // Refused after its wait: the build of the copy has then ended.
              await read.settled;
              await later(200);
              second.letGo();
            });
            const file = await exported(admin(), capped, EXPORT_MS);
            expect(seam.runs).toEqual([]);
            expectTheSame(file, plain);
          },
        ),
      );
    },
    CASE_MS,
  );

  it.each(CAPPED)(
    'copy-cap: %s: while a read that was given up is held, an export whose list the cap refuses fails with TenantBusyError, never a file with an empty table',
    async (_what, capped) => {
      const plain = await todays(admin(), capped);
      withCopy();
      await holding([{ on: 'copy', at: 'inside', nth: 1 }], async () => {
        expectTheSame(await exported(admin(), capped, EXPORT_MS), plain);
        seam.refuse = { by: 'both', reads: ['list'], how: 'busy' };
        await expect(exported(admin(), capped, EXPORT_MS)).rejects.toBeInstanceOf(TenantBusyError);
        expect(seam.asked.handle).toBe(0);
        expect(seam.own).toEqual(['list']);
      });
    },
    CASE_MS,
  );

  it.each([
    ['is over a limit of paper', 2, EXPORT_MS / 2],
    ['ends at the deadline without a document', 0, EXPORT_MS + 100],
  ] as const)(
    'copy-cap-last-word: the list of the copy is refused by the work limit and the second build %s: the export fails with its error, report_too_large, which no other try would change',
    async (_what, overLimit, secondGoesOnAt) => {
      withCopy();
      seam.overLimit = overLimit;
      await withOnePlace(() =>
        holding(
          [
            { on: 'copy', at: 'before', nth: 1 },
            { on: 'own', at: 'inside', nth: 1 },
          ],
          async (read, second) => {
            void second.arrived.then(async () => {
              read.letGo();
              // Refused after its wait: the build of the copy has then ended.
              await read.settled;
              await untilExportAt(secondGoesOnAt);
              second.letGo();
            });
            await expect(exported(admin(), asked, EXPORT_MS)).rejects.toMatchObject({
              name: 'ReportExportError',
              code: 'report_too_large',
            });
            // The copy gave nothing, refused at its first read; the second build was not refused.
            expect(second.taken).toBe(true);
            expect(seam.asked.copy).toBe(1);
            expect(seam.runs).toEqual([]);
            expect(seam.nows).toHaveLength(2);
          },
        ),
      );
    },
    CASE_MS,
  );

  /** A read of the tenant that belongs to no export and keeps its place until it is let go. */
  async function otherRead(): Promise<{ letGo: () => void; ended: Promise<void> }> {
    const inside = latch<void>();
    const gate = latch<void>();
    const ended = ws.db.read(async () => {
      inside.open();
      await gate.promise;
    });
    await Promise.race([inside.promise, ended]);
    return { letGo: () => gate.open(), ended };
  }

  it.each([
    ['on the copy', withCopy, 'reporting'],
    ['without a copy', withoutCopy, 'main'],
  ] as const)(
    'copy-cap-other: %s: another read of the tenant keeps its one place while the list of the export is asked: the export fails with TenantBusyError, built once, never a file with an empty table',
    async (_where, copy, source) => {
      const listOnly: Asked = { format: 'xlsx', pageId: LIST_ONLY_PAGE };
      const plain = await todays(admin(), listOnly);
      expect(textOf(plain)).toContain(`${MARK} Alpha`);
      copy();
      await withOnePlace(() =>
        holding([{ on: 'copy', at: 'before', nth: 1 }], async (read) => {
          let other: Awaited<ReturnType<typeof otherRead>> | undefined;
          try {
            const making = exported(admin(), listOnly, EXPORT_MS);
            making.catch(() => {});
            // The export has read its output row and its person; now it asks its list.
            await read.arrived;
            other = await otherRead();
            read.letGo();
            await expect(making).rejects.toBeInstanceOf(TenantBusyError);
            // Refused before the part of the copy ended: no second build, nothing asked again.
            expect(Date.now() - seam.startedAt).toBeLessThan(EXPORT_MS / 3);
            expect(seam.asked).toEqual({ handle: 1, copy: 1, own: 0 });
            expect(seam.runs).toEqual([]);
            expect(seam.own).toEqual([]);
          } finally {
            other?.letGo();
            await other?.ended;
          }
        }),
      );
      // The place is free again: the next try gives the file.
      const file = await exported(admin(), listOnly, EXPORT_MS);
      expect(new Set(seam.runs.map((r) => r.source))).toEqual(new Set([source]));
      expect(textOf(file)).toContain(`${MARK} Alpha`);
    },
    CASE_MS,
  );

  it('copy-cap-other: the copy says "still being prepared" and the names of companies, read without the store, are then refused by the work limit: TenantBusyError, no second build', async () => {
    withCopy();
    seam.refuse = { by: 'copy', reads: ['list'], how: 'field' };
    seam.namesBusy = true;
    const listOnly: Asked = { format: 'xlsx', pageId: LIST_ONLY_PAGE };
    await expect(exported(admin(), listOnly, EXPORT_MS)).rejects.toBeInstanceOf(TenantBusyError);
    expect(seam.nows).toHaveLength(1);
    expect(seam.own).toEqual([]);
  });

  it(
    'one-now: without an instant of its own the export gives both builds the same one, that of its start',
    async () => {
      withCopy();
      await holding([{ on: 'copy', at: 'inside', nth: 1 }], async (read) => {
        const from = Date.now();
        await exported(admin(), asked, EXPORT_MS, null);
        expect(read.taken).toBe(true);
        // The build on the copy, and the one on the database itself when its part had ended.
        expect(seam.own).toEqual(expect.arrayContaining(['list', 'totals']));
        expect(seam.nows).toHaveLength(2);
        const [first, second] = seam.nows.map((now) => now?.getTime());
        expect(first).toBeDefined();
        expect(second).toBe(first);
        // Taken when the export started, not when a build did.
        const at = first as number;
        expect(at).toBeGreaterThanOrEqual(from);
        expect(at).toBeLessThan(from + EXPORT_MS / 3);
      });
    },
    CASE_MS,
  );

  it('own-tenant: a tracked handle of one tenant takes no handle of another tenant for the database itself', () => {
    const copy = getTenantDb(ws.tenantId, undefined, { copy: 'reporting' });
    expect(() => trackingAsOf(copy, getTenantDb(newId()))).toThrow('of another tenant');
    expect(trackingAsOf(copy, ws.db).db.tenantId).toBe(ws.tenantId);
  });

  it('copy-own-error: an unexpected error of the totals on the copy is the error of the export; the database itself is not asked', async () => {
    withCopy();
    seam.refuse = { by: 'copy', reads: ['totals'], how: 'unexpected' };
    await expect(exported(admin(), asked, EXPORT_MS)).rejects.toThrow('an unexpected error');
    expect(Date.now() - seam.startedAt).toBeLessThan(EXPORT_MS / 3);
    expect(seam.runs.some((r) => r.source === 'reporting')).toBe(true);
    expect(seam.own).toEqual([]);
  });

  it.each([
    ['on the copy', withCopy, 'copy', 'reporting'],
    ['without a copy', withoutCopy, 'both', 'main'],
  ] as const)(
    'copy-list-error: %s: an unexpected error of a list is the error of the export, never a file with an empty table that says nothing of it',
    async (_where, copy, by, source) => {
      const listOnly: Asked = { format: 'xlsx', pageId: LIST_ONLY_PAGE };
      copy();
      seam.refuse = { by, reads: ['list'], how: 'unexpected' };
      await expect(exported(admin(), listOnly, EXPORT_MS)).rejects.toThrow('an unexpected error');
      expect(new Set(seam.runs.map((r) => r.source))).toEqual(new Set([source]));
      expect(seam.nows).toHaveLength(1);
      expect(seam.own).toEqual([]);
      // The next try gives the whole file.
      seam.refuse = null;
      expect(textOf(await exported(admin(), listOnly, EXPORT_MS))).toContain(`${MARK} Alpha`);
    },
  );

  const statementTimeout = () =>
    Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' });
  it.each([
    ['without a copy, a list', false, LIST_ONLY_PAGE, statementTimeout],
    ['without a copy, a total', false, STORED_PAGE, () => new TransactionTimeoutError(30_000)],
    [
      'in the second build beside a copy that hangs, a list',
      true,
      LIST_ONLY_PAGE,
      statementTimeout,
    ],
  ] as const)(
    'late-time-limit: %s that a time limit of the database ends after the deadline of the export: report_too_large, as any export past its deadline, not an error that is tried again',
    async (_where, hangs, pageId, failure) => {
      if (hangs) withCopy();
      const specs: HoldSpec[] = [{ on: 'copy', at: 'inside', nth: 1 }];
      if (hangs) specs.push({ on: 'own', at: 'inside', nth: 1 });
      await holding(specs, async (...holds) => {
        const last = holds.at(-1) as Hold;
        void last.arrived
          .then(() => untilExportAt(EXPORT_MS + 100))
          .then(() => last.letGo(failure()));
        await expect(
          exported(admin(), { format: 'xlsx', pageId }, EXPORT_MS),
        ).rejects.toMatchObject({ name: 'ReportExportError', code: 'report_too_large' });
        expect(last.taken).toBe(true);
        expect(seam.nows).toHaveLength(hangs ? 2 : 1);
      });
    },
    CASE_MS,
  );

  it.each([
    ['a time limit of the database before the deadline', 0, statementTimeout, '57014'],
    ['a lost connection after the deadline', EXPORT_MS + 100, lostConnection, 'ECONNRESET'],
  ] as const)(
    'late-time-limit: a list that ends with %s: that error, which is tried again',
    async (_what, at, failure, code) => {
      const listOnly: Asked = { format: 'xlsx', pageId: LIST_ONLY_PAGE };
      await holding([{ on: 'copy', at: 'inside', nth: 1 }], async (read) => {
        void read.arrived.then(() => untilExportAt(at)).then(() => read.letGo(failure()));
        await expect(exported(admin(), listOnly, EXPORT_MS)).rejects.toMatchObject({ code });
        expect(read.taken).toBe(true);
      });
    },
    CASE_MS,
  );

  it.each([
    ['its first read before its transaction', 'before', 1],
    ['a later read inside its transaction', 'inside', 2],
  ] as const)(
    'no-copy-time: without a copy a build that needs more than half of the time has the whole of it and is built once: held %s',
    async (_what, at, nth) => {
      const plain = await todays(admin(), asked);
      await holding([{ on: 'copy', at, nth }], async (read) => {
        void read.arrived.then(() => untilExportAt(EXPORT_MS * 0.6)).then(() => read.letGo());
        const file = await exported(admin(), asked, EXPORT_MS);
        const took = Date.now() - seam.startedAt;
        expect(read.taken).toBe(true);
        expect(took).toBeGreaterThan(EXPORT_MS / 2);
        expect(took).toBeLessThan(EXPORT_MS);
        for (const run of seam.runs) expect(run.source).toBe('main');
        expect(seam.own).toEqual([]);
        expectTheSame(file, plain);
      });
    },
    CASE_MS,
  );

  it('no-copy-time: a copy that is usable again after the first read is not asked any more: one build, on the database itself', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const plain = await todays(admin(), asked);
    withCopy();
    setReportingProbeForTests(() => {
      setReportingProbeForTests(() => ({ usable: true, lagSeconds: 0, asOf: new Date() }));
      return { usable: false, lagSeconds: null, asOf: new Date(), reason: 'error' };
    });
    const file = await exported(admin(), asked, EXPORT_MS);
    expect(seam.runs.length).toBeGreaterThan(1);
    for (const run of seam.runs) {
      expect(run.source).toBe('main');
      expect(run.app).not.toBe(APP);
    }
    expect(seam.own).toEqual([]);
    expectTheSame(file, plain);
  });
});
