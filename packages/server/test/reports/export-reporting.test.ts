// TS9CS05a (design part 32, 2.14): a report export reads its records on the tenant's reporting copy
// when one is configured and usable, through a store of the person's export access (`exportAccess`:
// what they may read and export) that differs only in its `db`, and its file says "Data as of";
// everything it writes is written on the database itself. "Today's file" is the one `buildPrint`
// makes with the person's export access on the database itself. The stand-in for the copy is the
// test database itself under this run's `application_name` (`reportingStandInEnv`). Seams: the
// record store (where each read ran, a recovery conflict and the refusals of a copy that is still
// preparing) and `commitChange` (where each write ran).
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import type * as DbModule from '@erp/db';
import type { TenantReadTx } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  endReportingPools,
  reportingStandInEnv,
  setReportingProbeForTests,
  withConn,
} from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { formatDateTime } from '@erp/print/format';
import { buildXlsx } from '@erp/print/xlsx';
import type * as RecordsModule from '@erp/records';
import type { RecordStore, RecordStoreDeps } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import { exportAccess } from '../../src/print/access.ts';
import { type BuildNotice, buildPrint } from '../../src/print/build.ts';
import { type OutputFormat, readOutput } from '../../src/print/outputs.ts';
import { exportReport } from '../../src/reports/export.ts';
import { accessOf, dealField, type PrintWorkspace } from '../print/support.ts';
import { LIMITED_ROLE, ROLE_IDS } from '../procedures/support.ts';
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

const seam = vi.hoisted(() => ({
  /** The transactions of the stores on a reporting handle. */
  runs: [] as Run[],
  /** The reads asked of the stores on the database itself. */
  own: [] as string[],
  /** The `application_name` of each change, and whether its handle was a reporting one. */
  writes: [] as { app: string; copy: boolean }[],
  /** The transactions on the copy to cancel with a recovery conflict. */
  conflicts: 0,
  /** What a store refuses, and how. */
  refuse: null as null | { by: 'copy' | 'both'; reads: readonly string[]; how: string },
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
  return { ...real, commitChange };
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
  return {
    ...real,
    createRecordStore: (deps: RecordStoreDeps): RecordStore => {
      const onCopy = deps.db.copy !== undefined;
      const db = onCopy ? watched(deps.db) : deps.db;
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
              const code = refuse.how === 'index' ? 'FILTER_INDEX_FILLING' : 'QUERY_TOO_SLOW';
              throw new real.QueryLimitError(code, DEAL);
            });
          }
          return read(...args);
        };
      };
      return { ...store, ...Object.fromEntries(READS.map((name) => [name, wrap(name)])) };
    },
  };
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

/** The export of a new output of `userId`; the seam then holds what it did. */
async function exported(userId: string, request: Asked): Promise<File> {
  const row = await requestReport(ws, userId, request);
  const before = readFakePdfs().length;
  seam.runs = [];
  seam.own = [];
  seam.writes = [];
  const result = await exportReport(ws.db, { outputId: row.id, now: NOW });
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

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await exportWorkspace([
    dealField(AGAIN, 'x_amount_again', { type: 'money', computed: { formula: 'amount' } }),
    conditionalRole,
    exportWonRole,
    hiddenPage(),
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
}, 240_000);

beforeEach(() => {
  stubEnv();
  withoutCopy();
  seam.refuse = null;
  seam.conflicts = 0;
});
afterEach(() => {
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
      expect(file.notices).toContainEqual({ key: 'reports:notice.hidden', count: 1 });
      expectOnlyTheLine(file, plain, { format }, earliestAnswer());
    } finally {
      await setUserRoles(ws.db, seedActor, sales, [ROLE_IDS.sales]);
      resetLoaderCaches();
    }
  });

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
    expect(file.notices).toContainEqual({ key: 'reports:notice.hidden', count: 2 });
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
