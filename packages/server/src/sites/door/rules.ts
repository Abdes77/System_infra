// The endpoints the door opens (Q45.1802). `openDoor` refuses a rule that has no line here, so
// that every endpoint is sent the same ticket twice by the tests: a name without a driver in
// packages/server/test/sites/door/drivers.ts fails there. The track that builds an endpoint adds
// its line, and for `usedBy: 'caller'` the table that keeps `ticket.command`.
import type { DoorRule } from './counters.ts';
import type { DoorDeps } from './table.ts';

/** One line an endpoint, in the order of the name. */
export const DOOR_RULES: readonly DoorRule[] = [
  // A visitor books an offered time on a website (Q45.202). It counts sendings, one with a typing error
  // too; ../booking/ceilings.ts counts the bookings.
  {
    name: 'booking',
    perAddress: { window: 3600, max: 20 },
    perSite: { window: 3600, max: 400 },
    proofAfter: 60,
    usedBy: 'caller',
  },
  // A visitor ends the booking he made on a website (Q45.202).
  {
    name: 'booking-cancel',
    perAddress: { window: 3600, max: 10 },
    perSite: { window: 3600, max: 500 },
    proofAfter: 30,
    usedBy: 'door',
  },
  // A visitor asks a website for free times (Q45.202); ../booking/ceilings.ts has the day's numbers.
  {
    name: 'booking-times',
    perAddress: { window: 60, max: 20 },
    perSite: { window: 60, max: 600 },
    proofAfter: 60,
    usedBy: 'door',
  },
  // The form of a website (Q45.811): 30 an hour on a site without a check, above 2,000 all suspect.
  {
    name: 'form',
    perAddress: { window: 3600, max: 10 },
    perSite: { window: 3600, max: 2000 },
    proofAfter: 30,
    usedBy: 'caller',
  },
  {
    name: 'report',
    perAddress: { window: 3600, max: 10 },
    perSite: { window: 3600, max: 500 },
    proofAfter: 30,
    usedBy: 'door',
  },
];

/** For each rule `usedBy: 'caller'` the tenant table that keeps `ticket.command`, unique. */
export const CALLER_KEEPS: Readonly<Record<string, string>> = {
  booking: 'command_log',
  form: 'command_log',
  order: 'command_log',
};

/** The line of the endpoint `door`, if there is one. */
export const lineOf = (door: string | undefined, deps: DoorDeps): DoorRule | undefined =>
  (deps.rules ?? DOOR_RULES).find(({ name }) => name === door);

/**
 * Throws `TypeError` for a rule that is not the one of its line: the caller's mistake, never a
 * sender's. Its numbers may differ (an endpoint that wants a sum for each sending passes
 * `proofAfter: 0`); who uses the ticket up may not.
 */
export function checkListed(rule: DoorRule, deps: DoorDeps): void {
  const line = lineOf(rule.name, deps);
  if (line === undefined) {
    throw new TypeError(`openDoor: the rule "${rule.name}" has no line in DOOR_RULES`);
  }
  if (line.usedBy !== rule.usedBy) {
    throw new TypeError(`openDoor: usedBy of the rule "${rule.name}" is not that of its line`);
  }
  if (rule.usedBy === 'caller' && !Object.hasOwn(deps.keeps ?? CALLER_KEEPS, rule.name)) {
    throw new TypeError(`openDoor: the rule "${rule.name}" has no line in CALLER_KEEPS`);
  }
}
