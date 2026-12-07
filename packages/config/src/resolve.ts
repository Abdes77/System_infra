// `resolveConfig` (docs/contracts/configuration.md §5): what one user sees, from the pinned
// layers, the tenant's own document, the tenant's features and the user's roles. Pure: no I/O,
// no clock, no randomness; no argument is changed. Browser-safe.
import {
  buildAccessPolicy,
  grantsOf,
  type PolicyUser,
  RULE_ACTIONS,
  type RuleAction,
} from '@erp/permissions';
import type { AccessRule, TypePolicy } from '@erp/records/model';
import type {
  ConfigInput,
  LiveObject,
  ResolvedAccess,
  ResolvedConfig,
  ResolvedField,
  ResolvedNavItem,
  ResolvedPage,
  ResolvedRecordType,
  ResolvedRole,
} from './contract.ts';
import { effectiveConfig, rolesOf } from './format/index.ts';
import { byCodeUnit } from './format/issues.ts';
import { conditionFields } from './format/refs.ts';

type Of<K extends LiveObject['kind']> = Extract<LiveObject, { kind: K }>;

const ofKind = <K extends LiveObject['kind']>(objects: readonly LiveObject[], kind: K): Of<K>[] =>
  objects.filter((o): o is Of<K> => o.kind === kind);

const byKeyThenId = (a: { key: string; id: string }, b: { key: string; id: string }): number =>
  byCodeUnit(a.key, b.key) || byCodeUnit(a.id, b.id);
const byOrderThenId = (
  a: { id: string; body: { order: number } },
  b: { id: string; body: { order: number } },
): number => a.body.order - b.body.order || byCodeUnit(a.id, b.id);

/** §5.8: the policy's rule for one action as the browser sees it. */
function accessOf(rule: AccessRule, hidden: ReadonlySet<string>): ResolvedAccess {
  if (!rule.allow) return { allow: false };
  if (rule.when === undefined) return { allow: true };
  if (conditionFields(rule.when).some((id) => hidden.has(id))) {
    return { allow: true, opaque: true };
  }
  return { allow: true, when: rule.when };
}

function resolveType(
  type: Of<'record_type'>,
  policy: TypePolicy,
  fields: readonly Of<'field'>[],
): ResolvedRecordType {
  const hidden = new Set(policy.hidden);
  const readonly = new Set(policy.readonly);
  const own: ResolvedField[] = fields
    .filter((f) => f.body.typeId === type.id && !hidden.has(f.id))
    .sort(byOrderThenId)
    .map((f) => ({ ...f.body, id: f.id, key: f.key, readonly: readonly.has(f.id) }));
  const { labelFieldId, ...rest } = type.body;
  const access = {} as Record<RuleAction, ResolvedAccess>;
  for (const action of RULE_ACTIONS) access[action] = accessOf(policy[action], hidden);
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
  const policy = buildAccessPolicy(heldRoles, user);
  const grants = grantsOf(heldRoles);

  // §5.4, §5.6
  const features = new Set(input.features);
  const pages = ofKind(objects, 'page')
    .filter(
      (p) =>
        (p.body.feature === undefined || features.has(p.body.feature)) &&
        (p.body.roles === undefined || p.body.roles.some((r) => held.has(r))),
    )
    .sort(byKeyThenId);

  // §5.7
  const navigation = resolveNavigation(
    ofKind(objects, 'nav_item'),
    new Set(pages.map((p) => p.id)),
    held,
  );

  // §5.8
  const fields = ofKind(objects, 'field');
  const recordTypes: ResolvedRecordType[] = [];
  for (const type of ofKind(objects, 'record_type').sort(byKeyThenId)) {
    const typePolicy = Object.hasOwn(policy.types, type.id) ? policy.types[type.id] : undefined;
    if (typePolicy === undefined) continue;
    if (!RULE_ACTIONS.some((action) => typePolicy[action].allow)) continue;
    recordTypes.push(resolveType(type, typePolicy, fields));
  }

  // §5.9
  const resolvedPages: ResolvedPage[] = pages.map((p) => ({
    id: p.id,
    key: p.key,
    title: p.body.title,
    params: p.body.params,
    vars: p.body.vars,
    root: p.body.root,
  }));
  const resolvedRoles: ResolvedRole[] = ofKind(objects, 'role')
    .sort(byKeyThenId)
    .map((r) => ({ id: r.id, key: r.key, name: r.body.name }));

  return {
    recordTypes,
    navigation,
    pages: resolvedPages,
    roles: resolvedRoles,
    heldRoleIds,
    grants,
  };
}
