// The people of a workspace, for the page that manages them. The three views stand for `members.list`.
import { defineModuleParts } from '../parts.ts';
import { defineView } from '../view.ts';

/**
 * The id of a row is the user id. `roles` holds the names, not the ids: no field type holds a list
 * of ids whose options are not known here (autobuild/SPEC.md, corrections, 15).
 */
export const membersAll = defineView({
  module: 'members',
  name: 'all',
  kind: 'rows',
  labelKey: 'members:all.label',
  columns: {
    name: { type: 'text', labelKey: 'members:all.columns.name', sort: true, filter: true },
    email: { type: 'email', labelKey: 'members:all.columns.email', sort: true, filter: true },
    roles: { type: 'text', labelKey: 'members:all.columns.roles' },
    joinedAt: {
      type: 'dateTime',
      labelKey: 'members:all.columns.joinedAt',
      sort: true,
      filter: true,
    },
    /** The company's directory decides about this person. */
    directoryManaged: { type: 'boolean', labelKey: 'members:all.columns.directoryManaged' },
  },
  title: 'name',
  defaultSort: { column: 'joinedAt', dir: 'asc' },
});

/** The open ones, newest first. */
export const membersInvitations = defineView({
  module: 'members',
  name: 'invitations',
  kind: 'rows',
  labelKey: 'members:invitations.label',
  columns: {
    email: { type: 'email', labelKey: 'members:invitations.columns.email' },
    roles: { type: 'text', labelKey: 'members:invitations.columns.roles' },
    createdAt: { type: 'dateTime', labelKey: 'members:invitations.columns.createdAt' },
    expiresAt: { type: 'dateTime', labelKey: 'members:invitations.columns.expiresAt' },
  },
  title: 'email',
});

export const membersSeats = defineView({
  module: 'members',
  name: 'seats',
  kind: 'one',
  labelKey: 'members:seats.label',
  columns: {
    /** Members and open invitations. */
    used: { type: 'number', labelKey: 'members:seats.columns.used' },
    /** No value: there is no limit. */
    limit: { type: 'number', labelKey: 'members:seats.columns.limit' },
  },
  title: 'used',
});

export const members = defineModuleParts('members', {
  views: [membersAll, membersInvitations, membersSeats],
  operations: [],
});
