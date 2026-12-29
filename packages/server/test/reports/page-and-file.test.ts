// A report file is the page the person sees (step TUI10S04; SPEC QU10.2, DU10.3, DU10.8, DU10.9),
// through the API of a CRM workspace, `reports.export` and its job run end to end:
// - one person asks for the page (`config.resolved`, then what the definitions need through
//   `records.*` and `people.list`, as the screen does) and for the file; both hold the same sheets,
//   columns and rows, for a role that hides nothing and for one that hides, in turn, a measure, a
//   grouping, a second grouping, a range's field, a field of a filter, a list's sort, a list's
//   column and a parameter. What each case leaves is also written out here, so the comparison
//   cannot agree on a mistake of both;
// - a block and a parameter of a record type the person may not read are left out;
// - nothing left: a PDF with the page's title, a workbook of one empty sheet named by it; a page
//   dropped for the person, or one without a report block for them, is `NOT_FOUND`;
// - the list of files of the same person names nothing of what is hidden;
// - a company and a person without a name the person may read print "Not available", never an id.
import type { ConfigObject, ResolvedConfig, ResolvedPage } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { type PrintTotalsResult, textDir } from '@erp/print';
import { formatValue } from '@erp/print/format';
import {
  buildReportSheets,
  REPORT_FORMAT_KEY,
  registerReportBlocks,
  withInitialPeriods,
} from '@erp/print/report';
import { collectNeeds, createPrintRegistry, type PrintCtx, type PrintWalk } from '@erp/print/walk';
import { buildXlsx } from '@erp/print/xlsx';
import type { RecordRow } from '@erp/records';
import type { Scope, ScopeValue } from '@erp/records/expr';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { objectStore } from '../../src/adapters/object-store.ts';
import { readFakePdfs } from '../../src/adapters/pdf.ts';
import { registerServerJobs } from '../../src/index.ts';
import { readOutput } from '../../src/print/outputs.ts';
import { printText } from '../../src/print/text.ts';
import { testApp } from '../../src/testing.ts';
import {
  accessOf,
  dealField,
  grantFeatures,
  type PrintWorkspace,
  printWorkspace,
} from '../print/support.ts';
import { COMPANY } from '../procedures/support.ts';
import {
  block,
  COMPANY_NAME,
  DEAL,
  DEAL_COMPANY,
  NAME,
  OWNER,
  REPORT_FEATURES,
  type ReadSheet,
  readXlsx,
  reportEnv,
  reportPage,
  rowTexts,
  STAGE,
} from './support.ts';

// ---------- the configuration ----------

/** The fields of deals a case hides, each named by one place of the page. */
const F = {
  measure: newId(),
  grouping: newId(),
  second: newId(),
  range: newId(),
  filter: newId(),
  sort: newId(),
  column: newId(),
  parameter: newId(),
} as const;
type Place = keyof typeof F;
const PLACES = Object.keys(F) as Place[];
/** The name of each field: a word nothing else on the page has. */
const WORD: Record<Place, string> = {
  measure: 'Margin',
  grouping: 'Channel',
  second: 'Zone',
  range: 'Shipped',
  filter: 'Vetted',
  sort: 'Priority',
  column: 'Remark',
  parameter: 'Level',
};
const BODY: Record<Place, Record<string, unknown>> = {
  measure: { type: 'number' },
  grouping: { type: 'text' },
  second: { type: 'text' },
  range: { type: 'date' },
  filter: { type: 'text' },
  sort: { type: 'number' },
  column: { type: 'text' },
  parameter: {
    type: 'choice',
    options: [
      { id: 'high', label: { en: 'High' } },
      { id: 'low', label: { en: 'Low' } },
    ],
  },
};
const fields = PLACES.map((p) =>
  dealField(F[p], `x_paf_${p}`, { ...BODY[p], name: { en: WORD[p] } }),
);

const allow = { allow: true };
const role = (id: string, key: string, rules: Record<string, unknown>): ConfigObject =>
  ({
    id,
    kind: 'role',
    key,
    rev: 1,
    body: { name: { en: key }, grants: {}, rules },
  }) as ConfigObject;
const hiding = (...places: Place[]) => ({
  [DEAL]: { read: allow, fields: Object.fromEntries(places.map((p) => [F[p], 'hidden'])) },
});
const CASES = ['none', ...PLACES] as const;
type Case = (typeof CASES)[number];
const ROLES = Object.fromEntries(CASES.map((c) => [c, newId()])) as Record<Case, string>;
/** Hides every field of `F`; may make companies and never read one. */
const ALL_HIDDEN = newId();
/** Reads every deal and the open company only. */
const NAMES = newId();

const PAGE = newId();
const EMPTY = newId();
const DROPPED = newId();
const NO_BLOCK = newId();
const NAMED = newId();
const UNDECLARED = newId();

const count = { key: 'n', fn: 'count' };
const exporting = () => block('report.export', { formats: ['pdf', 'xlsx'] });

function pages(): ConfigObject[] {
  const byStage = { typeId: DEAL, groupBy: { field: STAGE }, measures: [count] };
  const byChannel = (title: string) =>
    block('report.table', {
      typeId: DEAL,
      title: { en: title },
      groupBy: { field: F.grouping },
      measures: [count],
    });
  const names = { typeId: DEAL, measure: { fn: 'count' } };
  const company = { field: DEAL_COMPANY };
  const owner = { field: OWNER };
  return [
    reportPage(
      PAGE,
      'x_paf_page',
      'Same page',
      [
        block('report.params', {
          items: [
            { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisYear' },
            {
              kind: 'choice',
              var: 'level',
              typeId: DEAL,
              fieldId: F.parameter,
              label: { en: 'Pick a Level' },
            },
          ],
        }),
        block('report.table', {
          ...byStage,
          title: { en: 'Measured' },
          measures: [
            count,
            { key: 'gain', fn: 'sum', field: F.measure, label: { en: 'Margin in all' } },
          ],
          calculated: [
            { key: 'each', label: { en: 'Margin each' }, formula: 'gain / n', format: 'number' },
          ],
          sort: { by: 'gain', dir: 'desc' },
          totalRow: true,
        }),
        byChannel('By Channel'),
        block('report.table', {
          ...byStage,
          title: { en: 'By Zone' },
          thenBy: { field: F.second },
        }),
        block('report.table', {
          ...byStage,
          title: { en: 'Shipped then' },
          range: { fieldId: F.range, fromVar: 'from', toVar: 'to' },
        }),
        block('report.table', {
          ...byStage,
          title: { en: 'Vetted ones' },
          filter: {
            v: 1,
            root: { op: 'eq', left: { field: F.filter }, right: { value: 'yes' } },
          },
        }),
        block('report.list', {
          typeId: DEAL,
          title: { en: 'Deals' },
          sort: [
            { field: F.sort, dir: 'asc' },
            { field: NAME, dir: 'asc' },
          ],
          columns: [NAME, F.column, STAGE],
        }),
        exporting(),
      ],
      [{ name: 'level', type: 'text' }],
    ),
    // Whatever it shows is hidden, or of a type that may not be read, from `ALL_HIDDEN`.
    reportPage(
      EMPTY,
      'x_paf_empty',
      'Nothing here',
      [
        block('report.params', {
          items: [
            { kind: 'choice', var: 'level', typeId: DEAL, fieldId: F.parameter },
            { kind: 'record', var: 'company', typeId: COMPANY, label: { en: 'Which firm' } },
          ],
        }),
        byChannel('By Channel'),
        // It names no field of companies at all, so the configuration leaves it on the page.
        block('report.table', {
          typeId: COMPANY,
          title: { en: 'Firms by month' },
          groupBy: { field: 'createdAt', period: 'month' },
          measures: [count],
        }),
        exporting(),
      ],
      [
        { name: 'level', type: 'text' },
        { name: 'company', type: 'id' },
      ],
    ),
    // Dropped with its root.
    {
      id: DROPPED,
      kind: 'page',
      key: 'x_paf_dropped',
      rev: 1,
      body: {
        title: { en: 'Dropped page' },
        params: [],
        vars: [],
        feature: 'reports.pages',
        root: byChannel('By Channel'),
      },
    } as ConfigObject,
    // Without export buttons: nothing of it is a report for who may not see the grouping.
    reportPage(NO_BLOCK, 'x_paf_no_block', 'No block', [byChannel('By Channel')]),
    reportPage(
      NAMED,
      'x_paf_named',
      'Named things',
      [
        block('report.params', {
          items: [
            { kind: 'record', var: 'company', typeId: COMPANY },
            { kind: 'user', var: 'person' },
          ],
        }),
        block('report.table', {
          ...names,
          title: { en: 'Table' },
          groupBy: company,
          thenBy: owner,
          measures: [count],
        }),
        block('report.pivot', { ...names, title: { en: 'Pivot' }, rows: company, columns: owner }),
        block('report.chart', {
          ...names,
          title: { en: 'Chart' },
          groupBy: company,
          seriesBy: owner,
          kind: 'bar',
        }),
        block('report.list', {
          typeId: DEAL,
          title: { en: 'List' },
          sort: [{ field: NAME, dir: 'asc' }],
          columns: [NAME, DEAL_COMPANY, OWNER, 'createdBy', 'id'],
        }),
        exporting(),
      ],
      [
        { name: 'company', type: 'id' },
        { name: 'person', type: 'id' },
      ],
    ),
    // Its bar names variables the page does not declare: one of a period, and both of another.
    reportPage(UNDECLARED, 'x_paf_undeclared', 'Names too many', [
      block('report.params', {
        items: [
          { kind: 'period', fromVar: 'from', toVar: 'until', initial: 'thisYear' },
          { kind: 'period', fromVar: 'since', toVar: 'until', initial: 'lastYear' },
        ],
      }),
      block('report.table', {
        ...byStage,
        title: { en: 'Half' },
        range: { fieldId: F.range, fromVar: 'from', toVar: 'until' },
      }),
      block('report.table', {
        ...byStage,
        title: { en: 'Neither' },
        range: { fieldId: F.range, fromVar: 'since', toVar: 'until' },
      }),
      exporting(),
    ]),
  ];
}

// ---------- the workspace ----------

const stubEnv = reportEnv();
const year = new Date().getUTCFullYear();
/** Someone who is no member (any more): nobody has a name for them. */
const STRANGER = newId();
let ws: PrintWorkspace;
let app: ReturnType<typeof testApp>;
let open: RecordRow;
let closed: RecordRow;
const made: RecordRow[] = [];

beforeAll(async () => {
  stubEnv();
  resetJobs();
  registerServerJobs();
  ws = await printWorkspace([
    ...fields,
    ...CASES.map((c) => role(ROLES[c], `x_paf_${c}_role`, c === 'none' ? hiding() : hiding(c))),
    role(ALL_HIDDEN, 'x_paf_all_role', { ...hiding(...PLACES), [COMPANY]: { create: allow } }),
    role(NAMES, 'x_paf_names_role', {
      [DEAL]: { read: allow },
      [COMPANY]: {
        read: {
          allow: true,
          when: {
            v: 1,
            root: { op: 'eq', left: { field: COMPANY_NAME }, right: { value: 'Open firm' } },
          },
        },
      },
    }),
    ...pages(),
  ]);
  await grantFeatures(ws.tenantId, REPORT_FEATURES);
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const admin = await accessOf(ws, ws.members.admin.userId);
  open = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Open firm' } });
  closed = await admin.store.create(COMPANY, { values: { [COMPANY_NAME]: 'Closed firm' } });
  const deals = [
    // name, stage, margin, channel, zone, shipped, vetted, priority, remark, company, owner
    ['Ash', 'lead', 10, 'web', 'north', `${year}-02-03`, 'yes', 3, 'first', open.id, 'admin'],
    ['Birch', 'lead', 5, 'shop', 'south', '2020-02-03', 'no', 1, 'second', closed.id, null],
    ['Cedar', 'won', 90, 'web', 'north', `${year}-03-04`, 'no', 2, 'third', closed.id, 'admin'],
  ] as const;
  for (const [name, stage, margin, channel, zone, at, vetted, order, remark, firm, by] of deals) {
    made.push(
      await admin.store.create(DEAL, {
        values: {
          [NAME]: name,
          [STAGE]: stage,
          [F.measure]: margin,
          [F.grouping]: channel,
          [F.second]: zone,
          [F.range]: at,
          [F.filter]: vetted,
          [F.sort]: order,
          [F.column]: remark,
          [F.parameter]: 'high',
          [DEAL_COMPANY]: firm,
          [OWNER]: by === null ? STRANGER : ws.members.admin.userId,
        },
      }),
    );
  }
}, 240_000);

beforeEach(() => stubEnv());

afterAll(async () => {
  vi.unstubAllEnvs();
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 60_000);

/** The one person of this file, holding `roleId` from now on. */
async function become(roleId: string) {
  const seed = { userId: null, staffId: null, requestId: 'page-and-file' };
  await setUserRoles(ws.db, seed, ws.mover.userId, [roleId]);
  resetLoaderCaches();
}

/** A call of the person that must succeed. */
async function ask<T>(procedure: string, input?: unknown): Promise<T> {
  const res = await app.as(ws.mover.session, ws.host).call(procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data as T;
}

type Vars = Record<string, string | null>;

/** The file of `pageId` for the person: asked for, made by the job and read back. */
async function fileOf(pageId: string, format: 'pdf' | 'xlsx', sent: Vars = {}) {
  const { outputId } = await ask<{ outputId: string }>('reports.export', {
    pageId,
    format,
    vars: sent,
  });
  const before = readFakePdfs().length;
  await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  const row = await readOutput(ws.db, outputId);
  expect(row?.state, row?.error ?? '').toBe('done');
  const fileId = row?.fileId as string;
  const bytes = (await objectStore()?.read({ tenantId: ws.tenantId, fileId })) as Uint8Array;
  const html = readFakePdfs()
    .slice(before)
    .map((p) => p.html)
    .join('\n');
  return { outputId, notices: row?.notices, bytes, html };
}
const workbookOf = async (pageId: string, sent: Vars = {}) => {
  const file = await fileOf(pageId, 'xlsx', sent);
  return { ...file, sheets: readXlsx(file.bytes).sheets };
};

/** Every row of a sheet as its texts, by row number. */
const tableOf = (sheet: ReadSheet) => ({
  name: sheet.name,
  rows: [...sheet.rows.keys()].sort((a, b) => a - b).map((r) => rowTexts(sheet, r)),
});

/**
 * The page as the person's screen has it: `config.resolved`, the page's start values, then every
 * need of its report blocks asked through the API; its sheets drawn from those answers alone.
 */
async function pageOf(
  pageId: string,
): Promise<{ page: ResolvedPage; vars: Vars; sheets: ReadSheet[] }> {
  const { config } = await ask<{ config: ResolvedConfig }>('config.resolved');
  const page = config.pages.find((p) => p.id === pageId);
  if (!page) throw new Error('the page is not given');
  const registry = createPrintRegistry();
  registerReportBlocks(registry);
  const now = new Date().toISOString();
  const declared: Record<string, ScopeValue> = Object.fromEntries(
    page.vars.map((v) => [v.name, v.initial ?? null]),
  );
  const start = withInitialPeriods(page.root, declared, now.slice(0, 10));
  const scope: Scope = {
    user: { id: ws.mover.userId },
    now,
    today: now.slice(0, 10),
    page: { [REPORT_FORMAT_KEY]: 'xlsx' },
    vars: start,
  };
  const walk: PrintWalk = {
    registry,
    features: ['reports.pages', 'reports.export'],
    scope,
    recordTypes: config.recordTypes,
    timeZone: 'UTC',
  };
  const answers = new Map<string, unknown>();
  for (const need of collectNeeds(page.root, walk)) {
    if (need.source !== 'records' || need.kind === 'record') throw new Error('not on this page');
    const { typeId, filter } = need;
    const query = { typeId, ...(filter ? { filter } : {}) };
    answers.set(
      JSON.stringify(need),
      need.kind === 'list'
        ? (
            await ask<{ rows: RecordRow[] }>('records.list', {
              ...query,
              ...(need.sort ? { sort: need.sort } : {}),
              limit: 100,
            })
          ).rows
        : await ask<PrintTotalsResult>('records.totals', {
            ...query,
            measures: need.measures,
            ...(need.groupBy ? { groupBy: need.groupBy } : {}),
            ...(need.thenBy ? { thenBy: need.thenBy } : {}),
          }),
    );
  }
  const answer = <T>(need: unknown): T => {
    // A block that draws what it never asked for would be a block of the file alone.
    const found = answers.get(JSON.stringify(need));
    if (found === undefined) throw new Error('drawn, not asked');
    return found as T;
  };
  const t = (key: string, v?: Record<string, string | number>) => printText(key, 'en', v);
  const ctx: PrintCtx = {
    lang: 'en',
    timeZone: 'UTC',
    dir: textDir('en'),
    scope,
    recordTypes: config.recordTypes,
    record: () => null,
    list: (need) => answer<RecordRow[]>(need),
    totals: (need) => answer<PrintTotalsResult>(need),
    label: () => undefined,
    person: () => undefined,
    formula: () => null,
    image: () => null,
    t,
    format: (field, value) =>
      formatValue(field, value, {
        lang: 'en',
        timeZone: 'UTC',
        empty: t('print:empty'),
        yes: t('print:yes'),
        no: t('print:no'),
      }),
  };
  const { sheets } = buildReportSheets(page.root, walk, ctx);
  return { page, vars: start as Vars, sheets: readXlsx(buildXlsx(sheets)).sheets };
}

// ---------- the cases ----------

/** The sheets of the page and their headings for who sees everything. */
const WHOLE: Record<string, string[]> = {
  Parameters: ['Parameter', 'Value'],
  Measured: ['Stage', 'Count', 'Margin in all', 'Margin each'],
  'By Channel': ['Channel', 'Count'],
  'By Zone': ['Stage', 'Zone', 'Count'],
  'Shipped then': ['Stage', 'Count'],
  'Vetted ones': ['Stage', 'Count'],
  Deals: ['Name', 'Remark', 'Stage'],
};
/** What each hidden field takes: a sheet (null) or its columns; the sort and the parameter below. */
const TAKES: Record<Case, Record<string, string[] | null>> = {
  none: {},
  measure: { Measured: ['Stage', 'Count'] },
  grouping: { 'By Channel': null },
  second: { 'By Zone': null },
  range: { 'Shipped then': null },
  filter: { 'Vetted ones': null },
  sort: {},
  column: { Deals: ['Name', 'Stage'] },
  parameter: {},
};

describe('the page and the file of one person', () => {
  it.each(CASES)('hold the same blocks, columns and rows (hidden: %s)', async (hidden) => {
    await become(ROLES[hidden]);
    const seen = await pageOf(PAGE);
    const file = await workbookOf(PAGE, seen.vars);
    const tables = file.sheets.map(tableOf);
    expect(tables).toEqual(seen.sheets.map(tableOf));

    // The same, written out.
    const expected = Object.entries({ ...WHOLE, ...TAKES[hidden] }).filter(([, h]) => h !== null);
    const headings = tables.map((s) => [s.name, s.rows[0]?.filter((h) => h !== '')]);
    expect(headings).toEqual(expected);
    const rowsOf = (name: string) => tables.find((s) => s.name === name)?.rows.slice(1);
    expect(rowsOf('Deals')?.map((r) => r[0])).toEqual(
      hidden === 'sort' ? ['Ash', 'Birch', 'Cedar'] : ['Birch', 'Cedar', 'Ash'],
    );
    expect(rowsOf('Parameters')?.map((r) => r[0])).toEqual(
      hidden === 'parameter' ? ['Period'] : ['Period', 'Pick a Level'],
    );
    expect(rowsOf('Measured')).toEqual(
      hidden === 'measure'
        ? [
            ['Lead', '2'],
            ['Won', '1'],
            ['Total', '3'],
          ]
        : [
            ['Won', '1', '90', '90'],
            ['Lead', '2', '15', '7.5'],
            ['Total', '3', '105', '35'],
          ],
    );

    // No word of the hidden field in either file, in the notices or in the list of files.
    const pdf = await fileOf(PAGE, 'pdf', seen.vars);
    const list = await ask<{ items: { id: string; title: string }[] }>('print.outputList');
    const mine = list.items.filter((i) => [file.outputId, pdf.outputId].includes(i.id));
    expect(mine.map((i) => i.title)).toEqual(['Same page', 'Same page']);
    expect([file.notices, pdf.notices]).toEqual([[], []]);
    for (const place of PLACES) {
      const shown = JSON.stringify(tables).includes(WORD[place]);
      // The sort is named by no text of the page, hidden or not.
      expect(shown, WORD[place]).toBe(place !== hidden && place !== 'sort');
      expect(pdf.html.includes(WORD[place]), `PDF: ${WORD[place]}`).toBe(shown);
      if (place === hidden) {
        const told = JSON.stringify([list, seen.page]);
        expect(told).not.toContain(WORD[place]);
        expect(told).not.toContain(F[place]);
      }
    }
  });
});

describe('a bar that names variables the page does not declare', () => {
  it('goes through, and the file has the rows of the page', async () => {
    await become(ROLES.none);
    const seen = await pageOf(UNDECLARED);
    // The page starts with no name it does not declare, so it sends none either.
    expect(seen.vars).toEqual({ from: null, to: null });
    const file = await workbookOf(UNDECLARED, seen.vars);
    expect(file.sheets.map(tableOf)).toEqual(seen.sheets.map(tableOf));
    // No period applies to either table: the deal of 2020 counts in both.
    for (const name of ['Half', 'Neither']) {
      const sheet = file.sheets.find((s) => s.name === name);
      expect(sheet && tableOf(sheet).rows.slice(1), name).toEqual([
        ['Lead', '2'],
        ['Won', '1'],
      ]);
    }
    // A name that is sent all the same is refused, as before.
    const res = await app.as(ws.mover.session, ws.host).call('reports.export', {
      pageId: UNDECLARED,
      format: 'xlsx',
      vars: { ...seen.vars, until: null },
    });
    expect(res.status).toBe(422);
    expect(JSON.stringify(res.data)).toContain('vars.until');
  });
});

describe('nothing left to show', () => {
  it('is a workbook of one empty sheet and a PDF, both with the title of the page', async () => {
    await become(ALL_HIDDEN);
    const file = await workbookOf(EMPTY);
    expect(file.sheets.map(tableOf)).toEqual([{ name: 'Nothing here', rows: [] }]);
    const pdf = await fileOf(EMPTY, 'pdf');
    const body = pdf.html.slice(pdf.html.indexOf('<body'));
    expect(body).toContain('Nothing here');
    expect(pdf.bytes.byteLength).toBeGreaterThan(0);
    expect([file.notices, pdf.notices]).toEqual([[], []]);
    const list = await ask<{ items: unknown[] }>('print.outputList');
    const told = `${JSON.stringify(list)}${pdf.html}`;
    for (const word of ['Channel', 'Level', 'Firms by month', 'Which firm', 'may not see']) {
      expect(told, word).not.toContain(word);
    }
    // Control: who may read them has all of it.
    const admin = app.as(ws.members.admin.session, ws.host);
    const res = await admin.call('reports.export', { pageId: EMPTY, format: 'xlsx', vars: {} });
    expect(res.status).toBe(200);
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
    const row = await readOutput(ws.db, (res.data as { outputId: string }).outputId);
    const bytes = await objectStore()?.read({
      tenantId: ws.tenantId,
      fileId: row?.fileId as string,
    });
    expect(readXlsx(bytes as Uint8Array).sheets.map((s) => s.name)).toEqual([
      'Parameters',
      'By Channel',
      'Firms by month',
    ]);
  });

  it('is NOT_FOUND for a page dropped for the person, and for one without a report block for them', async () => {
    const status = async (pageId: string) =>
      (
        await app
          .as(ws.mover.session, ws.host)
          .call('reports.export', { pageId, format: 'xlsx', vars: {} })
      ).status;
    await become(ALL_HIDDEN);
    expect(await status(DROPPED)).toBe(404);
    expect(await status(NO_BLOCK)).toBe(404);
    await become(ROLES.none);
    expect(await status(DROPPED)).toBe(200);
    expect(await status(NO_BLOCK)).toBe(200);
    await runJobsUntilIdle({ tenantIds: [ws.tenantId] });
  });
});

describe('a record or a person without a name the person may read', () => {
  const NA = 'Not available';

  it('prints the words in table, cross table, chart, list and parameters, never the id', async () => {
    await become(NAMES);
    const sent = { company: closed.id, person: STRANGER };
    const file = await workbookOf(NAMED, sent);
    const tables = Object.fromEntries(file.sheets.map((s) => [s.name, tableOf(s).rows]));
    expect(tables.Parameters?.slice(1)).toEqual([
      ['Record', NA],
      ['Person', NA],
    ]);
    const keys = (name: string) => (tables[name] ?? []).slice(1).map((r) => r[0]);
    expect(keys('Table').sort()).toEqual([NA, NA, 'Open firm']);
    expect(tables.Table?.slice(1).map((r) => r[1])).toContain(NA);
    for (const name of ['Pivot', 'Chart']) {
      expect(keys(name), name).toEqual(expect.arrayContaining([NA, 'Open firm']));
      expect(tables[name]?.[0], name).toContain(NA);
    }
    expect(tables.List?.slice(1).map((r) => r.slice(0, 2))).toEqual([
      ['Ash', 'Open firm'],
      ['Birch', NA],
      ['Cedar', NA],
    ]);
    expect(tables.List?.[2]?.[2]).toBe(NA);
    // The record itself has a name: its label.
    expect(tables.List?.slice(1).map((r) => r[4])).toEqual(['Ash', 'Birch', 'Cedar']);

    const pdf = await fileOf(NAMED, 'pdf', sent);
    expect(pdf.html).toContain(NA);
    expect(pdf.html).toContain('Open firm');
    const whole = `${JSON.stringify(tables)}${pdf.html}`;
    expect(whole).not.toContain('Closed firm');
    for (const id of [open.id, closed.id, STRANGER, ws.members.admin.userId, made[0]?.id]) {
      expect(whole).not.toContain(id as string);
    }
  });
});
