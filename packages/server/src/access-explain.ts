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
//
// `readersOf` asks the same engine for `read` alone, for one member after another
// (`access-viewers.ts`, "who can see this record?").
import {
  type EffectiveConfig,
  effectiveConfig,
  type FieldBody,
  type LocalizedText,
  type RoleBody,
  rolesOf,
} from '@erp/config';
import {
  type Access,
  type LoadedConfig,
  loadAccess,
  loadConfigInput,
  withinKinds,
} from '@erp/config/server';
import { ForbiddenError, type TenantDb } from '@erp/db';
import {
  buildAccessPolicy,
  EXPORT_ACTION,
  expandRoleVarsChecked,
  GRANT_KEYS,
  grantsOf,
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
  action?: 'update';
}
/** Whether `conditions` and `branches` say everything that limits the action (the contract). */
export type ConditionKind = 'none' | 'lines' | 'other';
export interface ActionExplain {
  action: string;
  allow: boolean;
  condition: ConditionKind;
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
  grants: string[];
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

/** The live configuration of a published stack, once per loaded stack: a page asks per member. */
const effectives = new WeakMap<LoadedConfig, EffectiveConfig>();
function effectiveOf(stack: LoadedConfig): EffectiveConfig {
  let effective = effectives.get(stack);
  if (effective === undefined) {
    effective = effectiveConfig({ layers: stack.layers, doc: stack.doc });
    effectives.set(stack, effective);
  }
  return effective;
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
    const effective = effectiveOf(stack);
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

/** Whether a condition has an `and` or `or` without arguments: always or never, and no line. */
function hasEmptyGroup(node: Node): boolean {
  if ('args' in node) return node.args.length === 0 || node.args.some(hasEmptyGroup);
  return node.op === 'not' && hasEmptyGroup((node as { arg: Node }).arg);
}

/**
 * What a role's rule as stored holds beside `allow`: `lines` only when the comparisons and the
 * `branches` shown are all of it. An unreadable condition, one with an empty group and a link the
 * engine refused are `other`: what is shown is not what decides.
 */
export function conditionKind(
  stored: AccessRule | undefined,
  branches: readonly BranchExplain[],
): ConditionKind {
  if (stored?.allow !== true) return 'none';
  const { when, via } = stored;
  if (when === undefined && via === undefined) return 'none';
  if (via !== undefined && branches.length === 0) return 'other';
  if (when === undefined) return 'lines';
  // Beside links too: a role's condition must hold as well as the link (permissions.md §2.2).
  if (roleLeaves(when).length === 0) return 'other';
  return hasEmptyGroup(when.root as Node) ? 'other' : 'lines';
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
  /** What the asker saw of each record, by type and id: null when they may not read it. */
  const records = new Map<string, Map<string, string | null>>();
  const read = async (typeId: string, ids: readonly string[]) => {
    const seen = new Map<string, string | null>(ids.map((id) => [id, null]));
    for (let i = 0; i < ids.length; i += GET_MANY_IDS_MAX) {
      const rows = await asker.store
        .getMany(typeId, ids.slice(i, i + GET_MANY_IDS_MAX))
        .catch((error: unknown) => {
          if (error instanceof NotFoundError) return []; // a type the asker's stack does not have
          throw error;
        });
      for (const row of rows) seen.set(row.id, JSON.stringify(row));
    }
    return seen;
  };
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
      const known = records.get(typeId) ?? new Map<string, string | null>();
      records.set(typeId, known);
      const missing = [...new Set(ids)].filter((id) => !known.has(id));
      if (missing.length === 0) return;
      // Two members are judged at once: what was seen first stays, `isCurrent` compares with it.
      for (const [id, text] of await read(typeId, missing)) if (!known.has(id)) known.set(id, text);
    },
    /** Whether every record the asker saw is still as they saw it. */
    async isCurrent(): Promise<boolean> {
      for (const [typeId, known] of records) {
        const seen = [...known].filter(([, text]) => text !== null);
        const now = await read(
          typeId,
          seen.map(([id]) => id),
        );
        if (seen.some(([id, text]) => now.get(id) !== text)) return false;
      }
      return true;
    },
    /** Whether the asker may read the record; false when `load` was not asked for it. */
    record: (typeId: string, id: string): boolean =>
      typeof records.get(typeId)?.get(id) === 'string',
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
   * The actions the tenant's offer leaves out for this type (`limitWrites`, permissions.md §2.18),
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
      const asksUpdate = field !== null && branch.action === 'update';
      branches.push({ field, holds: through, ...(asksUpdate ? { action: 'update' } : {}) });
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

// ---------- rights in the workspace ----------

/** The grants these roles give together, `customize` as its `config.*` keys too (`grantsOf`). */
function grantKeysOf(roles: readonly SubjectRole[]): string[] {
  const grants = grantsOf(roles.map((r) => r.role));
  return GRANT_KEYS.filter((key) => grants[key]).sort();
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

/** What the asker sees of the question. */
interface Asked {
  sight: Sight;
  /** With a record id only. */
  row?: RecordRow;
  /**
   * Whether the record, and every linked record looked at, is still as the asker saw it. An answer
   * counts only then: one made after a change could rest on a value or a linked record that the
   * asker does not see.
   */
  isCurrent: () => Promise<boolean>;
}

/** How often records may change under one answer before it gives up. */
const RECORD_TRIES = 5;

/** `run` until its answer rests on records that did not change meanwhile. */
export async function settled<T>(
  run: () => Promise<{ answer: T; isCurrent: () => Promise<boolean> }>,
): Promise<T> {
  for (let attempt = 1; attempt <= RECORD_TRIES; attempt += 1) {
    const { answer, isCurrent } = await run();
    if (await isCurrent()) return answer;
  }
  throw new Error('access: the records kept changing while they were judged');
}
const NOTHING_SEEN = { answer: null, isCurrent: () => Promise.resolve(true) };

/** The asker's own look at what they ask about; null when they cannot see it. */
async function askedOf(
  asker: Asker,
  typeId: string,
  recordId: string | undefined,
  fieldId?: string,
): Promise<Asked | null> {
  const sight = sightOf(asker);
  try {
    if (!(await asker.store.allows(typeId, 'read'))) return null;
    if (fieldId !== undefined && Object.hasOwn(SYSTEM_FIELDS, fieldId)) return null;
    if (fieldId !== undefined && !sight.field(typeId, fieldId)) return null;
    if (recordId === undefined) return { sight, isCurrent: () => Promise.resolve(true) };
    const row = await asker.store.get(typeId, recordId);
    if (row === null) return null;
    const seen = JSON.stringify(row);
    const isCurrent = async () =>
      JSON.stringify(await asker.store.get(typeId, recordId)) === seen && (await sight.isCurrent());
    return { sight, row, isCurrent };
  } catch (error) {
    if (error instanceof NotFoundError || error instanceof ForbiddenError) return null;
    throw error;
  }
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
  return settled(async () => {
    const asked = await askedOf(input.asker, input.typeId, input.recordId, input.fieldId);
    if (asked === null) return NOTHING_SEEN;
    return { answer: await explainAsked(input, asked), isCurrent: asked.isCurrent };
  });
}

async function explainAsked(input: ExplainInput, asked: Asked): Promise<AccessExplanation | null> {
  const { typeId, recordId, fieldId } = input;
  const { sight, row } = asked;

  const subject = await loadSubject(input.tenantId, input.userId, input.features);
  // The published schema: a type or field only the asker's preview has is not one of it.
  const type = subject.access.schema.types.find((t) => t.id === typeId);
  if (type === undefined) return null;
  if (fieldId !== undefined && !type.fields.some((f) => f.id === fieldId)) return null;

  const actionKeys = actionsOf(subject, typeId);
  const offered = subject.recordTypes === null || subject.recordTypes.includes(type.key);
  const stays = ['read', 'delete', EXPORT_ACTION];
  const q: Question = {
    db: input.db,
    schema: subject.access.schema,
    type,
    actions: actionKeys,
    notOffered: new Set(offered ? [] : actionKeys.filter((action) => !stays.includes(action))),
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
      const condition = conditionKind(storedRule(held.role.rules[typeId], action), branches);
      return { action, allow, condition, conditions: linesOf(i, action), holds, branches };
    });
    const lines = actions.flatMap((a) => a.conditions);
    const { id: roleId, key, body } = held;
    const variables = variablesOf(lines, subject.member);
    const name = { ...body.name };
    const grants = grantKeysOf([held]);
    roles.push({ roleId, key, name, grants, actions, variables, hidden, refusals });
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
  /** The same of all roles together: `lines` when that is true of every role that takes part. */
  const totalKind = (action: string): ConditionKind => {
    const { rule } = verdictOf(total, action);
    if (rule.allow === true && rule.when === undefined && rule.via === undefined) return 'none';
    const kindOf = (i: number) =>
      roles[i]?.actions.find((a) => a.action === action)?.condition ?? 'none';
    const taking = alone.flatMap((a, i) =>
      verdictOf(a.judged, action).rule.allow === true ? [kindOf(i)] : [],
    );
    if (taking.length > 0) return taking.includes('other') ? 'other' : 'lines';
    // Every rule meant to allow it was refused: there is a condition, and no line shows it here.
    return roles.some((_, i) => kindOf(i) !== 'none') ? 'other' : 'none';
  };
  const actions = q.actions.map((action): ActionExplain => {
    const { allow, holds, branches } = verdictOf(total, action);
    const condition = totalKind(action);
    return { action, allow, condition, conditions: totalLines(action), holds, branches };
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
      grants: grantKeysOf(subject.roles),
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

/** Whether the member's own store gives them the record, as far as the asker may know. */
async function visibleOf(q: Question, total: Judged, row: RecordRow): Promise<boolean | null> {
  const read = verdictOf(total, 'read');
  if (read.holds === null || !read.allow) return read.holds;
  return (await total.store.get(q.type.id, row.id)) !== null;
}

/** The record as the member's own store answers it, as far as the asker may know. */
async function recordOf(
  q: Question,
  total: Judged,
  row: RecordRow,
  fieldId: string | undefined,
): Promise<NonNullable<AccessExplanation['record']>> {
  const visible = await visibleOf(q, total, row);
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

// ---------- who can see one record ----------

export type ReadersInput = Pick<
  ExplainInput,
  'tenantId' | 'db' | 'features' | 'requestId' | 'asker' | 'typeId'
> & { recordId: string };

export interface Reader {
  /** `record.visible` of `explainAccess` for this member and record. */
  visible: boolean | null;
  /** The held roles whose own `read` holds on the record as far as the asker may know, by id. */
  roleIds: string[];
}

export interface Readers {
  /** One member; null when the type is not in the published configuration. */
  (userId: string): Promise<Reader | null>;
  /** Whether the records are as the asker saw them: the answers count only then (`settled`). */
  isCurrent: () => Promise<boolean>;
}

/**
 * Asks about one member at a time whether they can see the record. The asker's own look at the
 * record, and at the linked records they may read, is taken once for all members. Null when the
 * asker cannot see the type or the record. The caller has checked that each id is a member of
 * this tenant.
 */
export async function readersOf(input: ReadersInput): Promise<Readers | null> {
  const { typeId, recordId } = input;
  const seen = await askedOf(input.asker, typeId, recordId);
  if (seen?.row === undefined) return null;
  const { sight, row, isCurrent } = seen;
  const judgeMember = async (userId: string): Promise<Reader | null> => {
    const subject = await loadSubject(input.tenantId, userId, input.features);
    const type = subject.access.schema.types.find((t) => t.id === typeId);
    if (type === undefined) return null;
    const q: Question = {
      db: input.db,
      schema: subject.access.schema,
      type,
      actions: ['read'],
      // An offer leaves no reading out.
      notOffered: new Set(),
      actor: { userId, staffId: null, requestId: input.requestId },
      sight,
      row,
    };
    const alone: Judged[] = [];
    for (const held of subject.roles) alone.push(await judge(q, held.policy));
    const total = await judge(q, subject.access.policy, alone);
    return {
      visible: await visibleOf(q, total, row),
      roleIds: subject.roles.flatMap((held, i) =>
        alone[i]?.verdicts.get('read')?.holds === true ? [held.id] : [],
      ),
    };
  };
  return Object.assign(judgeMember, { isCurrent });
}
