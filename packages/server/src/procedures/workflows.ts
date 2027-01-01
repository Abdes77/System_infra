// `workflows`: a tenant's workflows (docs/design/part-08.md 2.24, 2.26, 4.3). The request path has
// checked the feature `workflows.core` (else NOT_FOUND) and the grant `config.edit.workflows`
// (else FORBIDDEN; `customize` implies it) before a handler runs. `check` gives the workflow editor
// the detail of a body's problems against the caller's draft: the formula and tree issues of
// `workflowFormulaIssues` (step paths, character positions), `run_as_required`,
// `trigger_needs_type` and `missing_ref` at the paths `workflowRefs` gives, and the feature keys
// the body needs that are off. It writes nothing.
//
// The caller's rights are their own in the published configuration (`callerHolder`, the user of
// `actor` and the roles they hold), never `ctx.policy`, which a preview header replaces. A record
// type the caller cannot read and a field hidden from them are taken out of the draft schema
// before anything is checked, so each is answered exactly as one that does not exist: in a
// formula, in `trigger.fields`, in the keys of a step's `values` and as the trigger's type
// (design 2.26), also where the draft moved such a field to a type they read, or rewrote the
// formula that made it hidden (`draftPolicy`, as `formulas.check` asks it; step TUI05S11c). A
// record type that stands only in the draft is known to a holder of `config.edit.data` where the
// feature `builder` is on, and a field that no published version holds only with that feature. A
// template workflow the tenant did not change, and staff's work, are exempt (as publishing exempts
// them): they are checked against the whole draft schema.
//
// The run history and the button (T08ES11; design 2.32, 2.36, 2.40, 4.5). `list`, `runs`,
// `runGet`, `cancel` and `retry` need the same grant as `check`; `start` any member. Every read is
// of the request's tenant (`t.db`). A run's record and its label are given only when the caller's
// record store (`t.store`) reads the record; the person who started a run only by id and name. Who
// started a record trigger's run is who saved the record (its `updatedBy`), so without a readable
// record they are named only to a caller who reads every record of the type (`readsEveryRecord`,
// TUI04S01): else `startedBy` is null; that the run started stays visible. A
// step's stored output can hold what the run's principal read and the caller may not, so
// `runGet` reduces it per step type to identifiers, the branch and the status (`reducedOutput`):
// a record id only when the caller's store reads that record, never a value nor a connector's
// declared output. `cancel` and `retry` are the engine's `cancelRun` and `retryRun`; `start` is
// `startRun` with the request's tenant state, after the checks of 2.36 made with the caller's own
// roles and store in the published configuration (`checkButtonStart` and `startButton`, which the
// assistant uses too, T13BS04A). T08ES15: a preview never starts a run when it
// is read-only (a click in the builder's preview changes nothing: `FORBIDDEN`; a preview as roles
// is read-only, `live` or not), and in a `live` preview the record is read with the clicker's
// published rights, as in every preview (configuration.md §8.3). T08E merge-check L2: such a
// preview retries and cancels nothing either (`FORBIDDEN`, `readOnlyPreview` of `preview-guard.ts`).
import { isDeepStrictEqual } from 'node:util';
import {
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  isMemberRole,
  type LiveObject,
  PERSON_FIELD,
  rolesOf,
  toSchemaView,
  workflowFormulaIssues,
} from '@erp/config';
import { loadConfigInput } from '@erp/config/server';
import { ForbiddenError, type Json, type TenantDb, ValidationError } from '@erp/db';
import { getUserRoleIds } from '@erp/permissions/server';
import { NotFoundError } from '@erp/records';
import { effectivePolicy, type SchemaView } from '@erp/records/model';
import {
  type LocalizedText,
  type WorkflowBody,
  type WorkflowIssue,
  workflowBodySchema,
  workflowFeatureUnits,
  workflowRefs,
} from '@erp/workflow';
import { accessFor, PREVIEW_HEADER, previewOptions } from '../context.ts';
import { type TenantContext, tenantContext } from '../middleware/context.ts';
import { registerShellEntries } from '../shell/registry.ts';
import { NO_APPROVERS_LEFT } from '../workflows/approvals.ts';
import { callerHolder, NOBODY } from '../workflows/caller-holder.ts';
import { draftPolicy } from '../workflows/draft-policy.ts';
import { workflowLimitsOf } from '../workflows/limits.ts';
import { publishedConfig } from '../workflows/principal.ts';
import { hiddenFor, type PublishHolder, readsEveryRecord } from '../workflows/publish-check.ts';
import { textIn } from '../workflows/render.ts';
import {
  cancelRun,
  isStartable,
  RUN_COLUMNS,
  type RunRow,
  retryRun,
  runRowOf,
  STEP_RUN_COLUMNS,
  type StepRunRow,
  startRun,
  stepRunRowOf,
} from '../workflows/runs.ts';
import { dayUsage, monthUsage } from '../workflows/usage.ts';
import { localeOf, namesOf, readableRecords, workflowNames } from './approvals.ts';
import { impl } from './base.ts';
import { draftWithLayers } from './builder.ts';
import { readOnlyPreview } from './preview-guard.ts';

registerShellEntries({
  key: 'workflows',
  place: 'settings',
  labelKey: 'workflows:menu',
  opens: { route: '/settings/workflows' },
  feature: 'workflows.core',
  right: 'config.edit.workflows',
  order: 96,
  icon: 'workflow',
  soldApart: { aboutKey: 'workflows:about' },
});

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Hidden = (typeId: string, fieldId: string) => boolean;

/**
 * Not a field id (ids are UUIDs): `hidden(typeId, NO_FIELD)` is true exactly when the type cannot
 * be read at all, so the one predicate of 2.26 decides types as well as fields.
 */
const NO_FIELD = '';

/** The draft schema without the types `hidden` makes unreadable and the fields it hides. */
export function visibleSchema(schema: SchemaView, hidden: Hidden): SchemaView {
  const types = schema.types
    .filter((t) => !hidden(t.id, NO_FIELD))
    .map((t) => {
      const fields = t.fields.filter((f) => !hidden(t.id, f.id));
      const { labelFieldId, ...rest } = t;
      return labelFieldId !== undefined && fields.some((f) => f.id === labelFieldId)
        ? { ...rest, labelFieldId, fields }
        : { ...rest, fields };
    });
  return { types };
}

/** Path, then code, then `from` (an issue without `from` first); code-unit order. */
function compareIssues(a: WorkflowIssue, b: WorkflowIssue): number {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.code !== b.code) return a.code < b.code ? -1 : 1;
  return (a.from ?? -1) - (b.from ?? -1);
}

/** The ids of the entries of a tenant document (whole bodies, patches and tombstones alike). */
function entryIds(doc: unknown): Set<string> {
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
 * Whether `body` is the unchanged template workflow `id` of the draft: live, held by no entry of
 * the tenant's document (nor its service role), with this very body. Publishing does not check
 * such a workflow against its publisher's rights (design 2.25, 2.26); neither does `check`.
 */
function unchangedTemplate(
  draft: ConfigStack,
  effective: EffectiveConfig,
  id: string,
  body: unknown,
) {
  const live = effective.objects.find(
    (o): o is LiveObject<'workflow'> => o.kind === 'workflow' && o.id === id,
  );
  if (live === undefined) return false;
  const own = entryIds(draft.doc);
  const runAs = live.body.runAs;
  const roleId = runAs?.kind === 'role' ? runAs.roleId : undefined;
  if (own.has(id) || (roleId !== undefined && own.has(roleId))) return false;
  return isDeepStrictEqual(live.body, body);
}

export interface WorkflowCheckInput {
  /** The workflow being edited; an id the draft does not hold is a new workflow. */
  id: string;
  body: unknown;
  /** The stack of the caller's draft (the published one when no draft is open). */
  draft: ConfigStack;
  /**
   * The caller's rights in the published configuration, their policy as `draftPolicy` gives it for
   * this draft; null for staff (`actor.staffId` set), whose work publishing does not check against
   * rights either (design 2.25).
   */
  holder: PublishHolder | null;
  /** The feature keys that are on for the tenant. */
  features: readonly string[];
}

/**
 * The answer of `workflows.check` (design 2.24, 2.26, 4.3). Pure: no I/O.
 * - `issues`: `workflowFormulaIssues` of the visible draft schema with `hidden`, then, for a body
 *   of a valid shape, `run_as_required` at `runAs` (a schedule or webhook trigger that does not
 *   run as a role), `trigger_needs_type` at `trigger.typeId` (a record trigger on a type that is
 *   not in the visible schema), and `missing_ref` at each path of `workflowRefs` whose record
 *   type, field or role is not in the visible draft (users and connections are tenant data). A
 *   portal role is answered as a role that does not exist (design part 20, 2.10): no member holds
 *   one and no run acts as one.
 *   Sorted by path, code, then `from`.
 * - `features`: the keys of `workflowFeatureUnits(body)` that are not in `features`, sorted.
 */
export function workflowCheck(input: WorkflowCheckInput): {
  issues: WorkflowIssue[];
  features: string[];
} {
  const { id, body, draft, holder, features } = input;
  const effective = effectiveConfig(draft);
  const whole = toSchemaView(effective);
  const exempt = holder === null || unchangedTemplate(draft, effective, id, body);
  // The holder's policy as the record store and the publish check apply it on this schema
  // (permissions.md §3.10): a computed field over a field hidden from the holder is hidden too.
  const seen = holder ?? NOBODY;
  const hidden = hiddenFor({ policy: effectivePolicy(seen.policy, whole) });
  const schema = exempt ? whole : visibleSchema(whole, hidden);
  const issues: WorkflowIssue[] = workflowFormulaIssues(schema, body, exempt ? {} : { hidden });

  const parsed = workflowBodySchema.safeParse(body);
  if (parsed.success) {
    const { trigger, runAs } = parsed.data;
    const types = new Map(schema.types.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
    const roles = new Set(
      effective.objects.flatMap((o) => (o.kind === 'role' && isMemberRole(o.body) ? [o.id] : [])),
    );
    if ((trigger.kind === 'schedule' || trigger.kind === 'webhook') && runAs.kind !== 'role') {
      issues.push({ path: 'runAs', code: 'run_as_required' });
    }
    if (trigger.kind === 'record' && !types.has(trigger.typeId)) {
      issues.push({ path: 'trigger.typeId', code: 'trigger_needs_type' });
    }
    for (const ref of workflowRefs(body)) {
      let known = true;
      switch (ref.kind) {
        case 'record_type':
          known = types.has(ref.id);
          break;
        case 'field':
          known =
            ref.typeId === undefined
              ? [...types.values()].some((fields) => fields.has(ref.id))
              : types.get(ref.typeId)?.has(ref.id) === true;
          break;
        case 'role':
          known = roles.has(ref.id);
          break;
        case 'user':
        case 'connection':
          break;
      }
      if (!known) issues.push({ path: ref.path, code: 'missing_ref' });
    }
  }

  const on = new Set(features);
  return {
    issues: issues.sort(compareIssues),
    features: workflowFeatureUnits(body)
      .filter((key) => !on.has(key))
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** The statuses of a run that is not over. */
const OPEN_STATUSES = ['running', 'waiting', 'paused'] as const;
const RUNS_DEFAULT = 20;
const RUNS_MAX = 50;
/** `started_at::text` as Postgres writes a `timestamptz`. */
const STARTED_KEY = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;
/** The decisions of an approval step's output. */
const DECISIONS = new Set(['approved', 'rejected']);
/** The status an email step writes (`sent`, `none`, a refusal's status): a short code. */
const STATUS_CODE = /^[a-z_]{1,40}$/;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

type Output = Record<string, string | number | boolean>;
type DefinedStep = { id: string; type: string; name?: LocalizedText } & Record<string, unknown>;

/**
 * The contract's error for a refusal of the engine (`NotFoundError`, `ValidationError`); anything
 * else is thrown as it is. Shared by the procedures of `workflows` and `workflowHooks`.
 */
export async function guarded<T>(errors: unknown, fn: () => Promise<T>): Promise<T> {
  const raise = errors as Raise;
  try {
    return await fn();
  } catch (error) {
    if (error instanceof NotFoundError) throw raise.NOT_FOUND?.() ?? error;
    if (error instanceof ValidationError) {
      throw raise.VALIDATION?.({ data: { issues: error.issues } }) ?? error;
    }
    throw error;
  }
}

function encodeCursor(startedKey: string, id: string): string {
  return Buffer.from(JSON.stringify([startedKey, id]), 'utf8').toString('base64url');
}

/** The `[started_at, id]` of an opaque cursor of `runs`; `ValidationError` for anything else. */
function decodeCursor(cursor: string): [string, string] {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (
      Array.isArray(parsed) &&
      parsed.length === 2 &&
      typeof parsed[0] === 'string' &&
      STARTED_KEY.test(parsed[0]) &&
      typeof parsed[1] === 'string' &&
      UUID.test(parsed[1])
    ) {
      return [parsed[0], parsed[1]];
    }
  } catch {
    // fall through
  }
  throw new ValidationError([{ path: 'cursor', code: 'invalid' }]);
}

/** The names, in `lang`, of the definitions of `runs`: `workflowId/hash` to the name. */
async function definitionNames(
  db: TenantDb,
  runs: readonly RunRow[],
  lang: string,
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (runs.length === 0) return out;
  const rows = await db.read((tx) =>
    tx.query<{ workflow_id: string; hash: string; name: unknown }>(
      `select workflow_id::text as workflow_id, hash, body -> 'name' as name
         from tenant.workflow_definitions
        where tenant_id = $1::uuid and workflow_id = any($2::uuid[]) and hash = any($3::text[])`,
      [
        tx.tenantId,
        [...new Set(runs.map((r) => r.workflowId))],
        [...new Set(runs.map((r) => r.defHash))],
      ],
    ),
  );
  for (const r of rows) {
    if (typeof r.name === 'object' && r.name !== null) {
      out.set(`${r.workflow_id}/${r.hash}`, textIn(r.name as LocalizedText, lang));
    }
  }
  return out;
}

/** The runs as the caller sees them, in their order (design 4.5 `RunItem`). */
async function runItems(t: TenantContext, runs: readonly RunRow[]) {
  if (runs.length === 0) return [];
  const lang = await localeOf(t);
  const records = await readableRecords(t.store, runs);
  const labelOf = (r: RunRow): string | undefined =>
    r.typeId !== null && r.recordId !== null ? records.get(`${r.typeId}/${r.recordId}`) : undefined;
  const readsEvery = readsEveryRecord({ policy: t.policy });
  /** The person of the run, null when naming them would tell who saved a record out of reach. */
  const starterOf = (r: RunRow): string | null => {
    if (r.triggerKind !== 'record' || labelOf(r) !== undefined) return r.startedBy;
    return r.typeId !== null && readsEvery(r.typeId, PERSON_FIELD) ? r.startedBy : null;
  };
  const people = await namesOf(
    t.tenant.id,
    runs.flatMap((r) => starterOf(r) ?? []),
  );
  const published = await workflowNames(t.tenant.id, lang);
  const defined = await definitionNames(
    t.db,
    runs.filter((r) => !published.has(r.workflowId)),
    lang,
  );
  return runs.map((r) => {
    const label = labelOf(r);
    const starter = starterOf(r);
    return {
      id: r.id,
      workflowId: r.workflowId,
      workflowName:
        published.get(r.workflowId) ?? defined.get(`${r.workflowId}/${r.defHash}`) ?? '',
      triggerKind: r.triggerKind,
      status: r.status,
      depth: r.depth,
      startedAt: r.startedAt.toISOString(),
      finishedAt: iso(r.finishedAt),
      errorCode: r.errorCode,
      errorStep: r.errorStepId,
      record:
        label !== undefined && r.typeId !== null && r.recordId !== null
          ? { typeId: r.typeId, recordId: r.recordId, label }
          : null,
      startedBy: starter ? { id: starter, name: people.get(starter) ?? '' } : null,
    };
  });
}

/**
 * The record type of the `recordId` a record step writes into its output: a `createRecord`'s
 * `typeId`; for an `updateRecord`, the run's record type (target `trigger`), the formula target's
 * `typeId`, or the `typeId` of the `createRecord` that saved the variable it names.
 */
export function recordTypeOfStep(
  step: DefinedStep,
  steps: readonly DefinedStep[],
  run: Pick<RunRow, 'typeId'>,
): string | null {
  if (step.type === 'createRecord') return typeof step.typeId === 'string' ? step.typeId : null;
  if (step.type !== 'updateRecord') return null;
  const target = step.target as { kind?: unknown; typeId?: unknown; name?: unknown } | undefined;
  if (target?.kind === 'trigger') return run.typeId;
  if (target?.kind === 'formula') return typeof target.typeId === 'string' ? target.typeId : null;
  if (target?.kind === 'var') {
    const saver = steps.find((s) => s.type === 'createRecord' && s.saveAs === target.name);
    return typeof saver?.typeId === 'string' ? saver.typeId : null;
  }
  return null;
}

/**
 * A step's stored output reduced, by the step's type, to what any holder of the grant may see:
 * `branch` (condition), `approvalId`, `decision` and why nobody made it, `reason` (approval), `recordId` when `readable` says
 * the caller's store reads it and `skipped` (record steps), the `email` status, a call's HTTP
 * `status`, `waited`. A member another step type writes, a value of a record, a connector's
 * declared outputs and anything of an unexpected shape are left out. Pure.
 */
export function reducedOutput(
  type: string,
  output: Readonly<Record<string, Json>>,
  readable: (recordId: string) => boolean,
): Output {
  const out: Output = {};
  const own = (key: string): Json | undefined =>
    Object.hasOwn(output, key) ? output[key] : undefined;
  const bool = (key: string) => {
    const v = own(key);
    if (typeof v === 'boolean') out[key] = v;
  };
  switch (type) {
    case 'condition': {
      const v = own('branch');
      if (v === 'then' || v === 'else') out.branch = v;
      break;
    }
    case 'approval': {
      const id = own('approvalId');
      if (typeof id === 'string' && UUID.test(id)) out.approvalId = id;
      const decision = own('decision');
      if (typeof decision === 'string' && DECISIONS.has(decision)) out.decision = decision;
      if (own('reason') === NO_APPROVERS_LEFT) out.reason = NO_APPROVERS_LEFT;
      break;
    }
    case 'createRecord':
    case 'updateRecord': {
      const id = own('recordId');
      if (typeof id === 'string' && UUID.test(id) && readable(id)) out.recordId = id;
      bool('skipped');
      break;
    }
    case 'email': {
      const v = own('email');
      if (typeof v === 'string' && STATUS_CODE.test(v)) out.email = v;
      break;
    }
    case 'callConnector': {
      const v = own('status');
      if (typeof v === 'number' && Number.isInteger(v)) out.status = v;
      break;
    }
    case 'wait':
      bool('waited');
      break;
  }
  return out;
}

/** The run `runId` of the request's tenant with its step runs and its definition's steps. */
async function runWithSteps(db: TenantDb, runId: string) {
  return db.read(async (tx) => {
    const [row] = await tx.query(
      `select ${RUN_COLUMNS} from tenant.workflow_runs where tenant_id = $1::uuid and id = $2::uuid`,
      [tx.tenantId, runId],
    );
    if (!row) return null;
    const run = runRowOf(row);
    const steps = (
      await tx.query(
        `select ${STEP_RUN_COLUMNS} from tenant.workflow_step_runs
          where tenant_id = $1::uuid and run_id = $2::uuid order by seq, id`,
        [tx.tenantId, run.id],
      )
    ).map(stepRunRowOf);
    const [def] = await tx.query<{ body: unknown }>(
      `select body from tenant.workflow_definitions
        where tenant_id = $1::uuid and workflow_id = $2::uuid and hash = $3`,
      [tx.tenantId, run.workflowId, run.defHash],
    );
    const defined = (def?.body as { steps?: unknown } | undefined)?.steps;
    const bodySteps = Array.isArray(defined)
      ? (defined.filter(
          (s) => typeof s === 'object' && s !== null && typeof s.id === 'string',
        ) as DefinedStep[])
      : [];
    return { run, steps, bodySteps };
  });
}

/** The steps of `runGet`: names and types from the definition, outputs reduced for the caller. */
async function stepItems(
  t: TenantContext,
  run: RunRow,
  steps: readonly StepRunRow[],
  bodySteps: readonly DefinedStep[],
  lang: string,
) {
  const byId = new Map(bodySteps.map((s) => [s.id, s]));
  const wanted: { typeId: string; recordId: string }[] = [];
  for (const sr of steps) {
    const step = byId.get(sr.stepId);
    const recordId = Object.hasOwn(sr.output, 'recordId') ? sr.output.recordId : undefined;
    if (!step || typeof recordId !== 'string' || !UUID.test(recordId)) continue;
    const typeId = recordTypeOfStep(step, bodySteps, run);
    if (typeId !== null && UUID.test(typeId)) wanted.push({ typeId, recordId });
  }
  const readable = await readableRecords(t.store, wanted);
  return steps.map((sr) => {
    const step = byId.get(sr.stepId);
    const typeId = step ? recordTypeOfStep(step, bodySteps, run) : null;
    const name = step?.name;
    return {
      id: sr.id,
      stepId: sr.stepId,
      name: typeof name === 'object' && name !== null ? textIn(name, lang) : '',
      type: step?.type ?? '',
      status: sr.status,
      startedAt: iso(sr.startedAt),
      finishedAt: iso(sr.finishedAt),
      errorCode: sr.errorCode,
      waitUntil: iso(sr.wakeAt),
      output: step
        ? reducedOutput(step.type, sr.output, (id) =>
            typeId === null ? false : readable.has(`${typeId}/${id}`),
          )
        : {},
    };
  });
}

// ---------- the start of a button workflow (T13BS04A) ----------
// What `workflows.start` does, as functions: the assistant's proposal of a start calls them too.
// None of them checks the feature `workflows.core`: the request path does it for the procedure, and
// every other caller checks it itself.

/** Why a button workflow is not started. */
export type ButtonRefusal = 'not_found' | 'forbidden' | 'command_used' | 'limit_runs' | 'read_only';

/** A refused start; `workflows.start` answers it as its error of the contract. */
export class ButtonStartError extends Error {
  constructor(readonly refusal: ButtonRefusal) {
    super(`the button workflow was not started: ${refusal}`);
    this.name = 'ButtonStartError';
  }
}

export type ButtonBody = WorkflowBody & {
  trigger: Extract<WorkflowBody['trigger'], { kind: 'button' }>;
};

/**
 * The conditions of a start that do not depend on the record, for the objects of the published
 * configuration: the workflow is an enabled button workflow with every feature it needs on and the
 * person holds one of the trigger's roles (else `not_found`: whether a workflow of another role is
 * there is not told), and then the request is no preview that changes nothing (else `forbidden`;
 * T08ES15: a preview as roles is read-only whatever `x-config-preview` says, configuration.md §8.3).
 * The roles are the person's own in the published
 * configuration, never a preview's, as a member holds them: a portal role's id among the assigned
 * ones opens nothing (`rolesOf`). They are read when a workflow first asks for them, once.
 * `features: false` leaves the features out (`namedButtons`: what may be named, not started).
 */
function buttonConditions(
  t: TenantContext,
  effective: EffectiveConfig | undefined,
  { features = true } = {},
) {
  const on = new Set(t.features);
  const noChange = readOnlyPreview(t);
  let held: Promise<Set<string>> | undefined;
  const heldRoles = () => {
    held ??= getUserRoleIds(t.db, t.user.id).then(
      (ids) => new Set(effective ? rolesOf(effective, ids).map((role) => role.id) : []),
    );
    return held;
  };
  return async (
    found: LiveObject | undefined,
  ): Promise<{ body: ButtonBody } | { refusal: 'not_found' | 'forbidden' }> => {
    if (found?.kind !== 'workflow') return { refusal: 'not_found' };
    const body = found.body;
    if (!isStartable(body, 'button')) return { refusal: 'not_found' };
    if (features && !workflowFeatureUnits(body).every((key) => on.has(key))) {
      return { refusal: 'not_found' };
    }
    const { roles } = body.trigger;
    if (roles !== undefined && roles.length > 0) {
      const mine = await heldRoles();
      if (!roles.some((roleId) => mine.has(roleId))) return { refusal: 'not_found' };
    }
    if (noChange) return { refusal: 'forbidden' };
    return { body };
  };
}

/**
 * The person's store, policy and schema in the **published** configuration: the request's own
 * unless the request is a preview, whose store may be read-only or narrowed to the roles it names
 * (T08ES15). The roles are read now, as the trigger's role check reads them.
 */
async function publishedAccess(
  t: TenantContext,
): Promise<Pick<TenantContext, 'store' | 'policy' | 'schema'>> {
  if (previewOptions(t.headers.get(PREVIEW_HEADER), t.features, t.grants) === null) return t;
  const roles = { get: getUserRoleIds, clear: () => {} };
  return accessFor(
    {
      tenantId: t.tenant.id,
      user: { id: t.user.id },
      features: t.features,
      db: t.db,
      actor: t.actor,
    },
    { roles },
  );
}

/** The run of `workflowId` a button click `commandId` started, and who started it; else null. */
async function clickedRun(db: TenantDb, workflowId: string, commandId: string) {
  const [row] = await db.read((tx) =>
    tx.query<{ id: string; started_by: string | null }>(
      `select id::text as id, started_by::text as started_by from tenant.workflow_runs
        where tenant_id = $1::uuid and workflow_id = $2::uuid and trigger_key = $3`,
      [tx.tenantId, workflowId, `btn:${commandId}`],
    ),
  );
  return row ?? null;
}

/**
 * The checks of a start that need no write, in the order of `workflows.start`; it starts no run.
 * Throws `ButtonStartError` with `not_found` or `forbidden`. The month's limit is not among them
 * (`monthRunsUsedUp`). `typeId` is the trigger's own type, whether or not the person may read it.
 */
export async function checkButtonStart(
  t: TenantContext,
  input: { workflowId: string; recordId?: string | undefined },
): Promise<{ body: WorkflowBody; typeId: string | null }> {
  const published = await publishedConfig(t.tenant.id);
  const checked = await buttonConditions(
    t,
    published?.effective,
  )(published?.effective.objects.find((o) => o.kind === 'workflow' && o.id === input.workflowId));
  if ('refusal' in checked) throw new ButtonStartError(checked.refusal);
  const { body } = checked;
  const { typeId } = body.trigger;
  if (input.recordId !== undefined) {
    // The person must read the record (also for a run as a service role), of the trigger's type,
    // with their published rights.
    if (typeId === undefined) throw new ButtonStartError('forbidden');
    let readable = false;
    try {
      const { store } = await publishedAccess(t);
      readable = (await store.get(typeId, input.recordId)) !== null;
    } catch (error) {
      // A type unknown to the person's schema, or one they may not read at all: not readable.
      if (!(error instanceof NotFoundError || error instanceof ForbiddenError)) throw error;
    }
    if (!readable) throw new ButtonStartError('forbidden');
  }
  return { body, typeId: typeId ?? null };
}

/** The run a click with this command id started, for the person who clicked; else null. */
export async function startedRun(
  t: TenantContext,
  workflowId: string,
  commandId: string,
): Promise<{ runId: string } | null> {
  const run = await clickedRun(t.db, workflowId, commandId);
  return run !== null && run.started_by === t.user.id ? { runId: run.id } : null;
}

/**
 * `checkButtonStart`, then the start. The same command id again answers the same run, also when the
 * month's runs are used up since; another person's is refused with `command_used`. Whether the
 * month has a run left is decided by `startRun` alone, under its lock (`limit_runs`).
 */
export async function startButton(
  t: TenantContext,
  input: { workflowId: string; recordId?: string | undefined; commandId: string },
): Promise<{ runId: string }> {
  await checkButtonStart(t, input);
  /** The run this click already started: its id for the same person; else refused. */
  const repeated = async (): Promise<{ runId: string } | null> => {
    const run = await clickedRun(t.db, input.workflowId, input.commandId);
    if (!run) return null;
    if (run.started_by !== t.user.id) throw new ButtonStartError('command_used');
    return { runId: run.id };
  };
  const before = await repeated();
  if (before) return before;
  const result = await startRun(
    t.db,
    null,
    {
      workflowId: input.workflowId,
      trigger: {
        kind: 'button',
        commandId: input.commandId,
        ...(input.recordId !== undefined ? { recordId: input.recordId } : {}),
      },
      startedBy: t.user.id,
      // A button pressed in a support session: the run writes with the staff id too.
      startedByStaff: t.actor.staffId ?? null,
      depth: 1,
    },
    // The tenant's state as this request read it: its features, limits and billing stage.
    { runtime: { get: async () => t.runtime } },
  );
  if ('runId' in result) return { runId: result.runId };
  switch (result.skipped) {
    case 'limit':
      throw new ButtonStartError('limit_runs');
    case 'duplicate': {
      const after = await repeated();
      if (after) return after;
      throw new ButtonStartError('command_used');
    }
    case 'read_only':
      throw new ButtonStartError('read_only');
    default:
      throw new ButtonStartError('not_found');
  }
}

/**
 * Whether the month's runs are used up: `monthUsage` against `workflowLimitsOf(t.limits)`, without
 * the lock. Only to say so before a start is proposed; `startButton` does not ask it.
 */
export async function monthRunsUsedUp(t: TenantContext): Promise<boolean> {
  const { runs } = await t.db.read((tx) => monthUsage(tx));
  return runs >= workflowLimitsOf(t.limits).runsPerMonth;
}

/** The most button workflows `startableButtons` gives. */
const BUTTONS_MAX = 50;

/**
 * The button workflows this person may start, by name; with `typeId` only those on that type. At
 * most 50. `checkButtonStart` passes for each of them (without a record). `typeId` is null for a
 * workflow without a type and for one on a type the person may not read, which the narrowing by
 * type leaves out as well, so neither says that such a type has a workflow.
 */
export async function startableButtons(
  t: TenantContext,
  typeId?: string,
): Promise<{ id: string; name: string; typeId: string | null }[]> {
  const published = await publishedConfig(t.tenant.id);
  const check = buttonConditions(t, published?.effective);
  const found: { id: string; body: ButtonBody }[] = [];
  for (const o of published?.effective.objects ?? []) {
    const checked = await check(o);
    if ('body' in checked) found.push({ id: o.id, body: checked.body });
  }
  if (found.length === 0) return [];
  const { policy, schema } = await publishedAccess(t);
  const hidden = hiddenFor({ policy });
  const types = new Set(schema.types.map((x) => x.id).filter((id) => !hidden(id, NO_FIELD)));
  const lang = await localeOf(t);
  return found
    .map(({ id, body }) => {
      const on = body.trigger.typeId;
      return {
        id,
        name: textIn(body.name, lang),
        typeId: on !== undefined && types.has(on) ? on : null,
      };
    })
    .filter((button) => typeId === undefined || button.typeId === typeId)
    .sort((a, b) => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : 1))
    .slice(0, BUTTONS_MAX);
}

/**
 * Of the workflows `ids`, those whose name this person may be told, by id with the published body:
 * the enabled button workflows whose roles the person holds, as `startableButtons` lists them. One
 * that is gone, off, no button workflow or another role's is not in it, so nothing of it is told.
 * The tenant's features do not count here: a start that was proposed or made keeps its name when
 * the tenant loses a feature, which is no secret of another role.
 */
export async function namedButtons(
  t: TenantContext,
  ids: ReadonlySet<string>,
): Promise<Map<string, ButtonBody>> {
  const found = new Map<string, ButtonBody>();
  if (ids.size === 0) return found;
  const published = await publishedConfig(t.tenant.id);
  const check = buttonConditions(t, published?.effective, { features: false });
  for (const o of published?.effective.objects ?? []) {
    if (!ids.has(o.id)) continue;
    const checked = await check(o);
    if ('body' in checked) found.set(o.id, checked.body);
  }
  return found;
}

/**
 * The caller's rights for a check of `draft`, asked for as `formulas.check` does: a field the
 * published configuration hides from them stays hidden wherever the draft has it (`draftPolicy`).
 * Null for staff.
 */
async function draftHolder(t: TenantContext, draft: ConfigStack): Promise<PublishHolder | null> {
  const holder = await callerHolder(t);
  if (holder === null) return null;
  // Kept per version by the loader, so this and the read of `callerHolder` give one object.
  const published = await loadConfigInput(t.db.tenantId);
  const policy = draftPolicy(published, toSchemaView(effectiveConfig(draft)), holder, {
    // Who reads the draft in the builder knows the record types that stand only in it.
    builder: t.features.includes('builder'),
    // A version published since the request began could make what the draft had taken from the
    // published configuration look like something that was never in it.
    settled: published.version === t.configVersion,
  });
  return { ...holder, policy };
}

export const workflows = {
  // Reads the draft through the caller's tenant handle and the published stack of the same
  // tenant; nothing of another tenant is read, whatever ids the body or `id` carry.
  check: impl.workflows.check.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const found = await draftWithLayers(t.db);
    if (!found) throw (errors as unknown as Raise).NOT_FOUND?.();
    const draft: ConfigStack = { layers: found.layers, doc: found.draft.doc };
    const holder = await draftHolder(t, draft);
    return workflowCheck({
      id: input.id,
      body: input.body,
      draft,
      holder,
      features: t.features,
    });
  }),

  list: impl.workflows.list.handler(async ({ context }) => {
    const t = tenantContext(context);
    const lang = await localeOf(t);
    const published = await publishedConfig(t.tenant.id);
    const live = (published?.effective.objects ?? []).filter((o) => o.kind === 'workflow');
    const ids = live.map((o) => o.id);
    const { counts, month, today } = await t.db.read(async (tx) => {
      const rows = await tx.query<{ id: string; runs7d: number; failed7d: number; open: number }>(
        `select workflow_id::text as id,
                count(*) filter (where started_at >= now() - interval '7 days')::int as runs7d,
                count(*) filter (where started_at >= now() - interval '7 days'
                                   and status = 'failed')::int as failed7d,
                count(*) filter (where status = any($3::text[]))::int as open
           from tenant.workflow_runs
          where tenant_id = $1::uuid and workflow_id = any($2::uuid[])
            and (started_at >= now() - interval '7 days' or status = any($3::text[]))
          group by workflow_id`,
        [tx.tenantId, ids, OPEN_STATUSES],
      );
      return {
        counts: new Map(rows.map((r) => [r.id, r])),
        month: await monthUsage(tx),
        today: await dayUsage(tx),
      };
    });
    const items = live.map((o) => {
      const body = o.body as WorkflowBody;
      const c = counts.get(o.id);
      return {
        id: o.id,
        key: o.key,
        name: textIn(body.name, lang),
        triggerKind: body.trigger.kind,
        enabled: body.enabled === true,
        runs7d: Number(c?.runs7d ?? 0),
        failed7d: Number(c?.failed7d ?? 0),
        open: Number(c?.open ?? 0),
      };
    });
    items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const limits = workflowLimitsOf(t.limits);
    return {
      items,
      usage: {
        month: {
          runs: month.runs,
          calls: month.calls,
          skippedLimit: month.skippedLimit,
          skippedChain: month.skippedChain,
        },
        today: { emails: today.emails },
        limits: { ...limits },
      },
    };
  }),

  runs: impl.workflows.runs.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      const limit = Math.min(Math.max(input.limit ?? RUNS_DEFAULT, 1), RUNS_MAX);
      const after = input.cursor ? decodeCursor(input.cursor) : null;
      const rows = await t.db.read((tx) =>
        tx.query(
          `select ${RUN_COLUMNS}, started_at::text as started_key from tenant.workflow_runs
            where tenant_id = $1::uuid
              and ($2::uuid is null or workflow_id = $2::uuid)
              and ($3::text is null or status = $3::text)
              and ($4::timestamptz is null or started_at < $4::timestamptz
                   or (started_at = $4::timestamptz and id > $5::uuid))
            order by started_at desc, id
            limit $6::int`,
          [
            tx.tenantId,
            input.workflowId ?? null,
            input.status ?? null,
            after?.[0] ?? null,
            after?.[1] ?? null,
            limit + 1,
          ],
        ),
      );
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: await runItems(t, page.map(runRowOf)),
        nextCursor:
          rows.length > limit && last
            ? encodeCursor(last.started_key as string, last.id as string)
            : null,
      };
    }),
  ),

  runGet: impl.workflows.runGet.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const found = await runWithSteps(t.db, input.runId);
    if (!found) throw (errors as unknown as Raise).NOT_FOUND?.();
    const [run] = await runItems(t, [found.run]);
    const lang = await localeOf(t);
    return {
      run: run as NonNullable<typeof run>,
      steps: await stepItems(t, found.run, found.steps, found.bodySteps, lang),
    };
  }),

  cancel: impl.workflows.cancel.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      // A preview that may change nothing cancels nothing (T08E merge-check L2).
      if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
      /** Cancels one run: 1, or 0 for a run that is already over. */
      const one = async (runId: string): Promise<number> => {
        try {
          await cancelRun(t.db, t.actor, runId);
          return 1;
        } catch (error) {
          if (error instanceof ValidationError && error.issues.some((i) => i.code === 'not_open')) {
            return 0;
          }
          throw error;
        }
      };
      if ('runId' in input) return { cancelled: await one(input.runId) };
      const open = await t.db.read((tx) =>
        tx.query<{ id: string }>(
          `select id::text as id from tenant.workflow_runs
            where tenant_id = $1::uuid and workflow_id = $2::uuid and status = any($3::text[])
            order by started_at, id`,
          [tx.tenantId, input.workflowId, OPEN_STATUSES],
        ),
      );
      let cancelled = 0;
      for (const { id } of open) {
        try {
          cancelled += await one(id);
        } catch (error) {
          // A run removed meanwhile is not cancelled by this call.
          if (!(error instanceof NotFoundError)) throw error;
        }
      }
      return { cancelled };
    }),
  ),

  retry: impl.workflows.retry.handler(({ input, context, errors }) =>
    guarded(errors, async () => {
      const t = tenantContext(context);
      // A preview that may change nothing retries nothing (T08E merge-check L2).
      if (readOnlyPreview(t)) throw (errors as unknown as Raise).FORBIDDEN?.();
      await retryRun(t.db, t.actor, input.runId);
      return { ok: true as const };
    }),
  ),

  start: impl.workflows.start.handler(async ({ input, context, errors }) => {
    const raise = errors as unknown as Raise;
    try {
      return await startButton(tenantContext(context), input);
    } catch (error) {
      if (!(error instanceof ButtonStartError)) throw error;
      switch (error.refusal) {
        case 'limit_runs':
          throw raise.VALIDATION?.({
            data: { issues: [{ path: 'workflowId', code: 'limit_runs' }] },
          });
        case 'command_used':
          throw raise.CONFLICT?.({ data: { reason: 'command_used' } });
        case 'read_only':
          throw raise.TENANT_READ_ONLY?.();
        case 'forbidden':
          throw raise.FORBIDDEN?.();
        case 'not_found':
          throw raise.NOT_FOUND?.();
      }
    }
  }),
};
