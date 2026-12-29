import { registerRecordPanel } from './panels.ts';

registerRecordPanel({
  on: 'unit',
  key: 'money',
  feature: 'core',
  labelKey: 'units:money',
  order: 10,
  Component: () => import('./panels/Money.tsx'),
});
