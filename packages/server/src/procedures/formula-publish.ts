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
  changedFormulas,
  effectivePolicy,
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
 * - `exceeds_own_rights` at `objects.<field id>` for each field that the published configuration
 *   hides from the holder only because of what its formula, its default or its number pattern reads,
 *   and that `after` would show them: the values stored under the old formula stay, and so does
 *   their history.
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

  const seenIn = (schema: SchemaView) =>
    hiddenFor({ policy: effectivePolicy(holder.policy, schema) });
  const [hiddenBefore, hiddenAfter] = [seenIn(prev), seenIn(next)];
  const home = new Map(prev.types.flatMap((t) => t.fields.map((f) => [f.id, t.id] as const)));
  for (const type of next.types) {
    for (const field of type.fields) {
      const was = home.get(field.id);
      if (was === undefined || !hiddenBefore(was, field.id)) continue;
      if (hiddenAfter(type.id, field.id)) continue;
      issues.push({ path: `objects.${field.id}`, code: 'exceeds_own_rights' });
    }
  }
  return issues.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
