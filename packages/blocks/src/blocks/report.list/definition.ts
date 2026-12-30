// The list of a report (QU10.11): the records of one type with the columns of the report. What it
// reads (./query.ts) comes with the component.
import { listSettingsDef } from '@erp/print/report/settings';
import { defineBlock } from '../../contract.ts';
import type { ListSettings } from './settings.ts';

/** One chunk for both: the component brings its needs with it (`data`). */
const lazy = { component: () => import('./Component.tsx') };

export const reportListBlock = defineBlock<ListSettings>({
  ...listSettingsDef,
  feature: 'reports.pages',
  ...lazy,
  lazyData: lazy.component,
});
