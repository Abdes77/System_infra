// `GET /api/audit/export?from=&to=&format=csv|jsonl` (docs/design/part-12.md 4.3; autobuild/SPEC.md
// Q12.84): the workspace's admins download their own audit log for a window of at most 366 days,
// with exactly the rows, staff names and masked details of `audit.list` (`auditItems`). A plain
// route and not a procedure, because the browser saves the answer as a file and the rows are sent
// page by page. The checks are those of an rpc call of `audit.list`, done by the same code
// (`authorizeProcedure` with that procedure's meta), so `createApp` mounts it with their deps.
// Every download is itself in the log: the row `audit.export` is committed before the first byte,
// and without it nothing is sent.
import { contract, type ProcedureMeta } from '@erp/api-contract';
import {
  type AuditPageFilter,
  auditDateOf,
  commitChange,
  decodeAuditCursor,
  TenantBusyError,
} from '@erp/db';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { type AppEnv, type TenantContext, tenantContext } from '../middleware/context.ts';
import { fail } from '../middleware/errors.ts';
import { hostingRefusal } from '../middleware/hosting.ts';
import { type AuthorizeDeps, authorizeProcedure, endOfTenantRequest } from '../middleware/rpc.ts';
import {
  type AuditFilterInput,
  type AuditItem,
  auditFilterIssues,
  auditFilterOf,
  auditItems,
} from '../procedures/audit.ts';
import { csvLine, neutralise } from '../procedures/csv.ts';

/** The longest window of one export. */
export const AUDIT_EXPORT_MAX_DAYS = 366;
/** The rows read, masked and sent at a time. */
export const AUDIT_EXPORT_PAGE = 200;

const DAY = 86_400_000;
/** The longest `action` and `objectKind` the input of `audit.list` takes. */
const TEXT_MAX = 200;
/** An ISO date (midnight UTC), or an ISO time with its zone. */
const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

const FORMATS = {
  csv: 'text/csv; charset=utf-8',
  jsonl: 'application/x-ndjson',
} as const;
type Format = keyof typeof FORMATS;
const isFormat = (text: string): text is Format => Object.hasOwn(FORMATS, text);

/** The columns of the CSV: the keys of an item of `audit.list`, in its order. */
const COLUMNS = [
  'id',
  'at',
  'actorUserId',
  'actorStaffId',
  'staffName',
  'action',
  'objectKind',
  'objectId',
  'detail',
  'requestId',
] as const satisfies readonly (keyof AuditItem)[];

interface ExportQuery {
  from: string;
  to: string;
  format: Format;
  /** The optional filters that were given. */
  filters: Omit<AuditFilterInput, 'from' | 'to'>;
}
type Issue = { path: string; code: string };

/** The query of the request, or why it is refused. */
function readQuery(c: Context<AppEnv>): { query: ExportQuery } | { issues: Issue[] } {
  const issues: Issue[] = [];
  const window: { from?: string; to?: string } = {};
  for (const path of ['from', 'to'] as const) {
    const text = c.req.query(path);
    if (!text) issues.push({ path, code: 'required' });
    else if (!isoDate.safeParse(text).success) issues.push({ path, code: 'invalid_date' });
    else window[path] = text;
  }
  const format = c.req.query('format') ?? 'csv';
  if (!isFormat(format)) issues.push({ path: 'format', code: 'invalid_value' });

  const filters: ExportQuery['filters'] = {};
  const actorUserId = c.req.query('actorUserId');
  if (actorUserId !== undefined) filters.actorUserId = actorUserId;
  for (const path of ['action', 'objectKind'] as const) {
    const text = c.req.query(path);
    // An empty text filters nothing, as in `audit.list`.
    if (!text) continue;
    if (text.length > TEXT_MAX) issues.push({ path, code: 'too_long' });
    else filters[path] = text;
  }
  const staffOnly = c.req.query('staffOnly');
  if (staffOnly === 'true' || staffOnly === 'false') filters.staffOnly = staffOnly === 'true';
  else if (staffOnly !== undefined) issues.push({ path: 'staffOnly', code: 'invalid_value' });

  issues.push(...auditFilterIssues({ ...window, ...filters }));
  const { from, to } = window;
  if (issues.length > 0 || !from || !to || !isFormat(format)) return { issues };
  const length = (auditDateOf(to) as number) - (auditDateOf(from) as number);
  if (length < 0 || length > AUDIT_EXPORT_MAX_DAYS * DAY) {
    return { issues: [{ path: 'to', code: 'out_of_range' }] };
  }
  return { query: { from, to, format, filters } };
}

/** Records the export in the log it exports; a failure throws, so nothing is sent. */
async function recordExport(t: TenantContext, query: ExportQuery): Promise<void> {
  const { from, to, format } = query;
  const detail = { from, to, format, filters: { ...query.filters } };
  await commitChange(t.db, {
    actor: t.actor,
    action: 'audit.export',
    object: { kind: 'audit', id: t.tenant.id },
    // The grant was checked by the request path, like that of `audit.list`.
    authorize: async () => {},
    validate: async () => {},
    apply: async () => detail,
    audit: () => detail,
    events: () => [{ topic: 'audit.exported', payload: detail }],
  });
}

/** The text of one cell: `detail` as JSON, nothing for null; never a formula. */
function cell(item: AuditItem, key: (typeof COLUMNS)[number]): string {
  const value = item[key];
  if (key === 'detail') return neutralise(JSON.stringify(value));
  return value === null ? '' : neutralise(String(value));
}

const LINES: Record<Format, { header: string; line: (item: AuditItem) => string }> = {
  csv: {
    header: `${csvLine(COLUMNS)}\r\n`,
    line: (item) => `${csvLine(COLUMNS.map((key) => cell(item, key)))}\r\n`,
  },
  jsonl: { header: '', line: (item) => `${JSON.stringify(item)}\n` },
};

/**
 * The file as a stream of pages, read as fast as the caller takes them; one page is in memory at
 * a time. The first page is read before this resolves, so a failure there is still an error
 * answer. A later failure breaks the download off (never a file that looks whole) and goes to
 * `failed`. A caller who leaves while a page is read ends the reading; that is no failure.
 */
async function exportBody(
  t: TenantContext,
  filter: AuditPageFilter,
  format: Format,
  failed: (error: unknown) => void,
): Promise<ReadableStream<Uint8Array>> {
  const { header, line } = LINES[format];
  const encoder = new TextEncoder();
  const read = (cursor: string | null) => {
    const after = cursor === null ? null : decodeAuditCursor(cursor);
    // Null asks for the first page: the file would start again from the newest row, without end.
    if (cursor !== null && after === null) {
      throw new Error('audit export: the cursor of the next page could not be read');
    }
    return auditItems(t, filter, after, AUDIT_EXPORT_PAGE);
  };
  let ready: Awaited<ReturnType<typeof read>> | null = await read(null);
  let next: string | null = null;
  let start = header;
  let left = false;
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          const page = ready ?? (await read(next));
          ready = null;
          if (left) return;
          const text = start + page.items.map(line).join('');
          start = '';
          next = page.nextCursor;
          if (text !== '') controller.enqueue(encoder.encode(text));
          if (next === null) controller.close();
        } catch (error) {
          failed(error);
          controller.error(error);
        }
      },
      cancel() {
        left = true;
      },
    },
    { highWaterMark: 0 },
  );
}

/**
 * Whether the browser says a page of another hostname started the request. The export writes a row
 * under the name of the signed-in person, but it is a GET, which the origin stage (F-08) lets
 * through and for which a link sends the cookie; without this any page could fill the log with
 * exports nobody asked for. An address typed in (`none`) and a caller without the header pass.
 */
function startedElsewhere(c: Context<AppEnv>): boolean {
  const site = c.req.header('sec-fetch-site');
  return site === 'cross-site' || site === 'same-site';
}

/** Mounts the export at `path` with the deps of the rpc stage, after the host stage. */
export function mountAuditExport(app: Hono<AppEnv>, path: string, deps: AuthorizeDeps): void {
  const meta = contract.audit.list['~orpc'].meta as ProcedureMeta;
  // Every answer of the path, the file and each refusal or failure, is never cached and carries
  // the `RateLimit-*` headers, as an answer of the rpc stage does.
  app.use(path, async (c, next) => {
    await next();
    endOfTenantRequest(c, c.res.headers);
    c.res.headers.set('cache-control', 'no-store');
  });
  app.get(path, async (c) => {
    if (startedElsewhere(c)) return fail(c, 'FORBIDDEN');
    const checked = await authorizeProcedure(c, meta, deps);
    if (!checked.ok) return checked.response;
    const t = tenantContext(checked.ctx);
    const read = readQuery(c);
    if ('issues' in read) return fail(c, 'VALIDATION', { issues: read.issues });
    const { query } = read;
    const requestId = c.get('requestId');
    // The UTC days of the window: a time's colons do not belong in a file name.
    const day = (text: string) => new Date(auditDateOf(text) as number).toISOString().slice(0, 10);
    const headers = {
      'content-type': FORMATS[query.format],
      'content-disposition': `attachment; filename="audit-${day(query.from)}-${day(query.to)}.${query.format}"`,
      'x-request-id': requestId,
    };
    // Hono answers HEAD with this handler: it asks for the headers only. No row of the log leaves,
    // so none is read and no export is recorded.
    if (c.req.method === 'HEAD') return new Response(null, { status: 200, headers });

    await recordExport(t, query);
    const filter = auditFilterOf({ from: query.from, to: query.to, ...query.filters });
    const body = await exportBody(t, filter, query.format, (error) => {
      // The cap on database work refused a later page: the download breaks off, which is no
      // failure to report (design part 6, 2.9). Nor is the refusal of a database the tenant is
      // moving from (design part 30, 2.4).
      if (error instanceof TenantBusyError || hostingRefusal(error)) return;
      // The app's `onError` does not see a failure after the answer began.
      Promise.resolve()
        .then(() => deps.report?.(error, { requestId }))
        .catch(() => {});
    });
    return new Response(body, { status: 200, headers });
  });
}
