// `audit.list` (docs/design/part-12.md 2.28, 4.3; autobuild/SPEC.md Q12.84): the workspace's own
// audit log, newest first, for members holding `manageMembers` (checked by the request path, as
// the feature `audit.log`). The page is read by the shared reader of `@erp/db` (`readAuditPage`,
// the one the staff `audit.list` uses) in the request's tenant database on the client role, so
// row-level security keeps it to the tenant; this file names no log table. Each staff row carries
// the staff member's display name (`auditStaffNames`: one statement for the page's staff ids), and
// the detail of a record's row goes through the record store's re-check (`auditDetailsFor` of
// `@erp/records`): fields hidden from the reader now are cut, a record or type the reader cannot
// read now gives `{}`. The hold of a booking (`schedule.book`) repeats times and source of the
// booking record, so it passes the same re-check (`auditDetails`, for every reader of a tenant).
// The rows of legal entities and manual rates repeat what `money.entities.list` and
// `money.rates.list` answer only with the grant `customize` (tax numbers, addresses, notes):
// without it a reader sees the members every member reads elsewhere (`MONEY_SHOWN`).
import {
  type AuditCursor,
  type AuditLogRow,
  type AuditPageFilter,
  auditDateOf,
  auditStaffNames,
  decodeAuditCursor,
  type Json,
  readAuditPage,
} from '@erp/db';
import { auditDetailsFor } from '@erp/records';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { readScheduleBinding } from '../schedule/binding.ts';
import { impl } from './base.ts';

/** `limit` when the caller gives none (the contract allows 1 to 100). */
export const AUDIT_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The audit action of a booking's hold (`schedule/book.ts`, `schedule/calendly-events.ts`). */
const BOOK_ACTION = 'schedule.book';

/**
 * By object kind of the money settings: the members of `changes` a reader without the grant
 * `customize` sees. They are what every member reads anyway (`money.context`, `money.rates.table`);
 * any other member of such a row, a later one too, is cut for that reader.
 */
const MONEY_SHOWN: ReadonlyMap<string, ReadonlySet<string>> = new Map([
  [
    'legal_entity',
    new Set([
      'id',
      'code',
      'name',
      'baseCurrency',
      'timeZone',
      'fiscalYearStartMonth',
      'isDefault',
      'archivedAt',
    ]),
  ],
  ['exchange_rate', new Set(['rate'])],
]);

/** The detail of a money settings row, its `changes` cut to `shown`. */
function shownChanges(detail: Json, shown: ReadonlySet<string>): Json {
  const changes = (detail as { changes?: unknown } | null)?.changes;
  if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) return {};
  return {
    changes: Object.fromEntries(Object.entries(changes).filter(([key]) => shown.has(key))),
  };
}

/**
 * The details of `rows` as the member of `t` may see them now (`auditDetailsFor`). A
 * `schedule.book` row has the booking record's id as its object and repeats three of its values;
 * the stored schedule binding names their fields (read only when the page has such a row). When
 * the binding is gone or names another type now, those values are not shown. The rows of money
 * settings are cut to `MONEY_SHOWN` for a reader without `customize`.
 */
export async function auditDetails(
  t: Pick<TenantContext, 'db' | 'schema' | 'policy' | 'actor' | 'grants'>,
  rows: readonly Pick<AuditLogRow, 'action' | 'object_kind' | 'object_id' | 'detail'>[],
): Promise<Json[]> {
  const isBooking = (r: (typeof rows)[number]) =>
    r.action === BOOK_ACTION && r.object_kind === 'schedule_booking';
  const bound = rows.some(isBooking)
    ? (await readScheduleBinding(t.db, t.schema)).stored?.schedule_booking
    : undefined;
  const copiesOf = (r: (typeof rows)[number]) => {
    const typeId = (r.detail as { typeId?: unknown } | null)?.typeId;
    const fields = bound !== undefined && bound.typeId === typeId ? bound.fields : undefined;
    return {
      startsAt: fields?.starts_at ?? null,
      endsAt: fields?.ends_at ?? null,
      source: fields?.source ?? null,
    };
  };
  const details = await auditDetailsFor(
    { db: t.db, schema: t.schema, policy: t.policy, actor: t.actor },
    rows.map((r) => ({
      objectKind: r.object_kind,
      objectId: r.object_id,
      detail: r.detail,
      ...(isBooking(r) ? { copies: copiesOf(r) } : {}),
    })),
  );
  if (t.grants.customize) return details;
  return details.map((detail, i) => {
    const shown = MONEY_SHOWN.get(rows[i]?.object_kind ?? '');
    return shown ? shownChanges(detail, shown) : detail;
  });
}

/** What a reader of the log may filter by, as the caller sent it (`audit.list`, the export). */
export type AuditFilterInput = Omit<AuditPageFilter, 'actor'>;

/** Why the filter values of `given` are refused; an empty list when they are fine. */
export function auditFilterIssues(
  given: AuditFilterInput & { cursor?: string | undefined },
): { path: string; code: string }[] {
  const issues: { path: string; code: string }[] = [];
  if (given.from !== undefined && auditDateOf(given.from) === null) {
    issues.push({ path: 'from', code: 'invalid_date' });
  }
  if (given.to !== undefined && auditDateOf(given.to) === null) {
    issues.push({ path: 'to', code: 'invalid_date' });
  }
  if (given.cursor !== undefined && decodeAuditCursor(given.cursor) === null) {
    issues.push({ path: 'cursor', code: 'invalid_cursor' });
  }
  if (given.actorUserId !== undefined && !UUID.test(given.actorUserId)) {
    issues.push({ path: 'actorUserId', code: 'invalid_id' });
  }
  // PostgreSQL refuses a NUL character in a parameter; no row's text holds one.
  for (const path of ['action', 'objectKind'] as const) {
    if (given[path]?.includes('\0')) issues.push({ path, code: 'invalid_value' });
  }
  return issues;
}

/** The reader's filter of `given` (checked by `auditFilterIssues`), without what is not set. */
export function auditFilterOf(given: AuditFilterInput): AuditPageFilter {
  return {
    ...(given.from !== undefined ? { from: given.from } : {}),
    ...(given.to !== undefined ? { to: given.to } : {}),
    ...(given.actorUserId !== undefined ? { actorUserId: given.actorUserId } : {}),
    ...(given.action !== undefined ? { action: given.action } : {}),
    ...(given.objectKind !== undefined ? { objectKind: given.objectKind } : {}),
    ...(given.staffOnly === true ? { staffOnly: true } : {}),
  };
}

/**
 * One page of the log as the member of `t` may see it: the rows of the shared reader with the
 * staff names and the masked details. `audit.list` and the export (`routes/audit-export.ts`) both
 * answer with it.
 */
export async function auditItems(
  t: Pick<TenantContext, 'db' | 'schema' | 'policy' | 'actor' | 'grants'>,
  filter: AuditPageFilter,
  cursor: AuditCursor | null,
  limit: number,
) {
  const { page, names } = await t.db.read(async (tx) => {
    const page = await readAuditPage(tx, filter, cursor, limit);
    const staffIds = page.rows.flatMap((r) => (r.actor_staff_id ? [r.actor_staff_id] : []));
    return { page, names: await auditStaffNames(tx, staffIds) };
  });
  const details = await auditDetails(t, page.rows);
  return {
    items: page.rows.map((r, i) => ({
      id: r.id,
      at: new Date(r.at).toISOString(),
      actorUserId: r.actor_user_id,
      actorStaffId: r.actor_staff_id,
      staffName: r.actor_staff_id ? (names.get(r.actor_staff_id.toLowerCase()) ?? null) : null,
      action: r.action,
      objectKind: r.object_kind,
      objectId: r.object_id,
      detail: details[i] ?? {},
      requestId: r.request_id,
    })),
    nextCursor: page.nextCursor,
  };
}

/** One row of the log as `audit.list` answers it. */
export type AuditItem = Awaited<ReturnType<typeof auditItems>>['items'][number];

export const audit = {
  list: impl.audit.list.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const given = input ?? {};
    const issues = auditFilterIssues(given);
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });
    const cursor = given.cursor === undefined ? null : decodeAuditCursor(given.cursor);
    return auditItems(t, auditFilterOf(given), cursor, given.limit ?? AUDIT_PAGE);
  }),
};
