// Helpers of the report loader suite (step T10BS13; design part 10, 2.22, 2.25, section 5 T10B): a
// print workspace (`printWorkspace` of `../print/support.ts`) with a text field that tags the deals
// of a case and a role that hides a measure field and a grouping field of deals; a record store
// that records every call made through it; a store that only answers `totals`; and the live count
// and costly filter that make the guard of records.md §6.13 stop a total, as
// `packages/records/test/guard/` does.
//
// The export suites (step T10BS04; design 2.25 to 2.27, 4.3 "Server") add: a print workspace with
// report pages published as the tenant's own objects and `reports.pages`, `reports.export` and
// `notifications.inbox` switched on (`exportWorkspace`); report outputs created as the procedure
// `reports.export` will create them; a reader of `.xlsx` files (unzipped with `fflate`, the XML
// read with patterns); and many rows of one record type seeded in one statement for the row caps.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BlockNode, ConfigObject } from '@erp/config';
import { commitChange, type TenantWriteTx } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import type { PrintTotalsNeed } from '@erp/print/walk';
import type { RecordStore, TotalsQuery, TotalsResult } from '@erp/records';
import type { Expr, ExprNode } from '@erp/records/expr';
import { strFromU8, unzipSync } from 'fflate';
import { vi } from 'vitest';
import { createOutput, type OutputFormat, type OutputRow } from '../../src/print/outputs.ts';
import {
  dealField,
  grantFeatures,
  inTenant,
  type PrintWorkspace,
  printWorkspace,
} from '../print/support.ts';
import {
  AMOUNT,
  COMPANY,
  DEAL,
  NAME,
  objectOf,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
} from '../procedures/support.ts';

export const CONTACT = objectOf('record_type', 'contact').id;
export const DEAL_CONTACT = objectOf('field', 'contact', DEAL).id;
export const DEAL_COMPANY = objectOf('field', 'company', DEAL).id;
export const DEAL_OWNER = objectOf('field', 'owner', DEAL).id;
export const DESCRIPTION = objectOf('field', 'description', DEAL).id;
export const COMPANY_NAME = objectOf('field', 'name', COMPANY).id;
export const CONTACT_LAST = objectOf('field', 'last_name', CONTACT).id;

/** A text field of deals that tags the deals of one case. */
export const TAG = newId();
/** Reads deals, contacts and companies; never sees a deal's amount nor its contact. */
export const REPORT_HIDING_ROLE = newId();

const allow = { allow: true };
const hidingRole = {
  id: REPORT_HIDING_ROLE,
  kind: 'role',
  key: 'x_report_hiding',
  rev: 1,
  body: {
    name: { en: 'Report hiding' },
    grants: {},
    rules: {
      [DEAL]: { read: allow, fields: { [AMOUNT]: 'hidden', [DEAL_CONTACT]: 'hidden' } },
      [CONTACT]: { read: allow },
      [COMPANY]: { read: allow },
    },
  },
} as ConfigObject;

/** A print workspace with `TAG` and `REPORT_HIDING_ROLE`, the role held by the mover alone. */
export async function reportWorkspace(): Promise<PrintWorkspace> {
  const ws = await printWorkspace([dealField(TAG, 'x_report_tag', { type: 'text' }), hidingRole]);
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'report-load-seed' },
    ws.mover.userId,
    [REPORT_HIDING_ROLE],
  );
  return ws;
}

export const expr = (root: ExprNode): Expr => ({ v: 1, root });
/** The deals tagged `tag`. */
export const tagged = (tag: string): Expr =>
  expr({ op: 'eq', left: { field: TAG }, right: { value: tag } });

/**
 * A filter that is costly on every row: `parts` `contains` tests of `field` against words no value
 * holds (the filter of `packages/records/test/guard/support.ts`).
 */
export const costly = (field: string, parts = 90): Expr =>
  expr({
    op: 'or',
    args: Array.from({ length: parts }, (_, i) => ({
      op: 'contains',
      left: { field },
      right: { value: `qx${i}zq` },
    })),
  } as ExprNode);

/** A totals need of deals with `rest`; `report: true` only where `rest` says so. */
export const totalsNeed = (rest: Partial<PrintTotalsNeed>): PrintTotalsNeed => ({
  source: 'records',
  kind: 'totals',
  typeId: DEAL,
  measures: [{ fn: 'count' }],
  ...rest,
});

/** One call made through a spied store. */
export interface StoreCall {
  method: string;
  args: unknown[];
}

/** `store` with every method call recorded in `calls` (the query copied as it was sent). */
export function spyStore(store: RecordStore): { store: RecordStore; calls: StoreCall[] } {
  const calls: StoreCall[] = [];
  const spied = new Proxy(store, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        calls.push({ method: String(prop), args: structuredClone(args) });
        return value.apply(target, args);
      };
    },
  });
  return { store: spied, calls };
}

/** The `totals` queries among `calls`. */
export const totalsCalls = (calls: readonly StoreCall[]): TotalsQuery[] =>
  calls.filter((c) => c.method === 'totals').map((c) => c.args[0] as TotalsQuery);

/** A store that answers `totals` with `answer` and refuses every other method. */
export function totalsStore(answer: (q: TotalsQuery) => Promise<TotalsResult>): RecordStore {
  const refuse = () => {
    throw new Error('not used by this test');
  };
  return {
    totals: answer,
    list: refuse,
    get: refuse,
    labels: refuse,
    getMany: refuse,
    create: refuse,
    update: refuse,
    remove: refuse,
    history: refuse,
  } as unknown as RecordStore;
}

/** Sets the live count of `typeId` as the job `records.counts` writes it; `null` removes it. */
export async function setLiveCount(
  tenantId: string,
  typeId: string,
  count: number | null,
): Promise<void> {
  if (count === null) {
    await inTenant(tenantId, 'delete from tenant.record_counts where type_id = $1::uuid', [typeId]);
    return;
  }
  await inTenant(
    tenantId,
    `insert into tenant.record_counts (tenant_id, type_id, live_count, counted_at)
     values (current_setting('app.tenant_id')::uuid, $1::uuid, $2::bigint, now())
     on conflict (tenant_id, type_id)
     do update set live_count = excluded.live_count, counted_at = excluded.counted_at`,
    [typeId, String(count)],
  );
}

// ---------- the export suites (T10BS04) ----------

export { AMOUNT, DEAL, NAME, PROBABILITY, STAGE };
/** The deal's date field `expected_close` and its person field `owner`. */
export const CLOSE = objectOf('field', 'expected_close', DEAL).id;
export const OWNER = objectOf('field', 'owner', DEAL).id;

/** The features a report suite switches on besides `PRINT_FEATURES`. */
export const REPORT_FEATURES = ['reports.pages', 'reports.export', 'notifications.inbox'] as const;

/** A record type of many rows (seeded by `bulkRows`) and its text field. */
export const BULK_TYPE = newId();
export const BULK_NAME = newId();

/** Reads the bulk type: held by the admin with the template's admin role. */
export const BULK_READER = newId();

/** The report pages of the workspace. */
export const REPORTS = {
  /** Parameters, a comparison, two tables, a list of deals, a text block the file leaves out and an export on Letter landscape. */
  main: newId(),
  /** A list of the bulk type, for the row caps. */
  bulk: newId(),
  /** A table of deals ranged on `createdAt` (a date-time): the range in the person's zone. */
  zone: newId(),
  /** A page without report blocks. */
  plain: newId(),
} as const;

/** The marker in the names of the deals the suites create. */
export const MARK = `Rpt${newId().slice(-6)}`;

/** A block node (version 1). */
export const block = (
  type: string,
  settings: Record<string, unknown>,
  children?: BlockNode[],
): BlockNode => ({ id: newId(), type, v: 1, settings, ...(children ? { children } : {}) });

/** A page `id` of report blocks under a screen container, with the date variables `from`, `to`. */
export function reportPage(
  id: string,
  key: string,
  title: string,
  blocks: BlockNode[],
  vars: { name: string; type: 'date' | 'id' | 'text' }[] = [],
): ConfigObject {
  return {
    id,
    kind: 'page',
    key,
    rev: 1,
    body: {
      title: { en: title, ar: `تقرير ${title}` },
      params: [],
      vars: [{ name: 'from', type: 'date' }, { name: 'to', type: 'date' }, ...vars],
      feature: 'reports.pages',
      root: block('stack', {}, blocks),
    },
  } as ConfigObject;
}

const exportBlock = (more: Record<string, unknown> = {}) =>
  block('report.export', { formats: ['pdf', 'xlsx'], ...more });

/** The tenant objects of the report suites. */
export function reportObjects(): ConfigObject[] {
  return [
    {
      id: BULK_TYPE,
      kind: 'record_type',
      key: 'x_report_bulk',
      rev: 1,
      body: {
        name: { en: 'Bulk row' },
        pluralName: { en: 'Bulk rows' },
        storage: 'json',
        labelFieldId: BULK_NAME,
      },
    } as ConfigObject,
    {
      id: BULK_NAME,
      kind: 'field',
      key: 'x_bulk_name',
      rev: 1,
      body: { typeId: BULK_TYPE, type: 'text', name: { en: 'Bulk name' }, order: 10 },
    } as ConfigObject,
    {
      id: BULK_READER,
      kind: 'role',
      key: 'x_report_bulk_reader',
      rev: 1,
      body: {
        name: { en: 'Bulk reader' },
        grants: {},
        rules: { [BULK_TYPE]: { read: { allow: true } } },
      },
    } as ConfigObject,
    reportPage(
      REPORTS.main,
      'x_report_main',
      'Deal report',
      [
        block('report.params', {
          items: [
            { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisYear' },
            { kind: 'user', var: 'owner' },
          ],
        }),
        block('report.compare', {
          typeId: DEAL,
          dateFieldId: CLOSE,
          fromVar: 'from',
          toVar: 'to',
          measure: { fn: 'count' },
          compareWith: 'previousYear',
          label: { en: 'Deals closing' },
        }),
        block('report.table', {
          typeId: DEAL,
          title: { en: 'By stage' },
          range: { fieldId: CLOSE, fromVar: 'from', toVar: 'to' },
          groupBy: { field: STAGE },
          measures: [
            { key: 'n', fn: 'count' },
            { key: 'total', fn: 'sum', field: AMOUNT },
          ],
        }),
        block('report.table', {
          typeId: DEAL,
          title: { en: 'By owner' },
          groupBy: { field: OWNER },
          measures: [{ key: 'deals', fn: 'count' }],
        }),
        block('report.list', {
          typeId: DEAL,
          title: { en: 'Deals' },
          filter: {
            v: 1,
            root: { op: 'startsWith', left: { field: NAME }, right: { value: MARK } },
          },
          sort: [{ field: NAME, dir: 'asc' }],
          columns: [NAME, AMOUNT, PROBABILITY, CLOSE],
        }),
        block('text', { text: { en: 'A screen block' } }),
        exportBlock({ paper: 'Letter', orientation: 'landscape' }),
      ],
      [{ name: 'owner', type: 'id' }],
    ),
    reportPage(REPORTS.bulk, 'x_report_bulk', 'Bulk report', [
      block('report.list', { typeId: BULK_TYPE, columns: [BULK_NAME] }),
      exportBlock(),
    ]),
    reportPage(REPORTS.zone, 'x_report_zone', 'Zone report', [
      block('report.table', {
        typeId: DEAL,
        title: { en: 'Created' },
        range: { fieldId: 'createdAt', fromVar: 'from', toVar: 'to' },
        groupBy: { field: STAGE },
        measures: [{ key: 'n', fn: 'count' }],
      }),
      exportBlock(),
    ]),
    {
      id: REPORTS.plain,
      kind: 'page',
      key: 'x_report_plain',
      rev: 1,
      body: {
        title: { en: 'Plain page' },
        params: [],
        vars: [],
        root: block('text', { text: { en: 'No report' } }),
      },
    } as ConfigObject,
  ];
}

/**
 * A print workspace with `reportObjects()`, the suite's own `extra` objects, and the report
 * features on (the export suites).
 */
export async function exportWorkspace(extra: ConfigObject[] = []): Promise<PrintWorkspace> {
  const ws = await printWorkspace([...reportObjects(), ...extra]);
  await grantFeatures(ws.tenantId, REPORT_FEATURES);
  await setUserRoles(
    ws.db,
    { userId: null, staffId: null, requestId: 'report-export-seed' },
    ws.members.admin.userId,
    [ROLE_IDS.admin, BULK_READER],
  );
  return ws;
}

/** Switches the `features` of the tenant off (or on) with its override row. */
export async function setFeatures(tenantId: string, features: Record<string, boolean>) {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, JSON.stringify(features)],
    ),
  );
}

const seedActor = { userId: null, staffId: null, requestId: 'reports-seed' };

/** A change of the test (system actor) whose effect is `apply`. */
export const inChange = <T>(ws: PrintWorkspace, apply: (tx: TenantWriteTx) => Promise<T>) =>
  commitChange(ws.db, {
    actor: seedActor,
    action: 'reports.test',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply,
    audit: () => ({}),
    events: () => [{ topic: 'reports.test', payload: {} }],
  });

export interface ReportRequest {
  pageId?: string;
  format?: OutputFormat;
  vars?: Record<string, string | number | boolean | null>;
  lang?: string;
  timeZone?: string;
  /** Queue the job of the format in the same change. */
  queue?: boolean;
}

/** The job of an export format. */
export const jobOf = (format: OutputFormat) => `reports.export.${format}`;

/** A report output asked for by `userId`, as the procedure `reports.export` will create it. */
export function requestReport(
  ws: PrintWorkspace,
  userId: string,
  request: ReportRequest = {},
): Promise<OutputRow> {
  const format = request.format ?? 'pdf';
  return inChange(ws, async (tx) => {
    const row = await createOutput(tx, {
      userId,
      source: 'report',
      format,
      pageId: request.pageId ?? REPORTS.main,
      lang: request.lang ?? 'en',
      timeZone: request.timeZone ?? 'UTC',
      vars: request.vars ?? {},
      permVersion: 1,
    });
    if (request.queue) await enqueueJob(tx, jobOf(format), { outputId: row.id });
    return row;
  });
}

/** Queues the job of `row` again (a fresh event). */
export const queueAgain = (ws: PrintWorkspace, row: OutputRow) =>
  inChange(ws, (tx) => enqueueJob(tx, jobOf(row.format), { outputId: row.id }));

/** Points the object store and the fake renderer at fresh folders of this run. */
export function reportEnv(): () => void {
  const objects = mkdtempSync(join(tmpdir(), 'erp-reports-objects-'));
  const pdfDir = mkdtempSync(join(tmpdir(), 'erp-reports-pdf-'));
  return () => {
    vi.stubEnv('FILES_S3_BUCKET', '');
    vi.stubEnv('FILES_SCAN', 'eicar');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_ENV', 'test');
    vi.stubEnv('FILES_DIR', objects);
    vi.stubEnv('FAKE_PDF_DIR', pdfDir);
    vi.stubEnv('PDF_RENDERER_URL', '');
  };
}

/**
 * Seeds `count` rows of `BULK_TYPE` named `Row 00001` and on, in the table the tenant's records
 * layout reads, in one statement as the migrator. Ids come from `gen_random_uuid()` (this test
 * only, as the notification KPI test does: rows that never leave it).
 */
export async function bulkRows(tenantId: string, count: number): Promise<void> {
  await withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const [layout] = await c.query<{ value: string }>(
      `select coalesce(
         (select value from tenant.storage_state where tenant_id = $1::uuid and key = 'records'),
         (select value from storage.defaults where key = 'records')) as value`,
      [tenantId],
    );
    const table = layout?.value === 'split' ? 'tenant.records_v2' : 'tenant.records';
    await c.query(
      `insert into ${table} (tenant_id, id, type_id, data)
       select $1::uuid, gen_random_uuid(), $2::uuid,
              jsonb_build_object($3::text, 'Row ' || lpad(g::text, 5, '0'))
         from generate_series(1, $4::int) as g`,
      [tenantId, BULK_TYPE, BULK_NAME, count],
    );
    await c.query('commit');
  });
}

/** One cell of a sheet: its type (`s` text, `n` number, `b` boolean), its style and its value. */
export interface ReadCell {
  t: 's' | 'n' | 'b';
  s: number;
  v: string;
}

export interface ReadSheet {
  name: string;
  /** Rows by their number (1 is the header); cells by column letter. */
  rows: Map<number, Map<string, ReadCell>>;
}

const xmlUnescape = (text: string) =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** The sheets of an `.xlsx` file in workbook order, and its styles part. */
export function readXlsx(bytes: Uint8Array): { sheets: ReadSheet[]; styles: string } {
  const files = unzipSync(bytes);
  const text = (name: string) => {
    const file = files[name];
    if (!file) throw new Error(`xlsx: no part ${name}`);
    return strFromU8(file);
  };
  const workbook = text('xl/workbook.xml');
  const names = [...workbook.matchAll(/<sheet name="([^"]*)"/g)].map((m) =>
    xmlUnescape(m[1] ?? ''),
  );
  const sheets = names.map((name, i): ReadSheet => {
    const xml = text(`xl/worksheets/sheet${i + 1}.xml`);
    const rows = new Map<number, Map<string, ReadCell>>();
    for (const row of xml.matchAll(/<row r="(\d+)"[^>]*>(.*?)<\/row>/g)) {
      const cells = new Map<string, ReadCell>();
      for (const c of (row[2] ?? '').matchAll(/<c r="([A-Z]+)\d+"([^>]*)>(.*?)<\/c>/g)) {
        const attrs = c[2] ?? '';
        const body = c[3] ?? '';
        const type = /t="([^"]+)"/.exec(attrs)?.[1];
        const style = Number(/s="(\d+)"/.exec(attrs)?.[1] ?? 0);
        const value =
          type === 'inlineStr'
            ? xmlUnescape(/<t[^>]*>(.*?)<\/t>/s.exec(body)?.[1] ?? '')
            : (/<v>(.*?)<\/v>/.exec(body)?.[1] ?? '');
        cells.set(c[1] ?? '', {
          t: type === 'inlineStr' ? 's' : type === 'b' ? 'b' : 'n',
          s: style,
          v: value,
        });
      }
      rows.set(Number(row[1]), cells);
    }
    return { name, rows };
  });
  return { sheets, styles: text('xl/styles.xml') };
}

/** The texts of a sheet's row `r`, by column order. */
export function rowTexts(sheet: ReadSheet, r: number): string[] {
  const row = sheet.rows.get(r);
  if (!row) return [];
  return [...row.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, c]) => c.v);
}

/** The notifications of `kind` in the tenant, with their user and creation time. */
export const notificationsOf = (ws: PrintWorkspace, kind: string) =>
  inTenant<{ user_id: string; subject: unknown; dedupe_key: string; created_at: Date }>(
    ws.tenantId,
    `select user_id::text as user_id, subject, dedupe_key, created_at from tenant.notifications
      where tenant_id = $1::uuid and kind = $2 order by created_at`,
    [ws.tenantId, kind],
  );

/** The output's `finished_at` as the database holds it. */
export const finishedAt = async (ws: PrintWorkspace, outputId: string) =>
  (
    await inTenant<{ finished_at: Date | null }>(
      ws.tenantId,
      'select finished_at from tenant.print_outputs where tenant_id = $1::uuid and id = $2::uuid',
      [ws.tenantId, outputId],
    )
  )[0]?.finished_at ?? null;

/** The `file_objects` row of `fileId`, or null. */
export const fileRowOf = async (ws: PrintWorkspace, fileId: string) =>
  (
    await inTenant<Record<string, unknown>>(
      ws.tenantId,
      `select kind, name, content_type, size::int as size, status, uploaded_by::text as uploaded_by,
              deleted_at
         from tenant.file_objects where tenant_id = $1::uuid and id = $2::uuid`,
      [ws.tenantId, fileId],
    )
  )[0] ?? null;

/** `YYYY-MM-DD` of `now` in `timeZone`. */
export function dateIn(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** Gives the user `userId` the name `name` (members' names come from the sign-in library). */
export const nameUser = (userId: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]),
  );
