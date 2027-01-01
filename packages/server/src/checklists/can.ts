// What a person may do with a checklist, said by the server (docs/design/part-50.md 6.1, "What a
// person may do comes from the server"): one member per action of the screens, each decided from the
// rights of `access.ts`, which the procedures ask as well. The screens work out no right. An action
// whose procedure is not there is nobody's.
import type { Actor } from '@erp/db';
import type { ChecklistRights, ChecklistRow } from './access.ts';

/** The actions, in the order of the design. */
export const CHECKLIST_ACTIONS = [
  'fill',
  'choose',
  'complete',
  'reopen',
  'setPhotoAside',
  'removeDraft',
  'erase',
  'report',
  'start',
] as const;
export type ChecklistAction = (typeof CHECKLIST_ACTIONS)[number];
export type ChecklistCan = Record<ChecklistAction, boolean>;
/**
 * `support`: a support session. It may what the person may in whose name it is; what needs a person
 * of the company is not there, and this says why.
 */
export type ChecklistBlocked = 'support' | null;

/** What the rules look at. */
export interface AskedOf {
  rights: Pick<ChecklistRights, 'change' | 'fill'>;
  checklist: Pick<ChecklistRow, 'state' | 'locked'>;
  actor: Pick<Actor, 'userId'>;
  /** The person has the grant `manageMembers`. */
  manages?: boolean;
}

const nobody = () => false;
const isDraft = ({ checklist }: AskedOf) => checklist.state === 'draft' && !checklist.locked;

const RULES: Readonly<Record<ChecklistAction, (of: AskedOf) => boolean>> = {
  // A complete one is opened again first; a locked one never changes.
  fill: (of) => of.rights.fill && isDraft(of),
  // Two people disagree: who may change it decides, not everybody who may fill it in.
  choose: (of) => of.rights.change && isDraft(of),
  // Part of filling in; what is missing is said by the save.
  complete: (of) => of.rights.fill && isDraft(of),
  // A person answers for the reason, so no API key. That a holder has finished with it is said by
  // the procedure.
  reopen: ({ rights, checklist, actor }) =>
    rights.change && checklist.state === 'complete' && !checklist.locked && actor.userId !== null,
  // Also of a complete one, whose refused or wrong photo is found later.
  setPhotoAside: ({ rights, checklist }) => rights.change && !checklist.locked,
  // Whether all of it is their own, and nobody holds it, is said by the procedure.
  removeDraft: (of) => of.rights.change && isDraft(of),
  // Locked or not, with read, which who asks has: the grant of whoever manages people, and a person.
  erase: ({ manages, actor }) => manages === true && actor.userId !== null,
  report: nobody,
  // Another one, on the record through which this one may be changed.
  start: ({ rights }) => canStart(rights.change),
};

/** Whether a checklist may be started on a record, by the right to change that record. */
export const canStart = (mayChange: boolean): boolean => mayChange;

/** The answer for one checklist the person may read. */
export const canOf = (of: AskedOf): ChecklistCan =>
  Object.fromEntries(
    CHECKLIST_ACTIONS.map((action) => [action, RULES[action](of)]),
  ) as ChecklistCan;

export const blockedFor = (actor: Actor): ChecklistBlocked =>
  actor.staffId === null ? null : 'support';
