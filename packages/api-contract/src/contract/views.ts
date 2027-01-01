// `views`: the named reads of the modules (design part 60, 4.2), `views.<module>.<name>`, each made
// with `viewProcedure` from its spec in `@erp/module-registry`. A view has the feature, the grant
// and whatever else the meta of the procedure it stands for says. test/views.test.ts holds this
// group, `MODULE_PARTS` and the handlers of packages/server/src/procedures/views to one set.
import {
  auditEntries,
  inboxLeads,
  membersAll,
  membersInvitations,
  membersSeats,
  peopleAll,
  rolesAll,
} from '@erp/module-registry';
import { viewProcedure } from '../meta.ts';

const manage = { feature: 'core', grant: 'manageMembers' } as const;

export const views = {
  audit: {
    /** `audit.list` without `detail` and the staff member's id. */
    entries: viewProcedure({ feature: 'audit.log', grant: 'manageMembers' }, auditEntries),
  },
  inbox: {
    /** `inbox.leads.list` without `unreadOnly`; the caller's record rights decide, as there. */
    leads: viewProcedure({ feature: 'inbox.core' }, inboxLeads),
  },
  /** The three parts of `members.list`. */
  members: {
    /** Without the ids of the roles. */
    all: viewProcedure(manage, membersAll),
    invitations: viewProcedure(manage, membersInvitations),
    seats: viewProcedure(manage, membersSeats),
  },
  people: {
    /** `people.list`, with its limits: at most 20 people for a text, 100 for ids, no further page. */
    all: viewProcedure({ feature: 'core' }, peopleAll),
  },
  roles: {
    /** `config.roles` of `config.resolved`, the name in the caller's language alone. */
    all: viewProcedure({ feature: 'core' }, rolesAll),
  },
};
