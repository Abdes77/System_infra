// The block `inboxLeads` in the page. NOT FINISHED: TUI17S06 builds the list, its filters and the
// setting `label`. Until then the block says only what is already true: the inbox is not available
// here, a type or field it needs is not there for this member, or loading.
import { useTranslation } from '@erp/i18n';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { useInbox } from '../../inbox.ts';
import type { InboxLeadsSettings } from './settings.ts';

export default function InboxLeadsBlock({ id }: BlockProps<InboxLeadsSettings>) {
  const { t } = useTranslation('inbox');
  const { recordTypes } = usePageScope();
  const inbox = useInbox();
  const type = keyedType(recordTypes, 'lead', REQUIRED_FIELD_KEYS.lead, []);
  const state = !inbox
    ? 'unavailable'
    : !type || type.missing.length > 0
      ? 'missingFields'
      : 'loading';
  return (
    <section
      data-slot="inbox-leads-block"
      data-block-id={id}
      data-state={state}
      role="status"
      className="text-muted-foreground text-sm"
    >
      {t(state)}
    </section>
  );
}
