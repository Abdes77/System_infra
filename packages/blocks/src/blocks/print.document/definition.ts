// The root of a print template on the screen (QU10.4): the document of a record as it will be
// printed, with "Download PDF". What is printed is worked out on the server from the same page
// (docs/design/part-10.md 4.2); a print of the open page leaves the block out.
import { documentSettingsDef } from '@erp/print/blocks/settings';
import { defineBlock } from '../../contract.ts';
import type { DocumentSettings } from './settings.ts';

export const printDocumentBlock = defineBlock<DocumentSettings>({
  type: 'print.document',
  version: documentSettingsDef.version,
  feature: 'print.templates',
  settings: documentSettingsDef.settings,
  migrate: documentSettingsDef.migrate,
  slots: documentSettingsDef.slots,
  component: () => import('./Component.tsx'),
});
