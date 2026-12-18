// The draft operations of the workflows (step T08DS03, docs/design/part-08.md 4.4, Q8.40): add,
// update, remove and duplicate of kind `workflow`, sent through `DraftStore.applyOps` and
// `DraftSource.apply`, which carry the draft's `rev`.
import {
  type DraftOp,
  KEY_PATTERN,
  type LiveObject,
  type LocalizedText,
  TENANT_KEY_PREFIX,
  type WorkflowBody,
} from '@erp/config';
import { workflowDuplicateBody } from '@erp/workflow/editor';
import { freeKey, fullKey, slug } from '../schema-editor/model.ts';
import { type WorkflowObject, workflowObjectsOf } from './list.ts';

/** The keys of the live workflows: keys are unique per kind. */
export function workflowTakenKeys(objects: readonly LiveObject[]): Set<string> {
  return new Set(workflowObjectsOf(objects).map((w) => w.key));
}

/**
 * A key for a workflow from its English name, free among `taken`; a name without one gives
 * `workflow`. A key that does not fit `KEY_PATTERN` (a long prefix) gives
 * `<prefix>workflow_<last 8 hex digits of the id>`.
 */
export function workflowKey(
  body: WorkflowBody,
  id: string,
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): string {
  const key = freeKey(fullKey(slug(body.name.en ?? '') || 'workflow', prefix), id, taken);
  return KEY_PATTERN.test(key) ? key : `${prefix}workflow_${id.replaceAll('-', '').slice(-8)}`;
}

/** A new workflow with this body. */
export function workflowAddOps(
  input: { id: string; body: WorkflowBody },
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
): DraftOp[] {
  return [
    {
      op: 'add',
      object: {
        id: input.id,
        kind: 'workflow',
        key: workflowKey(input.body, input.id, taken, prefix),
        body: input.body,
      },
    },
  ];
}

export function workflowUpdateOps(id: string, body: WorkflowBody): DraftOp[] {
  return [{ op: 'update', id, body }];
}

export function workflowRemoveOps(id: string): DraftOp[] {
  return [{ op: 'remove', id }];
}

/**
 * A copy of `source` as a new workflow: the object id is the first `newId()`, the body is
 * `workflowDuplicateBody` (fresh step ids from the next calls, disabled, `name` when given), the
 * key is worked out from the copy's name.
 */
export function workflowDuplicateOps(
  source: WorkflowObject,
  newId: () => string,
  taken: ReadonlySet<string>,
  prefix: string = TENANT_KEY_PREFIX,
  name?: LocalizedText,
): DraftOp[] {
  const id = newId();
  const body = workflowDuplicateBody(source.body, newId, name);
  return workflowAddOps({ id, body }, taken, prefix);
}
