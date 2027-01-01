// The access of a public link (permissions.md §5.9; design part 20, 2.19, 2.20, 4.5): what
// `loadPortalAccess` is for a person of the portal, for one record shown through one portal role,
// read-only. Creating a link, listing links and every request of a link ask `loadLinkAccess`, so a
// link that can be created opens and one that lost its ground closes. Always the published version.
// Server only.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  buildAccessPolicy,
  type CoverOptions,
  covers,
  type RoleDef,
  RULE_ACTIONS,
  readOnlyPolicy,
  restrictRecord,
} from '@erp/permissions';
import type { ExprNode } from '@erp/records/expr';
import { type FormulaPurpose, planFormula } from '@erp/records/formula/server';
import {
  type AccessPolicy,
  type AccessRule,
  effectivePolicy,
  type SchemaView,
  type TypePolicy,
} from '@erp/records/model';
import {
  ConfigConflictError,
  isPortalRole,
  type LocalizedText,
  type ResolvedConfig,
  type ResolvedPage,
} from '../index.ts';
import { linkConfig, type NamesMember } from '../link-config.ts';
import { portalConfigFeatures, portalFeaturesOf } from '../portal.ts';
import { portalPolicy } from '../portal-policy.ts';
import {
  effectiveOf,
  heldRolesOf,
  type LoadedConfig,
  loadPublished,
  type RecordTypeKeys,
  requestSchemaOf,
  resolvedFor,
  withinKinds,
} from './loader.ts';
import { type PortalAccess, storedReadsOf } from './portal.ts';

/**
 * Whether the record store allows an action of a type under a policy, whatever the record: false for a
 * rule it refuses whole. The caller gives it, for the store is not this package's to make.
 */
export type RuleAllows = (
  access: Pick<PortalAccess, 'schema' | 'policy'>,
  linkId: string,
) => (typeId: string, action: string) => Promise<boolean>;

export interface LinkAccessInput {
  tenantId: string;
  /** The feature keys that are on for the tenant; `portalConfigFeatures` of them are used. */
  features: readonly string[];
  /** The kinds of record the tenant adds and changes now, by key; null or absent: all. */
  recordTypes?: RecordTypeKeys;
  /** The columns of the link's row; the page and the parameter are absent only while it is made. */
  link: {
    id: string;
    typeId: string;
    recordId: string;
    roleId: string;
    pageId?: string | undefined;
    paramName?: string | undefined;
  };
  /** The member roles its creator holds now; ids of any other role count for nothing. */
  creatorRoleIds: readonly string[];
  ruleAllows: RuleAllows;
}

/** Why a link shows nothing. */
export type LinkFault =
  | 'not_portal_role'
  | 'role_cannot_read'
  | 'exceeds_own_rights'
  | 'unknown_page'
  | 'page_has_no_record_param';

export type LinkAccess =
  | {
      ok: true;
      access: PortalAccess;
      pageId: string;
      paramName: string;
      /** The other published types than the linked one that the link reads, by id. */
      shownTypeIds: string[];
      /** The published types the role reads and the link does not, by id. */
      leftOutTypeIds: string[];
    }
  /** The first fault that holds, in the order of `LinkFault`. */
  | { ok: false; fault: LinkFault };

/** The most judgements of a creator kept per loaded version; the least recently used goes first. */
const JUDGED_MAX = 500;

/**
 * What a published version says for every link of its tenant. Kept by the loaded object, never by
 * the ids in it: role ids, type ids and version numbers are equal in many tenants (templates).
 */
interface VersionFacts {
  /** Per field id: its type and, of a link field, the type it leads to. */
  links: ReadonlyMap<string, { typeId: string; targetTypeId: string | undefined }>;
  /** The fields that name a member, by type id (`memberFieldsOf`). */
  memberFields: ReadonlyMap<string, readonly string[]>;
  /** `creatorCoversLinkRole` by role, linked type and set of creator roles. */
  covered: Map<string, boolean>;
  /** Whether the show-when condition of a field names a member; each field is judged once. */
  showWhenNames: NamesMember;
  /**
   * What a link is told (`linkConfig`), by the portal resolution it is made of and the page; null for
   * a page of which nothing is left. A resolution belongs to one set of features (`resolvedKey`), so
   * what is told of them does too. The resolution may live longer than this version object does.
   */
  configs: WeakMap<ResolvedConfig, Map<string, ResolvedConfig | null>>;
}
const factsOf = new WeakMap<LoadedConfig, VersionFacts>();

function versionFacts(live: LoadedConfig, schema: SchemaView): VersionFacts {
  const known = factsOf.get(live);
  if (known !== undefined) return known;
  const links = new Map(
    schema.types.flatMap((type) =>
      type.fields.map((f) => {
        const isLink = f.type === 'reference' || f.type === 'multiReference';
        const targetTypeId = isLink ? f.targetTypeId : undefined;
        return [f.id, { typeId: type.id, targetTypeId }] as const;
      }),
    ),
  );
  const judge = memberJudge(schema);
  const judged = new Map<string, boolean>();
  const showWhenNames: NamesMember = ({ id, typeId }, formula) => {
    const answer = judged.get(id) ?? judge(typeId, formula, 'showWhen') === null;
    judged.set(id, answer);
    return answer;
  };
  const made: VersionFacts = {
    links,
    memberFields: memberFieldsOf(schema, judge),
    covered: new Map(),
    showWhenNames,
    configs: new WeakMap(),
  };
  factsOf.set(live, made);
  return made;
}

// ---------- fields that name members ----------

/** The system fields that hold a member. */
const MEMBER_SYSTEM_FIELDS = ['ownerId', 'createdBy', 'updatedBy'] as const;
const MEMBER_FIELD_TYPES: ReadonlySet<string> = new Set(['user', 'orgUnit']);

/** Whether a planned formula calls `CURRENT_USER`, at any depth and in the condition of a rollup. */
function callsCurrentUser(ast: unknown): boolean {
  const stack: unknown[] = [ast];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node !== 'object' || node === null) continue;
    const { k, fn } = node as { k?: unknown; fn?: unknown };
    if (k === 'call' && fn === 'CURRENT_USER') return true;
    stack.push(...Object.values(node));
  }
  return false;
}

type MemberJudge = (
  typeId: string,
  text: unknown,
  purpose: FormulaPurpose,
) => readonly string[] | null;

/**
 * Judges the formulas of a schema: null for one that names a member, else the fields of its own
 * record it reads. A formula names a member when it does not plan once `ownerId`, `createdBy`,
 * `updatedBy` and the `user` and `orgUnit` fields do not exist for it (on its own record, over a
 * relation, in the condition of a rollup), whatever the reason, or when it calls `CURRENT_USER`. A
 * name that only finds something else because such a field is gone (a `user` field with the key of
 * a system name) names a member too. It asks nothing of a role: `effectivePolicy` follows what a
 * role hides.
 */
function memberJudge(schema: SchemaView): MemberJudge {
  const members = new Set<string>(MEMBER_SYSTEM_FIELDS);
  for (const { fields } of schema.types) {
    for (const field of fields) if (MEMBER_FIELD_TYPES.has(field.type)) members.add(field.id);
  }
  return (typeId, text, purpose) => {
    if (typeof text !== 'string') return null;
    let asked = false;
    const hidden = (_typeId: string, fieldId: string): boolean => {
      const is = members.has(fieldId);
      asked ||= is;
      return is;
    };
    const planned = planFormula(schema, typeId, text, purpose, { hidden });
    if (!planned.ok || asked || callsCurrentUser(planned.plan.ast)) return null;
    return planned.plan.deps;
  };
}

/**
 * The fields no link is shown, by type id: those of type `user` or `orgUnit`, and those whose
 * computed or default formula names a member (a default leaves the member's id in an ordinary field
 * when a record is made) or reads such a field of its record. The same for every role.
 */
function memberFieldsOf(schema: SchemaView, judge: MemberJudge): Map<string, string[]> {
  const naming = new Set<string>();
  const reads: { id: string; of: readonly string[] }[] = [];
  for (const type of schema.types) {
    for (const field of type.fields) {
      if (MEMBER_FIELD_TYPES.has(field.type)) naming.add(field.id);
      for (const [formula, purpose] of [
        [field.computed, 'computed'],
        [field.defaultValue, 'default'],
      ] as const) {
        if (formula === undefined) continue;
        const of = judge(type.id, formula?.formula, purpose);
        if (of === null) naming.add(field.id);
        else reads.push({ id: field.id, of });
      }
    }
  }
  for (let grown = true; grown; ) {
    grown = false;
    for (const { id, of } of reads) {
      if (naming.has(id) || !of.some((read) => naming.has(read))) continue;
      naming.add(id);
      grown = true;
    }
  }
  return new Map(
    schema.types.map((type) => [
      type.id,
      type.fields.map((f) => f.id).filter((id) => naming.has(id)),
    ]),
  );
}

// ---------- the policy ----------

/** `policy` with `change` made to the entry of every type; to `all` without a type id. */
function changeTypes(
  policy: AccessPolicy,
  change: (entry: TypePolicy, typeId: string | undefined) => TypePolicy,
): AccessPolicy {
  const types = Object.fromEntries(
    Object.entries(policy.types).map(([id, entry]) => [id, change(entry, id)]),
  );
  return policy.all === undefined ? { types } : { types, all: change(policy.all, undefined) };
}

/**
 * `narrowed` (a result of `restrictRecord`) without the rules the store refuses in the policy it was
 * made of, which `allows` asks: one whose compiled condition binds too many parameters never allows,
 * whatever is left of it once its branches to types that are closed bind nothing. Asked of the
 * published types, for each action `narrowed` still allows; the store compiles a rule and asks no row.
 */
async function stillRefused(
  narrowed: AccessPolicy,
  schema: SchemaView,
  allows: ReturnType<RuleAllows>,
): Promise<AccessPolicy> {
  const types = { ...narrowed.types };
  for (const { id: typeId } of schema.types) {
    const entry = Object.hasOwn(types, typeId) ? types[typeId] : narrowed.all;
    if (entry === undefined) continue;
    const asked = async (rule: AccessRule, action: string): Promise<AccessRule> =>
      rule.allow === true && (await allows(typeId, action)) ? rule : { allow: false };
    const out: TypePolicy = { ...entry };
    for (const action of RULE_ACTIONS) out[action] = await asked(entry[action], action);
    if (entry.actions !== undefined) {
      const named: Record<string, AccessRule> = {};
      for (const [key, rule] of Object.entries(entry.actions)) named[key] = await asked(rule, key);
      out.actions = named;
    }
    types[typeId] = out;
  }
  return { ...narrowed, types };
}

/** A condition that is false as written, on every record. */
function isFalse(n: ExprNode): boolean {
  if (n.op === 'or') return n.args.every(isFalse);
  if (n.op === 'and') return n.args.some(isFalse);
  return false;
}

/** Whether the rule admits a row by its own `when`: one with branches and no `when` does not. */
const admitsByItself = (rule: AccessRule): boolean =>
  rule.allow === true &&
  (rule.when === undefined ? rule.via === undefined : !isFalse(rule.when.root));

/**
 * `policy` (a result of `restrictRecord`) without the ways in that lead nowhere: a `via` branch goes
 * when its own condition is false as written, it asks to update the record it leads to (a link updates
 * nothing: `readOnlyPolicy` comes last), its field links to no published type, or the `read` of the
 * type it leads to admits no row by itself. The store follows one step and never the target's own
 * branches (permissions.md §3.2). A rule that is left with nothing allows nothing, and a type whose
 * `read` is left with nothing loses every action. It only narrows. One pass is enough: whether a
 * `read` admits a row by itself does not depend on its branches, so closing a type changes no answer
 * another type was closed by.
 */
function closeUnreachable(policy: AccessPolicy, links: VersionFacts['links']): AccessPolicy {
  const targetAdmits = (typeId: string): boolean => {
    const entry = Object.hasOwn(policy.types, typeId) ? policy.types[typeId] : policy.all;
    return entry !== undefined && admitsByItself(entry.read);
  };
  const close = (rule: AccessRule, typeId: string | undefined): AccessRule => {
    if (rule.allow !== true) return { allow: false };
    const via = (rule.via ?? []).filter((branch) => {
      if (branch.when !== undefined && isFalse(branch.when.root)) return false;
      if ((branch.action ?? 'read') !== 'read') return false;
      const link = links.get(branch.field);
      if (link?.targetTypeId === undefined) return false;
      if (typeId !== undefined && link.typeId !== typeId) return false;
      return targetAdmits(link.targetTypeId);
    });
    if (via.length > 0) return { ...rule, via };
    if (!admitsByItself(rule)) return { allow: false };
    const { via: _none, ...own } = rule;
    return own;
  };
  return changeTypes(policy, (entry, typeId) => {
    const readable = close(entry.read, typeId).allow;
    const closed = (rule: AccessRule) => (readable ? close(rule, typeId) : { allow: false });
    const out: TypePolicy = { ...entry };
    for (const action of RULE_ACTIONS) out[action] = closed(entry[action]);
    if (entry.actions !== undefined) {
      out.actions = Object.fromEntries(
        Object.entries(entry.actions).map(([key, rule]) => [key, closed(rule)]),
      );
    }
    return out;
  });
}

/** `policy` with the fields of `byType` hidden, those of every type in `all`. */
function hideFields(
  policy: AccessPolicy,
  byType: ReadonlyMap<string, readonly string[]>,
): AccessPolicy {
  return changeTypes(policy, (entry, typeId) => {
    const more = typeId === undefined ? [...byType.values()].flat() : (byType.get(typeId) ?? []);
    return { ...entry, hidden: [...new Set([...entry.hidden, ...more])] };
  });
}

// ---------- the creator ----------

/**
 * Whether the holder of `creatorRoles` (their live member roles) may share records of type `typeId`
 * through the portal role `role`; all of them after `expandTagRules`. `covers` for a portal role
 * (permissions.md §2.14), asked twice: of the role as it is, and with the named actions of the linked
 * type left out, so that `export` is its `read`. `covers` says nothing of an `export` the role
 * refuses itself, and sharing a record hands it out of the workspace, so its creator must hold
 * `export` whatever the role says. A condition that names a field hidden from the creator, by their
 * roles or with it in `schema` (§3.10), is judged as where roles are handed out. No role covers nothing.
 */
export function creatorCoversLinkRole(
  creatorRoles: readonly RoleDef[],
  role: RoleDef,
  typeId: string,
  schema: () => SchemaView,
): boolean {
  if (creatorRoles.length === 0 || !Object.hasOwn(role.rules, typeId)) return false;
  // The other named actions of the type are judged by the first question.
  const { actions: _named, ...rule } = role.rules[typeId] ?? {};
  const exporting: RoleDef = { ...role, rules: { ...role.rules, [typeId]: rule } };
  const options: CoverOptions = {
    linked: true,
    applied: (policy) => [effectivePolicy(policy, schema())],
  };
  return [role, exporting].every((target) => covers(creatorRoles, target, options).ok);
}

/** `creatorCoversLinkRole` for the creator's roles in this version, judged once. */
function creatorCovers(
  live: LoadedConfig,
  schema: SchemaView,
  covered: Map<string, boolean>,
  creatorRoleIds: readonly string[],
  role: RoleDef,
  typeId: string,
): boolean {
  const held = heldRolesOf(live, creatorRoleIds, 'members');
  const key = JSON.stringify([role.id, typeId, held.map((r) => r.id).sort()]);
  const known = covered.get(key);
  const answer = known ?? creatorCoversLinkRole(held, role, typeId, () => schema);
  if (known !== undefined) covered.delete(key);
  covered.set(key, answer);
  if (covered.size > JUDGED_MAX) covered.delete(covered.keys().next().value as string);
  return answer;
}

// ---------- the access ----------

/** The published version; null for a tenant without one. */
async function publishedOf(tenantId: string): Promise<LoadedConfig | null> {
  try {
    return await loadPublished(getTenantDb(tenantId));
  } catch (error) {
    if (error instanceof ConfigConflictError && error.reason === 'not_provisioned') return null;
    throw error;
  }
}

/** The role allows `read` of the type as it is written, whatever its condition. */
const readsAsWritten = (rules: RoleDef['rules'], typeId: string): boolean =>
  Object.hasOwn(rules, typeId) && rules[typeId]?.read?.allow === true;

/** `config` of `access`: the whole portal resolution, which no link is told (`toldOn`). */
type RoleAccess =
  | { ok: true; access: PortalAccess; shownTypeIds: string[]; leftOutTypeIds: string[] }
  | { ok: false; fault: LinkFault };

/** The access of a link through one role, whatever its page: the faults of the role. */
async function throughRole(
  live: LoadedConfig,
  { tenantId, features, recordTypes, link, creatorRoleIds, ruleAllows }: LinkAccessInput,
): Promise<RoleAccess> {
  const { typeId, recordId } = link;
  const held = heldRolesOf(live, [link.roleId], 'portal');
  const role = held[0];
  if (role === undefined) return { ok: false, fault: 'not_portal_role' };

  const schema = requestSchemaOf(live, effectiveOf(live));
  const facts = versionFacts(live, schema);
  // The order matters. The restriction stands before `portalPolicy`, or a stored total over every
  // record of the linked type stays visible; the hiding before `resolvedFor`, or the configuration
  // names the fields, and before `effectivePolicy` (the store's), or what reads them stays.
  const user = { id: link.id, portalRecord: recordId };
  const ofRole = buildAccessPolicy(held, user);
  const restricted = restrictRecord(ofRole, typeId, recordId);
  const taken = await stillRefused(
    restricted,
    schema,
    ruleAllows({ schema, policy: ofRole }, link.id),
  );
  // After `stillRefused`, which asks the store of the rules as the role has them.
  const reachable = closeUnreachable(withinKinds(taken, schema, recordTypes), facts.links);
  const hidden = hideFields(reachable, facts.memberFields);
  const policy = readOnlyPolicy(portalPolicy(hidden, schema, storedReadsOf(live, schema)));

  const published = schema.types.map((t) => t.id).sort();
  const reads = (id: string): boolean =>
    Object.hasOwn(policy.types, id) && policy.types[id]?.read.allow === true;
  if (!published.includes(typeId) || !reads(typeId)) {
    return { ok: false, fault: 'role_cannot_read' };
  }
  if (!creatorCovers(live, schema, facts.covered, creatorRoleIds, role, typeId)) {
    return { ok: false, fault: 'exceeds_own_rights' };
  }
  const others = published.filter((id) => id !== typeId);
  return {
    ok: true,
    access: {
      // It holds no id of the link and none of the record: every link with these rights shares it.
      config: resolvedFor(
        tenantId,
        live,
        held,
        { id: link.id },
        portalConfigFeatures(features),
        'link',
        policy,
        recordTypes,
      ),
      schema,
      policy,
      version: live.version,
    },
    shownTypeIds: others.filter(reads),
    leftOutTypeIds: others.filter((id) => !reads(id) && readsAsWritten(role.rules, id)),
  };
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) deepFreeze(child);
  }
  return value;
}

/** The configuration of a link on one page, and that page. */
interface Told {
  config: ResolvedConfig;
  page: ResolvedPage;
}

/**
 * What a link with this access is told on the page `pageId`: its page and the record types it reads
 * (`linkConfig`); null when the role has no such page or nothing of it is left for a link. Made once
 * per configuration and page, for every link alike, and frozen like the configuration it is made of.
 * `features`: those of the tenant that are on; the page is judged by those a portal is told of, which
 * are among the ones it was resolved with.
 */
function toldOn(
  live: LoadedConfig,
  { config, schema }: PortalAccess,
  pageId: string | undefined,
  features: readonly string[],
): Told | null {
  const { configs, showWhenNames } = versionFacts(live, schema);
  if (pageId === undefined || !config.pages.some((p) => p.id === pageId)) return null;
  const byPage = configs.get(config) ?? new Map<string, ResolvedConfig | null>();
  configs.set(config, byPage);
  let told = byPage.get(pageId);
  if (told === undefined) {
    const stored = effectiveOf(live).objects.find((o) => o.id === pageId);
    if (stored?.kind !== 'page') return null;
    const made = linkConfig(config, pageId, {
      stored: stored.body,
      // What `portal.me` tells a browser of the portal, which judges the tabs of a session by it.
      features: portalFeaturesOf(features),
      conditional: new Set(
        schema.types.flatMap((type) =>
          type.fields.flatMap((f) => (f.showWhen === undefined ? [] : [f.id])),
        ),
      ),
      namesMember: showWhenNames,
    });
    told = made && deepFreeze(structuredClone(made));
    byPage.set(pageId, told);
  }
  const page = told?.pages[0];
  return told === null || page === undefined ? null : { config: told, page };
}

const idParams = (page: ResolvedPage) => page.params.filter((p) => p.type === 'id');

/**
 * The parameter of the page that takes the record: `asked` when it is one of its `id` parameters
 * (else none, never another one), without it the first required one, else the first.
 */
function recordParam(page: ResolvedPage, asked: string | undefined): string | undefined {
  const params = idParams(page);
  if (asked !== undefined) return params.find((p) => p.name === asked)?.name;
  return (params.find((p) => p.required === true) ?? params[0])?.name;
}

/**
 * The whole read-only access of a link by the published version and the roles its creator holds now,
 * or the first reason why it has none. That the record exists and that the role admits it is the
 * caller's to ask, of a store with this access. The policy is that of permissions.md §5.9 but for
 * `effectivePolicy`, which the store applies.
 */
export async function loadLinkAccess(input: LinkAccessInput): Promise<LinkAccess> {
  const live = await publishedOf(input.tenantId);
  if (live === null) return { ok: false, fault: 'not_portal_role' };
  const through = await throughRole(live, input);
  if (!through.ok) return through;
  const { access } = through;
  const told = toldOn(live, access, input.link.pageId ?? access.config.homePageId, input.features);
  if (told === null) return { ok: false, fault: 'unknown_page' };
  const { config, page } = told;
  const paramName = recordParam(page, input.link.paramName);
  if (paramName === undefined) return { ok: false, fault: 'page_has_no_record_param' };
  return { ...through, access: { ...access, config }, pageId: page.id, paramName };
}

export interface LinkChoicesInput {
  tenantId: string;
  features: readonly string[];
  /** As in `LinkAccessInput`. */
  recordTypes?: RecordTypeKeys;
  typeId: string;
  recordId: string;
  creatorRoleIds: readonly string[];
  ruleAllows: RuleAllows;
  /**
   * Whether a store with that access reads the record: a role can read its type and not it. The
   * access is the one of a link on the first page of the role that can be used.
   */
  reads: (access: PortalAccess) => Promise<boolean>;
}
export interface LinkChoices {
  /** The portal roles this creator can share the record through, by `order`, then id. */
  roles: {
    id: string;
    name: LocalizedText;
    shownTypeIds: string[];
    leftOutTypeIds: string[];
    /** Every page `loadLinkAccess` takes as `pageId`; `home`: the role's home page. */
    pages: { id: string; title: LocalizedText; paramNames: string[]; home: boolean }[];
  }[];
  /** The other portal roles that read the type as written, and why each cannot be used. */
  unusable: { id: string; name: LocalizedText; fault: LinkFault }[];
}

/** What a member can share a record through: `loadLinkAccess` of every portal role and page. */
export async function linkChoices(input: LinkChoicesInput): Promise<LinkChoices> {
  const { tenantId, features, recordTypes, typeId, recordId } = input;
  const { creatorRoleIds, ruleAllows, reads } = input;
  const out: LinkChoices = { roles: [], unusable: [] };
  const live = await publishedOf(tenantId);
  if (live === null) return out;
  const asked = effectiveOf(live)
    .objects.flatMap((o) =>
      o.kind === 'role' && isPortalRole(o.body) && readsAsWritten(o.body.rules, typeId) ? [o] : [],
    )
    .sort((x, y) => (x.body.order ?? 0) - (y.body.order ?? 0) || (x.id < y.id ? -1 : 1));
  for (const { id: roleId, body } of asked) {
    // There is no link yet, so the id is nobody's.
    const link = { id: newId(), typeId, recordId, roleId };
    const through = await throughRole(live, {
      tenantId,
      features,
      recordTypes,
      link,
      creatorRoleIds,
      ruleAllows,
    });
    const { name } = body;
    if (!through.ok) {
      out.unusable.push({ id: roleId, name, fault: through.fault });
      continue;
    }
    const { access, shownTypeIds, leftOutTypeIds } = through;
    const { pages: ofRole, homePageId } = access.config;
    const shown = ofRole.flatMap(({ id }) => toldOn(live, access, id, features) ?? []);
    const usable = shown.filter(({ page }) => recordParam(page, undefined) !== undefined);
    const [first] = usable;
    if (first === undefined) {
      const fault = shown.length === 0 ? 'unknown_page' : 'page_has_no_record_param';
      out.unusable.push({ id: roleId, name, fault });
    } else if (!(await reads({ ...access, config: first.config }))) {
      out.unusable.push({ id: roleId, name, fault: 'role_cannot_read' });
    } else {
      const pages = usable.map(({ page }) => ({
        id: page.id,
        title: page.title,
        paramNames: idParams(page).map((p) => p.name),
        home: page.id === homePageId,
      }));
      out.roles.push({ id: roleId, name, shownTypeIds, leftOutTypeIds, pages });
    }
  }
  return out;
}
