// `resolveConfig` (docs/contracts/configuration.md §5): what one user sees, from the pinned
// layers, the tenant's own document, the tenant's features and the user's roles. Pure: no I/O,
// no clock, no randomness; no argument is changed. Browser-safe.
import {
  buildAccessPolicy,
  grantsOf,
  type PolicyUser,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  usesRoleVars,
} from '@erp/permissions';
import { type AccessRule, SYSTEM_FIELDS, type TypePolicy } from '@erp/records/model';
import type {
  BlockNode,
  ConfigInput,
  LiveObject,
  ResolvedAccess,
  ResolvedConfig,
  ResolvedField,
  ResolvedNavItem,
  ResolvedPage,
  ResolvedRecordType,
  ResolvedRole,
  ResolvedView,
} from './contract.ts';
import { effectiveConfig, rolesOf } from './format/index.ts';
import { byCodeUnit } from './format/issues.ts';
import { conditionFields, viewFieldRefs } from './format/refs.ts';

type Of<K extends LiveObject['kind']> = Extract<LiveObject, { kind: K }>;

const ofKind = <K extends LiveObject['kind']>(objects: readonly LiveObject[], kind: K): Of<K>[] =>
  objects.filter((o): o is Of<K> => o.kind === kind);

const byKeyThenId = (a: { key: string; id: string }, b: { key: string; id: string }): number =>
  byCodeUnit(a.key, b.key) || byCodeUnit(a.id, b.id);
const byOrderThenId = (
  a: { id: string; body: { order: number } },
  b: { id: string; body: { order: number } },
): number => a.body.order - b.body.order || byCodeUnit(a.id, b.id);

/** §5.9: the order in which held roles count for the home page: `order` (absent 0), key, id. */
const byRoleOrder = (a: Of<'role'>, b: Of<'role'>): number =>
  (a.body.order ?? 0) - (b.body.order ?? 0) || byKeyThenId(a, b);

/**
 * §5.8: the policy's rule for one action as the browser sees it. A conditional rule is opaque when
 * its `when` reads a hidden field, when it carries link-rule branches (`via`: which records they
 * admit depends on another type's rule, and its `when` alone may be the false expression), or when
 * `personal` is set: a held role that allows the action has a condition with a role variable,
 * whose values are the user's attributes, which the browser is never given (design part 12, 2.7).
 */
function accessOf(
  rule: AccessRule,
  hidden: ReadonlySet<string>,
  personal: boolean,
): ResolvedAccess {
  if (!rule.allow) return { allow: false };
  if (rule.when === undefined) return { allow: true };
  if (
    personal ||
    rule.via !== undefined ||
    conditionFields(rule.when).some((id) => hidden.has(id))
  ) {
    return { allow: true, opaque: true };
  }
  return { allow: true, when: rule.when };
}

/**
 * The actions of a record type for which a held role allows with a condition that names a role
 * variable (design part 12, 2.7), read from the raw rules as stored.
 */
function personalActions(heldRoles: readonly RoleDef[], typeId: string): Set<RuleAction> {
  const out = new Set<RuleAction>();
  for (const role of heldRoles) {
    const rule = Object.hasOwn(role.rules, typeId) ? role.rules[typeId] : undefined;
    if (rule === undefined) continue;
    for (const action of RULE_ACTIONS) {
      const r = Object.hasOwn(rule, action) ? rule[action] : undefined;
      if (r?.allow === true && usesRoleVars(r.when)) out.add(action);
    }
  }
  return out;
}

function resolveType(
  type: Of<'record_type'>,
  policy: TypePolicy,
  fields: readonly Of<'field'>[],
  personal: ReadonlySet<RuleAction>,
): ResolvedRecordType {
  const hidden = new Set(policy.hidden);
  const readonly = new Set(policy.readonly);
  const own: ResolvedField[] = fields
    .filter((f) => f.body.typeId === type.id && !hidden.has(f.id))
    .sort(byOrderThenId)
    .map((f) => ({ ...f.body, id: f.id, key: f.key, readonly: readonly.has(f.id) }));
  const { labelFieldId, ...rest } = type.body;
  const access = {} as Record<RuleAction, ResolvedAccess>;
  for (const action of RULE_ACTIONS) {
    access[action] = accessOf(policy[action], hidden, personal.has(action));
  }
  return {
    ...rest,
    ...(labelFieldId !== undefined && own.some((f) => f.id === labelFieldId)
      ? { labelFieldId }
      : {}),
    id: type.id,
    key: type.key,
    fields: own,
    access,
  };
}

/**
 * §5.6, §5.9: the block tree of a page as a user sees it. A node whose `roles` name no held role
 * is removed with everything under it (in `children` and in `slots`); every kept node is a copy
 * without `roles`. Null when the root itself is removed. No recursion, so the depth is of no
 * concern; the stored tree is not changed.
 */
function trimBlocks(root: BlockNode, held: ReadonlySet<string>): BlockNode | null {
  const shown = (node: BlockNode): boolean =>
    node.roles === undefined || node.roles.some((r) => held.has(r));
  const copyOf = (node: BlockNode): BlockNode => {
    const { roles: _roles, ...rest } = node;
    return rest;
  };
  if (!shown(root)) return null;
  const top = copyOf(root);
  const stack: [BlockNode, BlockNode][] = [[root, top]];
  const keep = (list: readonly BlockNode[]): BlockNode[] =>
    list.filter(shown).map((node) => {
      const copy = copyOf(node);
      stack.push([node, copy]);
      return copy;
    });
  while (stack.length > 0) {
    const [node, copy] = stack.pop() as [BlockNode, BlockNode];
    if (node.children !== undefined) copy.children = keep(node.children);
    if (node.slots !== undefined) {
      // `Object.fromEntries` defines own members, whatever a slot is named.
      copy.slots = Object.fromEntries(
        Object.entries(node.slots).map(([name, list]) => [name, keep(list)]),
      );
    }
  }
  return top;
}

/** §5.7: the navigation items a user keeps, as a tree. */
function resolveNavigation(
  items: readonly Of<'nav_item'>[],
  pageIds: ReadonlySet<string>,
  held: ReadonlySet<string>,
): ResolvedNavItem[] {
  const candidates = items.filter(
    (i) =>
      (i.body.roles === undefined || i.body.roles.some((r) => held.has(r))) &&
      (i.body.pageId === undefined || pageIds.has(i.body.pageId)),
  );
  // Grow from the top level down: an item whose chain of parents is a cycle, or leads to a
  // dropped item or to nothing, is never reached.
  const kept = new Map<string, Of<'nav_item'>>();
  for (let grown = true; grown; ) {
    grown = false;
    for (const item of candidates) {
      if (kept.has(item.id)) continue;
      const parent = item.body.parentId;
      if (parent === undefined || kept.has(parent)) {
        kept.set(item.id, item);
        grown = true;
      }
    }
  }
  // Groups (no page) left without a kept child go, repeatedly.
  for (let pruned = true; pruned; ) {
    pruned = false;
    const parents = new Set<string>();
    for (const item of kept.values()) {
      if (item.body.parentId !== undefined) parents.add(item.body.parentId);
    }
    for (const item of [...kept.values()]) {
      if (item.body.pageId === undefined && !parents.has(item.id)) {
        kept.delete(item.id);
        pruned = true;
      }
    }
  }
  const childrenOf = new Map<string | undefined, Of<'nav_item'>[]>();
  for (const item of [...kept.values()].sort(byOrderThenId)) {
    const list = childrenOf.get(item.body.parentId) ?? [];
    list.push(item);
    childrenOf.set(item.body.parentId, list);
  }
  const build = (item: Of<'nav_item'>): ResolvedNavItem => ({
    id: item.id,
    key: item.key,
    label: item.body.label,
    ...(item.body.icon === undefined ? {} : { icon: item.body.icon }),
    ...(item.body.pageId === undefined ? {} : { pageId: item.body.pageId }),
    children: (childrenOf.get(item.id) ?? []).map(build),
  });
  return (childrenOf.get(undefined) ?? []).map(build);
}

/** The feature without which no view is given (§5.11, design part 9, 2.36). */
const VIEWS_FEATURE = 'views.core';

/**
 * §5.11 (design part 9, 2.36): the views a user is given, by key, then id. A live view is kept when
 * its `roles`, if any, name a held role, its `typeId` is a record type kept for the user (§5.8), and
 * every field `viewFieldRefs` lists for it (sort, columns, grouping, measures, the filter's
 * operands) is a system field or one of that type's `fields`: live, of that type and not hidden
 * from the user. A view that names a hidden field is not given at all, so its condition never
 * tells what such a field holds. A kept view is its body as stored, without `roles`.
 */
function resolveViews(
  views: readonly Of<'view'>[],
  recordTypes: readonly ResolvedRecordType[],
  held: ReadonlySet<string>,
): ResolvedView[] {
  const shownOf = new Map(recordTypes.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
  const kept: ResolvedView[] = [];
  for (const view of [...views].sort(byKeyThenId)) {
    const { name, typeId, filter, sort, columns, groupBy, thenBy, measures, roles } = view.body;
    if (roles !== undefined && !roles.some((r) => held.has(r))) continue;
    const shown = shownOf.get(typeId);
    if (shown === undefined) continue;
    const named = viewFieldRefs(view.body);
    if (!named.every(({ field }) => Object.hasOwn(SYSTEM_FIELDS, field) || shown.has(field))) {
      continue;
    }
    kept.push({
      id: view.id,
      key: view.key,
      name,
      typeId,
      ...(filter === undefined ? {} : { filter }),
      ...(sort === undefined ? {} : { sort }),
      ...(columns === undefined ? {} : { columns }),
      ...(groupBy === undefined ? {} : { groupBy }),
      ...(thenBy === undefined ? {} : { thenBy }),
      ...(measures === undefined ? {} : { measures }),
    });
  }
  return kept;
}

/** configuration.md §5: what one user sees. */
export function resolveConfig(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
): ResolvedConfig {
  // §5.2, §5.3: every document is read (a bad one throws), the layers laid over each other
  const { objects } = effectiveConfig(input);

  // §5.5
  const heldRoles = user.id === null ? [] : rolesOf({ objects }, roles);
  const heldRoleIds = heldRoles.map((r) => r.id);
  const held = new Set(heldRoleIds);
  // Only the id: the result is cached per held roles (`loader.ts`), so it never depends on a
  // user's attributes; a rule that uses them is opaque (§5.8).
  const policy = buildAccessPolicy(heldRoles, { id: user.id });
  const grants = grantsOf(heldRoles);

  // §5.4, §5.6
  const features = new Set(input.features);
  const pages: { page: Of<'page'>; root: BlockNode }[] = [];
  for (const p of ofKind(objects, 'page').sort(byKeyThenId)) {
    if (p.body.feature !== undefined && !features.has(p.body.feature)) continue;
    if (p.body.roles !== undefined && !p.body.roles.some((r) => held.has(r))) continue;
    // §5.6: a page whose root is hidden by its `roles` is dropped like a page of another role
    const root = trimBlocks(p.body.root, held);
    if (root !== null) pages.push({ page: p, root });
  }

  // §5.9: the home page, chosen from the pages that are left
  const keptPageIds = new Set(pages.map(({ page }) => page.id));
  const homePageId = ofKind(objects, 'role')
    .filter((r) => held.has(r.id))
    .sort(byRoleOrder)
    .map((r) => r.body.homePageId)
    .find((id): id is string => id !== undefined && keptPageIds.has(id));

  // §5.7
  const navigation = resolveNavigation(ofKind(objects, 'nav_item'), keptPageIds, held);

  // §5.8
  const fields = ofKind(objects, 'field');
  const recordTypes: ResolvedRecordType[] = [];
  for (const type of ofKind(objects, 'record_type').sort(byKeyThenId)) {
    const typePolicy = Object.hasOwn(policy.types, type.id) ? policy.types[type.id] : undefined;
    if (typePolicy === undefined) continue;
    if (!RULE_ACTIONS.some((action) => typePolicy[action].allow)) continue;
    recordTypes.push(resolveType(type, typePolicy, fields, personalActions(heldRoles, type.id)));
  }

  // §5.9
  const resolvedPages: ResolvedPage[] = pages.map(({ page: p, root }) => ({
    id: p.id,
    key: p.key,
    title: p.body.title,
    params: p.body.params,
    vars: p.body.vars,
    root,
  }));
  const resolvedRoles: ResolvedRole[] = ofKind(objects, 'role')
    .sort(byKeyThenId)
    .map((r) => ({ id: r.id, key: r.key, name: r.body.name }));

  // §5.11
  const views = features.has(VIEWS_FEATURE)
    ? resolveViews(ofKind(objects, 'view'), recordTypes, held)
    : [];

  return {
    recordTypes,
    navigation,
    pages: resolvedPages,
    roles: resolvedRoles,
    heldRoleIds,
    grants,
    ...(homePageId === undefined ? {} : { homePageId }),
    ...(views.length === 0 ? {} : { views }),
  };
}
