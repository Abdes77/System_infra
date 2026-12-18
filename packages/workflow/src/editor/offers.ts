// What "Add step" and "New workflow" offer for the tenant's feature keys (step T08DS02,
// docs/design/part-08.md 2.29, Q8.40, Q8.44), read through `workflowFeatureUnits`: the feature
// knowledge the format already has. Pure and browser-safe.
import { workflowFeatureUnits } from '../refs.ts';
import { stepTypes } from '../registry.ts';
import type { Step } from '../types.ts';
import {
  WORKFLOW_STARTER_KINDS,
  WORKFLOW_STARTER_TRIGGER,
  type WorkflowStarterKind,
} from './starters.ts';

const CORE = 'workflows.core';

const covered = (units: string[], on: ReadonlySet<string>) => units.every((k) => on.has(k));

/** The step types whose feature keys are all on, in `stepTypes()` order; none without core. */
export function workflowStepTypesOffered(features: Iterable<string>): Step['type'][] {
  const on = new Set(features);
  if (!on.has(CORE)) return [];
  return stepTypes()
    .map((d) => d.type as Step['type'])
    .filter((type) => covered(workflowFeatureUnits({ steps: [{ type }] }), on));
}

/** The starting points whose trigger's feature keys are all on; none without core. */
export function workflowStarterKindsOffered(features: Iterable<string>): WorkflowStarterKind[] {
  const on = new Set(features);
  if (!on.has(CORE)) return [];
  return WORKFLOW_STARTER_KINDS.filter((kind) =>
    covered(
      workflowFeatureUnits({ trigger: { kind: WORKFLOW_STARTER_TRIGGER[kind] }, steps: [] }),
      on,
    ),
  );
}
