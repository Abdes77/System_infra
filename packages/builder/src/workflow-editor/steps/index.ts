// The form of each step type. A new type adds one line here.
import type { Step } from '@erp/workflow';
import { lazy } from 'react';
import type { StepForm } from './types.ts';

export type { StepForm, StepFormProps } from './types.ts';

export const stepForms: { [T in Step['type']]: StepForm<T> } = {
  condition: lazy(() => import('./Condition.tsx')),
  createRecord: lazy(() => import('./CreateRecord.tsx')),
  updateRecord: lazy(() => import('./UpdateRecord.tsx')),
  email: lazy(() => import('./NameOnly.tsx')),
  notify: lazy(() => import('./NameOnly.tsx')),
  approval: lazy(() => import('./NameOnly.tsx')),
  wait: lazy(() => import('./Wait.tsx')),
  callConnector: lazy(() => import('./NameOnly.tsx')),
  ai: lazy(() => import('./NameOnly.tsx')),
};
