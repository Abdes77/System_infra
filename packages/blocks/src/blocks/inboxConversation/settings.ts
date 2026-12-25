// The settings of the block `inboxConversation`: the lead whose messages it shows, a value or a
// page variable as the record id of the block `detail`.
import { z } from 'zod';
import { recordOperandSchema } from '../form/settings.ts';

const label = (key: string, title: string, extra: Record<string, unknown> = {}) => ({
  title,
  'x-label': `inbox:settings.inboxConversation.${key}`,
  ...extra,
});

export const inboxConversationSettings = z.strictObject({
  leadId: recordOperandSchema(label).meta(label('leadId', 'Lead', { 'x-widget': 'operand' })),
});
export type InboxConversationSettings = z.infer<typeof inboxConversationSettings>;
