// What visitors reported of the websites (autobuild/SPEC.md Q45.1205, step TWS12S07b): the list for
// staff, working a report off, and the cleaning. The rows are written by `/_s/report` of the websites
// (packages/server/src/sites/report.ts, migration 4565). Platform tables only, so no tenant database is
// opened and nothing stands in the company's log: the company is not told of a report.
//
// The text and the e-mail address are a stranger's. They leave here in the list alone: in no alert, no
// mail, no audit row and no log line.
import type { StaffSiteReport } from '@erp/api-contract-admin';
import { authDb, type SqlRunner } from '@erp/db';
import { NotFoundError } from '@erp/records';
import { MICRO_TIME, microTimeExists } from '../keyset.ts';
import { addressesOf, mainAndFree } from './list.ts';

/** How many reports a page holds. */
export const REPORTS_PAGE = 50;
/** An e-mail address is emptied this many days after its report. */
export const REPORT_EMAIL_DAYS = 90;
/** Every report is deleted this many months after it was made, whatever became of it. */
export const REPORT_MONTHS = 24;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The place of a report in the list: its time to the microsecond, and its id. */
export interface ReportsCursor {
  at: string;
  id: string;
}

export const encodeReportsCursor = ({ at, id }: ReportsCursor): string =>
  Buffer.from(JSON.stringify([at, id]), 'utf8').toString('base64url');

/** The cursor in `text`; null when this list did not write it. */
export function decodeReportsCursor(text: string): ReportsCursor | null {
  try {
    const parts: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (!Array.isArray(parts) || parts.length !== 2) return null;
    const [at, id] = parts as unknown[];
    if (typeof at !== 'string' || !MICRO_TIME.test(at) || !microTimeExists(at)) return null;
    return typeof id === 'string' && UUID.test(id) ? { at, id } : null;
  } catch {
    return null;
  }
}

export interface ReportsFilter {
  state?: 'open' | 'done' | undefined;
  tenantId?: string | undefined;
  siteId?: string | undefined;
}

type ReportRow = {
  id: string;
  tenant_id: string;
  tenant_name: string;
  site_id: string;
  version_id: string;
  private: boolean;
  page: string;
  reason: StaffSiteReport['reason'];
  text: string;
  email: string | null;
  suspect: boolean;
  new_sender: boolean;
  state: StaffSiteReport['state'];
  at: Date;
  place: string;
  done_at: Date | null;
  done_by: string | null;
  note: string | null;
};

const COLUMNS = `r.id::text as id, r.tenant_id::text as tenant_id, t.name as tenant_name,
  r.site_id::text as site_id, r.version_id::text as version_id, r.private, r.page, r.reason, r.text,
  r.email, r.suspect, r.new_sender, r.state, r.at, r.done_at, r.done_by::text as done_by, r.note,
  to_char(r.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as place`;

async function shownOf(rows: readonly ReportRow[]): Promise<StaffSiteReport[]> {
  const names = await addressesOf([
    ...new Map(
      rows.map((r) => [
        `${r.tenant_id}/${r.site_id}`,
        { tenantId: r.tenant_id, siteId: r.site_id },
      ]),
    ).values(),
  ]);
  return rows.map((r) => ({
    id: r.id,
    tenantId: r.tenant_id,
    tenantName: r.tenant_name,
    siteId: r.site_id,
    mainAddress: mainAndFree(
      names.filter((name) => name.tenantId === r.tenant_id && name.siteId === r.site_id),
    ).mainAddress,
    versionId: r.version_id,
    private: r.private,
    page: r.page,
    reason: r.reason,
    text: r.text,
    email: r.email,
    suspect: r.suspect,
    newSender: r.new_sender,
    state: r.state,
    at: new Date(r.at).toISOString(),
    doneAt: r.done_at && new Date(r.done_at).toISOString(),
    doneBy: r.done_by,
    note: r.note,
  }));
}

/** One page, the newest report first. Reports that come in meanwhile are on the first page again. */
export async function listSiteReports(
  filter: ReportsFilter,
  cursor: ReportsCursor | null,
): Promise<{ reports: StaffSiteReport[]; nextCursor: string | null }> {
  const where: string[] = [];
  const params: unknown[] = [];
  const param = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  if (filter.tenantId !== undefined) where.push(`r.tenant_id = ${param(filter.tenantId)}::uuid`);
  if (filter.siteId !== undefined) where.push(`r.site_id = ${param(filter.siteId)}::uuid`);
  if (cursor) {
    const at = param(cursor.at);
    // The first condition alone lets an index begin at the place; the second is the place itself.
    where.push(`r.at <= ${at}::timestamptz`);
    where.push(`(r.at < ${at}::timestamptz or r.id > ${param(cursor.id)}::uuid)`);
  }
  const most = param(REPORTS_PAGE + 1);
  // A page of each state asked for, and the newest of them: the index on state and time serves both.
  const pages = (filter.state === undefined ? (['open', 'done'] as const) : [filter.state]).map(
    (state) => `(select r.id, r.at from platform.site_reports r
       where ${[`r.state = '${state}'`, ...where].join(' and ')}
       order by r.at desc, r.id limit ${most})`,
  );
  const rows = await authDb('admin').query<ReportRow>(
    `select ${COLUMNS}
       from (${pages.join(' union all ')}) p
       join platform.site_reports r on r.id = p.id
       join platform.tenants t on t.id = r.tenant_id
      order by r.at desc, r.id
      limit ${most}`,
    params,
  );
  const page = rows.slice(0, REPORTS_PAGE);
  const last = page.at(-1);
  return {
    reports: await shownOf(page),
    nextCursor:
      rows.length > REPORTS_PAGE && last
        ? encodeReportsCursor({ at: last.place, id: last.id })
        : null,
  };
}

/** The report was worked off before; the first note stays. */
export class ReportDoneError extends Error {
  constructor() {
    super('the report is done');
    this.name = 'ReportDoneError';
  }
}

/** Works a report off within `tx`: of two people at once the first one does, and the second is told. */
export async function closeSiteReport(
  tx: SqlRunner,
  { id, note, staffId }: { id: string; note: string; staffId: string },
): Promise<{ tenantId: string; siteId: string }> {
  const [done] = await tx.query<{ tenant_id: string; site_id: string }>(
    `update platform.site_reports
        set state = 'done', done_at = now(), done_by = $2::uuid, note = $3
      where id = $1::uuid and state = 'open'
      returning tenant_id::text as tenant_id, site_id::text as site_id`,
    [id, staffId, note],
  );
  if (done) return { tenantId: done.tenant_id, siteId: done.site_id };
  const [there] = await tx.query('select 1 from platform.site_reports where id = $1::uuid', [id]);
  if (!there) throw new NotFoundError();
  throw new ReportDoneError();
}

/** One report as the list shows it; `NotFoundError` when there is none. */
export async function readSiteReport(id: string): Promise<StaffSiteReport> {
  const rows = await authDb('admin').query<ReportRow>(
    `select ${COLUMNS} from platform.site_reports r join platform.tenants t on t.id = r.tenant_id
      where r.id = $1::uuid`,
    [id],
  );
  const [report] = await shownOf(rows);
  if (!report) throw new NotFoundError();
  return report;
}
