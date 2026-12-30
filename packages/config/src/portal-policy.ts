// What the store calculates as the system, and a person of the customer portal (permissions.md §3.10,
// configuration.md §5.13; finding MUST-1 of the review of track T20B). A stored computed field that
// reads other records keeps one value for every reader, and a rule of a record type is judged on all
// records it reads. Among the members of one tenant that is meant; among its customers it would tell
// one about another. So for the portal such a value is shown, and such a rule judged, only where the
// roles are known to read every record it is made of.
// And the fields that are for the company alone (permissions.md §3.12): a role of the portal that says
// nothing of them does not open them. Pure and browser-safe.
import type { Need } from '@erp/formula';
import {
  type AccessPolicy,
  isInternalField,
  type SchemaView,
  type TypePolicy,
} from '@erp/records/model';
import { formulaNeedsOf } from './workflow-check.ts';

/** A field of a record type. */
interface FieldAt {
  typeId: string;
  fieldId: string;
}

/** A stored computed field and what it reads of other records; null when its formula cannot be read. */
export interface StoredRead extends FieldAt {
  needs: readonly Need[] | null;
}

/** The stored computed fields of a schema; the same for every role, so a caller may keep it. */
export function storedReads(schema: SchemaView): StoredRead[] {
  const out: StoredRead[] = [];
  for (const { id: typeId, fields } of schema.types) {
    for (const { id: fieldId, computed } of fields) {
      if (computed?.stored !== true) continue;
      out.push({ typeId, fieldId, needs: formulaNeedsOf(schema, typeId, computed.formula) });
    }
  }
  return out;
}

const entryOf = (policy: AccessPolicy, typeId: string): TypePolicy | undefined =>
  Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;

/** Whether the policy reads every record of the type: allowed, without a condition or a link rule. */
function readsWhole(policy: AccessPolicy, typeId: string): boolean {
  const read = entryOf(policy, typeId)?.read;
  return read?.allow === true && read.when === undefined && read.via === undefined;
}

/**
 * Whether whoever reads a record of type `typeId` by this policy is known to read every record that
 * `need` takes from it: each type it reaches is read without a condition. One more case is known, the
 * total of a record over its own lines: a rollup over records that are read through the very link it
 * walks back, from a type without link rules of its own (a link rule follows one step only,
 * permissions.md §3.2). Fail closed: what cannot be told is not known. Hidden fields are no matter
 * here; `effectivePolicy` follows them.
 */
export function readsAllOf(
  policy: AccessPolicy,
  schema: SchemaView,
  typeId: string,
  need: Need,
): boolean {
  if (need.k === 'via') {
    const targets = new Map(
      schema.types.flatMap((t) => t.fields.map((f) => [f.id, f.targetTypeId] as const)),
    );
    return need.path.every((hop) => {
      const target = targets.get(hop);
      return target !== undefined && readsWhole(policy, target);
    });
  }
  if (need.k !== 'rollup') return false;
  if (readsWhole(policy, need.typeId)) return true;
  const parent = entryOf(policy, typeId)?.read;
  const lines = entryOf(policy, need.typeId)?.read;
  return (
    parent?.allow === true &&
    parent.via === undefined &&
    lines?.allow === true &&
    // A branch that asks more of the parent than reading it admits fewer lines: not every line.
    (lines.via ?? []).some(
      (b) => b.field === need.fieldId && b.when === undefined && (b.action ?? 'read') === 'read',
    )
  );
}

/** The fields of a schema that are for the company alone, whatever a role of the portal says. */
const internalFields = (schema: SchemaView): FieldAt[] =>
  schema.types.flatMap((type) =>
    type.fields
      .filter((field) => isInternalField(type, field))
      .map((field) => ({ typeId: type.id, fieldId: field.id })),
  );

/**
 * The policy of portal roles without what the portal shows nobody: every field that is for the company
 * alone (`internalFields`), and every stored computed field that takes something from records the roles
 * are not known to read (`readsAllOf`), or whose formula cannot be read. `effectivePolicy` then hides
 * what reads such a field, on any type. A new object; it only adds to `hidden`. Used for the portal's
 * policy, a public link's and their configuration alike, never for a member's: every policy of a
 * portal role comes through here.
 */
export function portalPolicy(
  policy: AccessPolicy,
  schema: SchemaView,
  stored: readonly StoredRead[] = storedReads(schema),
): AccessPolicy {
  const closed: FieldAt[] = [
    ...internalFields(schema),
    ...stored.filter(
      ({ typeId, needs }) =>
        needs === null || !needs.every((need) => readsAllOf(policy, schema, typeId, need)),
    ),
  ];
  if (closed.length === 0) return policy;
  const hide = (entry: TypePolicy, of: readonly FieldAt[]): TypePolicy => ({
    ...entry,
    hidden: [...new Set([...entry.hidden, ...of.map((s) => s.fieldId)])],
  });
  return {
    ...policy,
    types: Object.fromEntries(
      Object.entries(policy.types).map(([typeId, entry]) => [
        typeId,
        hide(
          entry,
          closed.filter((s) => s.typeId === typeId),
        ),
      ]),
    ),
    ...(policy.all === undefined ? {} : { all: hide(policy.all, closed) }),
  };
}
