// The roles that give more after a change of a tenant's pins (configuration.md §10.1, `widened` of a
// `LayersPlan`; design part 48, D5): whoever installs or upgrades layers for others is judged by
// them. Where it cannot be shown that a role gives no more, it is in the list. Pure and browser-safe.
import {
  buildServicePolicy,
  covers,
  coversChangedConditions,
  EXPORT_ACTION,
  type RoleDef,
  RULE_ACTIONS,
  type TypeRule,
} from '@erp/permissions';
import { type AccessRule, effectivePolicy, type SchemaView } from '@erp/records/model';
import { canonicalJson } from '@erp/workflow/canonical';
import type { EffectiveConfig } from './contract.ts';
import { changedConditions } from './delegation-check.ts';
import { byCodeUnit } from './format/issues.ts';
import { toSchemaView } from './format/stack.ts';
import { liveRoleDef, roleDefChanged } from './role-compare.ts';

/** One side of the change: its live roles by id, and its schema, made when it is first needed. */
interface Side {
  config: EffectiveConfig;
  roles: Map<string, RoleDef>;
  schema: () => SchemaView;
}

function sideOf(config: EffectiveConfig): Side {
  let known: SchemaView | undefined;
  const schema = (): SchemaView => {
    known ??= toSchemaView(config);
    return known;
  };
  const types = new Set(config.objects.filter((o) => o.kind === 'record_type').map((o) => o.id));
  const roles = new Map<string, RoleDef>();
  for (const o of config.objects) {
    if (o.kind !== 'role') continue;
    const role = liveRoleDef(o, schema);
    // A rule gives nothing while its type is not live, and starts to give when the type comes.
    const rules = Object.entries(role.rules).filter(([typeId]) => types.has(typeId));
    roles.set(o.id, { ...role, rules: Object.fromEntries(rules) });
  }
  return { config, roles, schema };
}

const ruleOf = (role: RoleDef, typeId: string): TypeRule | undefined =>
  Object.hasOwn(role.rules, typeId) ? role.rules[typeId] : undefined;

/** What a type rule allows, by action; `export` is its `read` unless it says so itself. */
function allowedBy(rule: TypeRule | undefined): Map<string, AccessRule> {
  const all = new Map<string, AccessRule | undefined>(RULE_ACTIONS.map((a) => [a, rule?.[a]]));
  all.set(`actions.${EXPORT_ACTION}`, rule?.read);
  for (const [key, own] of Object.entries(rule?.actions ?? {})) all.set(`actions.${key}`, own);
  const out = new Map<string, AccessRule>();
  for (const [action, own] of all) if (own?.allow === true) out.set(action, own);
  return out;
}

/** Whether one allowing rule gives no more than another one of the same type and action. */
function givesNoMore(role: RoleDef, typeId: string, was: AccessRule, now: AccessRule): boolean {
  if (was.when === undefined && was.via === undefined) return true;
  if (canonicalJson(was) === canonicalJson(now)) return true;
  // `covers` compares two conditions the same way for every action, so each is asked as a `read`.
  const only = (read: AccessRule): RoleDef => ({
    id: role.id,
    grants: {},
    rules: { [typeId]: { read } },
  });
  return covers([only(was)], only(now)).ok;
}

/** A grant or an action more, or one under a condition or links that may let more records through. */
function givesMore(was: RoleDef, now: RoleDef): boolean {
  if (!covers([{ ...was, rules: {} }], { ...now, rules: {} }).ok) return true;
  return Object.entries(now.rules).some(([typeId, rule]) => {
    const before = allowedBy(ruleOf(was, typeId));
    return [...allowedBy(rule)].some(([action, own]) => {
      const mine = before.get(action);
      return mine === undefined || !givesNoMore(now, typeId, mine, own);
    });
  });
}

/**
 * A field of a type the role had a rule for before is no longer hidden, or no longer locked, as the
 * record store applies the role (`effectivePolicy`): a field calculated from an open one opens too.
 */
function opensField(was: RoleDef, now: RoleDef, before: Side, after: Side): boolean {
  const mine = effectivePolicy(buildServicePolicy([was]), before.schema()).types;
  const next = effectivePolicy(buildServicePolicy([now]), after.schema()).types;
  return after.schema().types.some(({ id, fields }) => {
    const [had, has] = [mine, next].map((types) => (Object.hasOwn(types, id) ? types[id] : null));
    if (!had || !has) return false;
    const reads = has.read.allow;
    const writes = has.create.allow || has.update.allow;
    const [hidden, stillHidden] = [had, has].map((p) => new Set(p.hidden));
    const [locked, stillLocked] = [had, has].map((p) => new Set([...p.hidden, ...p.readonly]));
    return fields.some(
      (f) =>
        (reads && hidden?.has(f.id) && !stillHidden?.has(f.id)) ||
        (writes && locked?.has(f.id) && !stillLocked?.has(f.id)),
    );
  });
}

/**
 * configuration.md §10.1: the ids, ascending, of the roles that are live in both configurations and
 * allow more in `after`: a grant, an action or a named action more, a condition or links that are
 * not shown to let through the same records or fewer, a rule for a type that is only live now, or a
 * field that is no longer hidden or locked. Also a role whose words stayed but whose condition reads
 * a value that the change calculates in another way. A new role is not among them, nor one that
 * only lost something.
 */
export function widenedRoles(before: EffectiveConfig, after: EffectiveConfig): string[] {
  const [was, now] = [sideOf(before), sideOf(after)];
  const schemas = { before: was.schema, after: now.schema };
  const beneath = changedConditions(after, schemas);
  const widened: string[] = [];
  for (const [id, role] of now.roles) {
    const prior = was.roles.get(id);
    if (prior === undefined) continue;
    const wakesUp = Object.keys(role.rules).some((typeId) => ruleOf(prior, typeId) === undefined);
    if (
      ((wakesUp || roleDefChanged(before, after, id, schemas)) && givesMore(prior, role)) ||
      opensField(prior, role, was, now) ||
      (beneath !== null && !coversChangedConditions([prior], role, beneath).ok)
    ) {
      widened.push(id);
    }
  }
  return widened.sort(byCodeUnit);
}
