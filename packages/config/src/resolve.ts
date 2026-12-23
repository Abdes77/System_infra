// `resolveConfig` (docs/contracts/configuration.md §5): what one user sees, from the pinned
// layers, the tenant's own document, the tenant's features and the user's roles. Pure: no I/O,
// no clock, no randomness; no argument is changed. Browser-safe.
// Step T07DS15: the policy is made effective (`effectivePolicy`, permissions.md §3.10) before the
// record types are resolved, so a computed field over a hidden input is in no field list, every
// computed field is read-only, and no default, show-when condition or rule whose formula reads a
// hidden field or a type the policy may not read reaches the browser (§5.5, §5.8). A field whose
// number pattern is dated by, or counted per, a hidden field is hidden in the same way (T07D close).
import {
  buildAccessPolicy,
  EXPORT_ACTION,
  GRANT_KEYS,
  type Grants,
  grantsOf,
  intersectPolicies,
  namedRule,
  type PolicyUser,
  type RoleDef,
  RULE_ACTIONS,
  type RuleAction,
  usesRoleVars,
} from '@erp/permissions';
import {
  type AccessPolicy,
  type AccessRule,
  effectivePolicy,
  type FormulaPlace,
  formulaReadsHidden,
  type SchemaView,
  SYSTEM_FIELDS,
  type TypePolicy,
} from '@erp/records/model';
import type {
  BlockNode,
  ConfigInput,
  DataSourceBody,
  EffectiveConfig,
  FieldBody,
  LiveObject,
  ResolvedAccess,
  ResolvedConfig,
  ResolvedDataSource,
  ResolvedField,
  ResolvedNavItem,
  ResolvedPage,
  ResolvedRecordType,
  ResolvedRole,
  ResolvedView,
} from './contract.ts';
import { effectiveConfig, rolesOf, toSchemaView } from './format/index.ts';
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

/**
 * Whether a held role that allows the type's `export` has a condition that names a role variable:
 * its own `actions.export` rule, or, without one, its `read` rule, which `export` then is
 * (permissions.md §1.3). Read from the raw rules as stored.
 */
function personalExport(heldRoles: readonly RoleDef[], typeId: string): boolean {
  for (const role of heldRoles) {
    const rule = Object.hasOwn(role.rules, typeId) ? role.rules[typeId] : undefined;
    if (rule === undefined) continue;
    const named: unknown = rule.actions;
    const own =
      typeof named === 'object' && named !== null && Object.hasOwn(named, EXPORT_ACTION)
        ? (named as Record<string, AccessRule | undefined>)[EXPORT_ACTION]
        : undefined;
    const r = own ?? (Object.hasOwn(rule, 'read') ? rule.read : undefined);
    if (r?.allow === true && usesRoleVars(r.when)) return true;
  }
  return false;
}

/** Whether a formula of the type (a default, a show-when condition, a rule) reads something hidden. */
type ReadsHidden = (place: FormulaPlace, id: string) => boolean;

/** §5.8: a field's body without the default and show-when condition that read something hidden. */
function bodyOf(field: Of<'field'>, readsHidden: ReadsHidden | undefined): FieldBody {
  const body = field.body;
  if (readsHidden === undefined) return body;
  const dropDefault = body.defaultValue !== undefined && readsHidden('default', field.id);
  const dropShowWhen = body.showWhen !== undefined && readsHidden('showWhen', field.id);
  if (!dropDefault && !dropShowWhen) return body;
  const { defaultValue, showWhen, ...rest } = body;
  return {
    ...rest,
    ...(dropDefault || defaultValue === undefined ? {} : { defaultValue }),
    ...(dropShowWhen || showWhen === undefined ? {} : { showWhen }),
  };
}

function resolveType(
  type: Of<'record_type'>,
  policy: TypePolicy,
  fields: readonly Of<'field'>[],
  personal: ReadonlySet<RuleAction>,
  exportPersonal: boolean,
  readsHidden: ReadsHidden | undefined,
): ResolvedRecordType {
  const hidden = new Set(policy.hidden);
  const readonly = new Set(policy.readonly);
  const own: ResolvedField[] = fields
    .filter((f) => f.body.typeId === type.id && !hidden.has(f.id))
    .sort(byOrderThenId)
    .map((f) => ({
      ...bodyOf(f, readsHidden),
      id: f.id,
      key: f.key,
      readonly: readonly.has(f.id),
    }));
  const { labelFieldId, ...rest } = type.body;
  if (readsHidden !== undefined && rest.rules !== undefined) {
    // §5.8: no rule whose formula reads something hidden, and no `fieldId` of a hidden field.
    rest.rules = rest.rules
      .filter((r) => !readsHidden('rule', r.id))
      .map((r) => {
        if (r.fieldId === undefined || !hidden.has(r.fieldId)) return r;
        const { fieldId: _hidden, ...kept } = r;
        return kept;
      });
  }
  const access = {} as ResolvedRecordType['access'];
  for (const action of RULE_ACTIONS) {
    access[action] = accessOf(policy[action], hidden, personal.has(action));
  }
  // §5.8: `export` only when the policy has a named `export` rule; absent means as `read`.
  const named: unknown = policy.actions;
  if (typeof named === 'object' && named !== null && Object.hasOwn(named, EXPORT_ACTION)) {
    access.export = accessOf(namedRule(policy, EXPORT_ACTION), hidden, exportPersonal);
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

/**
 * Whether a live field has a formula (computed, default, show-when) or a number pattern that names
 * another field (`autoNumber.dateFieldId`, `perFieldId`), or a type has rules.
 */
const hasFormulas = (objects: readonly LiveObject[]): boolean =>
  objects.some((o) =>
    o.kind === 'field'
      ? o.body.computed !== undefined ||
        o.body.defaultValue !== undefined ||
        o.body.showWhen !== undefined ||
        o.body.autoNumber?.dateFieldId !== undefined ||
        o.body.autoNumber?.perFieldId !== undefined
      : o.kind === 'record_type' && (o.body.rules?.length ?? 0) > 0,
  );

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

/** The feature without which no data source is given (§5.12, design part 9, 2.39). */
const DATA_SOURCES_FEATURE = 'datasources.core';

/**
 * §5.12: whether a user is given a data source: `datasources.core` is on for the tenant and its
 * `roles`, if any, name a held role. The one rule: the server asks it again before it gives rows.
 */
export function dataSourceKept(
  body: Pick<DataSourceBody, 'roles'>,
  heldRoleIds: readonly string[],
  features: readonly string[],
): boolean {
  if (!features.includes(DATA_SOURCES_FEATURE)) return false;
  return body.roles === undefined || body.roles.some((r) => heldRoleIds.includes(r));
}

/**
 * §8.3: whether these published grants give a preview the data sources of the draft: only of a
 * holder of both `config.edit.workflows` and `config.publish`, who may write a data source and make
 * it live. The one rule: the server asks it again before it gives rows of a draft.
 */
export function previewsDraftSources(grants: Grants): boolean {
  return grants['config.edit.workflows'] && grants['config.publish'];
}

/**
 * §5.12: the data sources of `sources` a user is given, by key, then id: those every one of the
 * lists `holders` (a user's roles; in a preview as roles these roles too) is given. Built member by
 * member: the connection, the operation, the input, how rows are read and the roles never reach the
 * browser, nor does a member a later version adds to the body.
 */
function resolveDataSources(
  sources: readonly Of<'data_source'>[],
  holders: readonly (readonly RoleDef[])[],
  features: readonly string[],
): ResolvedDataSource[] {
  const held = holders.map((roles) => roles.map((r) => r.id));
  return sources
    .filter((s) => held.every((ids) => dataSourceKept(s.body, ids, features)))
    .sort(byKeyThenId)
    .map(({ id, key, body }) => ({
      id,
      key,
      name: body.name,
      params: body.params.map(({ name, type, required }) => ({
        name,
        type,
        ...(required === undefined ? {} : { required }),
      })),
      columns: body.columns.map((c) => ({ key: c.key, name: c.name, type: c.type })),
    }));
}

/**
 * §5.8: the record types of `effective` as `built` gives them; `roles` are the roles `built` was
 * made of; `schemaOf` gives the schema of `effective` when the caller has made it. The policy is made effective (permissions.md §3.10) when the stack has formulas: a
 * computed field over a hidden input is hidden, every computed field read-only, and a number
 * pattern over a hidden field hides its number field. Without formulas it is the same.
 */
function resolveTypes(
  effective: EffectiveConfig,
  built: AccessPolicy,
  roles: readonly RoleDef[],
  schemaOf: () => SchemaView = () => toSchemaView(effective),
): ResolvedRecordType[] {
  const { objects } = effective;
  const schema = hasFormulas(objects) ? schemaOf() : undefined;
  const policy = schema === undefined ? built : effectivePolicy(built, schema);
  const hiddenFormulas = schema === undefined ? undefined : formulaReadsHidden(policy, schema);
  const fields = ofKind(objects, 'field');
  const recordTypes: ResolvedRecordType[] = [];
  for (const type of ofKind(objects, 'record_type').sort(byKeyThenId)) {
    const typePolicy = Object.hasOwn(policy.types, type.id) ? policy.types[type.id] : undefined;
    if (typePolicy === undefined) continue;
    if (!RULE_ACTIONS.some((action) => typePolicy[action].allow)) continue;
    const readsHidden: ReadsHidden | undefined =
      hiddenFormulas === undefined ? undefined : (place, id) => hiddenFormulas(type.id, place, id);
    recordTypes.push(
      resolveType(
        type,
        typePolicy,
        fields,
        personalActions(roles, type.id),
        personalExport(roles, type.id),
        readsHidden,
      ),
    );
  }
  return recordTypes;
}

/** The published side of a preview (§8.3): what the user may do, whatever the draft says. */
export interface LiveSide {
  /** The published stack. */
  effective: EffectiveConfig;
  /** The published roles the user holds. */
  held: readonly RoleDef[];
  /** A preview as roles: those of them that are published; absent for the user's own preview. */
  viewed?: readonly RoleDef[] | undefined;
}

/**
 * §8.3: a field only the draft has, as a preview draws it: what its label, its place and its
 * (empty) widget need, read-only and marked. Nothing that computes, numbers, requires or defaults
 * a value: the record store does not know the field, so it never has one.
 */
function unpublishedField(field: ResolvedField): ResolvedField {
  const { id, key, typeId, type, name, order, options, targetTypeId } = field;
  return {
    typeId,
    type,
    name,
    order,
    ...(options === undefined ? {} : { options }),
    ...(targetTypeId === undefined ? {} : { targetTypeId }),
    id,
    key,
    readonly: true,
    unpublished: true,
  };
}

/**
 * §8.3: the record types a preview draws: `recordTypes`, the published ones, each with the fields
 * only the draft has that the draft's own rules show to the drawn roles. An id the published
 * stack has in any place (hidden, of another type, no field at all) is not added, so a published
 * field keeps its published answer. Nor is one with the key of a published field of the type that
 * is not among these fields: a hidden field made again under another id stays hidden.
 */
function withDraftFields(
  recordTypes: readonly ResolvedRecordType[],
  published: EffectiveConfig,
  draft: EffectiveConfig,
  drawnRoles: readonly RoleDef[],
  user: PolicyUser,
): ResolvedRecordType[] {
  const known = new Set(published.objects.map((o) => o.id));
  const policy = buildAccessPolicy(drawnRoles, { id: user.id });
  const drawn = new Map(resolveTypes(draft, policy, drawnRoles).map((t) => [t.id, t.fields]));
  const publishedFields = ofKind(published.objects, 'field');
  return recordTypes.map((type) => {
    const shown = new Set(type.fields.map((f) => f.id));
    const hiddenKeys = new Set(
      publishedFields
        .filter((f) => f.body.typeId === type.id && !shown.has(f.id))
        .map((f) => f.key),
    );
    const added = (drawn.get(type.id) ?? []).filter(
      (f) => !known.has(f.id) && !hiddenKeys.has(f.key),
    );
    if (added.length === 0) return type;
    const fields = [...type.fields, ...added.map(unpublishedField)];
    fields.sort((a, b) => a.order - b.order || byCodeUnit(a.id, b.id));
    return { ...type, fields };
  });
}

/** configuration.md §5: what one user sees. */
export function resolveConfig(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
): ResolvedConfig {
  return resolve(input, roles, user).config;
}

/** What `resolvePreview` gives. */
export interface ResolvedPreview {
  /** The configuration the request works with: it names nothing the record store does not know. */
  config: ResolvedConfig;
  /**
   * What the preview draws, the answer of `config.resolved`: `config` with the fields only the
   * draft has (`ResolvedField.unpublished`) and the views that name them.
   */
  drawn: ResolvedConfig;
}

/**
 * configuration.md §8.3: `resolveConfig` of the stack a preview draws, with the record types, the
 * roles and the grants of the published stack, within the user's own published rights (and, in a
 * preview as roles, within those of these roles as published). So the browser is told of no type,
 * field or action the record store of the preview refuses for want of a published right, and a
 * view that names such a type or field is not given (§5.11). `drawn` has the fields only the
 * draft has as well, marked, for the browser to draw empty.
 */
export function resolvePreview(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
  live: LiveSide,
): ResolvedPreview {
  return resolve(input, roles, user, live);
}

function resolve(
  input: ConfigInput,
  roles: readonly string[],
  user: PolicyUser,
  live?: LiveSide,
): ResolvedPreview {
  // §5.2, §5.3: every document is read (a bad one throws), the layers laid over each other
  const effective = effectiveConfig(input);
  const { objects } = effective;

  // The schema of this stack, made once: the tag rules of the held roles are expanded with it
  // (design part 12, 2.12), and the policy is made effective on it when the stack has formulas.
  // The roles of a preview's published side (`live`) come expanded with the published schema.
  let schemaView: SchemaView | undefined;
  const schemaOf = (): SchemaView => {
    schemaView ??= toSchemaView(effective);
    return schemaView;
  };

  // §5.5
  const heldRoles = user.id === null ? [] : rolesOf(effective, roles, schemaOf);
  const heldRoleIds = heldRoles.map((r) => r.id);
  const held = new Set(heldRoleIds);
  // The data side: this stack and the held roles or, for a preview, the published ones (§8.3).
  const data: LiveSide = live ?? { effective, held: heldRoles };
  // Only the id: the result is cached per held roles (`loader.ts`), so it never depends on a
  // user's attributes; a rule that uses them is opaque (§5.8).
  let policy = buildAccessPolicy(data.held, { id: user.id });
  let grants = grantsOf(data.held);
  if (data.viewed !== undefined) {
    policy = intersectPolicies(policy, buildAccessPolicy(data.viewed, { id: user.id }));
    const theirs = grantsOf(data.viewed);
    grants = { ...grants };
    for (const key of GRANT_KEYS) grants[key] = grants[key] && theirs[key];
  }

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
  const recordTypes = resolveTypes(
    data.effective,
    policy,
    [...data.held, ...(data.viewed ?? [])],
    live === undefined ? schemaOf : undefined,
  );

  // §5.9
  const resolvedPages: ResolvedPage[] = pages.map(({ page: p, root }) => ({
    id: p.id,
    key: p.key,
    title: p.body.title,
    params: p.body.params,
    vars: p.body.vars,
    root,
  }));
  const resolvedRoles: ResolvedRole[] = ofKind(data.effective.objects, 'role')
    .sort(byKeyThenId)
    .map((r) => ({ id: r.id, key: r.key, name: r.body.name }));

  // §5.11
  // §5.12: in a preview the published ones, whatever the draft says; the draft's only to whoever
  // may write and publish them, and judged with the published roles too (§8.3).
  const fromDraft = live === undefined || previewsDraftSources(grantsOf(live.held));
  const dataSources = resolveDataSources(
    ofKind(fromDraft ? objects : data.effective.objects, 'data_source'),
    data.viewed === undefined ? [data.held] : [data.held, data.viewed],
    input.features,
  );

  const withTypes = (types: ResolvedRecordType[]): ResolvedConfig => {
    const views = features.has(VIEWS_FEATURE)
      ? resolveViews(ofKind(objects, 'view'), types, held)
      : [];
    return {
      recordTypes: types,
      navigation,
      pages: resolvedPages,
      roles: resolvedRoles,
      heldRoleIds,
      grants,
      ...(homePageId === undefined ? {} : { homePageId }),
      ...(views.length === 0 ? {} : { views }),
      ...(dataSources.length === 0 ? {} : { dataSources }),
    };
  };
  const config = withTypes(recordTypes);
  if (live === undefined) return { config, drawn: config };
  // §8.3
  return {
    config,
    drawn: withTypes(withDraftFields(recordTypes, live.effective, effective, heldRoles, user)),
  };
}
