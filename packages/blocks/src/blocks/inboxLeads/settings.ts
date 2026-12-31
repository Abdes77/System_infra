// The settings of the block `inboxLeads`: an optional heading.
import { z } from 'zod';
import { textMap } from '../figure/settings.ts';

export const inboxLeadsSettings = z.strictObject({
  label: textMap.optional().meta({ title: 'Label', 'x-label': 'inbox:settings.inboxLeads.label' }),
});
export type InboxLeadsSettings = z.infer<typeof inboxLeadsSettings>;
