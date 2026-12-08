// The step registry: the extension point of docs/design/part-08.md 10.2. Every step type is one
// `defineStepType({ … })` in `src/steps/<type>.ts`; `src/steps/index.ts` lists them and seals the
// registry, because the step union of `workflowBodySchema` is fixed by that list: a type defined
// later could never be valid in a body. Everything that reads a step (tree, scope, references,
// formulas, templates, feature keys) reads it through these definitions.
import type { StepTypeDef } from './types.ts';

// A definition of any step type; its methods take its own member of `Step`.
// biome-ignore lint/suspicious/noExplicitAny: the registry holds definitions of every member type
type AnyStepTypeDef = StepTypeDef<any>;

const defined = new Map<string, AnyStepTypeDef>();
let sealed: readonly AnyStepTypeDef[] | null = null;

/** Registers a step type and returns it; throws on a type already defined or after sealing. */
export function defineStepType<S extends { type: string; id: string }>(
  def: StepTypeDef<S>,
): StepTypeDef<S> {
  if (defined.has(def.type)) {
    throw new Error(`Step type "${def.type}" is already defined.`);
  }
  if (sealed) {
    throw new Error(
      `Step type "${def.type}" is defined after the registry was sealed; list it in src/steps/index.ts.`,
    );
  }
  defined.set(def.type, def);
  return def;
}

/**
 * Fixes the step types and their order (`src/steps/index.ts` only). The list must hold every
 * defined type exactly once.
 */
export function sealStepTypes(list: readonly AnyStepTypeDef[]): readonly AnyStepTypeDef[] {
  if (sealed) throw new Error('The step registry is already sealed.');
  const types = list.map((d) => d.type);
  if (
    new Set(types).size !== types.length ||
    types.length !== defined.size ||
    list.some((d) => defined.get(d.type) !== d)
  ) {
    throw new Error('The sealed list must hold every defined step type exactly once.');
  }
  sealed = Object.freeze([...list]);
  return sealed;
}

/** The step types, in the order of `src/steps/index.ts`. */
export function stepTypes(): readonly StepTypeDef[] {
  if (!sealed) {
    throw new Error('The step registry is not sealed yet; import src/steps/index.ts first.');
  }
  return sealed;
}
