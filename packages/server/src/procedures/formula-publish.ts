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
  type AccessRule,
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
export type FieldRefusal = 'field_shown' | 'field_returning' | 'field_hidden' | 'field_cascades';

const refusal = (fieldId: string, message: FieldRefusal): ValidationIssue => ({
  path: `objects.${fieldId}`,
  code: 'exceeds_own_rights',
  message,
});

const byPath = (a: ValidationIssue, b: ValidationIssue): number =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : 0;

/** Whether a policy lets its holder read, create or change records of a type. */
export const worksIn = (policy: AccessPolicy, typeId: string): boolean => {
  const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
  return !!(entry?.read.allow || entry?.create.allow || entry?.update.allow);
};

type Seen = (typeId: string, fieldId: string) => boolean;
/** What a policy hides in a schema, with what is hidden by what it reads. */
const hiddenIn = (policy: AccessPolicy, schema: SchemaView): Seen =>
  hiddenFor({ policy: effectivePolicy(policy, schema) });
/** The record type of every field of a schema. */
const homesOf = (schema: SchemaView): Map<string, string> =>
  new Map(schema.types.flatMap((t) => t.fields.map((f) => [f.id, t.id] as const)));

const fieldsOf = (schema: SchemaView): Map<string, FieldDef> =>
  new Map(schema.types.flatMap((t) => t.fields.map((f) => [f.id, f] as const)));

/**
 * A version of the past, for the publisher. `rights` gives what the roles they hold today allow
 * them in a schema, once for each configuration the roles are read from: that version and the
 * published one. A field was hidden when either hides it: who removes a field takes it out of the
 * roles as well, so today's roles alone no longer say that it was hidden; and a role that version
 * had not shows nothing of it.
 */
export function heldBy(
  schema: SchemaView,
  rights: readonly ((schema: SchemaView) => AccessPolicy)[],
): HeldField {
  const home = homesOf(schema);
  const hidden = rights.map((policy) => hiddenIn(policy(schema), schema));
  return {
    fields: fieldsOf(schema),
    hid: (id) => {
      const typeId = home.get(id);
      return typeId !== undefined && hidden.some((hides) => hides(typeId, id));
    },
  };
}

/**
 * Whether a field of a version of the past was not for everybody who works with its record type:
 * one of its roles (`roles`, the rights of each alone) hid it, or the record type is gone as well
 * (`prev`, the published schema), so nobody's rights of today speak of it.
 */
export function hiddenFromSome(
  schema: SchemaView,
  prev: SchemaView,
  roles: readonly ((schema: SchemaView) => AccessPolicy)[],
): (fieldId: string) => boolean {
  const home = homesOf(schema);
  const live = new Set(prev.types.map((t) => t.id));
  let policies: { policy: AccessPolicy; hides: Seen }[] | undefined;
  return (id) => {
    const typeId = home.get(id);
    if (typeId === undefined || !live.has(typeId)) return true;
    policies ??= roles.map((rights) => {
      const policy = rights(schema);
      return { policy, hides: hiddenIn(policy, schema) };
    });
    return policies.some(({ policy, hides }) => worksIn(policy, typeId) && hides(typeId, id));
  };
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
/** A version of the past that held a field, as it judges the publisher (`heldBy`). */
export interface HeldField {
  fields: ReadonlyMap<string, FieldDef>;
  /** Whether it hid the field with this id from them; false for one it had not. */
  hid: (fieldId: string) => boolean;
}

/**
 * `exceeds_own_rights` at each field that was hidden from the publisher and that they see once the
 * write is live: in the published version (`field_shown`), or, for a field the write brings back
 * under its id, in a version that held it (`heldBy`; `field_returning`, since nobody sees it now). The whole of both definitions is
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
        was === undefined ? (earlier?.get(id) ?? []).some((held) => held.hid(id)) : before(was, id);
      if (!hidden) continue;
      if (after.every((stillHidden) => stillHidden(type.id, id))) continue;
      issues.push(refusal(id, was === undefined ? 'field_returning' : 'field_shown'));
    }
  }
  return issues.sort(byPath);
}

/**
 * What answers for the values of a field to people who do not see it: `unique` refuses a new
 * record (and its check is shown as a count), a link refuses the deletion of the record it points
 * at, or goes with it.
 */
const ANSWERING = ['unique', 'onDelete', 'targetTypeId'] as const;
/** What fills a field or shows it. */
const FILLING = ['defaultValue', 'computed', 'autoNumber', 'showWhen', 'orgUnitDefault'] as const;
/**
 * The same of a field, compared as written. `unique: false` is no `unique` and `clear` is what a
 * link without `onDelete` does; a `required` legal entity gets the default one.
 */
const written = (field: FieldDef | undefined, members: readonly (keyof FieldDef)[]): string =>
  JSON.stringify(
    members.map((member) => {
      const value = field?.[member];
      if (value === undefined || value === false) return null;
      if (member === 'onDelete' && value === 'clear') return null;
      return typeof value === 'object' ? Object.entries(value).sort() : value;
    }),
  );
const answering = (field: FieldDef | undefined): string => written(field, ANSWERING);
const filling = (field: FieldDef | undefined): string =>
  written(field, field?.type === 'legalEntity' ? [...FILLING, 'required'] : [...FILLING]);

export interface FieldsFilledInput {
  prev: SchemaView;
  next: SchemaView;
  /** The published rights of the publisher. */
  policy: AccessPolicy;
  /** Their rights as the write leaves them, in `next`; absent when a role is refused already. */
  after?: AccessPolicy;
  /** As `fieldsShown` takes them. */
  earlier?: FieldsShownInput['earlier'];
  /** The schemas of the template layers alone, below each side; asked only when a field changed. */
  below: () => { prev: SchemaView; next: SchemaView };
  /**
   * The record types nobody but the publisher ever wrote a record of and no role works with once
   * the write is live. Absent: none.
   */
  ownTypeIds?: ReadonlySet<string>;
}

/**
 * `exceeds_own_rights` (`field_hidden`) at each field that is hidden from the publisher in the
 * published version, or was in a version that held one the write brings back, and of which the
 * write changes what answers for its values (`ANSWERING`) or what fills it (`FILLING`), though no
 * formula names anything hidden: a unique field with a default answers a create with whether some
 * record holds a value the person may not read. What fills a field of a record type they may
 * neither read nor create nor update records of tells them nothing, so who only edits the data
 * model still may change that; and a field without a formula, on a record type only they ever
 * wrote records of and no role works with, holds nothing but what they wrote. A change that is the
 * template's alone, on both sides, is staff's.
 *
 * The same at each field that comes to be hidden from them by the write, because it is new or
 * because a tag or a role hides it, and that is unique, has a default or is a link that refuses
 * the deletion of its target or goes with it: what others write there later would answer them. One
 * they saw may be hidden together with its record type, and a default on a record type they do not
 * work with tells them nothing.
 */
export function fieldsFilled(input: FieldsFilledInput): ValidationIssue[] {
  const { prev, next, policy, after, earlier } = input;
  const hidden = hiddenIn(policy, prev);
  const hiddenThen = after === undefined ? () => false : hiddenIn(after, next);
  const published = fieldsOf(prev);
  let templates: { was: Map<string, FieldDef>; now: Map<string, FieldDef> } | undefined;
  const same = (a: FieldDef, b: FieldDef): boolean =>
    answering(a) === answering(b) && filling(a) === filling(b);
  /** `field`, before the write, is left out where only what the write leaves is judged. */
  const isTemplates = (field: FieldDef | undefined, is: FieldDef): boolean => {
    if (templates === undefined) {
      const layers = input.below();
      templates = { was: fieldsOf(layers.prev), now: fieldsOf(layers.next) };
    }
    const now = templates.now.get(is.id);
    if (now === undefined || !same(now, is)) return false;
    const was = templates.was.get(is.id);
    return field === undefined || (was !== undefined && same(was, field));
  };
  const issues: ValidationIssue[] = [];
  for (const type of next.types) {
    const works = worksIn(policy, type.id);
    const own = input.ownTypeIds?.has(type.id) === true && type.storage === 'json';
    const differs = (was: FieldDef, is: FieldDef): boolean =>
      !(own && !was.computed && !was.defaultValue && !was.autoNumber) &&
      (answering(was) !== answering(is) || (works && filling(was) !== filling(is)));
    const worksThen = after !== undefined && worksIn(after, type.id);
    /** Whether `is`, which was not hidden from them, tells them what others write into it. */
    const tells = (was: FieldDef | undefined, is: FieldDef): boolean =>
      !own &&
      (worksThen || was === undefined) &&
      (is.unique === true ||
        (is.onDelete !== undefined && is.onDelete !== 'clear') ||
        (worksThen && is.defaultValue !== undefined));
    for (const field of type.fields) {
      const was = published.get(field.id);
      const past = earlier?.get(field.id) ?? [];
      const wasHidden =
        was === undefined ? past.some((held) => held.hid(field.id)) : hidden(type.id, field.id);
      const hides =
        !wasHidden &&
        hiddenThen(type.id, field.id) &&
        tells(was, field) &&
        !isTemplates(undefined, field);
      const changes =
        was !== undefined
          ? differs(was, field) && hidden(type.id, field.id) && !isTemplates(was, field)
          : past.some((held) => {
              const old = held.fields.get(field.id);
              return old !== undefined && differs(old, field) && held.hid(field.id);
            });
      if (hides || changes) issues.push(refusal(field.id, 'field_hidden'));
    }
  }
  return issues.sort(byPath);
}

export interface FieldsCascadingInput {
  prev: SchemaView;
  next: SchemaView;
  /** The published rights of the publisher. */
  policy: AccessPolicy;
  /** As `fieldsFilled` takes it. */
  below: FieldsFilledInput['below'];
}

/**
 * By field id, on which type a link that deletes its record along stands and to which it leads; an
 * empty text for any other field, so that one that is not there is told from it.
 */
const cascadesOf = (schema: SchemaView): Map<string, string> =>
  new Map(
    schema.types.flatMap((t) =>
      t.fields.map(
        (f) => [f.id, f.onDelete === 'cascade' ? `${t.id} ${f.targetTypeId}` : ''] as const,
      ),
    ),
  );

const everyRecord = (rule: AccessRule | undefined): boolean =>
  rule?.allow === true && rule.when === undefined && rule.via === undefined;

/**
 * `exceeds_own_rights` (`field_cascades`) at each link that the write makes delete its record along
 * with the one it points at (`onDelete: 'cascade'`: new, on another record type or with another
 * target than in the published version), when the publisher may not read and delete every record of
 * the linking type, as the store asks both of who deletes one: it carries this rule out as the
 * system, so by deleting a record they may delete they would delete those too. What the template
 * layers alone say, on both sides, is staff's; a template's link that the workspace changed or took
 * out is judged when it comes back. With the linking type of each, for the caller to leave out a
 * type that holds nothing of anybody else.
 */
export function fieldsCascading({
  prev,
  next,
  policy,
  below,
}: FieldsCascadingInput): { typeId: string; issue: ValidationIssue }[] {
  const was = cascadesOf(prev);
  const found: { typeId: string; issue: ValidationIssue }[] = [];
  let templates: { was: Map<string, string>; now: Map<string, string> } | undefined;
  for (const [id, link] of cascadesOf(next)) {
    if (link === '' || was.get(id) === link) continue;
    const typeId = link.slice(0, link.indexOf(' '));
    const own = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
    if (everyRecord(own?.read) && everyRecord(own?.delete)) continue;
    if (templates === undefined) {
      const layers = below();
      templates = { was: cascadesOf(layers.prev), now: cascadesOf(layers.next) };
    }
    if (templates.now.get(id) === link && templates.was.get(id) === was.get(id)) continue;
    found.push({ typeId, issue: refusal(id, 'field_cascades') });
  }
  return found.sort((a, b) => byPath(a.issue, b.issue));
}

/** The fields `next` has and `prev` has not: what may be brought back. */
export function fieldsAdded(prev: SchemaView, next: SchemaView): string[] {
  const home = homesOf(prev);
  return next.types.flatMap((t) => t.fields.flatMap((f) => (home.has(f.id) ? [] : [f.id])));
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

/** The schema of the template layers of a stack alone. */
export const templatesOf = ({ layers }: ConfigStack): SchemaView =>
  toSchemaView(
    effectiveConfig({ layers, doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] } }),
  );

/**
 * The issues of a publish or a rollback from `before` to `after`, by path:
 *
 * - `invalid_formula` at `objects.<field or record type id>` for each default, show-when condition
 *   and rule of `after` that reads something hidden from the holder and that the write changes
 *   (`changedFormulas`: the formula itself, or what a field it reads means). The message is the
 *   JSON of the places in the body, each `unknown_name`, as `formulas.check` answers a name the
 *   caller cannot see. One that says the same in the template layers alone, on both sides,
 *   is staff's work and is not judged, as a template's workflow is not.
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
    let staffs: ReturnType<typeof changedFormulas>[] | undefined;
    /**
     * Whether the formula is the workspace's work: it differs from the template's own after the
     * write, or did before it, so a template's formula that the workspace changed or took out is
     * judged when it comes back.
     */
    const byTenant = (at: Placed): boolean => {
      staffs ??= [
        changedFormulas(templatesOf(after), next),
        changedFormulas(templatesOf(before), prev),
      ];
      return staffs.some((differs) => differs(at.typeId, at.place, at.id));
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
