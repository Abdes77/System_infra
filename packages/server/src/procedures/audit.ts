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
import {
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
 * The details of `rows` as the member of `t` may see them now (`auditDetailsFor`). A
 * `schedule.book` row has the booking record's id as its object and repeats three of its values;
 * the stored schedule binding names their fields (read only when the page has such a row). When
 * the binding is gone or names another type now, those values are not shown.
 */
export async function auditDetails(
  t: Pick<TenantContext, 'db' | 'schema' | 'policy' | 'actor'>,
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
  return auditDetailsFor(
    { db: t.db, schema: t.schema, policy: t.policy, actor: t.actor },
    rows.map((r) => ({
      objectKind: r.object_kind,
      objectId: r.object_id,
      detail: r.detail,
      ...(isBooking(r) ? { copies: copiesOf(r) } : {}),
    })),
  );
}

export const audit = {
  list: impl.audit.list.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const given = input ?? {};
    const issues: { path: string; code: string }[] = [];
    if (given.from !== undefined && auditDateOf(given.from) === null) {
      issues.push({ path: 'from', code: 'invalid_date' });
    }
    if (given.to !== undefined && auditDateOf(given.to) === null) {
      issues.push({ path: 'to', code: 'invalid_date' });
    }
    const cursor = given.cursor === undefined ? null : decodeAuditCursor(given.cursor);
    if (given.cursor !== undefined && cursor === null) {
      issues.push({ path: 'cursor', code: 'invalid_cursor' });
    }
    if (given.actorUserId !== undefined && !UUID.test(given.actorUserId)) {
      issues.push({ path: 'actorUserId', code: 'invalid_id' });
    }
    if (issues.length > 0) throw errors.VALIDATION({ data: { issues } });

    const filter: AuditPageFilter = {
      ...(given.from !== undefined ? { from: given.from } : {}),
      ...(given.to !== undefined ? { to: given.to } : {}),
      ...(given.actorUserId !== undefined ? { actorUserId: given.actorUserId } : {}),
      ...(given.action !== undefined ? { action: given.action } : {}),
      ...(given.objectKind !== undefined ? { objectKind: given.objectKind } : {}),
      ...(given.staffOnly === true ? { staffOnly: true } : {}),
    };
    const limit = given.limit ?? AUDIT_PAGE;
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
  }),
};
