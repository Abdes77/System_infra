// The reference model of the schedule's permission matrix (docs/design/part-37.md 5;
// autobuild/SPEC.md Q37.31 and Q37.39; step TSCHS11): what each of the CRM template's three roles
// may do with a booking. Q37.31 gives the booking type the rights of `task`; the rights of `task`
// are the CRM role design (docs/SPEC.md R9, "own records only"; the same three roles the inbox's
// matrix states in `part-36-oracle.ts`), written here from that design and not read from
// `templates/crm/objects/roles.json`, so the test compares the template's roles with what they are
// meant to be:
//
//   admin   reads, creates, updates and deletes every task, so every booking;
//   sales   reads and creates every task, updates and deletes only the tasks it owns
//           (`ownerId` is the user: "own records only"), so the same of bookings;
//   viewer  reads every task and writes none, so the same of bookings.
//
// A refusal of a record the caller may read is `forbidden`; nothing here is hidden from a role
// that reads the type, so no case answers `not_found`.

export const ROLE_KEYS = ['admin', 'sales', 'viewer'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

/** The schedule's one record type (Q37.31). */
export const TYPE_KEYS = ['schedule_booking'] as const;
export type TypeKey = (typeof TYPE_KEYS)[number];

/** What the case does, as the caller, to a booking. */
export const OPERATIONS = [
  'get a record of another user',
  'list records of another user',
  'create a record',
  'update an own record',
  "update another user's record",
  'delete an own record',
  "delete another user's record",
] as const;
export type Operation37 = (typeof OPERATIONS)[number];

/** `shown`: the record was returned; `done`: the write was made; else the store's refusal. */
export type Outcome37 = 'shown' | 'done' | 'forbidden' | 'not_found';

export interface Part37Case {
  role: RoleKey;
  type: TypeKey;
  op: Operation37;
  expected: Outcome37;
}

const READS: readonly Operation37[] = [
  'get a record of another user',
  'list records of another user',
];
const OWN_WRITES: readonly Operation37[] = [
  'create a record',
  'update an own record',
  'delete an own record',
];

/** What the CRM role design lets a role do with a task, hence with a booking. */
export function expectedOutcome(role: RoleKey, op: Operation37): Outcome37 {
  // Every role reads every task.
  if (READS.includes(op)) return 'shown';
  switch (role) {
    case 'admin':
      return 'done';
    case 'viewer':
      return 'forbidden';
    case 'sales':
      return OWN_WRITES.includes(op) ? 'done' : 'forbidden';
  }
}

/** Every case: three roles, the booking type, seven operations (21 per storage setting). */
export function part37Cases(): Part37Case[] {
  return ROLE_KEYS.flatMap((role) =>
    TYPE_KEYS.flatMap((type) =>
      OPERATIONS.map((op) => ({ role, type, op, expected: expectedOutcome(role, op) })),
    ),
  );
}
