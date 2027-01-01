// The print button block: makes the PDF of a print template for one record and downloads it
// (docs/design/part-10.md 4.2). Screen only: a printed page leaves it out.
import { defineBlock } from '../../contract.ts';
import { type PrintButtonSettings, printButtonSettings } from './settings.ts';

export const printButtonBlock = defineBlock<PrintButtonSettings>({
  type: 'print.button',
  version: 1,
  feature: 'print.templates',
  settings: printButtonSettings,
  migrate: (settings) => printButtonSettings.parse(settings),
  component: () => import('./Component.tsx'),
});
