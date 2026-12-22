// `audit.list` (docs/design/part-12.md 2.28, 4.3; autobuild/SPEC.md Q12.84): the workspace's own
// audit log, newest first, for members holding `manageMembers` (checked by the request path, as
// the feature `audit.log`). The page is read by the shared reader of `@erp/db` (`readAuditPage`,
// the one the staff `audit.list` uses) in the request's tenant database on the client role, so
// row-level security keeps it to the tenant; this file names no log table. Each staff row carries
// the staff member's display name (`auditStaffNames`: one statement for the page's staff ids), and
// the detail of a record's row goes through the record store's re-check (`auditDetailsFor` of
// `@erp/records`): fields hidden from the reader now are cut, a record or type the reader cannot
// read now gives `{}`.
import {
  type AuditPageFilter,
  auditDateOf,
  auditStaffNames,
  decodeAuditCursor,
  readAuditPage,
} from '@erp/db';
import { auditDetailsFor } from '@erp/records';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** `limit` when the caller gives none (the contract allows 1 to 100). */
export const AUDIT_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
    const details = await auditDetailsFor(
      { db: t.db, schema: t.schema, policy: t.policy, actor: t.actor },
      page.rows.map((r) => ({
        objectKind: r.object_kind,
        objectId: r.object_id,
        detail: r.detail,
      })),
    );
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
