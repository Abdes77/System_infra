// `access.explain`: why a member can or cannot see a record (design part 12, 2.15; Q12.41). The
// answer is data built by the engine of the request path, never by a second reader of the rules:
// `loadAccess` gives the member's published policy, `buildAccessPolicy` the policy of each held role
// alone, with the same attributes and the same expanded roles, and a record store created as that
// member under each of them says what it allows.
//
// What the asking member (`Asker`) may not see is never named, nor given away by an answer:
// - a condition that reads a field hidden from them is a line without its field and values, and a
//   role variable that stands only there is not listed;
// - `holds` (and `visible`) is null when it was decided by such a condition, by a link through such a
//   field, by a read rule of the linked type that reads one, or by a linked record they cannot see:
//   true or false would tell them what the hidden field holds;
// - the id of a record they cannot see, written in a condition, is a null value;
// - role variables are named with the number of their ids, never the ids.
import {
  effectiveConfig,
  type FieldBody,
  type LocalizedText,
  type RoleBody,
  rolesOf,
} from '@erp/config';
import { type Access, loadAccess, loadConfigInput, withinKinds } from '@erp/config/server';
import { ForbiddenError, type TenantDb } from '@erp/db';
import {
  buildAccessPolicy,
  EXPORT_ACTION,
  expandRoleVarsChecked,
  NAMED_ACTION_PATTERN,
  namedRule,
  type PolicyUser,
  parseRoleCondition,
  ROLE_VARIABLES,
  ROLE_VARS_MAX_IDS,
  type RoleDef,
  RoleVarsError,
  RULE_ACTIONS,
  type RuleAction,
  type TypeRule,
} from '@erp/permissions';
import {
  type AccessBranch,
  type AccessPolicy,
  type AccessRule,
  createRecordStore,
  type FieldDef,
  GET_MANY_IDS_MAX,
  type Literal,
  NotFoundError,
  type RecordRow,
  type RecordStore,
  type RecordTypeDef,
  type SchemaView,
  SYSTEM_FIELDS,
} from '@erp/records';
import { effectivePolicy } from '@erp/records/model';
import { type OfferKinds, offerKinds } from './limits/offer-kinds.ts';

// ---------- the answer (the output of the contract) ----------

export type ConditionValue = { value: Literal | null } | { var: string } | { field: string };
export interface ConditionLine {
  path: string;
  field: string | null;
  op: string;
  values: ConditionValue[] | null;
}
export interface BranchExplain {
  field: string | null;
  holds: boolean | null;
}
export interface ActionExplain {
  action: string;
  allow: boolean;
  conditions: ConditionLine[];
  holds: boolean | null;
  branches: BranchExplain[];
}
export interface HiddenField {
  field: string | null;
  reason?: 'explicit' | 'tag' | 'formula';
  tag?: string;
}
export interface Refusal {
  action: string;
  code: 'too_many_ids' | 'condition_broken';
}
export interface RoleExplain {
  roleId: string | null;
  key?: string;
  name?: LocalizedText;
  actions: ActionExplain[];
  variables: { name: string; size: number }[];
  hidden: HiddenField[];
  refusals: Refusal[];
}
export interface AccessExplanation {
  roles: RoleExplain[];
  total: RoleExplain;
  record?: { visible: boolean | null; fields: { field: string | null; visible: boolean }[] };
}

// ---------- the member asked about ----------

/** One live role the member holds. */
export interface SubjectRole {
  id: string;
  key: string;
  /** The body as stored: its tag rules say why a field is hidden. */
  body: RoleBody;
  /** The role as the policy takes it, its tag rules expanded (`rolesOf`). */
  role: RoleDef;
  /** `buildAccessPolicy` of this role alone, for the member, narrowed as `access.policy` is. */
  policy: AccessPolicy;
}
export interface Subject {
  /** `loadAccess` of the member: the published configuration, no preview. */
  access: Access;
  /** The member as `loadAccess` built the policy for: their id and `Access.attributes`. */
  member: PolicyUser;
  /** By role id. */
  roles: SubjectRole[];
  /** The body of every live field of the same stack, by id. */
  fields: ReadonlyMap<string, FieldBody>;
  /** The rules of every live role of the same stack, held or not. */
  allRules: readonly RoleBody['rules'][];
  /** The kinds of record the tenant's offer names, by key, which every policy here follows. */
  recordTypes: OfferKinds;
}

/** How often a publish may fall between the reads of one explanation before it gives up. */
const STACK_TRIES = 5;

/**
 * The member's access exactly as a request of theirs gets it (`loadAccess`, with the process's
 * caches of roles and attributes), and each held role alone from the same published stack: the
 * version is read again after `loadAccess`, and everything is read anew when it changed.
 */
export async function loadSubject(
  tenantId: string,
  userId: string,
  features: readonly string[],
): Promise<Subject> {
  let stack = await loadConfigInput(tenantId);
  const recordTypes = await offerKinds(tenantId);
  for (let attempt = 1; attempt <= STACK_TRIES; attempt += 1) {
    const access = await loadAccess({ tenantId, user: { id: userId }, features, recordTypes });
    const after = await loadConfigInput(tenantId);
    if (after.version !== stack.version) {
      stack = after;
      continue;
    }
    const effective = effectiveConfig({ layers: stack.layers, doc: stack.doc });
    const member: PolicyUser = { ...(access.attributes ?? {}), id: userId };
    const objects = new Map(effective.objects.map((o) => [o.id, o]));
    const roles = rolesOf(effective, access.config.heldRoleIds, () => access.schema).flatMap(
      (role): SubjectRole[] => {
        const object = objects.get(role.id);
        if (object?.kind !== 'role') return [];
        const { id, key, body } = object;
        const alone = buildAccessPolicy([role], member);
        const policy = withinKinds(alone, access.schema, recordTypes);
        return [{ id, key, body, role, policy }];
      },
    );
    const fields = new Map<string, FieldBody>();
    const allRules: RoleBody['rules'][] = [];
    for (const o of effective.objects) {
      if (o.kind === 'field') fields.set(o.id, o.body);
      else if (o.kind === 'role') allRules.push(o.body.rules);
    }
    return { access, member, roles, fields, allRules, recordTypes };
  }
  throw new Error('access.explain: the configuration kept changing while it was read');
}

// ---------- conditions ----------

type Operand = { field: string } | { value: Literal } | { var: string };
/** A condition node as stored in a role (role variables included) or in a policy. */
type Node =
  | { op: 'and' | 'or'; args: Node[] }
  | { op: 'not'; arg: Node }
  | { op: 'empty'; arg: Operand }
  | { op: string; left: Operand; right: Operand | Operand[] };
interface Leaf {
  path: string;
  op: string;
  /** The left side (or the one operand) first. */
  operands: [Operand, ...Operand[]];
}

/** The comparisons of a condition, in order, with their place in it (`ConditionLine.path`). */
function leavesOf(node: Node, at: readonly string[] = []): Leaf[] {
  if ('args' in node) {
    return node.args.flatMap((arg, i) => leavesOf(arg, [...at, node.op, String(i)]));
  }
  if (node.op === 'not') return leavesOf((node as { arg: Node }).arg, [...at, 'not']);
  const path = at.join('.');
  if (!('left' in node)) return [{ path, op: node.op, operands: [node.arg as Operand] }];
  const right = Array.isArray(node.right) ? node.right : [node.right];
  return [{ path, op: node.op, operands: [node.left, ...right] }];
}

/** The comparisons of a condition of a policy; none without a condition. */
const policyLeaves = (when: AccessRule['when']): Leaf[] =>
  when === undefined ? [] : leavesOf(when.root as Node);

/** The comparisons of a role's condition; none for one the configuration would not accept. */
function roleLeaves(when: unknown): Leaf[] {
  if (when === undefined) return [];
  try {
    parseRoleCondition(when);
  } catch {
    return [];
  }
  return leavesOf((when as { root: Node }).root);
}

const own = (x: unknown, key: string): unknown =>
  typeof x === 'object' && x !== null && Object.hasOwn(x, key)
    ? (x as Record<string, unknown>)[key]
    : undefined;

const isRuleAction = (action: string): action is RuleAction =>
  (RULE_ACTIONS as readonly string[]).includes(action);

/** A role's own rule for an action as stored: an absent `export` is its `read` (permissions §1.3). */
function storedRule(rule: TypeRule | undefined, action: string): AccessRule | undefined {
  const stored = isRuleAction(action) ? own(rule, action) : own(own(rule, 'actions'), action);
  const found = stored === undefined && action === EXPORT_ACTION ? own(rule, 'read') : stored;
  return typeof found === 'object' && found !== null ? (found as AccessRule) : undefined;
}

/** A policy's rule for an action, as the store reads it. */
function policyRule(policy: AccessPolicy, typeId: string, action: string): AccessRule {
  const entry = own(policy.types, typeId) as AccessPolicy['all'];
  if (entry === undefined) return { allow: false };
  return isRuleAction(action) ? entry[action] : namedRule(entry, action);
}

// ---------- what the asking member sees ----------

/** The asking member, as their own request sees the records: never more than they may read. */
export interface Asker {
  schema: SchemaView;
  /** The policy their store applies (`effectivePolicy`). */
  policy: AccessPolicy;
  store: RecordStore;
}

/** What the asker sees: fields by their policy, records by their own store, each asked once. */
function sightOf(asker: Asker) {
  const records = new Map<string, boolean>();
  const field = (typeId: string, ref: string): boolean => {
    const type = asker.schema.types.find((t) => t.id === typeId);
    const entry =
      (own(asker.policy.types, typeId) as AccessPolicy['all'] | undefined) ?? asker.policy.all;
    if (type === undefined || entry?.read.allow !== true) return false;
    if (Object.hasOwn(SYSTEM_FIELDS, ref)) return true;
    return type.fields.some((f) => f.id === ref) && !entry.hidden.includes(ref);
  };
  return {
    field,
    /** Whether the asker sees every field these comparisons read on records of `typeId`. */
    leaves: (typeId: string, leaves: readonly Leaf[]): boolean =>
      leaves.every((l) => l.operands.every((o) => !('field' in o) || field(typeId, o.field))),
    /** Reads which of these records the asker may read, for `record`. */
    async load(typeId: string, ids: readonly string[]): Promise<void> {
      const missing = [...new Set(ids)].filter((id) => !records.has(`${typeId} ${id}`));
      for (let i = 0; i < missing.length; i += GET_MANY_IDS_MAX) {
        const chunk = missing.slice(i, i + GET_MANY_IDS_MAX);
        const rows = await asker.store.getMany(typeId, chunk).catch((error: unknown) => {
          if (error instanceof NotFoundError) return []; // a type the asker's stack does not have
          throw error;
        });
        const seen = new Set(rows.map((r) => r.id));
        for (const id of chunk) records.set(`${typeId} ${id}`, seen.has(id));
      }
    },
    /** Whether the asker may read the record; false when `load` was not asked for it. */
    record: (typeId: string, id: string): boolean => records.get(`${typeId} ${id}`) === true,
  };
}
type Sight = ReturnType<typeof sightOf>;

/** The record type whose ids a comparison holds: that of the first link field (or `id`) it reads. */
function linkedType(type: RecordTypeDef, leaf: Leaf): string | undefined {
  for (const o of leaf.operands) {
    if (!('field' in o)) continue;
    if (o.field === 'id') return type.id;
    const target = type.fields.find((f) => f.id === o.field)?.targetTypeId;
    if (target !== undefined) return target;
  }
  return undefined;
}

const textValues = (leaf: Leaf): string[] =>
  leaf.operands.flatMap((o) => ('value' in o && typeof o.value === 'string' ? [o.value] : []));

/** One comparison as the asker may read it. */
function lineOf(type: RecordTypeDef, leaf: Leaf, sight: Sight): ConditionLine {
  const { path, op, operands } = leaf;
  if (!sight.leaves(type.id, [leaf])) return { path, field: null, op, values: null };
  const linked = linkedType(type, leaf);
  const value = (o: Operand): ConditionValue => {
    if ('field' in o) return { field: o.field };
    if ('var' in o) return { var: o.var };
    const isUnseen =
      linked !== undefined && typeof o.value === 'string' && !sight.record(linked, o.value);
    return { value: isUnseen ? null : o.value };
  };
  const [first, ...rest] = operands;
  return 'field' in first
    ? { path, field: first.field, op, values: rest.map(value) }
    : { path, field: null, op, values: operands.map(value) };
}

// ---------- one policy (a role's, or all of them) ----------

/** What is asked, the same for every policy of one explanation. */
interface Question {
  db: TenantDb;
  schema: SchemaView;
  type: RecordTypeDef;
  actions: readonly string[];
  /**
   * The actions the tenant's offer leaves out for this type (`limitWrites`, permissions.md §2.15),
   * whatever a role says: no role's rule was refused, so none is listed as refused.
   */
  notOffered: ReadonlySet<string>;
  actor: { userId: string; staffId: null; requestId: string };
  sight: Sight;
  /** The record as the asker sees it; absent: a question about the type only. */
  row?: RecordRow;
}

/** The condition that holds on no record (design part 12, 2.10). */
const FALSE_WHEN = { v: 1, root: { op: 'or', args: [] } } as const;

/** What a policy answers for one action, before the texts of the conditions are added. */
interface Verdict {
  /** The policy's rule for the action. */
  rule: AccessRule;
  allow: boolean;
  holds: boolean | null;
  branches: BranchExplain[];
  /**
   * The parts of the rule (its condition, or a single branch) that allow the record by what the
   * asker sees; filled for a role's own policy, whose rule is a condition or a list of branches.
   */
  proven: AccessRule[];
}
interface Judged {
  /** The policy as its store applies it. */
  policy: AccessPolicy;
  store: RecordStore;
  verdicts: Map<string, Verdict>;
}

/** A rule that allows through this branch and by nothing else. */
const branchRule = (branch: AccessBranch): AccessRule => ({
  allow: true,
  when: structuredClone(FALSE_WHEN) as never,
  via: [branch],
});

/**
 * Asks a record store created as the member under `given` about every action. `provenBy` holds
 * the answers of the roles alone, for all of them together: a part of a role's rule that allows
 * the record by what the asker sees proves the action for the total, whatever the other roles
 * read, as long as that part still allows the record under the total policy. Another role may
 * break the read rule of a linked type (the store refuses a union as a whole), so every part is
 * asked anew, and alone: a branch the asker does not see all of is never what an answer rests on.
 */
async function judge(
  q: Question,
  given: AccessPolicy,
  provenBy: readonly Judged[] = [],
): Promise<Judged> {
  const policy = effectivePolicy(given, q.schema);
  const storeOf = (p: AccessPolicy) =>
    createRecordStore({ db: q.db, schema: q.schema, policy: p, actor: q.actor });
  const store = storeOf(policy);
  const { type, sight, row } = q;

  /**
   * Whether the asker sees everything that decides this branch: its field, what its own condition
   * reads, what the member's read rule of the linked type reads (and its update rule, for a branch
   * that asks whether the member may update the linked record), and the linked records.
   */
  const branchSeen = async (branch: AccessBranch): Promise<boolean> => {
    if (!sight.field(type.id, branch.field)) return false;
    if (!sight.leaves(type.id, policyLeaves(branch.when))) return false;
    const target = type.fields.find((f) => f.id === branch.field)?.targetTypeId;
    if (target === undefined) return true;
    const read = policyRule(policy, target, 'read');
    if (read.allow !== true) return true;
    if (!sight.leaves(target, policyLeaves(read.when))) return false;
    if (branch.action === 'update') {
      const update = policyRule(policy, target, 'update');
      if (update.allow === true && !sight.leaves(target, policyLeaves(update.when))) return false;
    }
    const value = row?.values[branch.field];
    const ids = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
    await sight.load(target, ids);
    return ids.every((id) => sight.record(target, id));
  };
  const ruleSeen = async (rule: AccessRule): Promise<boolean> => {
    if (!sight.leaves(type.id, policyLeaves(rule.when))) return false;
    for (const branch of rule.via ?? []) if (!(await branchSeen(branch))) return false;
    return true;
  };
  /**
   * Whether the member may read the record and this part of a rule allows it: a named action of
   * its own under an otherwise unchanged policy, so every read rule (a self link's target rule
   * among them) stays.
   */
  const holdsBy = (part: AccessRule, recordId: string): Promise<boolean> => {
    const entry = policy.types[type.id];
    if (entry === undefined) return Promise.resolve(false);
    const types = { ...policy.types, [type.id]: { ...entry, actions: { part } } };
    return storeOf({ ...policy, types }).allows(type.id, 'part', recordId);
  };
  /** The parts of the roles' rules that may prove `action`: seen here, or proven for the role. */
  const candidates = (action: string): AccessRule[] => {
    const parts = provenBy.flatMap((role) => {
      const { rule, proven } = verdictOf(role, action);
      const isPlain = rule.allow === true && rule.via === undefined;
      return isPlain && sight.leaves(type.id, policyLeaves(rule.when)) ? [...proven, rule] : proven;
    });
    return [...new Set(parts)];
  };

  /** `read` is what is known of `read` on the record; every action on it needs `read` too. */
  const verdictFor = async (action: string, read: boolean | null): Promise<Verdict> => {
    const rule = policyRule(policy, type.id, action);
    const allow = await store.allows(type.id, action);
    const isRefused = !allow || read === false;
    // Without a known `read` an answer would give away what decides it.
    const isOpen = action === 'read' || read === true;
    const branches: BranchExplain[] = [];
    const proven: AccessRule[] = [];
    for (const branch of rule.via ?? []) {
      const field = sight.field(type.id, branch.field) ? branch.field : null;
      let through: boolean | null = null;
      if (row !== undefined && field !== null) {
        const part = branchRule(branch);
        if (isRefused) through = false;
        else if (isOpen && (await branchSeen(branch))) through = await holdsBy(part, row.id);
        if (through === true) proven.push(part);
      }
      branches.push({ field, holds: through });
    }
    let holds: boolean | null = null;
    if (row !== undefined) {
      if (isRefused) holds = false;
      else if (isOpen && (await ruleSeen(rule))) {
        holds = await store.allows(type.id, action, row.id);
        if (holds && rule.via === undefined) proven.push(rule);
      } else if (isOpen) {
        if (proven.length > 0) holds = true;
        for (const part of candidates(action)) {
          if (holds === true) break;
          if (await holdsBy(part, row.id)) holds = true;
        }
      }
    }
    return { rule, allow, holds, branches, proven };
  };

  const read = await verdictFor('read', null);
  const verdicts = new Map<string, Verdict>([['read', read]]);
  for (const action of q.actions) {
    // A read rule the store refuses as a whole holds on no record, and neither does any action.
    if (action !== 'read') verdicts.set(action, await verdictFor(action, read.holds));
  }
  return { policy, store, verdicts };
}

const verdictOf = (judged: Judged, action: string): Verdict => {
  const verdict = judged.verdicts.get(action);
  if (verdict === undefined) throw new Error(`access.explain: ${action} was not asked`);
  return verdict;
};

// ---------- refusals ----------

/** The ids a rule of a policy binds, those of the read rules of its linked types included. */
function idsIn(policy: AccessPolicy, type: RecordTypeDef, rule: AccessRule): number {
  const count = (when: AccessRule['when']): number =>
    policyLeaves(when).reduce((n, l) => n + l.operands.filter((o) => 'value' in o).length, 0);
  return (rule.via ?? []).reduce((n, branch) => {
    const target = type.fields.find((f) => f.id === branch.field)?.targetTypeId;
    const read = target === undefined ? undefined : policyRule(policy, target, 'read').when;
    return n + count(branch.when) + count(read);
  }, count(rule.when));
}

/** Why the engine refused a rule that is well formed on its own, or the union of such rules. */
const sizeCode = (ids: number): Refusal['code'] =>
  ids > ROLE_VARS_MAX_IDS ? 'too_many_ids' : 'condition_broken';

/** Why `buildAccessPolicy` refused a role's stored rule for this member. */
function refusedBy(stored: AccessRule, member: PolicyUser): Refusal['code'] {
  try {
    expandRoleVarsChecked(stored.when, member as Parameters<typeof expandRoleVarsChecked>[1]);
  } catch (error) {
    if (error instanceof RoleVarsError && error.reason === 'too_many_ids') return 'too_many_ids';
  }
  return 'condition_broken';
}

/**
 * The actions the role is meant to allow and does not, because the engine refused their rule. A
 * named action needs `read`: for a role that does not read the type, only `read` can be listed.
 */
function roleRefusals(q: Question, held: SubjectRole, judged: Judged, member: PolicyUser) {
  const refusals: Refusal[] = [];
  for (const action of q.actions) {
    const stored = storedRule(held.role.rules[q.type.id], action);
    const { rule, allow } = verdictOf(judged, action);
    if (stored?.allow !== true || allow || q.notOffered.has(action)) continue;
    if (!isRuleAction(action) && !verdictOf(judged, 'read').allow) continue;
    const code =
      rule.allow === true
        ? sizeCode(idsIn(judged.policy, q.type, rule))
        : refusedBy(stored, member);
    refusals.push({ action, code });
  }
  return refusals;
}

/** The same for all roles together: the first refused role's reason, or a union that is too large. */
function totalRefusals(
  q: Question,
  subject: Subject,
  total: Judged,
  alone: readonly { judged: Judged; refusals: readonly Refusal[] }[],
): Refusal[] {
  const refusals: Refusal[] = [];
  for (const action of q.actions) {
    const { allow } = verdictOf(total, action);
    const meant = subject.roles.some(
      (r) => storedRule(r.role.rules[q.type.id], action)?.allow === true,
    );
    if (!meant || allow || q.notOffered.has(action)) continue;
    if (!isRuleAction(action) && !verdictOf(total, 'read').allow) continue;
    // A role whose `read` is refused has no named action either: its reason is that of `read`.
    const first = alone
      .flatMap((a) => a.refusals)
      .find((r) => r.action === action || (!isRuleAction(action) && r.action === 'read'));
    const ids = alone.reduce(
      (n, a) => n + idsIn(a.judged.policy, q.type, verdictOf(a.judged, action).rule),
      0,
    );
    refusals.push({ action, code: first?.code ?? sizeCode(ids) });
  }
  return refusals;
}

// ---------- hidden fields ----------

type Reason = Pick<HiddenField, 'reason' | 'tag'>;

/** Why a role hides a field of the type: its own entry, a tag of the field itself, or an input. */
function reasonOf(subject: Subject, held: SubjectRole, typeId: string, field: FieldDef): Reason {
  const rule = own(held.body.rules, typeId);
  if (own(own(rule, 'fields'), field.id) === 'hidden') return { reason: 'explicit' };
  // A tag a computed field has from its inputs only (`withComputedTags`) is a matter of its inputs.
  const tag = [...(subject.fields.get(field.id)?.tags ?? [])]
    .sort()
    .find((t) => own(held.body.tagRules, t) === 'hidden' || own(own(rule, 'tags'), t) === 'hidden');
  return tag === undefined ? { reason: 'formula' } : { reason: 'tag', tag };
}

/**
 * The hidden fields of a policy that reads the type, in the order of the type, those the asker
 * cannot see as one last entry without a reason. `reason` is asked for a field the asker sees.
 */
function hiddenOf(
  q: Question,
  judged: Judged,
  fieldId: string | undefined,
  reason: (field: FieldDef) => Reason,
): HiddenField[] {
  if (!verdictOf(judged, 'read').allow) return [];
  const hidden = new Set(judged.policy.types[q.type.id]?.hidden);
  const fields = q.type.fields.filter(
    (f) => hidden.has(f.id) && (fieldId === undefined || f.id === fieldId),
  );
  const seen = fields.filter((f) => q.sight.field(q.type.id, f.id));
  return [
    ...seen.map((f): HiddenField => ({ field: f.id, ...reason(f) })),
    ...(seen.length < fields.length ? [{ field: null }] : []),
  ];
}

// ---------- the explanation ----------

/** The four actions, `export`, and every named action a live role has for the type, ascending. */
function actionsOf(subject: Subject, typeId: string): string[] {
  const named = new Set<string>([EXPORT_ACTION]);
  for (const rules of subject.allRules) {
    const map = own(own(rules, typeId), 'actions');
    if (typeof map !== 'object' || map === null) continue;
    for (const key of Object.keys(map)) if (NAMED_ACTION_PATTERN.test(key)) named.add(key);
  }
  return [...RULE_ACTIONS, ...[...named].sort()];
}

/** The role variables the comparisons shown name, with the number of ids each stands for. */
function variablesOf(lines: readonly ConditionLine[], member: PolicyUser) {
  const names = new Set(
    lines.flatMap((l) => (l.values ?? []).flatMap((v) => ('var' in v ? [v.var] : []))),
  );
  return ROLE_VARIABLES.filter((v) => names.has(v.name)).map((v) => {
    const ids = member[v.attribute];
    return { name: v.name, size: Array.isArray(ids) ? new Set(ids).size : ids ? 1 : 0 };
  });
}

export interface ExplainInput {
  tenantId: string;
  db: TenantDb;
  features: readonly string[];
  requestId: string;
  asker: Asker;
  /** The member asked about. The caller has checked that they are a member of this tenant. */
  userId: string;
  typeId: string;
  recordId?: string | undefined;
  fieldId?: string | undefined;
}

/**
 * The explanation, or null when the asker cannot see the type, the record or the field (a thing
 * that does not exist answers the same).
 */
export async function explainAccess(input: ExplainInput): Promise<AccessExplanation | null> {
  const { asker, typeId, recordId, fieldId } = input;
  const sight = sightOf(asker);
  let row: RecordRow | undefined;
  try {
    if (!(await asker.store.allows(typeId, 'read'))) return null;
    if (fieldId !== undefined && Object.hasOwn(SYSTEM_FIELDS, fieldId)) return null;
    if (fieldId !== undefined && !sight.field(typeId, fieldId)) return null;
    if (recordId !== undefined) {
      row = (await asker.store.get(typeId, recordId)) ?? undefined;
      if (row === undefined) return null;
    }
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return null;
    throw error;
  }

  const subject = await loadSubject(input.tenantId, input.userId, input.features);
  // The published schema: a type or field only the asker's preview has is not one of it.
  const type = subject.access.schema.types.find((t) => t.id === typeId);
  if (type === undefined) return null;
  if (fieldId !== undefined && !type.fields.some((f) => f.id === fieldId)) return null;

  const asked = actionsOf(subject, typeId);
  const offered = subject.recordTypes === null || subject.recordTypes.includes(type.key);
  const stays = ['read', 'delete', EXPORT_ACTION];
  const q: Question = {
    db: input.db,
    schema: subject.access.schema,
    type,
    actions: asked,
    notOffered: new Set(offered ? [] : asked.filter((action) => !stays.includes(action))),
    actor: { userId: input.userId, staffId: null, requestId: input.requestId },
    sight,
    ...(row ? { row } : {}),
  };

  // The comparisons of each role's conditions; the record ids in them are looked up first.
  const leaves = subject.roles.map(
    (held) =>
      new Map(
        q.actions.map((action) => {
          const stored = storedRule(held.role.rules[typeId], action);
          return [action, stored?.allow === true ? roleLeaves(stored.when) : []];
        }),
      ),
  );
  for (const leaf of leaves.flatMap((byAction) => [...byAction.values()].flat())) {
    const linked = linkedType(type, leaf);
    if (linked !== undefined) await sight.load(linked, textValues(leaf));
  }
  const linesOf = (role: number, action: string): ConditionLine[] =>
    (leaves[role]?.get(action) ?? []).map((leaf) => lineOf(type, leaf, sight));

  const alone: { judged: Judged; refusals: Refusal[]; hidden: HiddenField[] }[] = [];
  const roles: RoleExplain[] = [];
  for (const [i, held] of subject.roles.entries()) {
    const judged = await judge(q, held.policy);
    const refusals = roleRefusals(q, held, judged, subject.member);
    const hidden = hiddenOf(q, judged, fieldId, (f) => reasonOf(subject, held, typeId, f));
    alone.push({ judged, refusals, hidden });
    const actions = q.actions.map((action): ActionExplain => {
      const { allow, holds, branches } = verdictOf(judged, action);
      return { action, allow, conditions: linesOf(i, action), holds, branches };
    });
    const lines = actions.flatMap((a) => a.conditions);
    const { id: roleId, key, body } = held;
    const variables = variablesOf(lines, subject.member);
    roles.push({ roleId, key, name: { ...body.name }, actions, variables, hidden, refusals });
  }

  const total = await judge(
    q,
    subject.access.policy,
    alone.map((a) => a.judged),
  );
  /** The conditions of every role that takes part, under one `or` when there are several. */
  const totalLines = (action: string): ConditionLine[] => {
    const { rule } = verdictOf(total, action);
    if (rule.allow === true && rule.when === undefined && rule.via === undefined) return [];
    const parts = alone.flatMap((a, i) =>
      verdictOf(a.judged, action).rule.allow === true ? [linesOf(i, action)] : [],
    );
    if (parts.length === 1) return parts[0] ?? [];
    return parts.flatMap((lines, i) =>
      lines.map((l) => ({ ...l, path: ['or', String(i), l.path].filter(Boolean).join('.') })),
    );
  };
  const actions = q.actions.map((action): ActionExplain => {
    const { allow, holds, branches } = verdictOf(total, action);
    return { action, allow, conditions: totalLines(action), holds, branches };
  });
  const rank = ['explicit', 'tag', 'formula'];
  const hidden = hiddenOf(q, total, fieldId, (field) => {
    // Hidden by every role that reads the type: the plainest of their reasons.
    const reasons = alone.flatMap((a) => a.hidden.filter((h) => h.field === field.id));
    const [first] = reasons.sort(
      (a, b) => rank.indexOf(a.reason ?? '') - rank.indexOf(b.reason ?? ''),
    );
    if (first?.reason === undefined) return { reason: 'formula' };
    return { reason: first.reason, ...(first.tag === undefined ? {} : { tag: first.tag }) };
  });
  const answer: AccessExplanation = {
    roles,
    total: {
      roleId: null,
      actions,
      variables: variablesOf(
        roles.flatMap((r) => r.actions.flatMap((a) => a.conditions)),
        subject.member,
      ),
      hidden,
      refusals: totalRefusals(q, subject, total, alone),
    },
  };
  if (row !== undefined) answer.record = await recordOf(q, total, row, fieldId);
  return answer;
}

/** The record as the member's own store answers it, as far as the asker may know. */
async function recordOf(
  q: Question,
  total: Judged,
  row: RecordRow,
  fieldId: string | undefined,
): Promise<NonNullable<AccessExplanation['record']>> {
  const read = verdictOf(total, 'read');
  let visible = read.holds;
  if (visible !== null && read.allow) {
    visible = (await total.store.get(q.type.id, row.id)) !== null;
  }
  if (visible === false) return { visible, fields: [] };
  const hidden = new Set(total.policy.types[q.type.id]?.hidden);
  const fields: { field: string | null; visible: boolean }[] = [];
  const unseen = new Set<boolean>();
  for (const f of q.type.fields) {
    if (fieldId !== undefined && f.id !== fieldId) continue;
    const shown = !hidden.has(f.id);
    if (q.sight.field(q.type.id, f.id)) fields.push({ field: f.id, visible: shown });
    else unseen.add(shown);
  }
  for (const shown of [true, false])
    if (unseen.has(shown)) fields.push({ field: null, visible: shown });
  return { visible, fields };
}
