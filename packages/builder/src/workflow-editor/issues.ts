// The workflow issues as places and a refused publish as data (step T08DS04, docs/design/part-08.md
// 2.25, 4.3, 4.4, Q8.46): what the deferred refusal display draws (autobuild/UI_DEFERRED.md); the
// screen words it later. The screen calls `source.publish` itself and hands the error's issues to
// `workflowValidationIssues`, then to `workflowPublishRefusals`. No React, no `.tsx` module: the
// server's test (`publish-refusal-reader.test.ts`) imports this file and feeds it the real check.
import { GRANT_KEYS, type GrantKey, type LiveObject } from '@erp/config';
import type { WorkflowIssue } from '@erp/workflow';
import { RULE_ACTIONS, type RuleAction } from '../roles-editor/model.ts';
import type { DraftIssue } from '../source.ts';

/** The issues of one workflow body by place: the workflow itself, its trigger, each step by id. */
export interface WorkflowIssuePlaces {
  workflow: WorkflowIssue[];
  trigger: WorkflowIssue[];
  steps: Map<string, WorkflowIssue[]>;
}

/** A step's index as a path segment (`steps.<index>`, a step without a string id). */
const INDEX = /^[0-9]+$/;

/**
 * The issues of a workflow body (`workflows.check`, `treeIssues`, or the body paths of a publish
 * refusal) by place, each in input order: `trigger` and `trigger.…` at the trigger;
 * `steps.<id>` and `steps.<id>.…` at that step (the id is the path segment, as `treeIssues`
 * writes it); everything else at the workflow (`start`, `runAs…`, `name…`, `description…`,
 * `enabled`, `steps` itself, a numeric `steps.<index>…` and '' for the whole body).
 */
export function workflowIssuePlaces(issues: readonly WorkflowIssue[]): WorkflowIssuePlaces {
  const places: WorkflowIssuePlaces = { workflow: [], trigger: [], steps: new Map() };
  for (const issue of issues) {
    const [head, second] = issue.path.split('.');
    if (head === 'trigger') {
      places.trigger.push(issue);
    } else if (head === 'steps' && second !== undefined && second !== '' && !INDEX.test(second)) {
      const at = places.steps.get(second);
      if (at === undefined) places.steps.set(second, [issue]);
      else at.push(issue);
    } else {
      places.workflow.push(issue);
    }
  }
  return places;
}

/** The ids of the live workflows among `objects`. */
const workflowIds = (objects: readonly LiveObject[]): Set<string> =>
  new Set(objects.flatMap((o) => (o.kind === 'workflow' ? [o.id] : [])));

const OBJECTS_PREFIX = 'objects.';

/** The object id of `objects.<id>` or `objects.<id>.…`; undefined for any other path. */
function objectIdOf(path: string): string | undefined {
  if (!path.startsWith(OBJECTS_PREFIX)) return undefined;
  const id = path.slice(OBJECTS_PREFIX.length).split('.')[0];
  return id === undefined || id === '' ? undefined : id;
}

/**
 * The draft issues of each live workflow of `objects`: those at `objects.<id>` or below it, in
 * input order. A workflow without an issue has no entry; issues of other objects are left out.
 */
export function workflowDraftIssuesById(
  issues: readonly DraftIssue[],
  objects: readonly LiveObject[],
): Map<string, DraftIssue[]> {
  const live = workflowIds(objects);
  const byId = new Map<string, DraftIssue[]>();
  for (const issue of issues) {
    const id = objectIdOf(issue.path);
    if (id === undefined || !live.has(id)) continue;
    const own = byId.get(id);
    if (own === undefined) byId.set(id, [issue]);
    else own.push(issue);
  }
  return byId;
}

/**
 * One right a workflow would use beyond the publisher, as the message of `run_as_exceeds` lists
 * it, in its order. Local mirrors of the server's shapes (the builder may not import them):
 * `CoverIssue` of `packages/permissions/src/service.ts` (`coverIssues`, and `conditionIssues` of
 * `packages/server/src/workflows/publish-check.ts`, which adds `action` to a `hidden` entry),
 * `TriggerWriteIssue` and `TriggerReadIssue` of `publish-check.ts`.
 */
export type WorkflowMissingRight =
  | { kind: 'grant'; grant: GrantKey }
  | { kind: 'action'; typeId: string; action: RuleAction }
  | { kind: 'hidden'; typeId: string; fieldId: string; action?: RuleAction }
  | { kind: 'readonly'; typeId: string; fieldId: string }
  | { kind: 'write'; step: string; action: 'create' | 'update' }
  | { kind: 'writeField'; step: string; field: string }
  | { kind: 'read'; path: string; typeId: string; field: string }
  | { kind: 'readAny'; path: string };

/** A publish refusal of one workflow: its code, and what its message says as data. */
export interface WorkflowRefusal {
  workflowId: string;
  code: string;
  /** `run_as_exceeds`: the rights beyond the publisher, in the message's order. */
  missing: WorkflowMissingRight[];
  /** `invalid_formula` and `missing_ref`: the body paths, in the message's order. */
  paths: string[];
  /** A parsed message that is not the expected JSON list, or an entry of it matching no shape. */
  unreadable: boolean;
}

export interface WorkflowRefusals {
  workflows: WorkflowRefusal[];
  /** `too_many_active`: more workflows would be enabled than the limit `workflows.active`. */
  tooManyActive: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === 'string';
const isGrant = (v: unknown): v is GrantKey =>
  isString(v) && (GRANT_KEYS as readonly string[]).includes(v);
const isRuleAction = (v: unknown): v is RuleAction =>
  isString(v) && (RULE_ACTIONS as readonly string[]).includes(v);

/**
 * The first shape of `WorkflowMissingRight` (in its declared order) `entry` matches, with only
 * that shape's keys; extra keys never make it unmatched. Undefined when none matches.
 */
function missingRightOf(entry: unknown): WorkflowMissingRight | undefined {
  if (!isRecord(entry)) return undefined;
  const { kind, grant, typeId, action, fieldId, step, field, path } = entry;
  if (kind === 'grant' && isGrant(grant)) return { kind, grant };
  if (kind === 'action' && isString(typeId) && isRuleAction(action)) {
    return { kind, typeId, action };
  }
  if (kind === 'hidden' && isString(typeId) && isString(fieldId)) {
    if (action === undefined) return { kind, typeId, fieldId };
    if (isRuleAction(action)) return { kind, typeId, fieldId, action };
  }
  if (kind === 'readonly' && isString(typeId) && isString(fieldId)) {
    return { kind, typeId, fieldId };
  }
  if (isString(step) && (action === 'create' || action === 'update')) {
    return { kind: 'write', step, action };
  }
  if (isString(step) && isString(field)) return { kind: 'writeField', step, field };
  if (isString(path) && isString(typeId) && isString(field)) {
    return { kind: 'read', path, typeId, field };
  }
  if (isString(path)) return { kind: 'readAny', path };
  return undefined;
}

/** The path of an `invalid_formula` entry (`{ path, code }`). */
const formulaPathOf = (entry: unknown): string | undefined =>
  isRecord(entry) && isString(entry.path) && isString(entry.code) ? entry.path : undefined;

/** The path of a `missing_ref` entry (a body path). */
const refPathOf = (entry: unknown): string | undefined => (isString(entry) ? entry : undefined);

/** The entries of a JSON list message read by `read`; `unreadable` when any is not as expected. */
function readList<T>(
  message: string,
  read: (entry: unknown) => T | undefined,
): { found: T[]; unreadable: boolean } {
  let list: unknown;
  try {
    list = JSON.parse(message);
  } catch {
    return { found: [], unreadable: true };
  }
  if (!Array.isArray(list)) return { found: [], unreadable: true };
  const found: T[] = [];
  let unreadable = false;
  for (const entry of list) {
    const value = read(entry);
    if (value === undefined) unreadable = true;
    else found.push(value);
  }
  return { found, unreadable };
}

/** The refusal of `workflowId` that `issue` says. */
function refusalOf(workflowId: string, issue: DraftIssue): WorkflowRefusal {
  const refusal: WorkflowRefusal = {
    workflowId,
    code: issue.code,
    missing: [],
    paths: [],
    unreadable: false,
  };
  const { message } = issue;
  if (!isString(message)) return refusal;
  if (issue.code === 'run_as_exceeds') {
    const { found, unreadable } = readList(message, missingRightOf);
    refusal.missing = found;
    refusal.unreadable = unreadable;
  } else if (issue.code === 'invalid_formula' || issue.code === 'missing_ref') {
    const read = issue.code === 'invalid_formula' ? formulaPathOf : refPathOf;
    const { found, unreadable } = readList(message, read);
    refusal.paths = found;
    refusal.unreadable = unreadable;
  }
  return refusal;
}

/** What `source.publish` refused with: the `{ path, code, message? }` of a VALIDATION error. */
export function workflowValidationIssues(error: unknown): DraftIssue[] {
  if (!isRecord(error) || error.code !== 'VALIDATION') return [];
  const data = error.data;
  if (!isRecord(data) || !Array.isArray(data.issues)) return [];
  return data.issues.flatMap((i: unknown): DraftIssue[] => {
    if (!isRecord(i) || !isString(i.path) || !isString(i.code)) return [];
    return [
      isString(i.message)
        ? { path: i.path, code: i.code, message: i.message }
        : { path: i.path, code: i.code },
    ];
  });
}

/**
 * A refused publish per workflow, in issue order: each issue at exactly `objects.<id>` of a live
 * workflow of `objects` is one refusal; `too_many_active` at `objects` sets `tooManyActive`; every
 * other issue is left out. Only a present message of `run_as_exceeds` (→ `missing`),
 * `invalid_formula` (→ `paths` from `{ path }`) or `missing_ref` (→ `paths`) is parsed.
 */
export function workflowPublishRefusals(
  issues: readonly DraftIssue[],
  objects: readonly LiveObject[],
): WorkflowRefusals {
  const live = workflowIds(objects);
  const refusals: WorkflowRefusals = { workflows: [], tooManyActive: false };
  for (const issue of issues) {
    if (issue.path === 'objects') {
      if (issue.code === 'too_many_active') refusals.tooManyActive = true;
      continue;
    }
    if (!issue.path.startsWith(OBJECTS_PREFIX)) continue;
    const id = issue.path.slice(OBJECTS_PREFIX.length);
    if (id.includes('.') || !live.has(id)) continue;
    refusals.workflows.push(refusalOf(id, issue));
  }
  return refusals;
}
