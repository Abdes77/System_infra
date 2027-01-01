// `views.audit.*`: the workspace's own audit log as a view. It gives a person the rows `audit.list`
// gives them (../audit.ts), under the same feature and grant, read in the tenant's database on the
// client role. This file names no log table (`AUDIT_VIEW`).
import { AUDIT_VIEW, auditRowStaffNames } from '@erp/db';
import { auditEntries } from '@erp/module-registry';
import { codeSql, sql, sqlView } from '../../module-views/index.ts';
import { impl } from '../base.ts';

/** What a colleague changed in the app for themselves is told to no reader of a tenant. */
const shown = codeSql(AUDIT_VIEW.where);

export const audit = {
  entries: impl.views.audit.entries.handler(
    sqlView(auditEntries, {
      from: codeSql(AUDIT_VIEW.from),
      id: sql`a.id`,
      columns: {
        // `at timestamptz not null` in both tables (tenant/0002, tenant/1121); the index
        // `audit_log_v2_at_idx (tenant_id, at, id)` serves the order both ways.
        at: { sql: sql`a.at`, notNull: true },
        actorUserId: { sql: sql`a.actor_user_id` },
        action: { sql: sql`a.action` },
        objectKind: { sql: sql`a.object_kind` },
        objectId: { sql: sql`a.object_id` },
        requestId: { sql: sql`a.request_id` },
      },
      where: (_, { staffOnly }) =>
        staffOnly === true ? sql`${shown} and a.actor_staff_id is not null` : shown,
      finish: async (tx, rows) => {
        const names = await auditRowStaffNames(
          tx,
          rows.map(({ id }) => id),
        );
        return new Map([...names].map(([id, staffName]) => [id, { staffName }]));
      },
    }),
  ),
};
