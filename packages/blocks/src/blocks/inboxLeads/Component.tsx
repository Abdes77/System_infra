// The block `inboxLeads` in the page: the leads who wrote, newest message first, with filters; a
// press on a row emits `open` (TUI17). Which columns and filters there are follows the fields of
// the lead the member may see.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, Skeleton, useIsMobile } from '@erp/ui';
import { useEffect, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { Empty, LoadError, MissingFields, NoRight, NotSetUp } from '../../inbox/States.tsx';
import { type InboxAccess, type InboxLeadFilter, useInbox } from '../../inbox.ts';
import { Filters } from './Filters.tsx';
import { type LeadFields, LeadList } from './LeadList.tsx';
import type { InboxLeadsSettings } from './settings.ts';

export default function InboxLeadsBlock({ id, settings, emit }: BlockProps<InboxLeadsSettings>) {
  const { t, i18n } = useTranslation('inbox');
  const { recordTypes } = usePageScope();
  const inbox = useInbox();
  const type = keyedType(recordTypes, 'lead', REQUIRED_FIELD_KEYS.lead, [
    'assignee',
    'channels',
    'last_message_preview',
  ]);
  const frame = { 'data-slot': 'inbox-leads-block', 'data-block-id': id };

  if (!inbox) {
    return (
      <section
        {...frame}
        data-state="unavailable"
        role="status"
        className="text-muted-foreground text-sm"
      >
        {t('unavailable')}
      </section>
    );
  }
  if (!type || type.missing.length > 0) {
    return (
      <section {...frame} data-state="missingFields" role="status">
        <MissingFields />
      </section>
    );
  }
  const channels = type.field('channels');
  const fields: LeadFields = {
    name: type.field('name') as string,
    assignee: type.field('assignee'),
    channels,
    preview: type.field('last_message_preview'),
  };
  return (
    <Leads
      inbox={inbox}
      frame={frame}
      heading={settings.label ? pickText(settings.label, i18n.language) : ''}
      fields={fields}
      channelKinds={
        type.type.fields.find((f) => f.id === channels)?.options?.map((o) => o.id) ?? []
      }
      onOpen={(leadId) => emit('open', { id: leadId })}
    />
  );
}

/** The filter without what the member may not see the field of. */
function allowed(filter: InboxLeadFilter, fields: LeadFields): InboxLeadFilter {
  const next = { ...filter };
  if (!fields.assignee) delete next.assignee;
  if (!fields.channels) delete next.channel;
  return next;
}

function Leads({
  inbox,
  frame,
  heading,
  fields,
  channelKinds,
  onOpen,
}: {
  inbox: InboxAccess;
  frame: Record<string, string>;
  heading: string;
  fields: LeadFields;
  channelKinds: readonly string[];
  onOpen(leadId: string): void;
}) {
  const { t } = useTranslation('inbox');
  const phone = useIsMobile();
  const leads = inbox.useLeads();
  const { status, error, items, filter, setFilter, hasMore, loadingMore, loadMore } = leads;
  // A filter kept from before on a field that is hidden now is dropped.
  const kept = allowed(filter, fields);
  const stale = Object.keys(kept).length !== Object.keys(filter).length;
  useEffect(() => {
    if (stale) setFilter(kept);
  });
  const state = stale ? 'pending' : status;
  // The filters come with the first answer and then stay: a change of one reads anew.
  const [answered, setAnswered] = useState(state !== 'pending');
  if (!answered && state !== 'pending') setAnswered(true);
  // Where the last press of "Load more" started: "Try again" repeats it while nothing came.
  const pressedAt = useRef(-1);
  const more = () => {
    pressedAt.current = items.length;
    loadMore();
  };
  const retry = () => {
    leads.refetch();
    if (pressedAt.current === items.length) loadMore();
  };

  const filtered = Object.keys(kept).length > 0;
  const notSetUp = error?.refusal === 'inbox_not_bound' || error?.refusal === 'inbox_binding_stale';
  const closed = state === 'error' && (notSetUp || error?.code === 'FORBIDDEN');
  const shown =
    state === 'pending'
      ? 'loading'
      : state === 'error'
        ? notSetUp
          ? 'notSetUp'
          : closed
            ? 'noRight'
            : 'error'
        : items.length === 0
          ? 'empty'
          : 'list';
  const first = state === 'pending' && !answered && !filtered;

  const loading = (
    <div className="flex flex-col gap-2">
      <span className="sr-only">{t('loading')}</span>
      {['a', 'b', 'c'].map((key) => (
        <Skeleton key={key} className="h-14" />
      ))}
    </div>
  );
  if (first) {
    return (
      <section {...frame} data-state="loading" role="status">
        {loading}
      </section>
    );
  }
  return (
    <section {...frame} data-state={shown} className="flex min-w-0 flex-col gap-3">
      {heading && <h2 className="font-semibold text-lg break-words">{heading}</h2>}
      {!closed && (
        <Filters
          filter={kept}
          onChange={setFilter}
          channelKinds={fields.channels ? channelKinds : []}
          byAssignee={fields.assignee !== undefined}
        />
      )}
      {shown === 'loading' && <div role="status">{loading}</div>}
      {shown === 'notSetUp' && <NotSetUp mayCustomize={inbox.mayCustomize} />}
      {shown === 'noRight' && <NoRight />}
      {shown === 'empty' && (
        <Empty
          text={t(filtered ? 'list.emptyFilter' : 'list.empty')}
          action={
            filtered ? { label: t('list.clearFilters'), onPress: () => setFilter({}) } : undefined
          }
        />
      )}
      {shown === 'list' && <LeadList items={items} fields={fields} phone={phone} onOpen={onOpen} />}
      {(shown === 'error' || (error && state === 'success')) && <LoadError onRetry={retry} />}
      {state === 'success' && hasMore && (
        <Button
          type="button"
          variant="outline"
          className="self-center max-md:h-11"
          aria-disabled={loadingMore}
          aria-busy={loadingMore}
          onClick={more}
        >
          {t('list.loadMore')}
        </Button>
      )}
    </section>
  );
}
