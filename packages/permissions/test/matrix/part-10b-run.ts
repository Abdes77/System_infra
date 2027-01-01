// How a case of the report permission matrix runs (`part-10b.test.ts` and `part-32-reports.test.ts`,
// which runs the same cases on stored totals): one tenant with the persons, roles, records and
// report pages of `part-10b-oracle.ts`, the queries a block sends with the person's session, and
// the spreadsheet of the person read back, each held to the answer of the reference model. The
// state is of the test file that imports it: call `seedPart10b` once, in a `beforeAll`.
import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRecordStore, type RecordStore, type RecordTypeDef, type Values } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { expect } from 'vitest';
import type { ConfigObject } from '../../../config/src/index.ts';
import { commitVersion } from '../../../config/src/server/index.ts';
import {
  chartNeeds,
  compareNeeds,
  listNeed,
  pivotNeeds,
  reportChart,
  reportCompare,
  reportList,
  reportPivot,
  reportTable,
  tableNeeds,
} from '../../../print/src/report/index.ts';
import type { PrintListNeed, PrintNeed, PrintTotalsNeed, Scope } from '../../../print/src/walk.ts';
import { type ExportedReport, exportReport } from '../../../server/src/reports/export.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../../server/src/testing.ts';
import { grantFeatures, type PrintWorkspace } from '../../../server/test/print/support.ts';
import {
  block,
  type ReadCell,
  type ReadSheet,
  readXlsx,
  reportEnv,
  reportPage,
  requestReport,
} from '../../../server/test/reports/support.ts';
import { setUserRoles } from '../../src/server/index.ts';
import { actorOf, OTHER, STORAGES } from '../contract/support.ts';
import {
  type Absent,
  BLOCKS,
  type Block,
  blockSettings,
  blockTitle,
  type Facts,
  FIELD_KEY,
  fieldOf,
  fixtureOf,
  type Group,
  keyOf,
  type Part10bCase,
  PERSONS,
  type Person,
  part10bSchema,
  type QuerySpec,
  RANGE,
  type Row,
  type ScreenAnswer,
  type Storage,
  typeIn,
} from './part-10b-oracle.ts';

export const SCHEMA = part10bSchema();
/** The tenant's features a report page and its export need (no test plan has them). */
const FEATURES = ['reports.pages', 'reports.export'] as const;
const seedActor = { userId: null, staffId: null, requestId: 'part-10b-seed' };

/** The record type and its fields as tenant objects. */
function typeObjects(type: RecordTypeDef): ConfigObject[] {
  return [
    {
      id: type.id,
      kind: 'record_type',
      key: type.key,
      rev: 1,
      body: {
        name: { en: type.key },
        pluralName: { en: type.key },
        storage: type.storage,
        ...(type.table ? { table: type.table } : {}),
        ...(type.labelFieldId ? { labelFieldId: type.labelFieldId } : {}),
      },
    } as ConfigObject,
    ...type.fields.map(
      (f, i) =>
        ({
          id: f.id,
          kind: 'field',
          key: f.key,
          rev: 1,
          body: {
            typeId: type.id,
            type: f.type,
            name: { en: f.key },
            order: i + 1,
            ...(f.column ? { column: f.column } : {}),
          },
        }) as ConfigObject,
    ),
  ];
}

/** A person's role as a tenant object: the oracle's `RoleDef` with a name. */
const roleObject = (p: Person, i: number): ConfigObject =>
  ({
    id: p.role.id,
    kind: 'role',
    key: `x_p10b_role_${i}`,
    rev: 1,
    body: { name: { en: p.key }, grants: p.role.grants, rules: p.role.rules },
  }) as ConfigObject;

/** The report page of each block and storage. */
const PAGE_IDS = Object.fromEntries(
  STORAGES.map((s) => [s, Object.fromEntries(BLOCKS.map((b) => [b, newId()]))]),
) as Record<Storage, Record<Block, string>>;

/** The title of a page: no word of its block's title. */
const pageTitle = (storage: Storage, b: Block) => `Page ${BLOCKS.indexOf(b)} ${storage}`;

const pageObjects = (storage: Storage): ConfigObject[] =>
  BLOCKS.map((b, i) =>
    reportPage(PAGE_IDS[storage][b], `x_p10b_${storage}_${i}`, pageTitle(storage, b), [
      block(b, blockSettings(typeIn(SCHEMA, storage), b)),
      block('report.export', { formats: ['pdf', 'xlsx'] }),
    ]),
  );

const valuesOf = (type: RecordTypeDef, row: Row): Values =>
  Object.fromEntries(
    (['title', 'code', 'email', 'stage', 'region', 'amount', 'closed'] as const).map((k) => [
      fieldOf(type, k),
      row[k],
    ]),
  ) as Values;

const stubEnv = reportEnv();
const app = testApp();
let host: string;
let db: TenantDb;
const sessions = new Map<string, TestSession>();
const userIds = new Map<string, string>();

/**
 * Makes the tenant: every person signed in with their one role, the records of both storage
 * settings, and a page per block of the storages `pages`. The features `more` are on from the start.
 */
export async function seedPart10b(
  pages: readonly Storage[],
  more: readonly string[] = [],
): Promise<TenantDb> {
  stubEnv();
  const emails = PERSONS.map((_, i) => `p10b-${i}-${newId().slice(-12)}@example.test`);
  const owner = `p10b-owner-${newId().slice(-12)}@example.test`;
  const tenant = await seedTenant({
    subdomain: `p10b${newId().replaceAll('-', '').slice(-12)}`,
    plan: 'standard',
    users: [owner, ...emails],
  });
  host = tenant.host;
  db = getTenantDb(tenant.tenantId);
  await commitVersion(db, seedActor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        ...SCHEMA.types.flatMap(typeObjects),
        ...PERSONS.map(roleObject),
        ...pages.flatMap(pageObjects),
      ],
    },
  });
  await grantFeatures(tenant.tenantId, [...FEATURES, ...more]);
  // Each person's one role, before their first request (no cached roles stand in the way).
  for (const [i, p] of PERSONS.entries()) {
    const email = emails[i] as string;
    const userId = tenant.users[email] as string;
    await setUserRoles(db, seedActor, userId, [p.role.id]);
    userIds.set(p.key, userId);
    sessions.set(p.key, await signInAs(email, host));
  }
  const sys: RecordStore = createRecordStore({
    db,
    schema: SCHEMA,
    policy: systemPolicy(),
    actor: actorOf(OTHER),
  });
  for (const storage of STORAGES) {
    const type = typeIn(SCHEMA, storage);
    for (const row of fixtureOf(storage)) {
      const made = await sys.create(type.id, { values: valuesOf(type, row) });
      if (row.deleted) await sys.remove(type.id, made.id, { expectedVersion: made.version });
    }
  }
  return db;
}

// ---------- the screen ----------

/** The scope of the page: the comparison's variables; the clock of today. */
const SCOPE: Scope = {
  user: { id: null },
  now: new Date().toISOString(),
  page: {},
  vars: { from: RANGE.from, to: RANGE.to },
};

/**
 * The block's needs by the oracle's query names, built from the page's own type (every field: the
 * page's view, which a person's view could only shorten), and every need of its definition.
 */
function needsOf(type: RecordTypeDef, b: Block) {
  const env = {
    recordTypes: [
      {
        id: type.id,
        key: type.key,
        name: { en: type.key },
        pluralName: { en: type.key },
        storage: type.storage,
        fields: type.fields.map((f, i) => ({
          ...f,
          typeId: type.id,
          name: { en: f.key },
          order: i + 1,
          readonly: false,
        })),
        access: {
          read: { allow: true },
          create: { allow: false },
          update: { allow: false },
          delete: { allow: false },
        },
      },
    ],
    timeZone: 'UTC',
  } as unknown as Parameters<typeof tableNeeds>[2];
  const raw = blockSettings(type, b);
  const none = () => {
    throw new Error(`${b}: no needs`);
  };
  switch (b) {
    case 'report.table': {
      const s = reportTable.settings.parse(raw);
      const n = tableNeeds(s, SCOPE, env) ?? none();
      return { named: { groups: n.groups }, all: reportTable.needs?.(s, SCOPE, env) ?? [] };
    }
    case 'report.pivot': {
      const s = reportPivot.settings.parse(raw);
      const n = pivotNeeds(s, SCOPE, env) ?? none();
      return {
        named: { cells: n.cells, columns: n.columns },
        all: reportPivot.needs?.(s, SCOPE, env) ?? [],
      };
    }
    case 'report.chart': {
      const s = reportChart.settings.parse(raw);
      const n = chartNeeds(s, SCOPE, env) ?? none();
      return { named: { groups: n }, all: reportChart.needs?.(s, SCOPE, env) ?? [] };
    }
    case 'report.compare': {
      const s = reportCompare.settings.parse(raw);
      const n = compareNeeds(s, SCOPE, env) ?? none();
      return {
        named: { current: n.current, earlier: n.earlier },
        all: reportCompare.needs?.(s, SCOPE, env) ?? [],
      };
    }
    case 'report.list': {
      const s = reportList.settings.parse(raw);
      const n = listNeed(s, SCOPE, env) ?? none();
      return {
        named: { rows: n },
        all: reportList.needs?.(s, SCOPE, env) ?? [],
        limit: s.limit,
      };
    }
  }
}

/** The need is the query the oracle describes. */
function expectNeedIs(type: RecordTypeDef, spec: QuerySpec, need: PrintNeed, where: string) {
  expect(need.source, where).toBe('records');
  if (need.source !== 'records') return;
  expect(need.typeId, where).toBe(type.id);
  if (spec.kind === 'list') {
    expect(need.kind, where).toBe('list');
    const list = need as PrintListNeed;
    expect(list.fields, where).toEqual(spec.columns.map((k) => fieldOf(type, k)));
    expect(list.sort, where).toEqual([{ field: fieldOf(type, spec.sort), dir: 'asc' }]);
    return;
  }
  expect(need.kind, where).toBe('totals');
  const totals = need as PrintTotalsNeed;
  expect(totals.groupBy, where).toEqual(
    spec.groupBy ? { field: fieldOf(type, spec.groupBy) } : undefined,
  );
  expect(totals.thenBy, where).toEqual(
    spec.thenBy ? { field: fieldOf(type, spec.thenBy) } : undefined,
  );
  expect(totals.measures, where).toEqual(
    spec.measures.map((m) =>
      m === 'count' ? { fn: 'count' } : { fn: 'sum', field: fieldOf(type, FIELD_KEY.measure) },
    ),
  );
  // Only the comparison filters, by its range.
  expect(totals.filter !== undefined, where).toBe(spec.range !== undefined);
}

interface ApiError {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

/** The input the API takes for a need: what the block sends, nothing of the loader's own. */
function inputOf(need: PrintNeed, limit: number) {
  if (need.source !== 'records' || need.kind === 'record') throw new Error('not a query');
  if (need.kind === 'list') {
    return {
      procedure: 'records.list',
      input: {
        typeId: need.typeId,
        ...(need.filter ? { filter: need.filter } : {}),
        ...(need.sort ? { sort: need.sort } : {}),
        limit,
      },
    };
  }
  return {
    procedure: 'records.totals',
    input: {
      typeId: need.typeId,
      ...(need.filter ? { filter: need.filter } : {}),
      ...(need.groupBy ? { groupBy: need.groupBy } : {}),
      ...(need.thenBy ? { thenBy: need.thenBy } : {}),
      measures: need.measures,
    },
  };
}

/** The answer is the oracle's; returns the numbers it shows, for the markers. */
function expectAnswer(
  type: RecordTypeDef,
  status: number,
  data: unknown,
  answer: ScreenAnswer,
  where: string,
): number[] {
  const error = data as ApiError;
  switch (answer.kind) {
    case 'forbidden':
      expect([status, error.code], where).toEqual([403, 'FORBIDDEN']);
      return [];
    case 'unknown_field':
      expect(error.code, where).toBe('VALIDATION');
      expect(status, where).toBeGreaterThanOrEqual(400);
      expect(status, where).toBeLessThan(500);
      expect(
        (error.data?.issues ?? []).map(({ path, code }) => ({ path, code })),
        where,
      ).toEqual([{ path: answer.path, code: 'unknown_field' }]);
      return [];
    case 'totals': {
      expect(status, `${where}: ${JSON.stringify(data)}`).toBe(200);
      const result = data as { groups: Group[]; truncated: boolean };
      expect(result.truncated, where).toBe(false);
      expect(result.groups, where).toEqual(answer.groups);
      return result.groups.flatMap((g) => g.values.filter((v): v is number => v !== null));
    }
    case 'list': {
      expect(status, `${where}: ${JSON.stringify(data)}`).toBe(200);
      const result = data as {
        rows: { values: Record<string, unknown> }[];
        nextCursor: string | null;
      };
      expect(result.nextCursor, where).toBeNull();
      const keys = ['title', FIELD_KEY['list column']];
      expect(
        result.rows.map((r) =>
          Object.fromEntries(
            keys
              .filter((k) => Object.hasOwn(r.values, fieldOf(type, k)))
              .map((k) => [k, r.values[fieldOf(type, k)]]),
          ),
        ),
        where,
      ).toEqual(answer.rows);
      return result.rows.flatMap((r) =>
        Object.values(r.values).filter((v): v is number => typeof v === 'number'),
      );
    }
  }
}

/** None of the markers is in `text` or among `numbers`. */
function expectAbsent(absent: Absent, text: string, numbers: readonly number[], where: string) {
  // Every case has markers: the deleted record and the other storage at least.
  expect(absent.texts.length, where).toBeGreaterThan(0);
  for (const marker of absent.texts) expect(text, `${where} hides ${marker}`).not.toContain(marker);
  for (const n of absent.numbers) expect(numbers, `${where} hides ${n}`).not.toContain(n);
}

// ---------- the spreadsheet ----------

/** One export per person and page: the cases of a page share the person's file. */
const exports = new Map<string, Promise<ExportedReport>>();
function exportFor(person: Person, pageId: string): Promise<ExportedReport> {
  const key = `${person.key}|${pageId}`;
  let found = exports.get(key);
  if (!found) {
    found = (async () => {
      const userId = userIds.get(person.key) as string;
      const row = await requestReport({ db } as unknown as PrintWorkspace, userId, {
        pageId,
        format: 'xlsx',
        vars: { from: RANGE.from, to: RANGE.to },
      });
      return exportReport(db, { outputId: row.id });
    })();
    exports.set(key, found);
  }
  return found;
}

const cellValue = (c: ReadCell | undefined): number | string | undefined =>
  c === undefined ? undefined : c.t === 'n' ? Number(c.v) : c.v;
const byColumn = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);

/** The sheet of a block read back as the oracle's facts (`Facts`). */
function factsOfSheet(b: Block, sheet: ReadSheet): Facts {
  const data = [...sheet.rows.entries()].filter(([r]) => r > 1).sort(([a], [c]) => a - c);
  const values: Facts['values'] = {};
  const put = (key: string, v: number | string | undefined) => {
    if (v !== undefined && v !== '') values[key] = v;
  };
  const rows: string[] = [];
  const cols = new Set<string>();
  switch (b) {
    case 'report.table':
      for (const [, cells] of data) {
        const key = String(cellValue(cells.get('A')) ?? '');
        const key2 = String(cellValue(cells.get('B')) ?? '');
        if (!rows.includes(key)) rows.push(key);
        cols.add(key2);
        put(`${key}|${key2}|count`, cellValue(cells.get('C')));
        put(`${key}|${key2}|sum`, cellValue(cells.get('D')));
      }
      break;
    case 'report.pivot':
    case 'report.chart': {
      const header = sheet.rows.get(1) ?? new Map<string, ReadCell>();
      const columns = [...header.keys()].filter((l) => l !== 'A').sort(byColumn);
      for (const l of columns) cols.add(String(cellValue(header.get(l)) ?? ''));
      for (const [, cells] of data) {
        const key = String(cellValue(cells.get('A')) ?? '');
        rows.push(key);
        for (const l of columns) {
          put(`${key}|${String(cellValue(header.get(l)) ?? '')}|sum`, cellValue(cells.get(l)));
        }
      }
      break;
    }
    case 'report.compare': {
      expect(data.length, 'one row in Figures').toBe(1);
      const cells = data[0]?.[1] ?? new Map<string, ReadCell>();
      put('now', cellValue(cells.get('B')));
      put('before', cellValue(cells.get('C')));
      put('change', cellValue(cells.get('D')));
      put('percent', cellValue(cells.get('E')));
      break;
    }
    case 'report.list':
      for (const [, cells] of data) {
        const title = String(cellValue(cells.get('A')) ?? '');
        rows.push(title);
        put(`${title}|code`, cellValue(cells.get('B')));
      }
      break;
  }
  return { rows, cols: [...cols].sort(), values };
}

/** The heading of a column in the file: a field's name (its key here) or a measure's text. */
const headingText = (heading: string): string =>
  heading === 'count'
    ? 'Count'
    : heading === 'sum'
      ? `Sum of ${keyOf(FIELD_KEY.measure)}`
      : keyOf(heading);

// ---------- a case ----------

/** Sends the queries of a screen case and holds each answer to the oracle's; the answers as sent. */
export async function expectScreen(c: Part10bCase): Promise<unknown[]> {
  const type = typeIn(SCHEMA, c.storage);
  const { named, all, ...rest } = needsOf(type, c.block);
  const limit = 'limit' in rest ? (rest.limit as number) : 100;
  // Every need of the block's definition is one of the named ones, in order.
  expect(all, 'the needs of the definition').toEqual(Object.values(named));
  const client = app.as(sessions.get(c.person.key) as TestSession, host);
  expect(c.screen.length).toBe(Object.keys(named).length);
  const sent: unknown[] = [];
  for (const { spec, answer } of c.screen) {
    const where = `${c.title}: ${spec.name}`;
    const need = (named as unknown as Record<string, PrintNeed>)[spec.name];
    if (!need) throw new Error(`${where}: no need`);
    expectNeedIs(type, spec, need, where);
    const { procedure, input } = inputOf(need, limit);
    const res = await client.call(procedure, input);
    const numbers = expectAnswer(type, res.status, res.data, answer, where);
    expectAbsent(c.absent, JSON.stringify(res.data ?? null), numbers, where);
    sent.push(res.data);
  }
  return sent;
}

/** The spreadsheet of a case: its one sheet, and the notices of the export. */
export interface MadeSheet {
  sheet: ReadSheet;
  notices: ExportedReport['notices'];
}

/** The sheet of the case's person and page, from the export they share with other cases. */
export async function sheetOf(c: Part10bCase): Promise<MadeSheet> {
  const exported = await exportFor(c.person, PAGE_IDS[c.storage][c.block]);
  expect(exported.contentType).toBe(
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  );
  const { sheets } = readXlsx(exported.bytes);
  // One block per page: one sheet, the comparison's in "Figures".
  expect(sheets).toHaveLength(1);
  return { sheet: sheets[0] as ReadSheet, notices: exported.notices };
}

/** The sheet holds what the oracle expects of the case, and none of its markers. */
export function expectSheet(c: Part10bCase, { sheet, notices }: MadeSheet): void {
  const file = c.file;
  if (!file) throw new Error(`${c.title}: no file outcome`);
  const cells = [...sheet.rows.values()].flatMap((r) => [...r.values()]);
  if (file.sheet) {
    const title = blockTitle(c.block, c.storage);
    expect(sheet.name).toBe(c.block === 'report.compare' ? 'Figures' : title);
    expect(factsOfSheet(c.block, sheet), c.title).toEqual(file.facts);
    if (file.headings !== null) {
      const header = [...(sheet.rows.get(1) ?? new Map<string, ReadCell>()).entries()];
      expect(
        header.sort(([a], [b]) => byColumn(a, b)).map(([, x]) => x.v),
        `${c.title}: headings`,
      ).toEqual(file.headings.map(headingText));
    }
  } else {
    // The block is not there: an empty sheet with the page's title, no heading, no row.
    expect(sheet.name).toBe(pageTitle(c.storage, c.block));
    expect(cells, c.title).toEqual([]);
    expect(file.facts).toEqual({ rows: [], cols: [], values: {} });
  }
  // Nothing is said of what is hidden: no notice of any kind, no name, no title of a gone block.
  expect(notices, `${c.title}: notices`).toEqual([]);
  const text = [sheet.name, ...cells.map((x) => x.v)].join('\n');
  for (const word of file.untold) expect(text, `${c.title}: ${word}`).not.toContain(word);
  const numbers = cells.filter((x) => x.t === 'n').map((x) => Number(x.v));
  expectAbsent(c.absent, text, numbers, c.title);
}
