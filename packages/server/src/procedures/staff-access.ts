// `staffAccess.list` (docs/design/part-01.md 2.10 and 4.6, item 1.13): the support sign-ins of
// staff into the workspace, newest first, from the tenant's own `tenant.staff_access` (written by
// the hand-off route before the support session exists). Read through the request's tenant database
// (`getTenantDb` of the tenant), so only the tenant's rows are reached. The grant `manageMembers` is checked by the request path.
import { userNames } from '../auth/index.ts';
import { tenantContext } from '../middleware/context.ts';
import { impl } from './base.ts';

/** `limit` when the caller gives none (the contract allows 1 to 100). */
export const STAFF_ACCESS_PAGE = 50;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface Row {
  id: string;
  staff_name: string;
  user_id: string;
  started_at: Date;
  expires_at: Date;
}

/** The page after the row `cursor` (none: from the newest), one row more than asked to see if more follow. */
const PAGE = `
  select s.id::text as id, s.staff_name, s.user_id::text as user_id, s.started_at, s.expires_at
    from tenant.staff_access s
   where $1::uuid is null
      or (s.started_at, s.id) < (select c.started_at, c.id from tenant.staff_access c
                                  where c.id = $1::uuid)
   order by s.started_at desc, s.id desc
   limit $2`;

export const staffAccess = {
  list: impl.staffAccess.list.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const cursor = input?.cursor ?? null;
    const limit = input?.limit ?? STAFF_ACCESS_PAGE;
    const invalidCursor = () =>
      errors.VALIDATION({ data: { issues: [{ path: 'cursor', code: 'invalid_cursor' }] } });
    if (cursor !== null && !UUID.test(cursor)) throw invalidCursor();
    const rows = await t.db.read(async (tx) => {
      if (cursor !== null) {
        const known = await tx.query('select 1 from tenant.staff_access where id = $1::uuid', [
          cursor,
        ]);
        if (known.length === 0) return null;
      }
      return tx.query<Row & Record<string, unknown>>(PAGE, [cursor, limit + 1]);
    });
    if (rows === null) throw invalidCursor();
    const page = rows.slice(0, limit);
    const names = await userNames(
      page.map((r) => r.user_id),
      t.auth,
    );
    return {
      items: page.map((r) => ({
        id: r.id,
        staffName: r.staff_name,
        userId: r.user_id,
        userName: names.get(r.user_id) ?? '',
        startedAt: new Date(r.started_at).toISOString(),
        expiresAt: new Date(r.expires_at).toISOString(),
      })),
      nextCursor: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
    };
  }),
};
