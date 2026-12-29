// The block `inboxConversation` in the page: everything said with one lead. This file holds the
// frame, in the order header, slot `subject`, timeline, reply; and the states in which there is
// nothing to frame.
import { useTranslation } from '@erp/i18n';
import { Skeleton } from '@erp/ui';
import { type ReactNode, type Ref, useMemo } from 'react';
import type { BlockProps } from '../../contract.ts';
import { usePageScope } from '../../hooks.ts';
import { ChangeRights } from '../../inbox/rights.tsx';
import { Empty, LoadError, MissingFields, NoRight, NotSetUp } from '../../inbox/States.tsx';
import { type InboxAccess, useInbox } from '../../inbox.ts';
import { resolveRecordId } from '../form/model.ts';
import { useBookFromLead } from './BookFromLead.tsx';
import { DraftOutcome, DraftsProvider, useDraftsState } from './DraftActions.tsx';
import { Header } from './Header.tsx';
import { useOpenAtEnd } from './open-at-end.ts';
import { ReplyBox } from './ReplyBox.tsx';
import { ReplyProvider, useReplyState } from './reply-context.ts';
import type { InboxConversationSettings } from './settings.ts';
import { Timeline } from './Timeline.tsx';
import { type ConversationFields, conversationFields, refusedState } from './timeline-model.ts';
import { useMarkRead } from './use-mark-read.ts';

type State =
  | 'unavailable'
  | 'missingFields'
  | 'notFound'
  | 'noRight'
  | 'notSetUp'
  | 'error'
  | 'loading'
  | 'ready';

/** The states that are one sentence; an error says itself, and loading only the timeline's part. */
const SENTENCES: readonly State[] = [
  'unavailable',
  'missingFields',
  'notFound',
  'noRight',
  'notSetUp',
];

function Block({
  id,
  state,
  children,
  frame,
}: {
  id: string;
  state: State;
  children: ReactNode;
  frame?: Ref<HTMLElement>;
}) {
  return (
    <section
      ref={frame}
      data-slot="inbox-conversation-block"
      data-block-id={id}
      data-state={state}
      role={SENTENCES.includes(state) ? 'status' : undefined}
      // What stays free below it: the page's own edge, and the bar of the navigation where the
      // shell has one there (the measures of `main` and `BottomNav` in `AppShell` of `@erp/ui`).
      className="min-w-0 scroll-mb-(--below) [--below:max(1rem,env(safe-area-inset-bottom,0px))] md:[--below:max(2rem,env(safe-area-inset-bottom,0px))] max-md:in-[[data-navigation]:not([data-navigation=side])]:[--below:calc(4.875rem+1px+max(0.375rem,env(safe-area-inset-bottom,0px)))] md:in-[[data-navigation]:not([data-navigation=side])]:[--below:calc(6.5rem+2px+max(1rem,env(safe-area-inset-bottom,0px)))]"
    >
      {children}
    </section>
  );
}

/** The timeline before its first answer: bubbles on both sides. */
function LoadingTimeline() {
  const { t } = useTranslation('inbox');
  return (
    <div role="status" className="flex flex-col gap-2.5">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-10 w-3/5 rounded-[12px]" />
      <Skeleton className="h-16 w-1/2 self-end rounded-[12px]" />
      <Skeleton className="h-10 w-2/5 rounded-[12px]" />
    </div>
  );
}

function Conversation({
  id,
  leadId,
  inbox,
  fields,
  subject,
  emit,
}: {
  id: string;
  leadId: string;
  inbox: InboxAccess;
  fields: ConversationFields;
  subject: ReactNode;
  emit: BlockProps<InboxConversationSettings>['emit'];
}) {
  const { t } = useTranslation('inbox');
  const timeline = inbox.useTimeline(leadId);
  const conversations = inbox.useConversations(leadId);
  const mayAnswer = fields.message.type.access.create.allow;
  const reply = useReplyState(inbox, leadId, mayAnswer);
  const drafts = useDraftsState(conversations.items, fields.conversation);
  useMarkRead(inbox, leadId, timeline, fields.message, mayAnswer);
  const book = useBookFromLead(inbox, leadId);
  const lead = inbox.useLead(leadId);
  const frame = useOpenAtEnd(
    [timeline, conversations, lead].every(({ status }) => status !== 'pending'),
  );

  if (timeline.status === 'error') {
    const state = refusedState(timeline.error);
    return (
      <Block id={id} state={state}>
        {state === 'notFound' ? (
          <Empty text={t('conversation.notFound')} />
        ) : state === 'noRight' ? (
          <NoRight />
        ) : state === 'notSetUp' ? (
          <NotSetUp mayCustomize={inbox.mayCustomize} />
        ) : (
          <LoadError onRetry={timeline.refetch} />
        )}
      </Block>
    );
  }
  const loading = timeline.status === 'pending';
  return (
    <Block id={id} state={loading ? 'loading' : 'ready'} frame={frame}>
      {/* On a desktop as high as the screen leaves it below the bar and the title of the page
          (8.75rem: `AppShell`, `PageHeader`): the timeline takes what the header and the reply do not need. */}
      <div className="flex min-w-0 flex-col gap-4 rounded-[12px] border border-border bg-card p-4 text-card-foreground md:min-h-[calc(100svh-8.75rem-env(safe-area-inset-top,0px)-var(--below))] md:p-5">
        <Header
          inbox={inbox}
          leadId={leadId}
          conversations={conversations.items}
          waitingId={mayAnswer ? (timeline.newestInbound?.conversationId ?? null) : null}
          actions={book}
        />
        {/* Without content, also when its blocks draw nothing, it takes no room. */}
        <div data-slot="inbox-subject" className="min-w-0 empty:hidden">
          {subject}
        </div>
        {loading ? (
          <LoadingTimeline />
        ) : (
          <ReplyProvider value={reply}>
            <DraftsProvider value={drafts}>
              <Timeline timeline={timeline} conversations={conversations.items} fields={fields} />
              <ReplyBox
                newestInbound={timeline.newestInbound}
                conversations={conversations}
                fields={fields}
                emit={emit}
                above={
                  inbox.ai ? <DraftOutcome timeline={timeline} message={fields.message} /> : null
                }
              />
            </DraftsProvider>
          </ReplyProvider>
        )}
      </div>
    </Block>
  );
}

export default function InboxConversationBlock({
  id,
  settings,
  slots,
  emit,
}: BlockProps<InboxConversationSettings>) {
  const { t } = useTranslation('inbox');
  const { recordTypes, scope } = usePageScope();
  const inbox = useInbox();
  const fields = useMemo(() => conversationFields(recordTypes), [recordTypes]);
  const leadId = resolveRecordId(settings.leadId, scope);

  if (!inbox) {
    return (
      <Block id={id} state="unavailable">
        <Empty text={t('unavailable')} />
      </Block>
    );
  }
  if (!fields) {
    return (
      <Block id={id} state="missingFields">
        <MissingFields />
      </Block>
    );
  }
  if (!leadId) {
    return (
      <Block id={id} state="notFound">
        <Empty text={t('conversation.notFound')} />
      </Block>
    );
  }
  // Another lead is another conversation: nothing of the one before is kept.
  return (
    <ChangeRights key={leadId}>
      <Conversation
        id={id}
        leadId={leadId}
        inbox={inbox}
        fields={fields}
        subject={slots?.subject}
        emit={emit}
      />
    </ChangeRights>
  );
}
