// Whom the member talks to, who is responsible, and the state of the conversation (TUI17,
// QU17.12). The lead is read with `useLead`, which is never polled. "Lead assigned to" is the
// lead's own assignee, which the list filters by; a conversation's is named as the conversation's.
import { useTranslation } from '@erp/i18n';
import { Avatar, AvatarFallback, Skeleton } from '@erp/ui';
import { type ReactNode, useMemo, useRef, useState } from 'react';
import { usePageScope } from '../../hooks.ts';
import { useChangeRight, useMayChangeNone } from '../../inbox/rights.tsx';
import { LoadError } from '../../inbox/States.tsx';
import type { InboxAccess, InboxConversationItem, InboxLeadState } from '../../inbox.ts';
import { AiState } from './AiState.tsx';
import {
  ConversationList,
  Note,
  Problem,
  useConversationParts,
  useWrite,
} from './ConversationState.tsx';
import { fieldOf, headerTypes, initials, leadView } from './header-model.ts';
import { PersonChoice } from './PersonChoice.tsx';
import { channelsOf } from './timeline-model.ts';

/** As high as the loaded header of a lead with one conversation. */
function Loading() {
  return (
    <div data-slot="inbox-header" aria-hidden="true" className="flex flex-col gap-3">
      <div className="flex items-center gap-3.5">
        <Skeleton className="size-12 rounded-full" />
        <div className="flex flex-col gap-0.5">
          {/* The state beside the name is higher than the name. */}
          <div className="flex h-9 items-center max-md:h-11">
            <Skeleton className="h-8 w-48" />
          </div>
          <Skeleton className="h-5 w-64" />
        </div>
      </div>
      <Skeleton className="h-9 w-56 max-md:h-11" />
    </div>
  );
}

interface HeaderProps {
  inbox: InboxAccess;
  leadId: string;
  conversations: readonly InboxConversationItem[];
  /** Where the customer wrote last; null for a member who may not answer. */
  waitingId: string | null;
  /** Buttons at the end of the header line; without any they take no room. */
  actions?: ReactNode;
}

function Loaded({
  inbox,
  row,
  conversations,
  waitingId,
  actions,
}: Omit<HeaderProps, 'leadId'> & { row: NonNullable<InboxLeadState['row']> }) {
  const { t } = useTranslation('inbox');
  const { recordTypes } = usePageScope();
  const types = useMemo(() => headerTypes(recordTypes), [recordTypes]);
  const kinds = useMemo(
    () =>
      types.conversation
        ? channelsOf(conversations, types.conversation)
        : new Map<string, string>(),
    [conversations, types],
  );
  const lead = leadView(row, types.lead);
  const right = useChangeRight(types.lead?.typeId ?? '', row);
  const busy = useRef(false);
  const assignee = useWrite(lead.assignee, right.refused, busy);
  const assigneeField = fieldOf(types.lead, 'assignee');
  const mayAssign = right.may && assigneeField?.readonly !== true;
  const control = useRef<HTMLButtonElement>(null);

  // One conversation stands in the header itself; several stand in a list below it.
  const only = conversations.length === 1 ? (conversations[0] ?? null) : null;
  const parts = useConversationParts(inbox, only, types);
  const isLeadReadOnly = Boolean(assigneeField && !mayAssign);
  // Of several that were never the member's to change one sentence says it, below them all.
  const mayChangeNone = useMayChangeNone(
    types.conversation?.typeId ?? '',
    conversations.map((c) => c.row),
  );
  const isListReadOnly =
    conversations.length > 1 &&
    mayChangeNone &&
    fieldOf(types.conversation, 'status') !== undefined;
  // One sentence for all that is read-only; and for the AI of the one conversation.
  const hasNote = isLeadReadOnly || parts.isReadOnly || isListReadOnly;
  const [aiRefused, setAiRefused] = useState(false);
  const refusals = [assignee.wasRefused, parts.wasRefused, only !== null && aiRefused].filter(
    Boolean,
  ).length;
  // Of several, this or the row of each says it (the block needs the field of the state); the AI says
  // it itself after a refusal, which takes the pressed button away.
  const isSaidOfAi = only !== null ? hasNote : !aiRefused;

  const note = hasNote ? <Note isNew={refusals > 0} refusals={refusals} /> : null;
  return (
    <div data-slot="inbox-header" className="flex min-w-0 flex-col gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-2">
        {lead.name ? (
          <Avatar aria-hidden="true" className="size-12">
            <AvatarFallback className="bg-secondary text-base font-bold text-secondary-foreground">
              {initials(lead.name)}
            </AvatarFallback>
          </Avatar>
        ) : null}
        <div className="flex min-w-0 flex-1 basis-40 flex-col gap-0.5">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            {lead.name === null ? null : (
              <h2 className="min-w-0 text-[26px] leading-8 font-bold tracking-[-0.02em] wrap-anywhere max-md:text-[20px]">
                {/* In its own direction: the marks at its end stay at its end. */}
                <bdi>{lead.name || t('list.unknownLead')}</bdi>
              </h2>
            )}
            {parts.state}
          </div>
          {lead.email || lead.phone ? (
            <p className="flex min-w-0 flex-wrap gap-x-3 text-sm text-muted-foreground">
              {lead.email ? (
                <span className="min-w-0 wrap-anywhere">
                  <span className="sr-only">{t('conversation.email')} </span>
                  {lead.email}
                </span>
              ) : null}
              {lead.phone ? (
                <span className="min-w-0 wrap-anywhere">
                  <span className="sr-only">{t('conversation.phone')} </span>
                  <bdi dir="ltr">{lead.phone}</bdi>
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div data-slot="inbox-header-actions" className="flex flex-wrap gap-2 max-md:w-full">
            {actions}
          </div>
        ) : null}
      </div>
      {types.conversation ? (
        <AiState
          inbox={inbox}
          leadId={row.id}
          conversations={conversations}
          kinds={kinds}
          waitingId={waitingId}
          typeId={types.conversation.typeId}
          isSaid={isSaidOfAi}
          onRefused={() => setAiRefused(true)}
        />
      ) : null}
      {parts.stateProblem}
      {/* Side by side where there is room, which the messages below get. */}
      <div className="flex min-w-0 flex-wrap items-start gap-x-6 gap-y-3 empty:hidden [&>[role=alert]]:basis-full">
        {assigneeField ? (
          <PersonChoice
            label={t('conversation.leadAssignedTo')}
            value={assignee.shown}
            field={assigneeField}
            may={mayAssign}
            isBusy={assignee.isPending}
            control={control}
            onChoose={(userId) => void assignee.write(userId, () => inbox.assignLead(row, userId))}
          />
        ) : null}
        <Problem problem={assignee.problem} />
        {parts.assignee}
        {parts.assigneeProblem}
      </div>
      {isListReadOnly ? null : note}
      {conversations.length > 1 ? (
        <ConversationList
          inbox={inbox}
          items={conversations}
          kinds={kinds}
          types={types}
          isSaid={isListReadOnly}
        />
      ) : null}
      {isListReadOnly ? note : null}
    </div>
  );
}

export function Header({ inbox, leadId, conversations, waitingId, actions }: HeaderProps) {
  const { row, status, refetch } = inbox.useLead(leadId);
  if (status === 'pending') return <Loading />;
  if (status === 'error') return <LoadError onRetry={refetch} />;
  // Who may not read the lead gets the state of the whole block from the timeline.
  if (!row) return null;
  return (
    <Loaded
      inbox={inbox}
      row={row}
      conversations={conversations}
      waitingId={waitingId}
      {...(actions ? { actions } : {})}
    />
  );
}
