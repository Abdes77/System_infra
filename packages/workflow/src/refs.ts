// What a workflow body names (`workflowRefs`) and the feature keys it needs
// (`workflowFeatureUnits`, docs/design/part-08.md 2.29, 4.2a). Both read the steps through the
// step registry.
import { eventOf } from './events.ts';
import { stepTypes } from './registry.ts';
import { workflowBodySchema } from './schema.ts';
import type { ScopeEntry, StepTypeDef, WorkflowRef } from './types.ts';

const defOf = (type: unknown): StepTypeDef | undefined => stepTypes().find((d) => d.type === type);

/**
 * Every reference of a body with its path: the trigger's record type, fields and roles, the
 * `runAs` role, then each step's in array order. `[]` while the shape fails.
 */
export function workflowRefs(body: unknown): WorkflowRef[] {
  const parsed = workflowBodySchema.safeParse(body);
  if (!parsed.success) return [];
  const { trigger, runAs, steps } = parsed.data;
  const refs: WorkflowRef[] = [];
  if (trigger.kind === 'record') {
    refs.push({ kind: 'record_type', id: trigger.typeId, path: 'trigger.typeId' });
    for (const [i, field] of (trigger.fields ?? []).entries()) {
      refs.push({ kind: 'field', id: field, typeId: trigger.typeId, path: `trigger.fields.${i}` });
    }
  }
  if (trigger.kind === 'button') {
    if (trigger.typeId !== undefined) {
      refs.push({ kind: 'record_type', id: trigger.typeId, path: 'trigger.typeId' });
    }
    for (const [i, role] of (trigger.roles ?? []).entries()) {
      refs.push({ kind: 'role', id: role, path: `trigger.roles.${i}` });
    }
  }
  if (runAs.kind === 'role') refs.push({ kind: 'role', id: runAs.roleId, path: 'runAs.roleId' });
  // The declarations of all steps; their names are unique once `name_taken` passes.
  const scope = steps.flatMap((step): ScopeEntry[] => {
    const entry = defOf(step.type)?.declares?.(step);
    return entry ? [entry] : [];
  });
  for (const step of steps) refs.push(...(defOf(step.type)?.refs(step, { trigger, scope }) ?? []));
  return refs;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The feature keys a body needs, unique and sorted: `workflows.core`, the trigger's key (an
 * event's: the one of its topic) and each step type's. Reads what it can from a body of any shape;
 * never throws.
 */
export function workflowFeatureUnits(body: unknown): string[] {
  const units = new Set(['workflows.core']);
  try {
    if (isRecord(body)) {
      const kind = isRecord(body.trigger) ? body.trigger.kind : undefined;
      if (kind === 'schedule') units.add('workflows.schedule');
      if (kind === 'webhook') units.add('workflows.incoming');
      if (kind === 'event') {
        const event = eventOf((body.trigger as Record<string, unknown>).topic);
        if (event !== undefined) units.add(event.feature);
      }
      if (Array.isArray(body.steps)) {
        for (const step of body.steps) {
          const def = isRecord(step) ? defOf(step.type) : undefined;
          if (def) units.add(def.feature);
        }
      }
    }
  } catch {
    // Only a value that is not JSON (a throwing getter, a proxy) gets here: keep what was read.
  }
  return [...units].sort();
}
