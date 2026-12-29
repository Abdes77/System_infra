// The state of a conversation and its own assignee, and the list of them where a lead has several.
// A change is shown at once; a refusal puts the old value back and says why. After a conflict the
// data layer holds the new value, and nothing is written over it.
import { useTranslation } from '@erp/i18n';
import { Badge, Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@erp/ui';
import { type ReactNode, type RefObject, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChannelIcon, channelName } from '../../inbox/channels.tsx';
import { refusalKey } from '../../inbox/refusals.ts';
import { RightNote, useChangeRight } from '../../inbox/rights.tsx';
import type {
  InboxAccess,
  InboxConversationItem,
  InboxConversationStatus,
  InboxRefusal,
} from '../../inbox.ts';
import {
  CONVERSATION_STATES,
  type ConversationView,
  conversationView,
  fieldOf,
  type HeaderTypes,
} from './header-model.ts';
import { PersonChoice } from './PersonChoice.tsx';

/**
 * One value that is written with its version: the lead's assignee, a conversation's state or
 * assignee. `shown` is what was chosen while the call is under way, else what the server holds.
 * `busy` is shared by the values of one record: a second write before the answer would name the
 * old version, and be told that somebody else changed it.
 */
export function useWrite<T>(current: T, refused: () => void, busy: RefObject<boolean>) {
  const [pending, setPending] = useState<{ value: T } | null>(null);
  /** `nth` differs for each, so that the same sentence is read out again. */
  const [problem, setProblem] = useState<{ text: string; nth: number } | null>(null);
  const [wasRefused, setRefused] = useState(false);
  const count = useRef(0);
  return {
    shown: pending ? pending.value : current,
    problem,
    isPending: pending !== null,
    /** The server refused the right just now, not: it was missing from the start. */
    wasRefused,
    async write(value: T, call: () => unknown) {
      if (busy.current || value === current) return;
      busy.current = true;
      setPending({ value });
      setProblem(null);
      try {
        await call();
      } catch (error) {
        const refusal = error as InboxRefusal;
        if (refusal.code === 'FORBIDDEN') {
          setRefused(true);
          refused();
        } else {
          count.current += 1;
          const text = refusal.code === 'CONFLICT' ? 'conversation.conflict' : refusalKey(refusal);
          setProblem({ text, nth: count.current });
        }
      }
      busy.current = false;
      setPending(null);
    },
  };
}

export function Problem({ problem }: { problem: { text: string; nth: number } | null }) {
  const { t } = useTranslation('inbox');
  if (!problem) return null;
  return (
    <p key={problem.nth} role="alert" className="text-sm text-destructive">
      {t(problem.text)}
    </p>
  );
}

/**
 * The sentence of a missing right. One that comes with a refusal is read out, and takes the focus
 * that the control left behind. `refusals` counts them where one sentence stands for several
 * controls: a later one takes its control away too.
 */
export function Note({ isNew, refusals = 0 }: { isNew: boolean; refusals?: number }) {
  const { t } = useTranslation('inbox');
  const note = useRef<HTMLDivElement>(null);
  // `refusals` is not read, but each new one can lose the focus.
  useLayoutEffect(() => {
    if (isNew && document.activeElement === document.body) {
      note.current?.querySelector('p')?.focus();
    }
  }, [isNew, refusals]);
  return (
    <div ref={note} role={isNew ? 'alert' : undefined}>
      <RightNote>{t('conversation.readOnlyRights')}</RightNote>
    </div>
  );
}

const BADGES = {
  open: { variant: 'secondary', className: '' },
  pending: { variant: 'outline', className: '' },
  closed: { variant: 'default', className: 'bg-muted text-muted-foreground' },
} as const;

function StateBadge({ status }: { status: InboxConversationStatus }) {
  const { t } = useTranslation('inbox');
  const { variant, className } = BADGES[status];
  return (
    <Badge variant={variant} data-state-badge={status} className={`font-semibold ${className}`}>
      {t(`conversation.state.${status}`)}
    </Badge>
  );
}

interface ConversationParts {
  /** The state: a control, or only its badge. */
  state: ReactNode;
  /** The conversation's own assignee; null when it has none. */
  assignee: ReactNode;
  /** Why a change of the state, and of the assignee, did not go through. */
  stateProblem: ReactNode;
  assigneeProblem: ReactNode;
  /** A control the member sees is read-only for a missing right. */
  isReadOnly: boolean;
  wasRefused: boolean;
}

/**
 * The parts of one conversation, for the header line (one conversation) or for its row (several).
 * Without an item there is nothing to draw.
 */
export function useConversationParts(
  inbox: InboxAccess,
  item: InboxConversationItem | null,
  types: HeaderTypes,
  describedBy?: string,
): ConversationParts {
  const { t } = useTranslation('inbox');
  const right = useChangeRight(types.conversation?.typeId ?? '', item?.row);
  const view: ConversationView = item
    ? conversationView(item, types.conversation)
    : { status: null, assignee: null, detail: '' };
  const busy = useRef(false);
  const state = useWrite(view.status, right.refused, busy);
  const assignee = useWrite(view.assignee, right.refused, busy);
  const statusField = fieldOf(types.conversation, 'status');
  const assigneeField = fieldOf(types.conversation, 'assignee');
  const maySetState = right.may && statusField?.readonly !== true;
  const mayAssign = right.may && assigneeField?.readonly !== true;

  // A control that goes away leaves the keyboard on the one that stays.
  const select = useRef<HTMLButtonElement>(null);
  const person = useRef<HTMLButtonElement>(null);
  const isLost = useRef(false);
  useLayoutEffect(() => {
    if (!isLost.current) return;
    isLost.current = false;
    select.current?.focus();
  });

  const hasAssignee = Boolean(item && assigneeField && view.assignee !== null);
  const isBusy = state.isPending || assignee.isPending;
  return {
    state:
      item && statusField && state.shown !== null ? (
        maySetState ? (
          <Select
            value={state.shown}
            onValueChange={(next) => {
              const status = CONVERSATION_STATES.find((s) => s === next);
              if (status) void state.write(status, () => inbox.setStatus(item, status));
            }}
          >
            <SelectTrigger
              ref={select}
              aria-label={t('conversation.state.label')}
              aria-describedby={describedBy}
              // Not `disabled`: the focus stays. A choice meanwhile is not taken.
              aria-disabled={isBusy}
              className="aria-disabled:opacity-50 max-md:data-[size=default]:h-11"
            >
              <SelectValue>
                <StateBadge status={state.shown} />
              </SelectValue>
            </SelectTrigger>
            <SelectContent position="popper">
              {CONVERSATION_STATES.map((status) => (
                <SelectItem key={status} value={status} className="max-md:min-h-11">
                  {t(`conversation.state.${status}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <span>
            <span className="sr-only">{t('conversation.state.label')} </span>
            <StateBadge status={state.shown} />
          </span>
        )
      ) : null,
    assignee:
      hasAssignee && item && assigneeField ? (
        <PersonChoice
          label={t('conversation.assignedTo')}
          value={assignee.shown}
          field={assigneeField}
          may={mayAssign}
          isBusy={isBusy}
          control={person}
          onLost={() => {
            isLost.current = true;
          }}
          describedBy={describedBy}
          onChoose={(userId) => void assignee.write(userId, () => inbox.assign(item, userId))}
        />
      ) : null,
    stateProblem: <Problem problem={state.problem} />,
    assigneeProblem: <Problem problem={assignee.problem} />,
    isReadOnly: Boolean(item && ((statusField && !maySetState) || (hasAssignee && !mayAssign))),
    wasRefused: state.wasRefused || assignee.wasRefused,
  };
}

function ConversationRow({
  inbox,
  item,
  kind,
  types,
  isSaid,
}: {
  inbox: InboxAccess;
  item: InboxConversationItem;
  kind: string | null;
  types: HeaderTypes;
  isSaid: boolean;
}) {
  const { t } = useTranslation('inbox');
  const id = useId();
  const parts = useConversationParts(inbox, item, types, id);
  const { detail } = conversationView(item, types.conversation);
  return (
    <li
      data-conversation-id={item.row.id}
      className="flex min-w-0 flex-col gap-2 border-t border-border pt-2"
    >
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span id={id} className="flex min-w-0 items-center gap-2 text-sm">
          <ChannelIcon kind={kind} />
          <span className="font-semibold">{channelName(t, kind)}</span>
          {/* In its own direction: a phone number would be turned round in a page read from right
              to left. */}
          <bdi className="min-w-0 text-muted-foreground wrap-anywhere">{detail}</bdi>
        </span>
        {parts.state}
      </div>
      {parts.stateProblem}
      {parts.assignee}
      {parts.assigneeProblem}
      {parts.isReadOnly && !isSaid ? <Note isNew={parts.wasRefused} /> : null}
    </li>
  );
}

export function ConversationList({
  inbox,
  items,
  kinds,
  types,
  isSaid,
}: {
  inbox: InboxAccess;
  items: readonly InboxConversationItem[];
  kinds: ReadonlyMap<string, string>;
  types: HeaderTypes;
  /** One sentence says for all of them that they are read-only. */
  isSaid: boolean;
}) {
  return (
    <ul data-slot="inbox-conversations" className="flex min-w-0 flex-col gap-2">
      {items.map((item) => (
        <ConversationRow
          key={item.row.id}
          inbox={inbox}
          item={item}
          kind={kinds.get(item.row.id) ?? null}
          types={types}
          isSaid={isSaid}
        />
      ))}
    </ul>
  );
}
