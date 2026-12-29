// The block `inboxLeads` in the page: the leads who wrote, newest message first, with filters; a
// press on a row emits `open` (TUI17). Which columns and filters there are follows the fields of
// the lead the member may see.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, Skeleton, useIsMobile } from '@erp/ui';
import { useEffect, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { keyedType, REQUIRED_FIELD_KEYS } from '../../inbox/keyed-type.ts';
import { noteOpened } from '../../inbox/opened.ts';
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
      onOpen={(leadId) => {
        noteOpened(leadId);
        emit('open', { id: leadId });
      }}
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
  // A button that goes with its press must not leave the keyboard at the top of the page: the focus
  // moves to the first row it brought, else to the row it stood under, else to the first filter.
  const root = useRef<HTMLElement>(null);
  const pressed = useRef<{ button: Element; rows: number } | null>(null);
  const press = (run: () => void) => () => {
    const button = document.activeElement;
    pressed.current =
      button && root.current?.contains(button) ? { button, rows: items.length } : null;
    run();
  };
  useEffect(() => {
    const last = pressed.current;
    if (!last || last.button.isConnected || (last.rows > 0 && loadingMore)) return;
    pressed.current = null;
    if (document.activeElement !== document.body) return;
    const names = root.current?.querySelectorAll<HTMLElement>('[data-slot="inbox-lead-name"]');
    const next =
      names?.[last.rows] ??
      names?.[last.rows - 1] ??
      root.current?.querySelector<HTMLElement>('fieldset button');
    next?.focus();
  });
  // The error may be that of a further page, also of one the hook reads by itself on coming back:
  // reading the newest page again would not end it.
  const retry = () => {
    leads.refetch();
    loadMore();
  };

  const filtered = Object.keys(kept).length > 0;
  const notSetUp = error?.refusal === 'inbox_not_bound' || error?.refusal === 'inbox_binding_stale';
  // Without a row on screen a failed read says so, whatever an earlier one had found.
  const failed = state === 'error' || (state === 'success' && !!error && items.length === 0);
  const closed = failed && (notSetUp || error?.code === 'FORBIDDEN');
  const shown =
    state === 'pending'
      ? 'loading'
      : failed
        ? notSetUp
          ? 'notSetUp'
          : closed
            ? 'noRight'
            : 'error'
        : items.length === 0
          ? 'empty'
          : 'list';
  const notice = notSetUp ? (
    <NotSetUp mayCustomize={inbox.mayCustomize} />
  ) : (
    <LoadError onRetry={press(retry)} />
  );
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
    <section {...frame} ref={root} data-state={shown} className="flex min-w-0 flex-col gap-3">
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
      {shown === 'noRight' && <NoRight />}
      {shown === 'empty' && (
        <Empty
          // Pages without a lead may be followed by one with some.
          text={t(hasMore ? 'list.emptySoFar' : filtered ? 'list.emptyFilter' : 'list.empty')}
          action={
            filtered
              ? { label: t('list.clearFilters'), onPress: press(() => setFilter({})) }
              : undefined
          }
        />
      )}
      {shown === 'list' && <LeadList items={items} fields={fields} phone={phone} onOpen={onOpen} />}
      {error && state !== 'pending' && shown !== 'noRight' && notice}
      {(shown === 'list' || shown === 'empty') && hasMore && (
        <Button
          type="button"
          variant="outline"
          className="self-center aria-disabled:opacity-50 max-md:h-11"
          aria-disabled={loadingMore}
          aria-busy={loadingMore}
          onClick={press(loadMore)}
        >
          {t('list.loadMore')}
        </Button>
      )}
    </section>
  );
}
