// `views.members.*`: the three parts of `members.list` as views, read by the functions it calls
// itself (../members.ts), under the same grant.
import { membersAll, membersInvitations, membersSeats } from '@erp/module-registry';
import type { TenantContext } from '../../middleware/context.ts';
import { listView, oneView } from '../../module-views/index.ts';
import { impl } from '../base.ts';
import { invitationRows, memberRows, seatsOf } from '../members.ts';
import { namedRoles } from './roles.ts';

/** The names of these roles in the order of the configuration; an id without a role is left out. */
async function roleNames(t: TenantContext): Promise<(ids: readonly string[]) => string | null> {
  const roles = await namedRoles(t);
  return (ids) =>
    roles
      .filter(({ id }) => ids.includes(id))
      .map(({ name }) => name)
      .join(', ') || null;
}

export const members = {
  all: impl.views.members.all.handler(
    listView(membersAll, async (ctx) => {
      const [rows, namesOf] = await Promise.all([memberRows(ctx), roleNames(ctx)]);
      return rows.map(({ userId, name, email, roleIds, joinedAt, directoryManaged }) => ({
        id: userId,
        values: { name, email, roles: namesOf(roleIds), joinedAt, directoryManaged },
      }));
    }),
  ),
  invitations: impl.views.members.invitations.handler(
    listView(
      membersInvitations,
      async (ctx) => {
        const [rows, namesOf] = await Promise.all([invitationRows(ctx), roleNames(ctx)]);
        return rows.map(({ id, email, roleIds, createdAt, expiresAt }) => ({
          id,
          values: { email, roles: namesOf(roleIds), createdAt, expiresAt },
        }));
      },
      { order: ({ values }) => [{ value: String(values.createdAt), dir: 'desc' }] },
    ),
  ),
  seats: impl.views.members.seats.handler(
    oneView(membersSeats, async (ctx) => ({ id: 'seats', values: await seatsOf(ctx) })),
  ),
};
