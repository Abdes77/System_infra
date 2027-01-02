// The endpoints the door opens (Q45.1802). `openDoor` refuses a rule that has no line here, so
// that every endpoint is sent the same ticket twice by the tests: a name without a driver in
// packages/server/test/sites/door/drivers.ts fails there. The track that builds an endpoint adds
// its line, and for `usedBy: 'caller'` the table that keeps `ticket.command`.
import type { DoorRule } from './counters.ts';
import type { DoorDeps } from './table.ts';

/** One line an endpoint, in the order of the name. */
export const DOOR_RULES: readonly DoorRule[] = [
  // The answer to the question on visits (track TWS3, Q45.304): three rules for one address, so that
  // what the script sends where nobody is asked never uses up what a person needs to say yes or no.
  // What they let in and is `suspect` makes no new visitor (../consent/answers.ts).
  {
    name: 'consent',
    perAddress: { window: 3600, max: 300 },
    perSite: { window: 3600, max: 24_000 },
    proofAfter: 5_000,
    usedBy: 'door',
  },
  // Who has a visitor's cookie changes the answer or takes it back: a sum would only be in the way.
  {
    name: 'consent-back',
    perAddress: { window: 3600, max: 300 },
    perSite: { window: 3600, max: 24_000 },
    proofAfter: 24_000,
    usedBy: 'door',
  },
  {
    name: 'report',
    perAddress: { window: 3600, max: 10 },
    perSite: { window: 3600, max: 500 },
    proofAfter: 30,
    usedBy: 'door',
  },
  {
    name: 'unasked',
    perAddress: { window: 3600, max: 300 },
    perSite: { window: 3600, max: 24_000 },
    proofAfter: 5_000,
    usedBy: 'door',
    young: true,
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
 * `proofAfter: 0`); who uses the ticket up and whether it may be `young` may not.
 */
export function checkListed(rule: DoorRule, deps: DoorDeps): void {
  const line = lineOf(rule.name, deps);
  if (line === undefined) {
    throw new TypeError(`openDoor: the rule "${rule.name}" has no line in DOOR_RULES`);
  }
  if (line.usedBy !== rule.usedBy) {
    throw new TypeError(`openDoor: usedBy of the rule "${rule.name}" is not that of its line`);
  }
  if (line.young !== rule.young) {
    throw new TypeError(`openDoor: young of the rule "${rule.name}" is not that of its line`);
  }
  if (rule.usedBy === 'caller' && !Object.hasOwn(deps.keeps ?? CALLER_KEEPS, rule.name)) {
    throw new TypeError(`openDoor: the rule "${rule.name}" has no line in CALLER_KEEPS`);
  }
}
