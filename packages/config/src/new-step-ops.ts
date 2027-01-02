// The settings a step of a workflow is given when it is new and does not say them itself, whoever
// writes it (the editor, the builder help, a copy, a call of the API): every door that takes draft
// operations asks `withNewSteps` before it applies them. Pure and browser-safe.
import type { ConfigObject, DraftOp } from './contract.ts';

type Loose = Record<string, unknown>;
const isObject = (x: unknown): x is Loose =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const stepsOf = (body: unknown): Loose[] =>
  isObject(body) && Array.isArray(body.steps) ? body.steps.filter(isObject) : [];
const lacks = (step: Loose): boolean =>
  step.type === 'email' && step.sendToUnconfirmed === undefined;

/**
 * `body` with `sendToUnconfirmed: false` on each `email` step that does not say it, except a step
 * that stands without it in the workflow as it was: that one was made before the setting and stays as
 * it is. As it was: in `before`, else, for a step `before` has not, in `earlier` (the published one: a
 * step taken out of a draft and put back is no new one). The shape of the body is not judged here;
 * `body` itself is never changed, and is answered when nothing is to be added.
 */
export function withNewStepSettings<T>(body: T, before?: unknown, earlier?: unknown): T {
  if (!stepsOf(body).some(lacks)) return body;
  const known = new Map<unknown, Loose>();
  for (const step of [...stepsOf(before), ...stepsOf(earlier)]) {
    if (!known.has(step.id)) known.set(step.id, step);
  }
  const isOlder = (step: Loose): boolean => {
    const was = known.get(step.id);
    return was !== undefined && lacks(was);
  };
  const steps = (body as { steps: unknown[] }).steps.map((step) =>
    isObject(step) && lacks(step) && !isOlder(step) ? { ...step, sendToUnconfirmed: false } : step,
  );
  return { ...body, steps };
}

/** Whether an operation writes a workflow that has a step without a setting it should say. */
const isOpen = (op: DraftOp): boolean => {
  if (op.op !== 'add' && op.op !== 'update') return false;
  const body: unknown = op.op === 'add' ? op.object?.body : op.body;
  return withNewStepSettings(body) !== body;
};

/** Whether `withNewSteps` could change one of `ops`: else the objects need not be read. */
export const hasNewSteps = (ops: readonly DraftOp[]): boolean => ops.some(isOpen);

/** The bodies of the live workflows of `objects`, by id. */
function workflowsOf(objects: Iterable<ConfigObject>): Map<string, unknown> {
  const bodies = new Map<string, unknown>();
  for (const o of objects) {
    if (o.kind === 'workflow' && o.removed !== true) bodies.set(o.id, o.body);
  }
  return bodies;
}

/**
 * `ops` with the settings of new steps, judged one after the other against the `objects` of the draft
 * they are applied to, and the `earlier` ones, whole: what is published and, for what a `restore` brings
 * back, what stands below the draft. What is no workflow is left as it is.
 */
export function withNewSteps(
  ops: readonly DraftOp[],
  objects: Iterable<ConfigObject>,
  earlier: Iterable<ConfigObject> = [],
): DraftOp[] {
  const now = workflowsOf(objects);
  const then = workflowsOf(earlier);
  return ops.map((op) => {
    if (op.op === 'add' && op.object?.kind === 'workflow') {
      const { id } = op.object;
      const body = withNewStepSettings(op.object.body, undefined, then.get(id));
      now.set(id, body);
      return { ...op, object: { ...op.object, body } } as DraftOp;
    }
    if (op.op === 'update' && (now.has(op.id) || then.has(op.id))) {
      const body = withNewStepSettings(op.body, now.get(op.id), then.get(op.id));
      now.set(op.id, body);
      return { ...op, body } as DraftOp;
    }
    return op;
  });
}
