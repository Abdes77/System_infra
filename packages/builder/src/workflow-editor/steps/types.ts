// What the form of one step gets: a copy of the step, the way to change it, and the body the
// copy stands in.
import type { Step, WorkflowBody } from '@erp/workflow';
import type { ComponentType, LazyExoticComponent } from 'react';

export interface StepFormProps<S extends Step = Step> {
  step: S;
  onChange(next: S): void;
  body: WorkflowBody;
}

export type StepForm<T extends Step['type']> = LazyExoticComponent<
  ComponentType<StepFormProps<Extract<Step, { type: T }>>>
>;
