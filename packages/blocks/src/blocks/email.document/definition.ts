// The root of an e-mail template on the screen (QU10.5): subject, HTML and text of the e-mail for a
// record, or for none when the template has no record type. The e-mail is built on the server from
// the same page.
import { emailSettingsDef } from '@erp/print/blocks/settings';
import { defineBlock } from '../../contract.ts';
import type { EmailSettings } from './settings.ts';

export const emailDocumentBlock = defineBlock<EmailSettings>({
  type: 'email.document',
  version: emailSettingsDef.version,
  feature: 'print.emails',
  settings: emailSettingsDef.settings,
  migrate: emailSettingsDef.migrate,
  slots: emailSettingsDef.slots,
  component: () => import('./Component.tsx'),
});
