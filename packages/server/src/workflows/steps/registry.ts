// The registry of the step runners (docs/design/part-08.md 4.5): one runner per step type, defined
// once by its file `steps/<type>.ts`, and the runners a test put in their place. Kept apart from
// `./index.ts`, which imports the runner files: a runner file imports `defineStepRunner` from here,
// so no import cycle runs a runner file before the registry exists.
import type { StepRunner } from './index.ts';

const runners = new Map<string, StepRunner>();

/**
 * The runners a test put in place of the defined ones, by type. Written only by `../testing.ts`
 * (never imported by product code); empty outside tests.
 */
export const testRunners = new Map<string, StepRunner>();

/** Defines the runner of step type `type`; a second definition of a type throws. */
export function defineStepRunner(type: string, run: StepRunner): void {
  if (typeof type !== 'string' || type === '') {
    throw new TypeError('defineStepRunner: the type is a non-empty string');
  }
  if (typeof run !== 'function') throw new TypeError('defineStepRunner: the runner is a function');
  if (runners.has(type)) throw new Error(`defineStepRunner: the type ${type} has a runner already`);
  runners.set(type, run);
}

/** The runner of step type `type`, or undefined when none is defined. */
export function runnerOf(type: string): StepRunner | undefined {
  return testRunners.get(type) ?? runners.get(type);
}
