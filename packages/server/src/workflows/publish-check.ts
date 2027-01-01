// What a publish or a rollback checks of the workflows it makes live (docs/design/part-08.md
// 2.25, 2.26, 4.3; decision 012): a member cannot use a workflow to act beyond their own rights.
// A workflow that is new or changed, or whose service role changed, must run as a role the acting
// user holds all of (`coverIssues`) and whose conditions name nothing hidden from that user
// (`conditionIssues`), else `run_as_exceeds`; its formulas may name only what that user can see
// (else `invalid_formula`), and so may the formulas of an unchanged workflow (a template one
// included) whose names the write's schema change points elsewhere; and no more workflows are
// enabled than the limit `workflows.active` (`too_many_active`). T08ES18: such a workflow that runs
// as the triggering user may create, update and write only what that user may without a condition
// (`triggerWriteIssues`, else `run_as_exceeds`; an update needs the read without a condition
// too, because the store finds the record of an update through the read rule), and no new or
// changed workflow may name a record type, trigger field or value key hidden from that user
// (`hiddenNameIssues`, else `missing_ref`, as `workflows.check` answers them). T08E merge-check
// D1: such a workflow may read, in its formulas, templates, trigger fields and the record a
// notify or approval step hands on, only what
// that user reads on every record (`triggerReadIssues`, else `run_as_exceeds`): it runs as a wider
// user, and what it reads could leave by an email, a connector call or a record that user reads.
// TUI04S01: who saved a record is a value of that record (its field `updatedBy`), so on a record
// trigger each place that hands the person on is such a read: `trigger_user` in a formula, a
// placeholder or the trigger's condition, in a run as the triggering user and in a run as a role
// (`rolePersonIssues`; a role's run may start for records the role cannot read); and, in a run as
// the triggering user, `CURRENT_USER()`, every notify step (its notice stores the person as actor),
// every `createRecord` and each `updateRecord` on another record than the trigger's (the record
// written carries them). An unchanged workflow is judged for what a schema change gives it.
// Template objects the tenant did not change are not otherwise checked, nor is staff's work: staff
// wrote them. Pure: no I/O; the stacks are not changed.
import { isDeepStrictEqual } from 'node:util';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigIssue,
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  isMemberRole,
  type LiveObject,
  liveRoleDef,
  PERSON_FIELD,
  type RoleSchemas,
  roleDefChanged,
  rolesOf,
  toSchemaView,
  workflowFormulaIssues,
  workflowFormulaReads,
  workflowPersonReads,
} from '@erp/config';
import {
  buildAccessPolicy,
  buildServicePolicy,
  type CoverIssue,
  coverIssues,
  type Grants,
  grantsOf,
  type RoleDef,
  RULE_ACTIONS,
  type UserAttributes,
} from '@erp/permissions';
import { type Expr, type ExprNode, type Operand, parseExpr } from '@erp/records/expr';
import {
  type AccessBranch,
  type AccessPolicy,
  type AccessRule,
  BRANCH_ACTIONS,
  effectivePolicy,
  type SchemaView,
} from '@erp/records/model';
import { workflowBodySchema, workflowRefs } from '@erp/workflow';
import { DEFAULT_WORKFLOW_LIMITS, WORKFLOW_LIMIT_KEYS, workflowLimitsOf } from './limits.ts';

/** The plan limit (or override) of the enabled workflows of a tenant. */
export const WORKFLOWS_ACTIVE_KEY = WORKFLOW_LIMIT_KEYS.active;
/** The limit when the plan and the override name none (`limits.ts`). */
export const WORKFLOWS_ACTIVE_DEFAULT = DEFAULT_WORKFLOW_LIMITS.active;

/** `workflows.active` of the request's limits (`ctx.limits`) when a whole number of 0 or more, else 50. */
export function workflowsActiveOf(limits: Readonly<Record<string, number>>): number {
  return workflowLimitsOf(limits).active;
}

/** The acting user's rights in the published configuration. */
export interface PublishHolder {
  policy: AccessPolicy;
  grants: Grants;
}

/**
 * The policy and grants `roleIds` give `userId` in the published configuration `before` (never a
 * draft or a preview): the same as the request path builds from the published version, with the
 * holder's `attributes` (design part 12, 2.7, 2.8), so a condition of the holder's own role that
 * names a role variable counts as theirs. `attributes` is what `holderAttributes` read for the
 * holder (null: none read, the configuration has no role with a role variable); nothing else.
 */
export function publishedHolder(
  before: ConfigStack,
  roleIds: readonly string[],
  userId: string,
  attributes: UserAttributes | null,
): PublishHolder {
  const roles = rolesOf(effectiveConfig(before), roleIds);
  const user = attributes === null ? { id: userId } : { ...attributes, id: userId };
  return { policy: buildAccessPolicy(roles, user), grants: grantsOf(roles) };
}

/**
 * The one predicate of the hidden-field rule (2.26): a field is hidden from the holder when its
 * record type has no entry in the policy (and the policy has no `all`), when that entry does not
 * allow reading, or when the field is in its `hidden`.
 */
export function hiddenFor(holder: {
  policy: AccessPolicy;
}): (typeId: string, fieldId: string) => boolean {
  const { types, all } = holder.policy;
  return (typeId, fieldId) => {
    const entry = Object.hasOwn(types, typeId) ? types[typeId] : all;
    if (entry === undefined) return true;
    if (entry.read?.allow !== true) return true;
    return Array.isArray(entry.hidden) && entry.hidden.includes(fieldId);
  };
}

type LiveWorkflow = LiveObject<'workflow'>;
type LiveRole = LiveObject<'role'>;

const workflowsOf = (effective: EffectiveConfig): LiveWorkflow[] =>
  effective.objects.filter((o): o is LiveWorkflow => o.kind === 'workflow');

const byId = <K extends LiveObject['kind']>(
  effective: EffectiveConfig,
  kind: K,
): Map<string, Extract<LiveObject, { kind: K }>> =>
  new Map(
    effective.objects
      .filter((o): o is Extract<LiveObject, { kind: K }> => o.kind === kind)
      .map((o) => [o.id, o]),
  );

/** The ids of the entries of a tenant document (whole bodies, patches and tombstones alike). */
export function entryIds(doc: unknown): Set<string> {
  const objects = (doc as { objects?: unknown } | null)?.objects;
  const ids = new Set<string>();
  if (!Array.isArray(objects)) return ids;
  for (const entry of objects) {
    const id = (entry as { id?: unknown } | null)?.id;
    if (typeof id === 'string') ids.add(id);
  }
  return ids;
}

/**
 * The user id the role's policy is built for in `conditionIssues`. Only the conditions are read,
 * and `buildAccessPolicy` keeps them as the role states them, so the id reaches no result.
 */
const CONDITION_USER_ID = '00000000-0000-7000-8000-000000000000';

/** Every field operand of a condition (system names included), each once, ascending. */
export function fieldsOf(expr: Expr): string[] {
  const out = new Set<string>();
  const operand = (o: Operand): void => {
    if ('field' in o) out.add(o.field);
  };
  const stack: ExprNode[] = [expr.root];
  while (stack.length > 0) {
    const node = stack.pop() as ExprNode;
    if ('args' in node) stack.push(...node.args);
    else if (node.op === 'not') stack.push(node.arg);
    else if (node.op === 'empty') operand(node.arg);
    else {
      operand(node.left);
      for (const o of Array.isArray(node.right) ? node.right : [node.right]) operand(o);
    }
  }
  return [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The canonical JSON of a condition, or null for one `parseExpr` refuses. */
const canonicalOf = (when: unknown): string | null => {
  try {
    return JSON.stringify(parseExpr(when));
  } catch {
    return null;
  }
};

/**
 * The fields a rule's condition reads (design part 12, 2.10): those of `when`, and of each branch
 * its field and the fields of its `when`; each once, ascending.
 */
export function conditionFields(when: Expr, via: AccessBranch[] | undefined): string[] {
  const out = new Set(fieldsOf(parseExpr(when)));
  for (const branch of via ?? []) {
    out.add(branch.field);
    if (branch.when !== undefined) for (const id of fieldsOf(parseExpr(branch.when))) out.add(id);
  }
  return [...out].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The canonical JSON of a rule's branches in their order; `[]` for none, null for a broken one. */
const canonicalViaOf = (via: unknown): string | null => {
  if (via === undefined) return '[]';
  if (!Array.isArray(via)) return null;
  try {
    return JSON.stringify(
      via.map((b: unknown) => {
        if (typeof b !== 'object' || b === null || Array.isArray(b)) throw new Error('branch');
        if (Reflect.ownKeys(b).some((k) => k !== 'field' && k !== 'when' && k !== 'action'))
          throw new Error('branch');
        const { field, when, action } = b as { field?: unknown; when?: unknown; action?: unknown };
        if (typeof field !== 'string') throw new Error('branch');
        if (action !== undefined && !(BRANCH_ACTIONS as readonly unknown[]).includes(action)) {
          throw new Error('branch');
        }
        // What a branch asks of its target is part of it: `read` is the same as none named.
        const asked = action === undefined || action === 'read' ? {} : { action };
        return when === undefined
          ? { field, ...asked }
          : { field, when: parseExpr(when), ...asked };
      }),
    );
  } catch {
    return null;
  }
};

/** Whether two rules have the same branches (both none included), in the same order. */
const sameVia = (a: unknown, b: unknown): boolean => {
  const ca = canonicalViaOf(a);
  return ca !== null && ca === canonicalViaOf(b);
};

/** The fields the branches of a rule go through (not those of their conditions), ascending. */
const branchFields = (via: AccessBranch[] | undefined): string[] =>
  [...new Set((via ?? []).map((branch) => branch.field))].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );

/**
 * The hidden-field rule (2.26) for the conditions of a service role: each field that a condition
 * of an allowing rule of `role` names and that is hidden from the holder (`hiddenFor`), as
 * `{ kind: 'hidden', typeId, action, fieldId }`, each once, by type, action and field. A run as
 * the role acts on exactly the records its conditions admit, so a condition on a field hidden from
 * the holder would let them learn its value by watching what the workflow touches; `coverIssues`
 * (permissions.md §2.12) lets such a role pass when it hides the field too. A condition deep-equal
 * (after `parseExpr`) to the holder's own condition for the action tells the holder nothing their
 * own rights do not, and passes; one `parseExpr` refuses allows nothing and asks nothing. With
 * link rules (design part 12, 2.10) the holder's rule stands in only when its `when` and its
 * branches both equal the role's, and then only for the fields the conditions read: the field a
 * branch goes through is always judged. Which records a branch admits depends on the read rule of
 * the target type, the role's for the run and the holder's for the holder, so an equal branch
 * through a field hidden from the holder still shows them where that field points.
 */
export function conditionIssues(holder: PublishHolder, role: RoleDef): CoverIssue[] {
  const R = buildAccessPolicy([role], { id: CONDITION_USER_ID });
  const hidden = hiddenFor(holder);
  const { types, all } = holder.policy;
  const issues: CoverIssue[] = [];
  for (const typeId of Object.keys(R.types).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    const mine = R.types[typeId];
    if (mine === undefined) continue;
    const H = Object.hasOwn(types, typeId) ? types[typeId] : all;
    for (const action of RULE_ACTIONS) {
      const rule = mine[action];
      if (rule?.allow !== true || rule.when === undefined) continue;
      const canonical = canonicalOf(rule.when);
      if (canonical === null) continue;
      const theirs = H?.[action];
      const same =
        theirs?.allow === true &&
        theirs.when !== undefined &&
        canonicalOf(theirs.when) === canonical &&
        sameVia(theirs.via, rule.via);
      const fields = same ? branchFields(rule.via) : conditionFields(rule.when, rule.via);
      for (const fieldId of fields) {
        if (hidden(typeId, fieldId)) issues.push({ kind: 'hidden', typeId, action, fieldId });
      }
    }
  }
  return issues;
}

/**
 * The definition (`RoleDef`) of a live role: its id, grants and rules, its tag rules expanded with
 * `schema`, the schema (`toSchemaView`) of the stack the role is live in (design part 12, 2.12).
 */
export const roleDefOf = (role: LiveRole, schema: SchemaView): RoleDef =>
  liveRoleDef(role, () => schema);

/**
 * Why `holder` may not have something act as `role`, on `schema`: what the role allows beyond
 * the holder's own rights (`coverIssues`, on the policy as built) and what its conditions name
 * that is hidden from them (`conditionIssues`, on the policy as the record store applies it).
 * Empty: the holder may. Publishing asks it of a workflow's service role (2.25, 2.26).
 */
export function serviceRoleIssues(
  holder: PublishHolder,
  schema: SchemaView,
  role: RoleDef,
): CoverIssue[] {
  const seen = { ...holder, policy: effectivePolicy(holder.policy, schema) };
  return [...coverIssues(holder, role), ...conditionIssues(seen, role)];
}

/**
 * Whether the role `roleId` gives something else in `next` than in `prev`: it is not live in one
 * of them, or its definitions, each with its tag rules expanded with the schema of its own side,
 * differ (`roleDefChanged` of `@erp/config`), so a tag rule or a field's tags that widen or narrow
 * the role count as a change. `schemas` gives the schemas of the two sides when the caller has them.
 */
export function roleDiffers(
  prev: EffectiveConfig,
  next: EffectiveConfig,
  roleId: string,
  schemas: RoleSchemas = {},
): boolean {
  const live = (e: EffectiveConfig) => e.objects.some((o) => o.kind === 'role' && o.id === roleId);
  return !live(prev) || !live(next) || roleDefChanged(prev, next, roleId, schemas);
}

/** What a `runAs: trigger` workflow would write beyond its holder: a step's action or field. */
export type TriggerWriteIssue =
  | { step: string; action: 'create' | 'update' }
  | { step: string; field: string };

/** Whether `rule` allows its action on every record: a condition limits it, so it does not. */
const allowsAll = (rule: AccessRule | undefined): boolean =>
  rule?.allow === true && rule.when === undefined;

const ascending = (values: Iterable<string>): string[] =>
  [...values].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

/**
 * What a workflow's record steps write, in the order of `steps` (T08ES18b): for each `createRecord`
 * step `{ step, action: 'create', typeId }`, for each `updateRecord` step `{ step, action: 'update',
 * typeId }` with the type of its target (`trigger`: the trigger's `typeId`; `var`: the `typeId` of
 * the `createRecord` whose `saveAs` it names; `formula`: its `typeId`), `typeId` undefined when that
 * type is not known; then, for a known type, `{ step, typeId, field }` for each key of `values`,
 * ascending. A body whose shape fails gives nothing (the stack's own issues refuse it).
 */
export type WorkflowWrite =
  | { step: string; action: 'create' | 'update'; typeId: string | undefined }
  | { step: string; typeId: string; field: string };

export function workflowWrites(body: unknown): WorkflowWrite[] {
  const parsed = workflowBodySchema.safeParse(body);
  if (!parsed.success) return [];
  const { trigger, steps } = parsed.data;
  const saved = new Map<string, string>();
  for (const step of steps) {
    if (step.type === 'createRecord' && step.saveAs !== undefined) {
      saved.set(step.saveAs, step.typeId);
    }
  }
  const triggerType =
    trigger.kind === 'record' || trigger.kind === 'button' ? trigger.typeId : undefined;
  const writes: WorkflowWrite[] = [];
  for (const step of steps) {
    let action: 'create' | 'update';
    let typeId: string | undefined;
    if (step.type === 'createRecord') {
      action = 'create';
      typeId = step.typeId;
    } else if (step.type === 'updateRecord') {
      action = 'update';
      const target = step.target;
      typeId =
        target.kind === 'trigger'
          ? triggerType
          : target.kind === 'var'
            ? saved.get(target.name)
            : target.typeId;
    } else {
      continue;
    }
    writes.push({ step: step.id, action, typeId });
    if (typeId === undefined) continue;
    for (const field of ascending(Object.keys(step.values))) {
      writes.push({ step: step.id, typeId, field });
    }
  }
  return writes;
}

/**
 * The writes of a workflow that runs as the triggering user (`runAs: { kind: 'trigger' }`) that the
 * holder may not make themselves (T08ES18, T08C's open point 1), so that its author cannot make a
 * wider user's action carry out what the author may not. For each `createRecord` step, in the
 * order of `steps`: `{ step, action: 'create' }` when the holder's entry for its `typeId` does not
 * allow `create` on every record; for each `updateRecord` step `{ step, action: 'update' }` the
 * same for the type of its target (`trigger`: the trigger's `typeId`; `var`: the `typeId` of the
 * `createRecord` whose `saveAs` it names; `formula`: its `typeId`), or when that type is not known.
 * Then, for a known type, `{ step, field }` for each key of `values` (ascending) hidden from the
 * holder (`hiddenFor`) or in their `readonly` for the type. Conservative as `coverIssues` is
 * (permissions.md §2.12): a right limited by a condition does not cover the step's write, which
 * carries none. The store finds the record of an update through the read rule (permissions.md
 * §4.3), so a condition on the holder's `read` limits their `update` as well: an `updateRecord`
 * step is covered only when the holder also reads its type on every record (TUI04S01 review).
 * Else a wider user's run would change records the holder can neither read nor change, the
 * trigger's own included, and could move them into the holder's read condition. A body whose
 * shape fails gives nothing (the stack's own issues refuse it).
 */
export function triggerWriteIssues(holder: PublishHolder, body: unknown): TriggerWriteIssue[] {
  const { types, all } = holder.policy;
  const entryOf = (typeId: string) => (Object.hasOwn(types, typeId) ? types[typeId] : all);
  const hidden = hiddenFor(holder);
  const issues: TriggerWriteIssue[] = [];
  for (const write of workflowWrites(body)) {
    if ('action' in write) {
      const entry = write.typeId === undefined ? undefined : entryOf(write.typeId);
      const covered =
        allowsAll(entry?.[write.action]) && (write.action !== 'update' || allowsAll(entry?.read));
      if (!covered) issues.push({ step: write.step, action: write.action });
    } else {
      const entry = entryOf(write.typeId);
      const readonly = Array.isArray(entry?.readonly) ? entry.readonly : [];
      if (hidden(write.typeId, write.field) || readonly.includes(write.field)) {
        issues.push({ step: write.step, field: write.field });
      }
    }
  }
  return issues;
}

/** A field of a record type a workflow reads, at a path of its body (T08E merge-check D1). */
export interface WorkflowRead {
  path: string;
  typeId: string;
  /** A field id, or a system name (`id`, ...). */
  fieldId: string;
}

/** The system name of a record's id: what a step that hands a record on reads of it. */
const RECORD_ID = 'id';

/**
 * Everything a workflow reads of records, as a run as the triggering user reads it (T08E
 * merge-check D1), in this order: each `trigger.fields` entry of a record trigger (a run tells
 * when that field changed); each field the formulas and template placeholders read
 * (`workflowFormulaReads` of `@erp/config`: `trigger.when`, record step values and targets,
 * email addresses, subject and body, connector inputs, recipient formulas, in the schema with
 * nothing hidden); then, for each `notify` step about the trigger record (`record: 'trigger'`)
 * and each `approval` step of a workflow whose trigger has a record type, the `id` of the trigger
 * record, which the step hands to its recipients. TUI04S01: a record trigger's person, who saved
 * the record, is a read of the field `updatedBy` of the trigger's type wherever they are handed on:
 * where a formula names them (`workflowFormulaReads`), and last, at `steps.<id>` in the order of
 * the steps, for a workflow that runs as them, each `notify` step (its notice stores them as its
 * actor, whatever the text and the record), each `createRecord` step and each `updateRecord` step
 * on another target than the trigger record (the record written names them in `createdBy` or
 * `updatedBy`). A body whose shape fails reads nothing.
 */
export function workflowReads(schema: SchemaView, body: unknown): WorkflowRead[] {
  const parsed = workflowBodySchema.safeParse(body);
  if (!parsed.success) return [];
  const { trigger, runAs, steps } = parsed.data;
  const reads: WorkflowRead[] = [];
  if (trigger.kind === 'record') {
    for (const [i, fieldId] of (trigger.fields ?? []).entries()) {
      reads.push({ path: `trigger.fields.${i}`, typeId: trigger.typeId, fieldId });
    }
  }
  reads.push(...workflowFormulaReads(schema, body));
  const triggerType =
    trigger.kind === 'record' || trigger.kind === 'button' ? trigger.typeId : undefined;
  if (triggerType !== undefined) {
    for (const step of steps) {
      if ((step.type === 'notify' && step.record === 'trigger') || step.type === 'approval') {
        reads.push({ path: `steps.${step.id}`, typeId: triggerType, fieldId: RECORD_ID });
      }
    }
  }
  if (trigger.kind === 'record' && runAs.kind === 'trigger') {
    for (const step of steps) {
      const names =
        step.type === 'notify' ||
        step.type === 'createRecord' ||
        (step.type === 'updateRecord' && step.target.kind !== 'trigger');
      if (!names) continue;
      reads.push({ path: `steps.${step.id}`, typeId: trigger.typeId, fieldId: PERSON_FIELD });
    }
  }
  return reads;
}

/**
 * Where a workflow that runs as the role `role` names the person who saved the record of its
 * record trigger (TUI04S01): `workflowPersonReads` of `@erp/config` as such a run resolves the
 * names, with the fields hidden from the role taken out (a field `trigger_user` the role cannot see
 * leaves the name to the person). What else the role reads is judged by `coverIssues`.
 */
export function rolePersonReads(
  schema: SchemaView,
  body: unknown,
  role: RoleDef | undefined,
): WorkflowRead[] {
  if (role === undefined) return workflowPersonReads(schema, body);
  const hidden = hiddenFor({ policy: buildServicePolicy([role]) });
  return workflowPersonReads(schema, body, { hidden });
}

/**
 * What a `runAs: trigger` workflow would read beyond its holder: a field the holder sees at a body
 * path, or only the path when the name means a field hidden from the holder.
 */
export type TriggerReadIssue = { path: string; typeId: string; field: string } | { path: string };

/**
 * Whether the holder reads field `fieldId` of every record of `typeId`: the type's read is allowed
 * with no condition (as `allowsAll`) and the field is not hidden from them.
 */
export function readsEveryRecord(holder: {
  policy: AccessPolicy;
}): (typeId: string, fieldId: string) => boolean {
  const { types, all } = holder.policy;
  return (typeId, fieldId) => {
    const entry = Object.hasOwn(types, typeId) ? types[typeId] : all;
    if (entry === undefined || !allowsAll(entry.read)) return false;
    return !(Array.isArray(entry.hidden) && entry.hidden.includes(fieldId));
  };
}

/**
 * The reads of a workflow that runs as the triggering user (`runAs: { kind: 'trigger' }`) that
 * the holder may not make on every record themselves (T08E merge-check D1), in the order of
 * `workflowReads(schema, body)`. Such a run reads as a wider user, so what it reads could leave by
 * an email, a connector call or a record the holder reads; conservative as `coverIssues` is
 * (permissions.md §2.12), a read right limited by a condition does not cover a read that carries
 * none. A field the holder sees on a type they read only under a condition is
 * `{ path, typeId, field }`. A field hidden from the holder (or of a type they cannot read) is
 * already refused where the holder's own check names it (`invalid_formula` at the formula's path,
 * `missing_ref` at a trigger field or the trigger's type), as if it did not exist (design 2.26);
 * only where nothing refuses it (a name the holder reads as a variable while a wider user reads
 * the hidden field it shadows) is it `{ path }`, which names no hidden field.
 */
export function triggerReadIssues(
  holder: PublishHolder,
  schema: SchemaView,
  body: unknown,
): TriggerReadIssue[] {
  return issuesOf(beyondHolder(holder, schema, body, workflowReads(schema, body)));
}

/**
 * The places where a workflow that runs as the role `role` names the person who saved the record
 * of its record trigger (`rolePersonReads`) although the holder does not read that type on every
 * record (TUI04S01), as `triggerReadIssues` gives them.
 */
export function rolePersonIssues(
  holder: PublishHolder,
  schema: SchemaView,
  body: unknown,
  role: RoleDef | undefined,
): TriggerReadIssue[] {
  return issuesOf(beyondHolder(holder, schema, body, rolePersonReads(schema, body, role)));
}

/** A read beyond the holder: its issue, and `key`, the issue and the read it stands for. */
interface BeyondHolder {
  issue: TriggerReadIssue;
  key: string;
}

/** Each issue once, in order. */
function issuesOf(found: readonly BeyondHolder[]): TriggerReadIssue[] {
  const once = new Map(found.map((f) => [JSON.stringify(f.issue), f.issue]));
  return [...once.values()];
}

/** Those of `reads` the holder may not make on every record, in order (`triggerReadIssues`). */
function beyondHolder(
  holder: PublishHolder,
  schema: SchemaView,
  body: unknown,
  reads: readonly WorkflowRead[],
): BeyondHolder[] {
  const allowed = readsEveryRecord(holder);
  const hidden = hiddenFor(holder);
  let refused: Set<string> | undefined;
  const refusedAt = (path: string): boolean => {
    refused ??= new Set([
      ...workflowFormulaIssues(schema, body, { hidden }).map((i) => i.path),
      ...hiddenNameIssues(holder, body),
    ]);
    return refused.has(path);
  };
  const found: BeyondHolder[] = [];
  for (const r of reads) {
    if (allowed(r.typeId, r.fieldId)) continue;
    let issue: TriggerReadIssue;
    if (!hidden(r.typeId, r.fieldId)) {
      issue = { path: r.path, typeId: r.typeId, field: r.fieldId };
    } else {
      const byStep =
        (r.fieldId === RECORD_ID && r.path.startsWith('steps.')) ||
        (r.fieldId === PERSON_FIELD && WHOLE_STEP.test(r.path));
      if (refusedAt(r.path) || (byStep && refusedAt('trigger.typeId'))) continue;
      issue = { path: r.path };
    }
    found.push({ issue, key: JSON.stringify([issue, r.typeId, r.fieldId]) });
  }
  return found;
}

/** The path of a step itself, not of a member of it. */
const WHOLE_STEP = /^steps\.[^.]+$/;

/** One side of a comparison: a schema, the holder as the store applies it there, and its roles. */
interface ReadSide {
  schema: SchemaView;
  holder: PublishHolder;
  roles: ReadonlyMap<string, LiveRole>;
}

/** The reads beyond the holder of a workflow on one side, by what it runs as. */
function beyondOn(side: ReadSide, body: LiveWorkflow['body']): BeyondHolder[] {
  const { schema, holder, roles } = side;
  const { runAs } = body;
  if (runAs?.kind === 'trigger') {
    return beyondHolder(holder, schema, body, workflowReads(schema, body));
  }
  if (runAs?.kind !== 'role') return [];
  const role = roles.get(runAs.roleId);
  const def = role === undefined ? undefined : roleDefOf(role, schema);
  return beyondHolder(holder, schema, body, rolePersonReads(schema, body, def));
}

/**
 * The reads beyond the holder that `body` has on the side `after` and on none of `known`: what a
 * change of the schema made an unchanged workflow read. For a run as the triggering user every
 * read (`triggerReadIssues`), for a run as a role the person of the trigger (`rolePersonIssues`).
 * Reads are compared, not only what the message says of them: a name that meant a field hidden
 * from the holder and now means another one, or the person, is new although both say `{ path }`.
 */
function newReadIssues(
  known: readonly ReadSide[],
  after: ReadSide,
  body: LiveWorkflow['body'],
): TriggerReadIssue[] {
  const now = beyondOn(after, body);
  if (now.length === 0) return [];
  const was = new Set(known.flatMap((side) => beyondOn(side, body).map((r) => r.key)));
  return issuesOf(now.filter((r) => !was.has(r.key)));
}

/**
 * Not a field id (ids are UUIDs): `hidden(typeId, NO_FIELD)` is true exactly when the type cannot
 * be read at all (as `workflows.check` decides types).
 */
const NO_FIELD = '';

/** A record type (`fieldId` undefined) or field that a workflow names, at a path of its body. */
export interface WorkflowName {
  path: string;
  typeId: string;
  fieldId?: string;
}

/**
 * The names `hiddenNameIssues` judges, in the order of `workflowRefs` (T08ES18b): the trigger's
 * `typeId` (record or button), each `trigger.fields` entry, and each key of a step's `values` on
 * the record type the step writes (a key whose type is not known is left out). With
 * `{ triggerOnly: true }` only the trigger's.
 */
export function workflowNames(body: unknown, opts: { triggerOnly?: boolean } = {}): WorkflowName[] {
  const names: WorkflowName[] = [];
  for (const ref of workflowRefs(body)) {
    if (ref.kind === 'record_type' && ref.path === 'trigger.typeId') {
      names.push({ path: ref.path, typeId: ref.id });
    } else if (ref.kind === 'field' && ref.typeId !== undefined) {
      const named =
        ref.path.startsWith('trigger.fields.') ||
        (opts.triggerOnly !== true && /^steps\.[^.]+\.values\./.test(ref.path));
      if (named) names.push({ path: ref.path, typeId: ref.typeId, fieldId: ref.id });
    }
  }
  return names;
}

/**
 * The names of a workflow hidden from the holder (`hiddenFor`), in the order of `workflowNames`:
 * a record type when the holder cannot read it at all, a field when it is hidden from them.
 */
export function hiddenNames(holder: PublishHolder, body: unknown): WorkflowName[] {
  const hidden = hiddenFor(holder);
  return workflowNames(body).filter((n) => hidden(n.typeId, n.fieldId ?? NO_FIELD));
}

/**
 * The body paths of the names of a workflow hidden from the holder (T08ES18, T08C's open point 2;
 * design 2.26), in the order of `workflowRefs`: the trigger's `typeId` when the holder cannot read
 * that type, each `trigger.fields` entry hidden from them, and each key of a step's `values`
 * hidden from them on the record type the step writes (a key whose type is not known is not
 * judged here). `workflows.check` answers the same names as `missing_ref`, exactly as names that
 * do not exist.
 */
export function hiddenNameIssues(holder: PublishHolder, body: unknown): string[] {
  return hiddenNames(holder, body).map((n) => n.path);
}

/**
 * The names of `body` hidden from the holder (`hiddenNameIssues`) against `schema` that were not
 * hidden against `prevSchema`, each judged with the holder's policy as the store applies it on
 * that schema (`holderIn`): a computed field the body names that a change of the schema made read
 * a field hidden from the holder (T07D merge of main). With the built policy alone a schema change
 * never hides a name.
 */
function newHiddenNames(
  holderIn: (schema: SchemaView) => PublishHolder,
  prevSchema: SchemaView,
  schema: SchemaView,
  body: unknown,
): string[] {
  const was = new Set(hiddenNameIssues(holderIn(prevSchema), body));
  return hiddenNameIssues(holderIn(schema), body).filter((path) => !was.has(path));
}

export interface WorkflowPublishInput {
  /** The acting user's published rights; not read when `staff`. */
  holder: PublishHolder;
  /** Staff (`actor.staffId` set): only the limit applies. */
  staff: boolean;
  /** `workflowsActiveOf(ctx.limits)`. */
  activeLimit: number;
  /** The published stack; null when nothing is published. */
  before: ConfigStack | null;
  /** The stack the write publishes. */
  after: ConfigStack;
}

/** A formula issue of a workflow as the message of `invalid_formula` keeps it. */
const formulaKey = (i: { path: string; code: string; from?: number; to?: number }): string =>
  JSON.stringify([i.path, i.code, i.from ?? null, i.to ?? null]);

/** The hidden-field predicate of one schema: the holder's policy as the store applies it there. */
type HiddenIn = (schema: SchemaView) => (typeId: string, fieldId: string) => boolean;

/**
 * The formula issues `body` has against `schema` that it does not have against `prevSchema`, each
 * with the holder's policy as the store applies it on that schema (`hiddenIn`): the names of an
 * unchanged workflow that a change of the schema (a reference retargeted, a field removed and
 * another added under its key, a computed field that now reads a hidden field) made name
 * something hidden from the holder.
 */
function newFormulaIssues(
  prevSchema: SchemaView,
  schema: SchemaView,
  body: unknown,
  hiddenIn: HiddenIn,
) {
  const was = new Set(
    workflowFormulaIssues(prevSchema, body, { hidden: hiddenIn(prevSchema) }).map(formulaKey),
  );
  return workflowFormulaIssues(schema, body, { hidden: hiddenIn(schema) }).filter(
    (i) => !was.has(formulaKey(i)),
  );
}

/**
 * The issues of a publish or a rollback from `before` to `after` (design 2.25, 2.26, 4.3). Each
 * live, enabled workflow of `after` that the tenant document of `after` holds (it or its service
 * role) is checked when it is not live in `before`, its body differs, or it runs as a role whose
 * grants or rules differ: `run_as_exceeds` when the holder does not hold all of that role or one of
 * its conditions names a field hidden from the holder (the message is the JSON of the
 * `coverIssues`, then the `conditionIssues`), `invalid_formula` when a formula names what the
 * holder cannot see. A checked workflow that runs as the triggering user is `run_as_exceeds` as
 * well when it writes or reads beyond the holder (`triggerWriteIssues`, then `triggerReadIssues`,
 * the message their JSON), and one that runs as a role when it names the person who saved the
 * record of its record trigger and the holder does not read that type on every record
 * (`rolePersonIssues`, after the issues of the role, in the same message); any checked
 * workflow is `missing_ref` when it names a record type or field hidden from the holder
 * (`hiddenNameIssues`, the message the JSON of the body paths). A checked workflow whose service
 * role is a portal role is `missing_ref` at its path `runAs.roleId`, as for a role that does not
 * exist (design part 20, 2.10): each of its runs would end `role_gone`. Per workflow the order is
 * `run_as_exceeds`, `missing_ref`, `invalid_formula`. Such a workflow that is unchanged is still `invalid_formula` when the schema
 * of `after` makes one of its formulas name what the holder cannot see and that of `before` did
 * not: the write changes what the formula means; it is `run_as_exceeds` the same way for a read
 * beyond the holder that the schema of `before` did not give (run as a role: for naming the person
 * who saved the record, as when a field with the key `trigger_user` goes); and it is `missing_ref`
 * for a name that the schema of `after` hides from the holder and that of `before` did not (a
 * computed field it names that now reads a hidden field). So is an
 * unchanged template workflow, unless the template layers alone already give that issue (staff's
 * work). Staff skip all of these. Then, for everyone,
 * `too_many_active` when more workflows of `after` are live and enabled (templates included) than
 * `activeLimit`.
 */
export function workflowPublishIssues(input: WorkflowPublishInput): ConfigIssue[] {
  const { holder, staff, activeLimit, before, after } = input;
  const next = effectiveConfig(after);
  const prev: EffectiveConfig = before === null ? { objects: [] } : effectiveConfig(before);
  const enabled = workflowsOf(next).filter((w) => w.body.enabled === true);
  const issues: ConfigIssue[] = [];
  const exceedsIssue = (
    path: string,
    found: (CoverIssue | TriggerWriteIssue | TriggerReadIssue)[],
  ): void => {
    if (found.length > 0) {
      issues.push({ path, code: 'run_as_exceeds', message: JSON.stringify(found) });
    }
  };
  const missingIssue = (path: string, found: string[]): void => {
    if (found.length > 0)
      issues.push({ path, code: 'missing_ref', message: JSON.stringify(found) });
  };
  const formulaIssue = (path: string, found: { path: string; code: string }[]): void => {
    if (found.length === 0) return;
    issues.push({
      path,
      code: 'invalid_formula',
      message: JSON.stringify(found.map((i) => ({ path: i.path, code: i.code }))),
    });
  };

  if (!staff) {
    const own = entryIds(after.doc);
    const prevWorkflows = byId(prev, 'workflow');
    const nextRoles = byId(next, 'role');
    const prevRoles = byId(prev, 'role');
    const schema = toSchemaView(next);
    const prevSchema = toSchemaView(prev);
    const schemaChanged = !isDeepStrictEqual(prevSchema, schema);
    // The holder's policy as the record store applies it on a schema (permissions.md §3.10): a
    // computed field that reads a field hidden from the holder is hidden from them too, in a
    // formula, in a service role's condition, and in what a run as the triggering user reads or
    // names (`triggerReadIssues`, `hiddenNameIssues`). `coverIssues` keeps the policy as built: the
    // inheritance only adds to `hidden` and adds every computed field to `readonly` on both
    // sides alike, so comparing the built policies decides the same, and comparing effective
    // ones would report the computed fields every writing role has read-only; so does
    // `triggerWriteIssues`, for the same reason (the store drops a value sent for a computed field).
    const effective = new Map<SchemaView, PublishHolder>();
    const seenIn = (s: SchemaView): PublishHolder => {
      let found = effective.get(s);
      if (found === undefined) {
        found = { ...holder, policy: effectivePolicy(holder.policy, s) };
        effective.set(s, found);
      }
      return found;
    };
    const hiddenIn: HiddenIn = (s) => hiddenFor(seenIn(s));
    const hidden = hiddenIn(schema);
    /** The schema of the template layers of `after` alone: staff's work, without the tenant's. */
    let template: { schema: SchemaView; roles: ReadonlyMap<string, LiveRole> } | undefined;
    const prevSide = (): ReadSide => ({
      schema: prevSchema,
      holder: seenIn(prevSchema),
      roles: prevRoles,
    });
    const nextSide = (): ReadSide => ({ schema, holder: seenIn(schema), roles: nextRoles });
    for (const w of enabled) {
      const runAs = w.body.runAs;
      const roleId = runAs?.kind === 'role' ? runAs.roleId : undefined;
      const was = prevWorkflows.get(w.id);
      // A template object the tenant did not change: staff wrote it (design 2.25). Its formulas
      // are still judged when the tenant's part of the schema makes one name what the holder
      // cannot see and `before` did not (a template reference field the tenant retargets): the
      // tenant's write, not staff's, changed what the formula means.
      if (!own.has(w.id) && (roleId === undefined || !own.has(roleId))) {
        if (schemaChanged && was !== undefined && isDeepStrictEqual(was.body, w.body)) {
          if (template === undefined) {
            const alone = effectiveConfig({
              layers: after.layers,
              doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
            });
            template = { schema: toSchemaView(alone), roles: byId(alone, 'role') };
          }
          const templateSchema = template.schema;
          const staffs = new Set(
            workflowFormulaIssues(templateSchema, w.body, {
              hidden: hiddenIn(templateSchema),
            }).map(formulaKey),
          );
          const staffSide = { ...template, holder: seenIn(templateSchema) };
          exceedsIssue(
            `objects.${w.id}`,
            newReadIssues([prevSide(), staffSide], nextSide(), w.body),
          );
          const staffNames = new Set(hiddenNameIssues(seenIn(templateSchema), w.body));
          missingIssue(
            `objects.${w.id}`,
            newHiddenNames(seenIn, prevSchema, schema, w.body).filter((p) => !staffNames.has(p)),
          );
          const found = newFormulaIssues(prevSchema, schema, w.body, hiddenIn).filter(
            (i) => !staffs.has(formulaKey(i)),
          );
          formulaIssue(`objects.${w.id}`, found);
        }
        continue;
      }
      const role = roleId === undefined ? undefined : nextRoles.get(roleId);
      const changed =
        was === undefined ||
        !isDeepStrictEqual(was.body, w.body) ||
        (roleId !== undefined &&
          roleDiffers(prev, next, roleId, { before: () => prevSchema, after: () => schema }));
      const path = `objects.${w.id}`;
      if (!changed) {
        if (schemaChanged) {
          exceedsIssue(path, newReadIssues([prevSide()], nextSide(), w.body));
          missingIssue(path, newHiddenNames(seenIn, prevSchema, schema, w.body));
          formulaIssue(path, newFormulaIssues(prevSchema, schema, w.body, hiddenIn));
        }
        continue;
      }
      // A role no run can act as (a portal role) is judged as one that does not exist.
      const roleUnusable = role !== undefined && !isMemberRole(role.body);
      if (roleId !== undefined) {
        const def = role === undefined || roleUnusable ? undefined : roleDefOf(role, schema);
        exceedsIssue(path, [
          ...(def === undefined ? [] : serviceRoleIssues(holder, schema, def)),
          ...rolePersonIssues(seenIn(schema), schema, w.body, def),
        ]);
      } else if (runAs?.kind === 'trigger') {
        exceedsIssue(path, [
          ...triggerWriteIssues(holder, w.body),
          ...triggerReadIssues(seenIn(schema), schema, w.body),
        ]);
      }
      missingIssue(path, [
        ...hiddenNameIssues(seenIn(schema), w.body),
        ...(roleUnusable ? ['runAs.roleId'] : []),
      ]);
      formulaIssue(path, workflowFormulaIssues(schema, w.body, { hidden }));
    }
  }

  if (enabled.length > activeLimit) {
    issues.push({ path: 'objects', code: 'too_many_active', message: WORKFLOWS_ACTIVE_KEY });
  }
  return issues;
}
