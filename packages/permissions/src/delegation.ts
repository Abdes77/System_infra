// The delegation rule (docs/contracts/permissions.md §2.14; design part 12, 2.13, Q12.38): whether
// a member may hand out, or take away, a role. Pure: no I/O, no clock, the arguments are not
// changed. Safe for the browser.
//
// Built beside `coverIssues` (§2.12), not in its place: grants, the four actions and the fields
// are first asked of `coverIssues` against the actor's service policy (§2.11, which never allows
// more than the actor's roles allow any user); where its rule refuses, or cannot answer (a
// condition with a variable), each actor role is compared with the target as written.
//
// Beside that, no condition may name a field hidden from the actor unless they hold it as written:
// which records the target then shows would tell them the hidden value. `conditionIssues` of
// `@erp/server` (design part 8, 2.26) is the same rule for a service role.
import type { AccessPolicy, AccessRule } from '@erp/records/model';
import {
  EXPORT_ACTION,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  type TypeRule,
} from './contract.ts';
import { ORG_ATTRIBUTES_CAP, type UserAttributes } from './org.ts';
import { actionMap, buildAccessPolicy, grantsOf, namedRule } from './policy.ts';
import {
  byCode,
  canonicalVia,
  FIXED_USER_ID,
  has,
  isObject,
  ruleCovers,
  sortedJson,
  unconditional,
} from './rule-compare.ts';
import { buildServicePolicy, coverIssues } from './service.ts';
import { hasUnexpandedTags } from './tags.ts';
import { type OrgChange, PORTAL_RECORD_VARIABLE, ROLE_VARIABLES, variablesMoved } from './vars.ts';

/** One part of a role the actor does not cover; `path` names it in the role's body. */
export type DelegationReason = { path: string; code: 'exceeds_own_rights' };
/** What `covers` says: covered, or the reasons why not (each once, sorted by path). */
export type DelegationResult = { ok: true } | { ok: false; reasons: DelegationReason[] };

const EXCEEDS = 'exceeds_own_rights' as const;
const ALLOWED = { allow: true } as const;

/**
 * The raw JSON holds a `{ var }` operand (`user.id`, a role variable, or any other; with `name`,
 * that variable): what the rule allows then depends on who holds it, and only a rule of one actor
 * role equal as written (or an unconditional one; for a portal role the unconditional one alone,
 * `onlyUnconditional`) covers it. Fail closed: any object with an own `var` counts.
 */
function namesVar(x: unknown, name?: string): boolean {
  const stack: unknown[] = [x];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const y = stack.pop();
    if (!isObject(y) || seen.has(y)) continue;
    seen.add(y);
    if (Array.isArray(y)) {
      for (let i = 0; i < y.length; i++) stack.push(y[i]);
      continue;
    }
    if (Object.hasOwn(y, 'var') && (name === undefined || y.var === name)) return true;
    for (const key of Object.keys(y)) stack.push(y[key]);
  }
  return false;
}

/** The raw rule allows (`allow: true`); whether its condition is accepted is not asked here. */
const allowsRaw = (rule: unknown): boolean => isObject(rule) && rule.allow === true;

/**
 * An allowing rule as written: the canonical JSON of its `when` (role variables by name, before
 * any expansion) and of its `via` list. `null` when it does not allow or either is not JSON, or
 * the `via` list is malformed, so it equals nothing.
 */
function written(rule: unknown): string | null {
  if (!isObject(rule) || rule.allow !== true) return null;
  const when = has(rule, 'when') ? sortedJson(rule.when) : '';
  const via = has(rule, 'via') ? canonicalVia(rule.via) : '';
  return when === null || via === null ? null : JSON.stringify([when, via]);
}

/**
 * Some actor rule (`pick` of one actor role's rule for the type) allows without a condition and
 * without `via`, or with a condition and `via` equal to `target`'s as written (design 2.13).
 */
function heldByOne(
  rules: readonly TypeRule[],
  pick: (rule: TypeRule) => unknown,
  target: unknown,
): boolean {
  const want = written(target);
  return rules.some((rule) => {
    const mine = pick(rule);
    return unconditional(mine) || (want !== null && written(mine) === want);
  });
}

/**
 * Which rules of `target` are strict (§2.14): only an unconditional actor rule holds them. One is
 * a rule that names `user.portalRecord`, which is null for the member who hands the role out and
 * a record for the portal user who gets it, so an equal rule of the member's gives them nothing.
 * The other, when any rule of the target names it or the caller says `linked`, is a rule with
 * `via`: without a schema nobody can tell whether the link leads to a type such a rule opens.
 * With `linked` (a portal role) a rule that names any variable is strict as well: a portal user has
 * no units, groups or colleagues and another `user.id`, so the same text means something else for
 * them (`not (<unit> eq user.primaryOrgUnit)` gives a member some records and them every one).
 */
function onlyUnconditional(target: RoleDef, linked: boolean): (rule: unknown) => boolean {
  const links = linked || namesVar(target.rules, PORTAL_RECORD_VARIABLE);
  const variable = linked ? undefined : PORTAL_RECORD_VARIABLE;
  return (rule) => namesVar(rule, variable) || (links && isObject(rule) && has(rule, 'via'));
}

/** The ids that the operands `{ field }` of the raw JSON name, at any depth. */
function fieldsNamed(x: unknown): Set<string> {
  const out = new Set<string>();
  const stack: unknown[] = [x];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const y = stack.pop();
    if (!isObject(y) || seen.has(y)) continue;
    seen.add(y);
    if (!Array.isArray(y) && Object.hasOwn(y, 'field') && typeof y.field === 'string') {
      out.add(y.field);
    }
    stack.push(...Object.values(y));
  }
  return out;
}

/** Whether a field of a type is hidden from the holder of a policy. */
type HiddenField = (typeId: string, fieldId: string) => boolean;

/**
 * The fields hidden from the holder of `policy`: those of its `hidden`, and the same of each policy
 * `applied` makes of it (`CoverOptions.applied`), which is asked on the first question only: a
 * role without a condition asks for no formula work.
 */
function hiddenFrom(policy: AccessPolicy, applied: CoverOptions['applied']): HiddenField {
  let policies: AccessPolicy[] | undefined;
  return (typeId, fieldId) => {
    policies ??= [policy, ...(applied?.(policy) ?? [])];
    return policies.some(({ types }) => {
      const entry = Object.hasOwn(types, typeId) ? types[typeId] : undefined;
      return entry?.hidden.includes(fieldId) === true;
    });
  };
}

/** What `covers` and `coversChangedConditions` are told beside the roles. */
export interface CoverOptions {
  /** The target is a portal role (§1.7). */
  linked?: boolean;
  /**
   * The actor's policy as the record store applies it (`effectivePolicy`, §3.10), on each schema the
   * roles are read with: a field one of them hides counts as hidden, so one calculated from a
   * hidden field, numbered by one or started from one by a default. Without it only what the
   * actor's roles hide themselves counts. Given by the caller, because this package holds no
   * schema and loads no formula code.
   */
  applied?: (policy: AccessPolicy) => readonly AccessPolicy[];
}

/** A role's own rule for one action, own members only. */
const ownAction = (rule: TypeRule, action: string): unknown =>
  Object.hasOwn(rule, action) ? (rule as Record<string, unknown>)[action] : undefined;

/**
 * A role's rule for the named action `key` (§1.3, §2.2): its own entry in a well-formed map;
 * without one, for `export` its `read`, for any other key nothing. A malformed map gives nothing,
 * `export` included.
 */
function namedOf(rule: TypeRule, key: string): unknown {
  const map = actionMap(rule);
  if (map === null) return undefined;
  if (map !== undefined && Object.hasOwn(map, key)) return map[key];
  return key === EXPORT_ACTION ? ownAction(rule, 'read') : undefined;
}

/** A role id that occurs twice counts once, the first (as in §2.1). */
function uniqueById(roles: readonly RoleDef[]): RoleDef[] {
  const seen = new Set<string>();
  return roles.filter((role) => {
    if (seen.has(role.id)) return false;
    seen.add(role.id);
    return true;
  });
}

/**
 * The rules of the actor's roles for one type that count (§1.4): not of a role with `tagRules`,
 * not one with `tags`. Each is an object.
 */
function actorRulesFor(actors: readonly RoleDef[], typeId: string): TypeRule[] {
  const out: TypeRule[] = [];
  for (const role of actors) {
    if (has(role as unknown as Record<string, unknown>, 'tagRules')) continue;
    const rules: unknown = role.rules;
    if (!isObject(rules) || !Object.hasOwn(rules, typeId)) continue;
    const rule = rules[typeId];
    if (isObject(rule) && !has(rule, 'tags')) out.push(rule as TypeRule);
  }
  return out;
}

/**
 * The target with every action its rule allows at all made unconditional (`{ allow: true }`),
 * everything else kept: `coverIssues` then compares the fields of each type the target reads or
 * writes under any condition, even one that is refused without attributes (fail closed).
 */
function fieldProbe(target: RoleDef): RoleDef {
  if (!isObject(target.rules)) return target;
  const rules: Record<string, TypeRule> = {};
  for (const [typeId, rule] of Object.entries(target.rules)) {
    if (!isObject(rule)) {
      rules[typeId] = rule;
      continue;
    }
    const next: Record<string, unknown> = { ...rule };
    for (const action of RULE_ACTIONS) {
      if (allowsRaw(ownAction(rule, action))) next[action] = { allow: true };
    }
    rules[typeId] = next as TypeRule;
  }
  return { ...target, rules };
}

/**
 * permissions.md §2.14 (design part 12, 2.13). Whether the holder of `actorRoles` may hand out or
 * take away `target`. Both are roles after `expandTagRules`; a target that still carries tag rules
 * is refused at `tagRules`. Holding a role with the target's id and a body equal in canonical JSON
 * covers it. Otherwise every grant, every allowing action and named action, and every visible or
 * writable field of the target must be held by the actor; the reasons name each part that is not.
 * A rule that names `user.portalRecord` is held only by an unconditional one, and so is a rule with
 * `via` beside it; with `linked`, passed for a portal role, every rule with `via` is judged so
 * (another portal role of the same user may open the linked type through that variable) and every
 * rule that names a `{ var }` at all (each stands for something else for a portal user).
 * An action or named action whose condition names a field hidden from the actor (`hiddenFrom`) is
 * held only by a rule of one actor role equal as written, and one with a branch through such a
 * field by none: the records it admits would tell the actor the hidden value.
 */
export function covers(
  actorRoles: readonly RoleDef[],
  target: RoleDef,
  options?: CoverOptions,
): DelegationResult {
  if (hasUnexpandedTags(target)) {
    return { ok: false, reasons: [{ path: 'tagRules', code: EXCEEDS }] };
  }
  const actors = uniqueById(actorRoles);
  const body = sortedJson(target);
  if (body !== null && actors.some((role) => role.id === target.id && sortedJson(role) === body)) {
    return { ok: true };
  }

  const holder = { policy: buildServicePolicy(actors), grants: grantsOf(actors) };
  const paths = new Set<string>();

  // Grants and fields: §2.12 as it stands.
  for (const issue of coverIssues(holder, fieldProbe(target))) {
    if (issue.kind === 'grant') paths.add(`grants.${issue.grant}`);
    if (issue.kind === 'hidden' || issue.kind === 'readonly') {
      paths.add(`rules.${issue.typeId}.fields.${issue.fieldId}`);
    }
  }
  // The four actions: §2.12 for a rule without a variable, else (or when it refuses) per role.
  const refused = new Set(
    coverIssues(holder, target)
      .filter((issue) => issue.kind === 'action')
      .map((issue) => `rules.${issue.typeId}.${issue.action}`),
  );

  const R = buildAccessPolicy([target], { id: FIXED_USER_ID });
  const strict = onlyUnconditional(target, options?.linked === true);
  const held = (
    mine: readonly TypeRule[],
    pick: (rule: TypeRule) => unknown,
    wanted: unknown,
  ): boolean =>
    strict(wanted) ? mine.some((r) => unconditional(pick(r))) : heldByOne(mine, pick, wanted);
  const hidden = hiddenFrom(holder.policy, options?.applied);
  /** The rule names a field hidden from the actor, and no actor role holds it as written. */
  const tells = (
    typeId: string,
    mine: readonly TypeRule[],
    pick: (rule: TypeRule) => unknown,
    wanted: unknown,
  ): boolean => {
    if (!isObject(wanted)) return false;
    const isHidden = (id: string) => hidden(typeId, id);
    if ([...fieldsNamed(wanted.via)].some(isHidden)) return true;
    if (![...fieldsNamed(wanted.when)].some(isHidden)) return false;
    const want = written(wanted);
    return want === null || !mine.some((rule) => written(pick(rule)) === want);
  };
  const targetRules: Record<string, unknown> = isObject(target.rules) ? target.rules : {};
  for (const typeId of Object.keys(targetRules)) {
    const rule = targetRules[typeId];
    if (!isObject(rule)) continue; // gives nothing (§2.2)
    const mine = actorRulesFor(actors, typeId);

    for (const action of RULE_ACTIONS) {
      const wanted = ownAction(rule as TypeRule, action);
      if (!allowsRaw(wanted)) continue;
      const path = `rules.${typeId}.${action}`;
      const byPolicy = !namesVar(wanted) && !strict(wanted) && !refused.has(path);
      const pick = (r: TypeRule) => ownAction(r, action);
      if ((!byPolicy && !held(mine, pick, wanted)) || tells(typeId, mine, pick, wanted)) {
        paths.add(path);
      }
    }

    // Named actions (§2.2): each key of a well-formed map, and `export` (its `read` without one).
    const map = actionMap(rule as TypeRule);
    if (map === null) continue; // a malformed map gives nothing, `export` included
    const R_t = Object.hasOwn(R.types, typeId) ? R.types[typeId] : undefined;
    const H_t = Object.hasOwn(holder.policy.types, typeId)
      ? holder.policy.types[typeId]
      : undefined;
    for (const key of new Set([EXPORT_ACTION, ...Object.keys(map ?? {})])) {
      const wanted = namedOf(rule as TypeRule, key);
      if (!allowsRaw(wanted)) continue;
      const path = `rules.${typeId}.actions.${key}`;
      let byPolicy = false;
      if (!namesVar(wanted) && !strict(wanted) && R_t !== undefined) {
        const role: AccessRule = namedRule(R_t, key);
        byPolicy =
          role.allow !== true || (H_t !== undefined && ruleCovers(namedRule(H_t, key), role));
      }
      const pick = (r: TypeRule) => namedOf(r, key);
      if ((!byPolicy && !held(mine, pick, wanted)) || tells(typeId, mine, pick, wanted)) {
        paths.add(path);
      }
    }
  }

  if (paths.size === 0) return { ok: true };
  return {
    ok: false,
    reasons: [...paths].sort(byCode).map((path) => ({ path, code: EXCEEDS })),
  };
}

/** What a write of the configuration changes beneath conditions that stay as they are written. */
export interface ChangedConditions {
  /** The fields whose value on a record the write may change. */
  fields: ReadonlySet<string>;
  /** The link fields that lead to a type whose readable records it may change. */
  links: ReadonlySet<string>;
}

/** The raw JSON holds an operand `{ field }` naming one of `fields`, at any depth. */
function namesField(x: unknown, fields: ReadonlySet<string>): boolean {
  const stack: unknown[] = [x];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const y = stack.pop();
    if (!isObject(y) || seen.has(y)) continue;
    seen.add(y);
    if (!Array.isArray(y) && Object.hasOwn(y, 'field') && fields.has(y.field as string))
      return true;
    stack.push(...Object.values(y));
  }
  return false;
}

/** An allowing rule whose own `when`, or that of one of its branches, names one of `fields`. */
export function conditionNames(rule: unknown, fields: ReadonlySet<string>): boolean {
  return allowsRaw(rule) && isObject(rule) && namesField([rule.when, rule.via], fields);
}

/** An allowing rule with a `via` entry on one of `links`. */
const followsLink = (rule: unknown, links: ReadonlySet<string>): boolean =>
  allowsRaw(rule) && isObject(rule) && has(rule, 'via') && namesField(rule.via, links);

/**
 * Design part 12, 2.13: whether the holder of `actorRoles` may change what `changed` names beneath
 * the conditions of `target`. An action or named action of the target (`export` without an entry
 * is its `read`) whose condition names a changed field, or that follows a changed link, allows
 * other records than before although it reads the same; the actor must then hold that action on the
 * type without a condition and without `via`. Holding the target itself, or the same condition,
 * does not count. Nor does it when a changed field the condition names is hidden from the actor
 * (`options.applied`): they would choose what the condition says of a value they may not see. The
 * reasons are named and sorted as those of `covers`.
 */
export function coversChangedConditions(
  actorRoles: readonly RoleDef[],
  target: RoleDef,
  changed: ChangedConditions,
  options?: Pick<CoverOptions, 'applied'>,
): DelegationResult {
  const actors = uniqueById(actorRoles);
  const hidden = hiddenFrom(buildServicePolicy(actors), options?.applied);
  const tells = (typeId: string, rule: unknown): boolean =>
    isObject(rule) &&
    [...fieldsNamed([rule.when, rule.via])].some(
      (id) => (changed.fields.has(id) || changed.links.has(id)) && hidden(typeId, id),
    );
  const paths = new Set<string>();
  const affected = (rule: unknown): boolean =>
    conditionNames(rule, changed.fields) || followsLink(rule, changed.links);
  const rules: Record<string, unknown> = isObject(target.rules) ? target.rules : {};
  for (const [typeId, raw] of Object.entries(rules)) {
    if (!isObject(raw)) continue; // gives nothing (§2.2)
    const rule = raw as TypeRule;
    const mine = actorRulesFor(actors, typeId);
    for (const action of RULE_ACTIONS) {
      const wanted = ownAction(rule, action);
      if (!affected(wanted)) continue;
      if (!mine.some((r) => unconditional(ownAction(r, action))) || tells(typeId, wanted)) {
        paths.add(`rules.${typeId}.${action}`);
      }
    }
    const map = actionMap(rule);
    if (map === null) continue; // a malformed map gives nothing
    for (const key of new Set([EXPORT_ACTION, ...Object.keys(map ?? {})])) {
      const wanted = namedOf(rule, key);
      if (!affected(wanted)) continue;
      if (!mine.some((r) => unconditional(namedOf(r, key))) || tells(typeId, wanted)) {
        paths.add(`rules.${typeId}.actions.${key}`);
      }
    }
  }
  if (paths.size === 0) return { ok: true };
  return { ok: false, reasons: [...paths].sort(byCode).map((path) => ({ path, code: EXCEEDS })) };
}

/** Where the member who gets or loses a role is in the organisation, beside who gives or takes it. */
export type RolePlaces =
  | {
      /** What the role variables stand for of who gives or takes the role. */
      mine: UserAttributes;
      /** The same of the member, and their id; of somebody who joins: nothing and no id. */
      theirs: UserAttributes;
      theirId: string | null;
    }
  /** Not known, or decided by others later. */
  | 'anywhere';

/**
 * Whether `when` admits no record for the member that it does not admit for the actor: every role
 * variable it names stands for no more of them. Where a longer list admits more (an entry of `in` or
 * `hasAny`, under an even number of `not`) theirs is part of the actor's; anywhere else both are the
 * same. A member's own id among their colleagues is `user.id` in other words, which §2.14 lets pass.
 */
function fitsPlaces(when: unknown, places: Exclude<RolePlaces, 'anywhere'>): boolean {
  const listOf = (name: string): { mine: string[]; theirs: string[] } | null => {
    const known = ROLE_VARIABLES.find((v) => v.name === name);
    if (known === undefined || known.attribute === 'portalRecord') return null;
    const of = (a: UserAttributes): string[] => {
      const value = a[known.attribute as keyof UserAttributes];
      return Array.isArray(value) ? value : value === null ? [] : [value];
    };
    return { mine: of(places.mine), theirs: of(places.theirs) };
  };
  const within = (operand: unknown, grows: boolean, ofField = false): boolean => {
    if (!isObject(operand) || !has(operand, 'var') || operand.var === 'user.id') return true;
    const lists = listOf(String(operand.var));
    if (lists === null) return false;
    const { mine, theirs } = lists;
    if (Math.max(mine.length, theirs.length) > ORG_ATTRIBUTES_CAP) return false; // cut off
    const own = new Set(mine);
    if (grows) return theirs.every((id) => own.has(id) || (ofField && id === places.theirId));
    return theirs.length === mine.length && theirs.every((id) => own.has(id));
  };
  const walk = (node: unknown, even: boolean): boolean => {
    if (!isObject(node)) return false;
    if (Array.isArray(node.args)) return node.args.every((arg) => walk(arg, even));
    if (node.op === 'not') return walk(node.arg, !even);
    if (node.op === 'empty') return within(node.arg, false);
    const right = Array.isArray(node.right) ? node.right : [node.right];
    // One's own id says which records are one's own only beside a field of them: compared with a
    // constant it opens every record to one member and none to another.
    const isField = (x: unknown) => isObject(x) && has(x, 'field');
    const ofField = isField(node.left) || (node.op === 'eq' && isField(node.right));
    const grows = even && ['eq', 'in', 'hasAny'].includes(String(node.op)) && ofField;
    return [node.left, ...right].every((operand) => within(operand, grows, ofField));
  };
  return isObject(when) && walk(when.root, true);
}

/** The names of the variables of a member's place in the organisation. */
const PLACE_VARIABLES = variablesMoved(new Set(['units', 'below', 'primary', 'groups']));
const namesPlace = (x: unknown): boolean => PLACE_VARIABLES.some((name) => namesVar(x, name));

/** Each action and named action of a type rule, with how the same is read from another rule. */
function actionsOf(
  rule: TypeRule,
): { path: string; action: string; pick: (r: TypeRule) => unknown }[] {
  const map = actionMap(rule);
  return [
    ...RULE_ACTIONS.map((action) => ({
      path: action as string,
      action: action as string,
      pick: (r: TypeRule) => ownAction(r, action),
    })),
    // A malformed map gives nothing, `export` included.
    ...(map === null ? [] : [...new Set([EXPORT_ACTION, ...Object.keys(map ?? {})])]).map(
      (key) => ({ path: `actions.${key}`, action: key, pick: (r: TypeRule) => namedOf(r, key) }),
    ),
  ];
}

/**
 * permissions.md §2.15, beside `covers`: a rule over "my units", groups or colleagues that both hold as
 * written is another one for each of them. The actor hands `target` out, or takes it away, when each
 * such rule of it is theirs without a condition, or theirs as written while the member's place gives it
 * nothing that the actor's own does not (`fitsPlaces`). A link leads where the member's other roles
 * read, so with `together`, the roles they hold with the target, a rule with `via` is such a rule as
 * well when any of those names a variable: it counts as written only while all of those fit. So it does not matter whether a member is moved
 * before the role is given or after (`coversMovedMember`).
 */
export function coversPlacedRole(
  actorRoles: readonly RoleDef[],
  target: RoleDef,
  places: RolePlaces,
  together: readonly RoleDef[] = [],
): boolean {
  const others = uniqueById(together).filter((role) => role.id !== target.id);
  const linked = [target, ...others].some((role) => namesPlace(role.rules));
  return (
    placedRuleHeld(actorRoles, target, places, linked) &&
    (!linked ||
      !hasLinks(target) ||
      others.every((role) => placedRuleHeld(actorRoles, role, places, false)))
  );
}

/** Some allowing action or named action of the role follows a link. */
const hasLinks = (role: RoleDef): boolean =>
  isObject(role.rules) &&
  Object.values(role.rules).some(
    (raw: unknown) =>
      isObject(raw) &&
      actionsOf(raw as TypeRule).some(({ pick }) => {
        const rule = pick(raw as TypeRule);
        return allowsRaw(rule) && isObject(rule) && has(rule, 'via');
      }),
  );

/** `coversPlacedRole` of one role; `links`: a rule with `via` counts as one that names a variable. */
function placedRuleHeld(
  actorRoles: readonly RoleDef[],
  target: RoleDef,
  places: RolePlaces,
  links: boolean,
): boolean {
  const actors = uniqueById(actorRoles);
  const rules: Record<string, unknown> = isObject(target.rules) ? target.rules : {};
  return Object.entries(rules).every(([typeId, raw]) => {
    if (!isObject(raw)) return true; // gives nothing (§2.2)
    const mine = actorRulesFor(actors, typeId);
    return actionsOf(raw as TypeRule).every(({ pick }) => {
      const wanted = pick(raw as TypeRule);
      if (!allowsRaw(wanted) || !isObject(wanted)) return true;
      const named = namesPlace([wanted.when, wanted.via]);
      if (!named && !(links && has(wanted, 'via'))) return true;
      if (mine.some((r) => unconditional(pick(r)))) return true;
      if (places === 'anywhere' || namesPlace(wanted.via)) return false;
      const want = written(wanted);
      return (
        want !== null &&
        mine.some((r) => written(pick(r)) === want) &&
        (!has(wanted, 'when') || fitsPlaces(wanted.when, places))
      );
    });
  });
}

/** How much of a field an entry of `fields` keeps from the holder of the role. */
const keptBack = (entry: unknown): number =>
  entry === 'hidden' ? 2 : entry === 'readonly' ? 1 : 0;

/** Some field that `was` kept from its holders, all or its writing, and `now` keeps less. */
function opensField(was: unknown, now: unknown): boolean {
  const [before, after] = [was, now].map((rule) => {
    const fields = isObject(rule) ? rule.fields : undefined;
    return isObject(fields) ? fields : {};
  }) as [Record<string, unknown>, Record<string, unknown>];
  return Object.keys(before).some(
    (id) => keptBack(before[id]) > keptBack(Object.hasOwn(after, id) ? after[id] : undefined),
  );
}

/**
 * permissions.md §2.15, beside `covers`, for a role of members that others hold and whose body a
 * write changes from `before` to `after` (undefined: no such role on that side). Its holders are
 * anywhere, now and later, so each rule over "my units", groups or colleagues that the write gives
 * them or takes from them must be the actor's without `when` and without `via`. What stays as it was
 * is not judged: an action counts when its own rule is written otherwise on the other side, when the
 * `read` of its type is (one reads a record before one does anything else to it), or when the write
 * opens a field of the type that the role kept from them. `links`: some role of members names a
 * variable of a member's place, so a rule with `via`, which leads where the other roles of its
 * reader read, counts as one that does.
 */
export function coversPlacedChange(
  actorRoles: readonly RoleDef[],
  before: RoleDef | undefined,
  after: RoleDef | undefined,
  links: boolean,
): boolean {
  const actors = uniqueById(actorRoles);
  const rulesOf = (role: RoleDef | undefined): Record<string, unknown> =>
    role !== undefined && isObject(role.rules) ? role.rules : {};
  const own = (rules: Record<string, unknown>, typeId: string): TypeRule =>
    (Object.hasOwn(rules, typeId) && isObject(rules[typeId]) ? rules[typeId] : {}) as TypeRule;
  const [was, now] = [rulesOf(before), rulesOf(after)];
  /** Whether what `side` has on the type and `other` has not is the actor's everywhere. */
  const covered = (typeId: string, side: TypeRule, other: TypeRule, opens: boolean): boolean => {
    const mine = actorRulesFor(actors, typeId);
    const differs = (pick: (r: TypeRule) => unknown): boolean => {
      const [here, there] = [written(pick(side)), written(pick(other))];
      return here === null || here !== there;
    };
    const readDiffers = differs((r) => ownAction(r, 'read'));
    return actionsOf(side).every(({ action, pick }) => {
      const rule = pick(side);
      if (!allowsRaw(rule) || !isObject(rule)) return true;
      if (!opens && !differs(pick) && !(readDiffers && action !== 'create')) return true;
      if (!namesPlace([rule.when, rule.via]) && !(links && has(rule, 'via'))) return true;
      return mine.some((r) => unconditional(pick(r)));
    });
  };
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].every((typeId) => {
    const [old, next] = [own(was, typeId), own(now, typeId)];
    return covered(typeId, next, old, opensField(old, next)) && covered(typeId, old, next, false);
  });
}

/** A role that, with another one of its holder, shows a field on records where the giver does not see it. */
export interface OpenedField {
  /** The role that is given, or changed, and does it. */
  roleId: string;
  typeId: string;
  /** Absent: the giver does not see the field, so it is not named to them. */
  fieldId?: string;
}

/** A role that allows something on a side of a type, as `openedBeyond` reads it. */
interface OpeningRow {
  id: string;
  rule: TypeRule;
  /** The actions of the side that it allows. */
  allowed: readonly RuleAction[];
  /** The fields that it keeps back on the side. */
  kept: ReadonlySet<string>;
}

/**
 * permissions.md §2.17, beside `covers`. What a holder of roles sees of a type is decided by all of
 * them together (§2.3, §2.4): a field that one role shows is shown on the records of the other too.
 * So a field on the records of a role that keeps it back is a new right of the holder where, of the
 * roles `after`, another one shows it, and it was none with the roles `before`. The holder of
 * `actorRoles` must then see the field and have the reading rule of the role that keeps it back,
 * without a condition or as written; the same of writing, with what is kept from being written. As
 * written counts for no rule with a link, which leads where the holder's other roles read; for a rule
 * over the holder's place by `places`; and with `linked`, for a portal role, for no rule with a
 * variable. Which of the two roles comes first makes no difference. The answer names the roles that
 * are new or changed. Empty for whoever reads and writes every record of the type and sees all its
 * fields.
 *
 * The result judges any number of changes for the same actor: what the actor sees is read once.
 */
export function openedBeyond(
  actorRoles: readonly RoleDef[],
  options: CoverOptions = {},
): (before: readonly RoleDef[], after: readonly RoleDef[], places: RolePlaces) => OpenedField[] {
  const actors = uniqueById(actorRoles);
  let policy: AccessPolicy | undefined;
  let hiddenField: HiddenField | undefined;
  const hidden = (typeId: string, fieldId: string): boolean => {
    policy ??= buildServicePolicy(actors);
    hiddenField ??= hiddenFrom(policy, options.applied);
    return !Object.hasOwn(policy.types, typeId) || hiddenField(typeId, fieldId);
  };
  const locked = (typeId: string, fieldId: string): boolean =>
    hidden(typeId, fieldId) || policy?.types[typeId]?.readonly.includes(fieldId) === true;
  const held = (typeId: string, rule: unknown, action: string, places: RolePlaces): boolean => {
    const mine = actorRulesFor(actors, typeId).map((r) => ownAction(r, action));
    if (mine.some(unconditional)) return true;
    const want = written(rule);
    if (want === null || !isObject(rule) || !mine.some((r) => written(r) === want)) return false;
    if (has(rule, 'via') || namesVar(rule, PORTAL_RECORD_VARIABLE)) return false;
    if (options.linked && namesVar(rule)) return false;
    return !namesPlace(rule.when) || (places !== 'anywhere' && fitsPlaces(rule.when, places));
  };
  const known = new WeakMap<RoleDef, Map<string, OpeningRow | null>>();
  /** The roles that allow something on the side, and the fields that each keeps back there. */
  const rowsOf = (roles: readonly RoleDef[], typeId: string, side: FieldSide): OpeningRow[] =>
    roles.flatMap((role) => {
      const rows = known.get(role) ?? new Map<string, OpeningRow | null>();
      known.set(role, rows);
      const key = `${side.key} ${typeId}`;
      let row = rows.get(key);
      if (row === undefined) {
        const [rule] = actorRulesFor([role], typeId);
        const allowed = rule ? side.actions.filter((a) => allowsRaw(ownAction(rule, a))) : [];
        const fields: Record<string, unknown> = isObject(rule?.fields) ? rule.fields : {};
        const kept = Object.keys(fields).filter((id) => side.marks.includes(String(fields[id])));
        row =
          rule && allowed.length > 0 ? { id: role.id, rule, allowed, kept: new Set(kept) } : null;
        rows.set(key, row);
      }
      return row ?? [];
    });
  return (before, after, places) => {
    const keeps = (role: RoleDef): boolean =>
      isObject(role.rules) &&
      Object.values(role.rules).some((r: unknown) => isObject(r) && isObject(r.fields));
    if (after.length < 2 || !after.some(keeps)) return [];
    const [had, have] = [uniqueById(before), uniqueById(after)];
    const found = new Map<string, OpenedField>();
    const typeIds = new Set(have.flatMap((r) => (isObject(r.rules) ? Object.keys(r.rules) : [])));
    for (const typeId of [...typeIds].sort(byCode)) {
      const ruleIn = (roles: readonly RoleDef[], id: string): string =>
        JSON.stringify(
          actorRulesFor(
            roles.filter((r) => r.id === id),
            typeId,
          ),
        );
      for (const side of FIELD_SIDES) {
        const [was, now] = [rowsOf(had, typeId, side), rowsOf(have, typeId, side)];
        // A field that no role of the holder shows is not written either (§2.4).
        const unread = (roles: readonly RoleDef[]) => {
          const readers = side === READING ? [] : rowsOf(roles, typeId, READING);
          return (fieldId: string) =>
            readers.length > 0 && readers.every((r) => r.kept.has(fieldId));
        };
        const [unreadBefore, unreadAfter] = [unread(had), unread(have)];
        for (const { id, rule, allowed, kept } of now) {
          /** Every record of it was the holder's before. */
          const stays = allowed.every((action) => {
            const want = written(ownAction(rule, action));
            return was.some(({ rule: old }) => {
              const given = ownAction(old, action);
              return unconditional(given) || (want !== null && written(given) === want);
            });
          });
          const mine = allowed.every((a) => held(typeId, ownAction(rule, a), a, places));
          for (const fieldId of [...kept].sort(byCode)) {
            const shows = now.filter((r) => !r.kept.has(fieldId));
            if (shows.length === 0 || unreadAfter(fieldId)) continue;
            const showed = (r: OpeningRow) => !unreadBefore(fieldId) && !r.kept.has(fieldId);
            if (stays && was.some(showed)) continue;
            const keptFromActor = side === READING ? hidden : locked;
            if (mine && !keptFromActor(typeId, fieldId)) continue;
            // The role that shows it now; else the one that keeps it back, or whatever else changed.
            const changed = have.map((r) => r.id).filter((r) => ruleIn(had, r) !== ruleIn(have, r));
            const openers = shows
              .map((s) => s.id)
              .filter((s) => changed.includes(s) && !was.some((r) => r.id === s && showed(r)));
            const named = openers.length > 0 ? openers : changed.includes(id) ? [id] : changed;
            for (const roleId of named) {
              found.set(`${roleId} ${fieldId}`, {
                roleId,
                typeId,
                ...(hidden(typeId, fieldId) ? {} : { fieldId }),
              });
            }
          }
        }
      }
    }
    return [...found.values()];
  };
}

/** What `fields` keeps back from whom (§2.3, §2.4). */
interface FieldSide {
  key: string;
  actions: readonly RuleAction[];
  marks: readonly string[];
}
const READING: FieldSide = { key: 'read', actions: ['read'], marks: ['hidden'] };
const FIELD_SIDES: readonly FieldSide[] = [
  READING,
  { key: 'write', actions: ['create', 'update'], marks: ['hidden', 'readonly'] },
];

/**
 * permissions.md §2.15: whether the holder of `actorRoles` may make `changes` to the place in the
 * organisation of a member who holds `heldRoles`: put them into a unit or a group, take them out, or
 * change the tree below their units. No role changes hands, but each action whose rule names a role
 * variable that then stands for something else (`variablesMoved`) allows other records than before,
 * and so does each that follows a link beside such a rule (which records a link leads to is another
 * rule of the same reader; no schema is given, so any link counts). The roles are taken together, type
 * by type, as a policy is (§2.2 to §2.4): one reads a record before one does anything else to it, so
 * where reading is affected every action of the type is, by whichever role. The actor must hold every
 * such action, and reading for all but `create`, on the type without a condition and without `via`:
 * the same condition, or the role itself, stands for their own units and does not count. A condition
 * that names a field hidden from the actor, or a branch through one, is held by nobody, and a field
 * the member sees or writes there must be the actor's to see or write. Nothing is refused for a member
 * whose roles name none of the variables. The reasons are named and sorted as those of `covers`.
 */
export function coversMovedMember(
  actorRoles: readonly RoleDef[],
  heldRoles: readonly RoleDef[],
  changes: ReadonlySet<OrgChange>,
  options?: Pick<CoverOptions, 'applied'>,
): DelegationResult {
  const changed = variablesMoved(changes);
  const actors = uniqueById(actorRoles);
  const targets = uniqueById(heldRoles);
  const names = (x: unknown): boolean => changed.some((name) => namesVar(x, name));
  if (!targets.some((role) => names(role.rules))) return { ok: true };
  const moves = (rule: unknown): boolean =>
    allowsRaw(rule) && isObject(rule) && (names(rule.when) || names(rule.via) || has(rule, 'via'));
  const policy = buildServicePolicy(actors);
  const holder = { policy, grants: grantsOf(actors) };
  const hidden = hiddenFrom(policy, options?.applied);
  // Only its fields are read, which no condition changes (§2.3, §2.4).
  const theirs = buildAccessPolicy(targets, { id: FIXED_USER_ID });
  const paths = new Set<string>();
  const typeIds = new Set(
    targets.flatMap((role) => (isObject(role.rules) ? Object.keys(role.rules) : [])),
  );
  for (const typeId of typeIds) {
    const mine = actorRulesFor(actors, typeId);
    const holds = (pick: (r: TypeRule) => unknown) => mine.some((r) => unconditional(pick(r)));
    const all = actorRulesFor(targets, typeId).flatMap((rule) =>
      actionsOf(rule).map((a) => ({ ...a, rule: a.pick(rule) })),
    );
    const readMoves = all.some((a) => a.action === 'read' && moves(a.rule));
    const probe: Record<string, unknown> = {};
    for (const { path, action, pick, rule } of all) {
      const affected = moves(rule) || (readMoves && action !== 'create' && allowsRaw(rule));
      if (!affected) continue;
      probe[(RULE_ACTIONS as readonly string[]).includes(action) ? action : 'read'] = ALLOWED;
      // A record that is written is read, before or in the answer.
      if (action !== 'create') probe.read = ALLOWED;
      const tells = [...fieldsNamed(rule)].some((id) => hidden(typeId, id));
      const reads = action === 'create' || holds((r) => ownAction(r, 'read'));
      if (tells || !reads || !holds(pick)) paths.add(`rules.${typeId}.${path}`);
    }
    if (Object.keys(probe).length === 0) continue;
    const entry = Object.hasOwn(theirs.types, typeId) ? theirs.types[typeId] : undefined;
    const fields = Object.fromEntries([
      ...(entry?.readonly ?? []).map((id) => [id, 'readonly'] as const),
      ...(entry?.hidden ?? []).map((id) => [id, 'hidden'] as const),
    ]);
    const seen = { id: FIXED_USER_ID, grants: {}, rules: { [typeId]: { ...probe, fields } } };
    for (const issue of coverIssues(holder, seen as RoleDef)) {
      if (issue.kind === 'hidden' || issue.kind === 'readonly') {
        paths.add(`rules.${typeId}.fields.${issue.fieldId}`);
      }
    }
  }
  if (paths.size === 0) return { ok: true };
  return { ok: false, reasons: [...paths].sort(byCode).map((path) => ({ path, code: EXCEEDS })) };
}
