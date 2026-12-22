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
//
// TINB3S09 (docs/design/part-36.md 4.2 and 6): the conversation's field `ai_state` (`off`, `on`,
// `paused`, TINB3's mirror of the AI's state) is neither hidden nor read-only for any of the three
// roles: who may read it and set it is exactly who may read and update the conversation itself.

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

/** What the case does with the field `ai_state` of a conversation, as the caller. */
export const AI_STATE_OPERATIONS = [
  "read ai_state of another user's conversation",
  'list conversations of another user by ai_state',
  'set ai_state of an own conversation',
  "set ai_state of another user's conversation",
] as const;
export type AiStateOperation = (typeof AI_STATE_OPERATIONS)[number];

export interface AiStateCase {
  role: RoleKey;
  op: AiStateOperation;
  expected: Outcome36;
}

/** The conversation's own operation each `ai_state` operation has the rights of. */
const AI_STATE_RIGHTS: Readonly<Record<AiStateOperation, Operation36>> = {
  "read ai_state of another user's conversation": 'get a record of another user',
  'list conversations of another user by ai_state': 'list records of another user',
  'set ai_state of an own conversation': 'update an own record',
  "set ai_state of another user's conversation": "update another user's record",
};

/** The outcome of an `ai_state` operation: the conversation's own rights, nothing more or less. */
export function expectedAiStateOutcome(role: RoleKey, op: AiStateOperation): Outcome36 {
  return expectedOutcome(role, AI_STATE_RIGHTS[op]);
}

/** The `ai_state` cases: three roles, four operations (12 per storage setting). */
export function aiStateCases(): AiStateCase[] {
  return ROLE_KEYS.flatMap((role) =>
    AI_STATE_OPERATIONS.map((op) => ({ role, op, expected: expectedAiStateOutcome(role, op) })),
  );
}

/** Every case: three roles, three types, seven operations (63 per storage setting). */
export function part36Cases(): Part36Case[] {
  return ROLE_KEYS.flatMap((role) =>
    TYPE_KEYS.flatMap((type) =>
      OPERATIONS.map((op) => ({ role, type, op, expected: expectedOutcome(role, op) })),
    ),
  );
}
