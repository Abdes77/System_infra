// What a publish or a rollback checks of the formulas of record types it makes live (review
// findings F2a and F2b; docs/contracts/configuration.md §7.14): a default, a show-when condition or
// a rule may read only what the person who publishes it sees. The store works out a default and a
// rule as the system, so a default over a hidden field copies its value into one they see, and a
// refusal of a rule answers yes or no about it. The same rule as `formulas.check` gives in the
// editor, by the same policy (`draftPolicy`), so what the editor refuses the server refuses too.
// A calculated field needs no such check: `effectivePolicy` hides it with what it reads. What it
// needs is that nobody takes that away from a field hidden from them: its old values stay stored.
// Only what the write changes is judged. Pure: no I/O.
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  toSchemaView,
} from '@erp/config';
import type { ValidationIssue } from '@erp/db';
import {
  type AccessPolicy,
  changedFormulas,
  effectivePolicy,
  type FieldDef,
  type FormulaPlace,
  formulaReadsHidden,
  type SchemaView,
} from '@erp/records/model';
import { draftPolicy } from '../workflows/draft-policy.ts';
import { hiddenFor, type PublishHolder } from '../workflows/publish-check.ts';

export interface FormulaPublishInput {
  /** The rights of the acting user in the published configuration. */
  holder: PublishHolder;
  /** The published stack, and the stack the write makes live. */
  before: ConfigStack;
  after: ConfigStack;
  /** Their effective configurations, when the caller has them. */
  was?: EffectiveConfig;
  now?: EffectiveConfig;
  /**
   * The record types the write itself creates and nobody else ever wrote a record of (as
   * `roleDelegationIssues` takes them): they hold nothing that could be hidden from anyone, so
   * their fields count as seen. Absent: none.
   */
  newTypeIds?: readonly string[];
}

/** Why a field is refused with `exceeds_own_rights`: the `message` of the issue. */
export type FieldRefusal = 'field_shown' | 'field_hidden';

const refusal = (fieldId: string, message: FieldRefusal): ValidationIssue => ({
  path: `objects.${fieldId}`,
  code: 'exceeds_own_rights',
  message,
});

const byPath = (a: ValidationIssue, b: ValidationIssue): number =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : 0;

type Seen = (typeId: string, fieldId: string) => boolean;
/** What a policy hides in a schema, with what is hidden by what it reads. */
const hiddenIn = (policy: AccessPolicy, schema: SchemaView): Seen =>
  hiddenFor({ policy: effectivePolicy(policy, schema) });
/** The record type of every field of a schema. */
const homesOf = (schema: SchemaView): Map<string, string> =>
  new Map(schema.types.flatMap((t) => t.fields.map((f) => [f.id, t.id] as const)));

/**
 * Whether a field was hidden from the publisher in a version of the past: by the roles they hold
 * today as that version had them, or by those roles as published. Who removes a field takes it out
 * of the roles as well, so today's roles alone no longer say that it was hidden; and a role that
 * version had not shows nothing of it.
 */
function hiddenThen(held: HeldField, id: string, today: HeldField['rights']): boolean {
  const { schema } = held;
  const typeId = homesOf(schema).get(id);
  if (typeId === undefined) return false;
  return [held.rights, today].some((rights) => hiddenIn(rights(schema), schema)(typeId, id));
}

export interface FieldsShownInput {
  /** The schemas of the published stack and of the one the write makes live. */
  prev: SchemaView;
  next: SchemaView;
  /**
   * The policy the publisher's roles of a configuration give them in a schema (their tag rules
   * read with its tags): `was` with the roles as published, `now` as the write leaves them (absent
   * when a role of the write is refused already).
   */
  rights: { was: (schema: SchemaView) => AccessPolicy; now?: (schema: SchemaView) => AccessPolicy };
  /** The versions that judge each field `next` has and `prev` has not (`HeldField`). */
  earlier?: ReadonlyMap<string, readonly HeldField[]>;
}
/** A version of the past that held a field, with the rights its own roles give the publisher. */
export interface HeldField {
  schema: SchemaView;
  /** The roles the publisher holds today, as that version had them. */
  rights: (schema: SchemaView) => AccessPolicy;
}

/**
 * `exceeds_own_rights` (`field_shown`) at each field that was hidden from the publisher and that
 * they see once the write is live: in the published version, or, for a field the write brings back
 * under its id, in a version that held it (`hiddenThen`). The whole of both definitions is
 * compared, so it does not matter what opens the field: its own formula, default or number
 * pattern, those of a field it reads, a tag or a role. The values stored in it stay, and so does
 * their history.
 */
export function fieldsShown({ prev, next, rights, earlier }: FieldsShownInput): ValidationIssue[] {
  const before = hiddenIn(rights.was(prev), prev);
  // The published roles on the new schema, and the roles the write leaves: a tag or a role that
  // the write changes opens a field as a formula does. With a role refused, what it or a tag would
  // open is said already: only what a formula opens is added.
  const after =
    rights.now === undefined
      ? [hiddenIn(rights.was(prev), next)]
      : [rights.was, rights.now].map((policy) => hiddenIn(policy(next), next));
  const home = homesOf(prev);
  const issues: ValidationIssue[] = [];
  for (const type of next.types) {
    for (const { id } of type.fields) {
      const was = home.get(id);
      const hidden =
        was === undefined
          ? (earlier?.get(id) ?? []).some((held) => hiddenThen(held, id, rights.was))
          : before(was, id);
      if (!hidden) continue;
      if (after.every((stillHidden) => stillHidden(type.id, id))) continue;
      issues.push(refusal(id, 'field_shown'));
    }
  }
  return issues.sort(byPath);
}

/** What fills a field, keeps it unique or shows it: the members `fieldsFilled` judges. */
const FILLING = ['unique', 'defaultValue', 'computed', 'autoNumber', 'showWhen'] as const;
/** The same of a field, compared as written; `unique: false` is no `unique`. */
const filling = (field: FieldDef | undefined): string =>
  JSON.stringify(
    FILLING.map((member) => {
      const value = field?.[member];
      if (value === undefined || value === false) return null;
      return typeof value === 'object' ? Object.entries(value).sort() : value;
    }),
  );

export interface FieldsFilledInput {
  prev: SchemaView;
  next: SchemaView;
  /** The published rights of the publisher. */
  policy: AccessPolicy;
  /** The schemas of the template layers alone, below each side; asked only when a field changed. */
  below: () => { prev: SchemaView; next: SchemaView };
}

/**
 * `exceeds_own_rights` (`field_hidden`) at each field that is hidden from the publisher in the
 * published version and of which the write changes `unique`, `defaultValue`, `computed`,
 * `autoNumber` or `showWhen`, though the formula names nothing hidden: a unique field with a
 * default answers a create with whether some record holds a value the person may not read. A field
 * of a record type they may neither read nor create nor update records of answers them nothing, so
 * who only edits the data model still may. A change that is the template's alone, on both sides,
 * is staff's.
 */
export function fieldsFilled({ prev, next, policy, below }: FieldsFilledInput): ValidationIssue[] {
  const hidden = hiddenIn(policy, prev);
  const fieldsOf = (schema: SchemaView) =>
    new Map(schema.types.flatMap((t) => t.fields.map((f) => [f.id, f] as const)));
  const now = fieldsOf(next);
  let templates: { was: Map<string, FieldDef>; now: Map<string, FieldDef> } | undefined;
  const isTemplates = (field: FieldDef, after: FieldDef): boolean => {
    if (templates === undefined) {
      const layers = below();
      templates = { was: fieldsOf(layers.prev), now: fieldsOf(layers.next) };
    }
    const [was, is] = [templates.was.get(field.id), templates.now.get(field.id)];
    if (was === undefined || is === undefined) return false;
    return filling(was) === filling(field) && filling(is) === filling(after);
  };
  const issues: ValidationIssue[] = [];
  for (const type of prev.types) {
    const entry = Object.hasOwn(policy.types, type.id) ? policy.types[type.id] : policy.all;
    if (!entry?.read.allow && !entry?.create.allow && !entry?.update.allow) continue;
    for (const field of type.fields) {
      const after = now.get(field.id);
      if (after === undefined || filling(after) === filling(field)) continue;
      if (!hidden(type.id, field.id) || isTemplates(field, after)) continue;
      issues.push(refusal(field.id, 'field_hidden'));
    }
  }
  return issues.sort(byPath);
}

/** The fields `next` has and `prev` has not, and that `policy` shows: what may be brought back. */
export function fieldsAdded(prev: SchemaView, next: SchemaView, policy: AccessPolicy): string[] {
  const home = homesOf(prev);
  const hidden = hiddenIn(policy, next);
  return next.types.flatMap((t) =>
    t.fields.flatMap((f) => (home.has(f.id) || hidden(t.id, f.id) ? [] : [f.id])),
  );
}

/** A formula of a schema: its type, its place and the id of its field or rule. */
interface Placed {
  typeId: string;
  place: FormulaPlace;
  id: string;
}

function* formulasOf(schema: SchemaView): Generator<Placed> {
  for (const type of schema.types) {
    for (const field of type.fields) {
      const at = { typeId: type.id, id: field.id };
      if (field.defaultValue !== undefined) yield { ...at, place: 'default' };
      if (field.showWhen !== undefined) yield { ...at, place: 'showWhen' };
    }
    for (const rule of type.rules ?? []) yield { typeId: type.id, id: rule.id, place: 'rule' };
  }
}

/** Where a formula stands: its object, and its path in the object's body. */
const placeOf = ({ typeId, place, id }: Placed): { object: string; path: string } =>
  place === 'rule'
    ? { object: typeId, path: `rules.${id}` }
    : { object: id, path: place === 'default' ? 'defaultValue' : 'showWhen' };

/**
 * The issues of a publish or a rollback from `before` to `after`, by path:
 *
 * - `invalid_formula` at `objects.<field or record type id>` for each default, show-when condition
 *   and rule of `after` that reads something hidden from the holder and that the write changes
 *   (`changedFormulas`: the formula itself, or what a field it reads means). The message is the
 *   JSON of the places in the body, each `unknown_name`, as `formulas.check` answers a name the
 *   caller cannot see. One that says the same in the template layers of `after` alone is staff's
 *   work and is not judged, as a template's workflow is not.
 *
 * What is hidden is judged by `draftPolicy` over the published rights and `after`'s schema, so
 * a field the published configuration hides stays hidden wherever `after` has it.
 */
export function formulaPublishIssues(input: FormulaPublishInput): ValidationIssue[] {
  const { holder, before, after } = input;
  const prev = toSchemaView(input.was ?? effectiveConfig(before));
  const next = toSchemaView(input.now ?? effectiveConfig(after));
  // Most publishes change no record type.
  if (JSON.stringify(prev) === JSON.stringify(next)) return [];
  const issues: ValidationIssue[] = [];

  const placed = [...formulasOf(next)];
  if (placed.length > 0) {
    // Whether the holder may edit record types does not matter here: a type nobody ever wrote to
    // hides nothing, whoever publishes it.
    const drafted = draftPolicy(
      before,
      next,
      { ...holder, grants: { ...holder.grants, 'config.edit.data': true } },
      { builder: true, settled: true },
    );
    const own = new Set(input.newTypeIds ?? []);
    const types = Object.fromEntries(
      Object.entries(drafted.types).filter(
        ([id]) => own.has(id) || Object.hasOwn(holder.policy.types, id),
      ),
    );
    const readsHidden = formulaReadsHidden(effectivePolicy({ ...drafted, types }, next), next);
    const changed = changedFormulas(prev, next);
    let staffs: ReturnType<typeof changedFormulas> | undefined;
    /** Whether the formula differs from the template's own. */
    const byTenant = (at: Placed): boolean => {
      staffs ??= changedFormulas(
        toSchemaView(
          effectiveConfig({
            layers: after.layers,
            doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
          }),
        ),
        next,
      );
      return staffs(at.typeId, at.place, at.id);
    };
    const refused = new Map<string, { path: string; code: 'unknown_name' }[]>();
    for (const at of placed) {
      if (!readsHidden(at.typeId, at.place, at.id)) continue;
      if (!changed(at.typeId, at.place, at.id) || !byTenant(at)) continue;
      const { object, path } = placeOf(at);
      refused.set(object, [...(refused.get(object) ?? []), { path, code: 'unknown_name' }]);
    }
    for (const [id, found] of refused) {
      issues.push({
        path: `objects.${id}`,
        code: 'invalid_formula',
        message: JSON.stringify(found),
      });
    }
  }
  return issues.sort(byPath);
}
