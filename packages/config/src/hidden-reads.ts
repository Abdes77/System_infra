// The definitions of a configuration that read a field hidden from some role: what the check of a
// publish (`formulaPublishIssues` of `@erp/server`, `covers` of permissions.md §2.14) refuses to a
// person who holds only such a role, but which somebody published before that check, or somebody
// who sees the field published on purpose. A list for a person to judge; it decides and changes
// nothing (tools/config/hidden-reads.ts). Pure.
import { buildServicePolicy, type RoleDef } from '@erp/permissions';
import { type AccessPolicy, effectivePolicy, formulaReadsHidden } from '@erp/records/model';
import type { EffectiveConfig } from './contract.ts';
import { rolesOf, toSchemaView } from './format/stack.ts';

/** A definition that reads something hidden, and the keys of the roles it is hidden from. */
export interface HiddenRead {
  /** The object it stands in: a field (`default`, `showWhen`), a record type (`rule`), a role. */
  objectId: string;
  kind: 'default' | 'showWhen' | 'rule' | 'condition';
  /** The path in the object's body. */
  path: string;
  /** The roles that read the record type and from which a field the definition reads is hidden. */
  hiddenFrom: string[];
}

/** The ids the operands `{ field }` of a rule name, at any depth. */
function fieldsNamed(x: unknown, out = new Set<string>()): Set<string> {
  if (typeof x !== 'object' || x === null) return out;
  if (!Array.isArray(x) && 'field' in x && typeof x.field === 'string') out.add(x.field);
  for (const member of Object.values(x)) fieldsNamed(member, out);
  return out;
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Every default, show-when condition and rule of the live record types, and every condition of a
 * live role (the named actions included), that reads a field hidden from another role which reads the
 * record type; ascending by object, then path. A role's own condition is not listed for the role
 * itself: its holder is shown by it, not asked to write it. Portal roles count like the others.
 */
export function hiddenReads(effective: EffectiveConfig): HiddenRead[] {
  const schema = toSchemaView(effective);
  const bodies = new Map(
    effective.objects.flatMap((o) => (o.kind === 'role' ? [[o.id, o] as const] : [])),
  );
  const defs: RoleDef[] = rolesOf(effective, [...bodies.keys()], () => schema, 'any');
  const roles = defs.map((def) => {
    const policy: AccessPolicy = effectivePolicy(buildServicePolicy([def]), schema);
    return {
      id: def.id,
      key: bodies.get(def.id)?.key ?? def.id,
      policy,
      readsHidden: formulaReadsHidden(policy, schema),
    };
  });
  type Role = (typeof roles)[number];
  const entryOf = (role: Role, typeId: string) =>
    Object.hasOwn(role.policy.types, typeId) ? role.policy.types[typeId] : undefined;
  const reading = (typeId: string) =>
    roles.filter((role) => entryOf(role, typeId)?.read.allow === true);

  const out: HiddenRead[] = [];
  const add = (objectId: string, kind: HiddenRead['kind'], path: string, from: Role[]): void => {
    if (from.length === 0) return;
    out.push({ objectId, kind, path, hiddenFrom: from.map((r) => r.key).sort(byCodeUnit) });
  };
  for (const type of schema.types) {
    const readers = reading(type.id);
    const from = (place: 'default' | 'showWhen' | 'rule', id: string) =>
      readers.filter((role) => role.readsHidden(type.id, place, id));
    for (const field of type.fields) {
      if (field.defaultValue !== undefined) {
        add(field.id, 'default', 'defaultValue', from('default', field.id));
      }
      if (field.showWhen !== undefined) {
        add(field.id, 'showWhen', 'showWhen', from('showWhen', field.id));
      }
    }
    for (const rule of type.rules ?? []) {
      add(type.id, 'rule', `rules.${rule.id}`, from('rule', rule.id));
    }
  }
  for (const def of defs) {
    for (const [typeId, rule] of Object.entries(def.rules)) {
      const { fields: _fields, tags: _tags, actions, ...own } = rule;
      const named = Object.entries(actions ?? {}).map(([k, v]) => [`actions.${k}`, v] as const);
      for (const [action, access] of [...Object.entries(own), ...named]) {
        const fields = fieldsNamed([access?.when, access?.via]);
        const from = reading(typeId).filter(
          (role) =>
            role.id !== def.id &&
            entryOf(role, typeId)?.hidden.some((fieldId) => fields.has(fieldId)) === true,
        );
        add(def.id, 'condition', `rules.${typeId}.${action}`, from);
      }
    }
  }
  return out.sort((a, b) => byCodeUnit(a.objectId, b.objectId) || byCodeUnit(a.path, b.path));
}
