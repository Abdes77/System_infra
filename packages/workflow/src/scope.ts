// What a formula at each place may name besides the trigger record's fields (docs/design/part-08.md
// 2.21, 4.2a): the trigger's variables, then the declarations of the steps above, top down. The
// parent of a step is the first member naming it (`treeIssues`' rule), so another branch is never
// in scope and a formula cannot name a variable that does not exist when its step runs.
import { eventOf } from './events.ts';
import { stepTypes } from './registry.ts';
import { workflowBodySchema } from './schema.ts';
import type { ScopeEntry, Step, StepTypeDef, Trigger, WorkflowBody } from './types.ts';

/** The members of a step that name another step, in this order (`nextStep`'s outcomes). */
export const STEP_MEMBERS = ['next', 'then', 'else', 'approved', 'rejected'] as const;

/** The members of a step naming a step, as `[member, target]`, in `STEP_MEMBERS` order. */
export function stepTargets(step: Step): [member: string, target: string][] {
  const named = step as Partial<Record<(typeof STEP_MEMBERS)[number], unknown>>;
  return STEP_MEMBERS.flatMap((m) => {
    const target = named[m];
    return typeof target === 'string' ? [[m, target] as [string, string]] : [];
  });
}

/** The definition of a step type. */
export const defOf = (type: string): StepTypeDef | undefined =>
  stepTypes().find((d) => d.type === type);

/**
 * The trigger's variables, in order: `old` (a record trigger that fires on `updated`),
 * `trigger_user` (record and button triggers), `input` (an incoming call's declared inputs, or the
 * inputs of an event's topic, all text; none for a topic that is not on the list).
 */
export function triggerScope(trigger: Trigger): ScopeEntry[] {
  switch (trigger.kind) {
    case 'record':
      return [
        ...(trigger.on.includes('updated')
          ? [{ name: 'old' as const, kind: 'record' as const, typeId: trigger.typeId }]
          : []),
        { name: 'trigger_user', kind: 'user' },
      ];
    case 'button':
      return [{ name: 'trigger_user', kind: 'user' }];
    case 'webhook':
      return [
        {
          name: 'input',
          kind: 'inputs',
          inputs: trigger.inputs.map((i) => ({ name: i.name, type: i.type })),
        },
      ];
    case 'event':
      return [
        {
          name: 'input',
          kind: 'inputs',
          inputs: (eventOf(trigger.topic)?.inputs ?? []).map((i) => ({
            name: i.name,
            type: 'text',
          })),
        },
      ];
    default:
      return [];
  }
}

/**
 * The scope at each step of a body of the right shape, as a function of the step id. The parent of
 * a step is the first member naming it: `start` first, then each step's members in array order and
 * `STEP_MEMBERS` order; a member naming its own step or an unknown step is never a parent. A step
 * id that occurs twice stands for its first step. A step whose parents do not lead up to `start`
 * (unknown, unreachable, or first named from off the tree) sees the trigger's variables only.
 */
export function scopesOf(body: WorkflowBody): (stepId: string) => ScopeEntry[] {
  const byId = new Map<string, Step>();
  for (const step of body.steps) if (!byId.has(step.id)) byId.set(step.id, step);
  const parent = new Map<string, string | null>();
  if (body.start !== undefined && byId.has(body.start)) parent.set(body.start, null);
  for (const step of body.steps) {
    for (const [, target] of stepTargets(step)) {
      if (target !== step.id && byId.has(target) && !parent.has(target)) {
        parent.set(target, step.id);
      }
    }
  }
  const base = triggerScope(body.trigger);
  return (stepId) => {
    // The steps above, bottom up; `null` when the chain does not reach `start`.
    const above: Step[] = [];
    const seen = new Set<string>([stepId]);
    let up = parent.get(stepId);
    if (up === undefined) return [...base];
    while (up !== null) {
      if (up === undefined || seen.has(up)) return [...base];
      seen.add(up);
      const step = byId.get(up) as Step;
      above.push(step);
      up = parent.get(up);
    }
    const declared = above.reverse().flatMap((step): ScopeEntry[] => {
      const entry = defOf(step.type)?.declares?.(step);
      return entry ? [entry] : [];
    });
    return [...base, ...declared];
  };
}

/**
 * What a formula in step `stepId` may name besides the trigger record's fields: the trigger's
 * variables, then the declarations of the steps on the path from `start` to the step, top down
 * (the step itself excluded). An unknown or unreachable step sees the trigger's variables only; a
 * body that fails the shape gives `[]`. The shape is the one for reading: a run asks this of the body
 * it was started with, which a later build may have written. Takes any JSON value; never throws.
 */
export function scopeAt(body: unknown, stepId: string): ScopeEntry[] {
  try {
    const parsed = workflowBodySchema.safeParse(body);
    return parsed.success ? scopesOf(parsed.data)(stepId) : [];
  } catch {
    // Only a value that is not JSON (a throwing getter, a proxy) gets here.
    return [];
  }
}
