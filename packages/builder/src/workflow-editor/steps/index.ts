// The form of each step type. A new type adds one line here. A form whose code cannot be loaded says
// so in its place.
import type { Step } from '@erp/workflow';
import { lazySection } from '../../lazy-section.tsx';
import type { StepForm } from './types.ts';

export type { StepForm, StepFormProps } from './types.ts';

export const stepForms: { [T in Step['type']]: StepForm<T> } = {
  condition: lazySection(() => import('./Condition.tsx').then((m) => m.default)),
  createRecord: lazySection(() => import('./CreateRecord.tsx').then((m) => m.default)),
  updateRecord: lazySection(() => import('./UpdateRecord.tsx').then((m) => m.default)),
  email: lazySection(() => import('./Email.tsx').then((m) => m.default)),
  notify: lazySection(() => import('./Notify.tsx').then((m) => m.default)),
  approval: lazySection(() => import('./Approval.tsx').then((m) => m.default)),
  wait: lazySection(() => import('./Wait.tsx').then((m) => m.default)),
  callConnector: lazySection(() => import('./CallConnector.tsx').then((m) => m.default)),
  ai: lazySection(() => import('./Ai.tsx').then((m) => m.default)),
};
