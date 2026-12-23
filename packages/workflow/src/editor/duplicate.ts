// Duplicate a workflow body (step T08DS02, docs/design/part-08.md 4.2a, Q8.40): the same tree with
// a fresh id for every step. Pure and browser-safe; the id function comes from the caller
// (`newId` of `@erp/db/id`: this package imports no workspace package).

import { STEP_MEMBERS } from '../scope.ts';
import { ID_PATTERN } from '../shapes.ts';
import type { LocalizedText, WorkflowBody } from '../types.ts';

/**
 * A copy of `body` whose steps have fresh ids: `newId` is called once per step in array order,
 * `start` and every link member are remapped, every other id (types, fields, roles, connections)
 * and every `saveAs` is kept. The copy is `enabled: false` and takes `name` when given. Throws a
 * `RangeError` when `newId` returns an id that is not a lower-case UUID or one it gave before.
 * The input is never changed.
 */
export function workflowDuplicateBody(
  body: WorkflowBody,
  newId: () => string,
  name?: LocalizedText,
): WorkflowBody {
  const fresh: string[] = [];
  const given = new Set<string>();
  for (let i = 0; i < body.steps.length; i++) {
    const id: unknown = newId();
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      throw new RangeError('The id function returned an id that is not a lower-case UUID.');
    }
    if (given.has(id)) throw new RangeError('The id function returned an id twice.');
    given.add(id);
    fresh.push(id);
  }
  // A step id that occurs twice stands for its first step (as in `treeIssues`).
  const map = new Map<string, string>();
  for (const [i, step] of body.steps.entries()) {
    if (!map.has(step.id)) map.set(step.id, fresh[i] as string);
  }
  const remap = (id: string): string => map.get(id) ?? id;

  const copy = structuredClone(body);
  const steps = copy.steps.map((step, i) => {
    const out = step as unknown as Record<string, unknown>;
    out.id = fresh[i];
    for (const m of STEP_MEMBERS) {
      const target = out[m];
      if (typeof target === 'string') out[m] = remap(target);
    }
    return step;
  });
  return {
    ...copy,
    ...(name === undefined ? {} : { name: { ...name } }),
    enabled: false,
    ...(copy.start === undefined ? {} : { start: remap(copy.start) }),
    steps,
  };
}
