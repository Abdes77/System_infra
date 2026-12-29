// The reference model of the owner matrix (docs/design/part-40-settings.md P13 and 6 "K2";
// autobuild/SPEC.md Q40.501, Q40.506): what handing a record to another owner must answer, written
// from the design. It knows nothing of policies or conditions: it uses neither `buildAccessPolicy`
// nor the record store nor `evaluate`.
//
//   not_found  the person may not read the record (their role reads nothing, or own records only
//              and somebody else owns it);
//   done       they made it, they own it, and they may change it as it is and as it would be with
//              the new owner;
//   forbidden  anything else.
//
// A hidden or a read-only field changes none of the three: it only decides what the answer shows.

/** Which records of the type a right covers. */
export const REACHES = ['none', 'own', 'all'] as const;
export type Reach = (typeof REACHES)[number];

/** What the role says of the type's two marked fields. */
export const FIELD_RULES = [
  'open',
  'one hidden',
  'one read-only',
  'one hidden, one read-only',
] as const;
export type FieldRule = (typeof FIELD_RULES)[number];

/** Who is meant: the person who acts, another person, or nobody. */
export const PEOPLE = ['me', 'another', 'nobody'] as const;
export type Person = (typeof PEOPLE)[number];
export const NEW_OWNERS = ['me', 'another'] as const;
export type NewOwner = (typeof NEW_OWNERS)[number];

export interface OwnerRole {
  read: Reach;
  change: Reach;
  fields: FieldRule;
}
export interface OwnerCase {
  role: OwnerRole;
  madeBy: Person;
  ownedBy: Person;
  to: NewOwner;
  expected: OwnerOutcome;
}
export type OwnerOutcome = 'done' | 'forbidden' | 'not_found';

/** Whether a right covers a record owned by `owner`. */
function covers(reach: Reach, owner: Person): boolean {
  if (reach === 'none') return false;
  return reach === 'all' || owner === 'me';
}

export function expectedOutcome(
  role: OwnerRole,
  madeBy: Person,
  ownedBy: Person,
  to: NewOwner,
): OwnerOutcome {
  if (!covers(role.read, ownedBy)) return 'not_found';
  if (madeBy !== 'me' || ownedBy !== 'me') return 'forbidden';
  return covers(role.change, ownedBy) && covers(role.change, to) ? 'done' : 'forbidden';
}

export const hidesOne = (role: OwnerRole): boolean => role.fields.includes('hidden');
export const locksOne = (role: OwnerRole): boolean => role.fields.includes('read-only');

export const OWNER_ROLES: readonly OwnerRole[] = REACHES.flatMap((read) =>
  REACHES.flatMap((change) => FIELD_RULES.map((fields) => ({ read, change, fields }))),
);

/** Every case: 36 roles, 9 records by maker and owner, 2 new owners (648 per storage setting). */
export function ownerCases(): OwnerCase[] {
  return OWNER_ROLES.flatMap((role) =>
    PEOPLE.flatMap((madeBy) =>
      PEOPLE.flatMap((ownedBy) =>
        NEW_OWNERS.map((to) => ({
          role,
          madeBy,
          ownedBy,
          to,
          expected: expectedOutcome(role, madeBy, ownedBy, to),
        })),
      ),
    ),
  );
}
