// The report permission matrix of part 10B (docs/design/part-10.md section 5, T10B, "K2 cases";
// 2.22, 2.25; KPI K2 beside the frozen `../contract/matrix.test.ts`). Every case of
// `part-10b-oracle.ts` runs on both storage settings for one person of a real tenant: the
// reported type of each storage, the persons' roles (the oracle's `RoleDef`s) and one report page
// per block and storage are published as the tenant's own objects, each person holds one role
// and is signed in. What a case sees must be what the reference model expects:
// - screen: the block's needs from `@erp/print/report` (the named needs and `needs` of its
//   definition), sent to `records.totals` and `records.list` with the person's session through
//   the client API (`testApp().as(...)`), so the zod schema with `thenBy` and the person's store
//   answer, refusals as the API answers them;
// - spreadsheet: `exportReport` on a stored `report` output of the person, the bytes unzipped
//   with `fflate` and the sheet read back (`readXlsx`). The pages have a `report.export`, as a page
//   with export buttons does, so a page whose one block is gone for the person is still a report.
// Records are made through a `systemPolicy()` store (tests may). Every case asserts the absence
// of the markers only a forbidden row, the deleted record, the other storage or a hidden field
// holds.

import { getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createRecordStore, type RecordStore, type RecordTypeDef, type Values } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
  BLOCK_FIELDS,
  BLOCKS,
  type Block,
  blockSettings,
  blockTitle,
  type Facts,
  FIELD_KEY,
  FIELD_MODES,
  fieldOf,
  fixtureOf,
  type Group,
  keyOf,
  PATHS,
  PERSONS,
  type Person,
  part10bCases,
  part10bSchema,
  type QuerySpec,
  RANGE,
  READ_RULES,
  type Row,
  type ScreenAnswer,
  type Storage,
  typeIn,
} from './part-10b-oracle.ts';

const SCHEMA = part10bSchema();
/** The tenant's features a report page and its export need (no test plan has them). */
const FEATURES = ['reports.pages', 'reports.export'] as const;
const seedActor = { userId: null, staffId: null, requestId: 'part-10b-seed' };

it('the matrix of part 10B has at least 80 cases on each storage setting (design part 10, section 5)', () => {
  const fields = BLOCKS.reduce((n, b) => n + BLOCK_FIELDS[b].length, 0);
  const product = READ_RULES.length * fields * FIELD_MODES.length * PATHS.length;
  let total = 0;
  for (const storage of STORAGES) {
    const n = part10bCases(typeIn(SCHEMA, storage), storage).length;
    expect(n).toBe(product);
    expect(n).toBeGreaterThanOrEqual(80);
    total += n;
  }
  expect(total).toBe(352);
});

// ---------- the tenant ----------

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

beforeAll(async () => {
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
        ...STORAGES.flatMap(pageObjects),
      ],
    },
  });
  await grantFeatures(tenant.tenantId, FEATURES);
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
}, 600_000);
afterAll(() => {
  vi.unstubAllEnvs();
});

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

// ---------- the cases ----------

describe.each(STORAGES)('report permission matrix of part 10B on %s storage', (storage) => {
  const type = typeIn(SCHEMA, storage);
  const cases = part10bCases(type, storage);

  for (const c of cases) {
    it(c.title, async () => {
      expect.hasAssertions();
      if (c.path === 'screen') {
        const { named, all, ...rest } = needsOf(type, c.block);
        const limit = 'limit' in rest ? (rest.limit as number) : 100;
        // Every need of the block's definition is one of the named ones, in order.
        expect(all, 'the needs of the definition').toEqual(Object.values(named));
        const client = app.as(sessions.get(c.person.key) as TestSession, host);
        expect(c.screen.length).toBe(Object.keys(named).length);
        for (const { spec, answer } of c.screen) {
          const where = `${c.title}: ${spec.name}`;
          const need = (named as unknown as Record<string, PrintNeed>)[spec.name];
          if (!need) throw new Error(`${where}: no need`);
          expectNeedIs(type, spec, need, where);
          const { procedure, input } = inputOf(need, limit);
          const res = await client.call(procedure, input);
          const numbers = expectAnswer(type, res.status, res.data, answer, where);
          expectAbsent(c.absent, JSON.stringify(res.data ?? null), numbers, where);
        }
        return;
      }

      const file = c.file;
      if (!file) throw new Error(`${c.title}: no file outcome`);
      const exported = await exportFor(c.person, PAGE_IDS[storage][c.block]);
      expect(exported.contentType).toBe(
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      );
      const { sheets } = readXlsx(exported.bytes);
      // One block per page: one sheet, the comparison's in "Figures".
      expect(sheets).toHaveLength(1);
      const sheet = sheets[0] as ReadSheet;
      const cells = [...sheet.rows.values()].flatMap((r) => [...r.values()]);
      if (file.sheet) {
        const title = blockTitle(c.block, storage);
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
        expect(sheet.name).toBe(pageTitle(storage, c.block));
        expect(cells, c.title).toEqual([]);
        expect(file.facts).toEqual({ rows: [], cols: [], values: {} });
      }
      // Nothing is said of what is hidden: no notice of any kind, no name, no title of a gone block.
      expect(exported.notices, `${c.title}: notices`).toEqual([]);
      const text = [sheet.name, ...cells.map((x) => x.v)].join('\n');
      for (const word of file.untold) expect(text, `${c.title}: ${word}`).not.toContain(word);
      const numbers = cells.filter((x) => x.t === 'n').map((x) => Number(x.v));
      expectAbsent(c.absent, text, numbers, c.title);
    }, 60_000);
  }
});
