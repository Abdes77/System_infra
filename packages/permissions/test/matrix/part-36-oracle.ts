// The reference model of the inbox's permission matrix (docs/design/part-36.md 6; autobuild/SPEC.md
// QINB.17, QINB.95): what each of the CRM template's three roles may do with a conversation, a
// message and a lead, written from the design and not from `templates/crm/objects/roles.json`, so
// the test compares the template's roles with what they are meant to be.
//
//   admin   reads, creates, updates and deletes every record of the three types;
//   sales   reads and creates every record, updates and deletes only the records it owns
//           (`ownerId` is the user: "own records only");
//   viewer  reads every record and writes none.
//
// A refusal of a record the caller may read is `forbidden`; nothing here is hidden from a role
// that reads the type, so no case answers `not_found`.

export const ROLE_KEYS = ['admin', 'sales', 'viewer'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const TYPE_KEYS = ['inbox_conversation', 'inbox_message', 'lead'] as const;
export type TypeKey = (typeof TYPE_KEYS)[number];

/** What the case does, as the caller, to a record of the type. */
export const OPERATIONS = [
  'get a record of another user',
  'list records of another user',
  'create a record',
  'update an own record',
  "update another user's record",
  'delete an own record',
  "delete another user's record",
] as const;
export type Operation36 = (typeof OPERATIONS)[number];

/** `shown`: the record was returned; `done`: the write was made; else the store's refusal. */
export type Outcome36 = 'shown' | 'done' | 'forbidden' | 'not_found';

export interface Part36Case {
  role: RoleKey;
  type: TypeKey;
  op: Operation36;
  expected: Outcome36;
}

const READS: readonly Operation36[] = [
  'get a record of another user',
  'list records of another user',
];

/** The outcome the design gives a role for one operation (the same for the three types). */
export function expectedOutcome(role: RoleKey, op: Operation36): Outcome36 {
  if (READS.includes(op)) return 'shown';
  if (role === 'admin') return 'done';
  if (role === 'viewer') return 'forbidden';
  // sales: every create, and writes of its own records only.
  if (op === 'create a record' || op === 'update an own record' || op === 'delete an own record') {
    return 'done';
  }
  return 'forbidden';
}

/** Every case: three roles, three types, seven operations (63 per storage setting). */
export function part36Cases(): Part36Case[] {
  return ROLE_KEYS.flatMap((role) =>
    TYPE_KEYS.flatMap((type) =>
      OPERATIONS.map((op) => ({ role, type, op, expected: expectedOutcome(role, op) })),
    ),
  );
}
