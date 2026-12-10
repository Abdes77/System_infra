// `workflows`: a tenant's workflows (docs/design/part-08.md 2.24, 2.26, 4.3). The request path has
// checked the feature `workflows.core` (else NOT_FOUND) and the grant `config.edit.workflows`
// (else FORBIDDEN; `customize` implies it) before a handler runs. `check` gives the workflow editor
// the detail of a body's problems against the caller's draft: the formula and tree issues of
// `workflowFormulaIssues` (step paths, character positions), `run_as_required`,
// `trigger_needs_type` and `missing_ref` at the paths `workflowRefs` gives, and the feature keys
// the body needs that are off. It writes nothing.
//
// The caller's rights are their own in the published configuration (`publishedHolder`, the user of
// `actor` and the roles they hold), never `ctx.policy`, which a preview header replaces. A record
// type the caller cannot read and a field hidden from them are taken out of the draft schema
// before anything is checked, so each is answered exactly as one that does not exist: in a
// formula, in `trigger.fields`, in the keys of a step's `values` and as the trigger's type
// (design 2.26). A template workflow the tenant did not change, and staff's work, are exempt (as
// publishing exempts them): they are checked against the whole draft schema.
import { isDeepStrictEqual } from 'node:util';
import {
  type ConfigStack,
  type EffectiveConfig,
  effectiveConfig,
  type LiveObject,
  toSchemaView,
  workflowFormulaIssues,
} from '@erp/config';
import { holderAttributes, loadConfigInput } from '@erp/config/server';
import { grantsOf } from '@erp/permissions';
import { getUserRoleIds } from '@erp/permissions/server';
import type { SchemaView } from '@erp/records/model';
import {
  type WorkflowIssue,
  workflowBodySchema,
  workflowFeatureUnits,
  workflowRefs,
} from '@erp/workflow';
import { tenantContext } from '../middleware/context.ts';
import { hiddenFor, type PublishHolder, publishedHolder } from '../workflows/publish-check.ts';
import { impl } from './base.ts';
import { draftWithLayers } from './builder.ts';

type Raise = Record<string, (options?: { data?: unknown }) => Error>;
type Hidden = (typeId: string, fieldId: string) => boolean;

/** The rights of nobody: every type unreadable, every field hidden. */
const NOBODY: PublishHolder = { policy: { types: {} }, grants: grantsOf([]) };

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
   * The caller's rights in the published configuration; null for staff (`actor.staffId` set),
   * whose work publishing does not check against rights either (design 2.25).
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
 *   type, field or role is not in the visible draft (users and connections are tenant data).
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
  const hidden = hiddenFor(holder ?? NOBODY);
  const schema = exempt ? whole : visibleSchema(whole, hidden);
  const issues: WorkflowIssue[] = workflowFormulaIssues(schema, body, exempt ? {} : { hidden });

  const parsed = workflowBodySchema.safeParse(body);
  if (parsed.success) {
    const { trigger, runAs } = parsed.data;
    const types = new Map(schema.types.map((t) => [t.id, new Set(t.fields.map((f) => f.id))]));
    const roles = new Set(effective.objects.filter((o) => o.kind === 'role').map((o) => o.id));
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

export const workflows = {
  // Reads the draft through the caller's tenant handle and the published stack of the same
  // tenant; nothing of another tenant is read, whatever ids the body or `id` carry.
  check: impl.workflows.check.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    const found = await draftWithLayers(t.db);
    if (!found) throw (errors as unknown as Raise).NOT_FOUND?.();
    const draft: ConfigStack = { layers: found.layers, doc: found.draft.doc };
    const userId = t.actor.userId;
    const staff = t.actor.staffId !== null && t.actor.staffId !== undefined;
    let holder: PublishHolder | null = staff ? null : NOBODY;
    if (!staff && userId !== null && userId !== undefined) {
      const published = await loadConfigInput(t.db.tenantId);
      const stack: ConfigStack = { layers: published.layers, doc: published.doc };
      // The holder's attributes through the process-wide cache, only when a live role of the
      // published configuration names a role variable (design part 12, 2.8).
      const attributes = await holderAttributes(published, t.db, userId);
      holder = publishedHolder(stack, await getUserRoleIds(t.db, userId), userId, attributes);
    }
    return workflowCheck({
      id: input.id,
      body: input.body,
      draft,
      holder,
      features: t.features,
    });
  }),
};
