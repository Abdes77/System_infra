// The rules views and operations share, and the error of a declaration that breaks one. The
// patterns of catalog keys are those of @erp/settings-registry.
import { type AnyField, type FieldValue, LABEL_KEY_PATTERN } from '@erp/settings-registry';
import { PART_NAME_PATTERN } from './names.ts';

/** A view, an operation or a list of them that breaks a rule. Thrown when the code loads. */
export class ModulePartError extends Error {
  override name = 'ModulePartError';
}

/** The names of columns, params and args: `NAME_PATTERN` of `@erp/config` (a test compares them). */
export const MEMBER_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

/** What the id in an arg belongs to: the question asked before an operation runs names it by that. */
export const NAMED_THINGS = ['person', 'role', 'invitation'] as const;
export type NamedThing = (typeof NAMED_THINGS)[number];

/**
 * One param of a view or one arg of an operation: a field built with `f.*` and the words a form
 * shows for it, the shape of an object's property in @erp/settings-registry. An optional one is
 * `f.nullable(…)`.
 */
export interface PartField<F extends AnyField = AnyField> {
  readonly field: F;
  readonly labelKey: string;
  readonly helpKey?: string;
  /**
   * Of an arg only: its value is the id of this, or a list of such ids. `person` is a user id. The
   * question before the operation runs then shows the name, which an id alone does not tell.
   */
  readonly names?: NamedThing;
}

/** Params or args by name, the required ones first. */
export type PartFields = Readonly<Record<string, PartField>>;

/** The values of params or args. */
export type PartValues<P extends PartFields> = {
  [K in keyof P]: FieldValue<P[K]['field']>;
};

export function refuse(message: string): never {
  throw new ModulePartError(message);
}

/** The full name of a part, or an error when the two do not make one. */
export function partName(module: unknown, name: unknown): string {
  const full = `${String(module)}.${String(name)}`;
  if (typeof module !== 'string' || typeof name !== 'string' || !PART_NAME_PATTERN.test(full)) {
    refuse(`"${full}" is not the name of a part (<module>.<name>).`);
  }
  return full;
}

export function checkKey(part: string, what: string, value: unknown): void {
  if (typeof value !== 'string' || !LABEL_KEY_PATTERN.test(value)) {
    refuse(`${part}: ${what} must be a catalog key (namespace:dotted.path).`);
  }
}

/** A value out of a fixed list; an absent one passes, a member that must be there is required by type. */
export function checkOneOf(
  part: string,
  what: string,
  value: unknown,
  allowed: readonly unknown[],
): void {
  if (value !== undefined && !allowed.includes(value)) {
    refuse(`${part}: ${what} must be ${allowed.map((v) => JSON.stringify(v)).join(' or ')}.`);
  }
}

/** Refuses what is no object by name; `what` is the member that must be there. */
export function checkRecord(part: string, what: string, value: unknown): void {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    refuse(`${part}: ${what} must be an object.`);
  }
}

/**
 * Refuses a member that is not known. The types do not: a column or an arg is inferred as it is
 * written, so a misspelt `filter` or `helpKey` would load and be missed on the page only.
 */
export function checkMembers(
  part: string,
  what: string,
  value: object,
  known: readonly string[],
): void {
  for (const member of Object.keys(value)) {
    if (!known.includes(member)) refuse(`${part}: ${what} has the unknown member "${member}".`);
  }
}

/** Whether a field takes several values: a list, or a kind that says `multiple`. */
export function takesMany(field: AnyField): boolean {
  const { description } = field;
  const inner = description.kind === 'nullable' ? description.inner : description;
  return inner.kind === 'list' || ('multiple' in inner && inner.multiple === true);
}

/** Checks params or args and gives a frozen copy in the same order. `what` is "param" or "arg". */
export function checkFields<P extends PartFields>(part: string, what: string, fields: P): P {
  checkRecord(part, `${what}s`, fields);
  let optional: string | null = null;
  const copy: [string, PartField][] = [];
  for (const [name, entry] of Object.entries(fields)) {
    // A name that starts with a letter also keeps its place: number-like names would be moved.
    if (!MEMBER_PATTERN.test(name)) refuse(`${part}: "${name}" cannot name a param or an arg.`);
    const field = entry?.field as AnyField | undefined;
    if (
      typeof field?.schema?.safeParse !== 'function' ||
      typeof field.description?.kind !== 'string'
    ) {
      refuse(`${part}: the field of ${what} "${name}" must come from a builder of f.`);
    }
    checkMembers(part, `${what} "${name}"`, entry, [
      'field',
      'labelKey',
      'helpKey',
      // A param of a view is asked in no question.
      ...(what === 'arg' ? ['names'] : []),
    ]);
    checkKey(part, `labelKey of ${what} "${name}"`, entry.labelKey);
    if (entry.helpKey !== undefined) checkKey(part, `helpKey of ${what} "${name}"`, entry.helpKey);
    checkOneOf(part, `names of ${what} "${name}"`, entry.names, NAMED_THINGS);
    if (field.description.kind === 'nullable') optional ??= name;
    else if (optional !== null) {
      refuse(`${part}: the required ${what} "${name}" stands after the optional "${optional}".`);
    }
    copy.push([name, Object.freeze({ ...entry })]);
  }
  return Object.freeze(Object.fromEntries(copy)) as P;
}
