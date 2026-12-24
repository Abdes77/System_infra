// The block `inboxConversation` in the page. NOT FINISHED: TUI17S07 to S12 build the timeline, the
// reply, the header, the templates, the files and the AI, and read `leadId` and the slot `subject`.
// Until then the block says only what is already true: the inbox is not available here, a type or
// field it needs is not there for this member, or loading.
import { useTranslation } from '@erp/i18n';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { useInbox } from '../../inbox.ts';
import type { InboxConversationSettings } from './settings.ts';

/** The record types the conversation is made of. */
const TYPES = ['lead', 'inbox_message', 'inbox_conversation'] as const;

export default function InboxConversationBlock({ id }: BlockProps<InboxConversationSettings>) {
  const { t } = useTranslation('inbox');
  const { recordTypes } = usePageScope();
  const inbox = useInbox();
  const complete = TYPES.every(
    (key) => keyedType(recordTypes, key, REQUIRED_FIELD_KEYS[key], [])?.missing.length === 0,
  );
  const state = !inbox ? 'unavailable' : complete ? 'loading' : 'missingFields';
  return (
    <section
      data-slot="inbox-conversation-block"
      data-block-id={id}
      data-state={state}
      role="status"
      className="text-muted-foreground text-sm"
    >
      {t(state)}
    </section>
  );
}
