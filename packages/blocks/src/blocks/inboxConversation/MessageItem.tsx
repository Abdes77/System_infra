// One message of the timeline: who, on which channel and when; the bubble; how far it got. What a
// customer wrote is text and stays text: no markup, no links. The first words of an item are who
// wrote and the channel, for a screen reader that reads the item alone.
import { useTranslation } from '@erp/i18n';
import { Badge, cn } from '@erp/ui';
import { memo, type ReactNode, useId, useState } from 'react';
import { SenderNotConfirmedIcon } from '../../icons.ts';
import { ChannelIcon, channelName } from '../../inbox/channels.tsx';
import type { KeyedType } from '../../inbox/keyed-type.ts';
import { notSentKey } from '../../inbox/not-sent.ts';
import type { InboxAttempt, InboxMessageItem } from '../../inbox.ts';
import { Attachments } from './Attachments.tsx';
import { AttemptActions } from './AttemptActions.tsx';
import { DraftActions } from './DraftActions.tsx';
import { RetryButton } from './RetryButton.tsx';
import { customerWritesFirst } from './reply-model.ts';
import { type MessageView, messageView, sameMessage } from './timeline-model.ts';

/** `delivery.*` of the catalog, but those with words of their own here. */
const DELIVERY = ['stored', 'staged', 'queued', 'sending', 'sent', 'delivered', 'read'];
const NOT_SENT = ['failed', 'skipped'];

interface Clock {
  time: Intl.DateTimeFormat;
  full: Intl.DateTimeFormat;
}
// Making a format is slow and a long timeline needs it for every message.
const clocks = new Map<string, Clock>();
function clockOf(lang: string): Clock {
  let clock = clocks.get(lang);
  if (!clock) {
    clock = {
      time: new Intl.DateTimeFormat(lang, { timeStyle: 'short' }),
      full: new Intl.DateTimeFormat(lang, { dateStyle: 'full', timeStyle: 'short' }),
    };
    clocks.set(lang, clock);
  }
  return clock;
}

/** The hour and minute; the day stands above, and the full time is given on hover. */
function ClockTime({ iso }: { iso: string }) {
  const { i18n } = useTranslation('inbox');
  if (iso === '') return null;
  const at = Date.parse(iso);
  const { time, full } = clockOf(i18n.language);
  return (
    <time dateTime={iso} title={full.format(at)} className="tabular-nums">
      {time.format(at)}
    </time>
  );
}

type Side = MessageView['side'];

/** The line above a bubble. */
function Meta({ who, channel, iso }: { who: ReactNode; channel: string | null; iso: string }) {
  const { t } = useTranslation('inbox');
  return (
    <div className="flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
      {who}{' '}
      {channel === null ? null : (
        <span data-channel={channel} className="inline-flex items-center gap-1">
          <ChannelIcon kind={channel} />
          {channelName(t, channel)}
        </span>
      )}{' '}
      <ClockTime iso={iso} />
    </div>
  );
}

const SIDE: Record<Side, string> = {
  in: 'items-start',
  out: 'items-end',
};
const BUBBLE: Record<Side | 'draft', string> = {
  in: 'rounded-es-[4px] bg-muted text-foreground',
  out: 'rounded-ee-[4px] bg-primary text-primary-foreground',
  draft: 'rounded-ee-[4px] border border-dashed border-muted-foreground bg-card text-foreground',
};
const WIDTH = 'max-w-[85%] md:max-w-[70%]';

function Bubble({ look, children }: { look: keyof typeof BUBBLE; children: ReactNode }) {
  return (
    <div
      data-slot="inbox-bubble"
      className={cn(
        'flex min-w-0 flex-col gap-1 rounded-[12px] px-3.5 py-2.5 text-sm leading-[1.45]',
        WIDTH,
        BUBBLE[look],
      )}
    >
      {children}
    </div>
  );
}

/**
 * Text as it was written; its own direction, whatever the page's. `wrap-anywhere`: with
 * `break-words` a word of 20,000 characters breaks too, but makes the page as wide as it could be.
 */
function PlainText({ children }: { children: string }) {
  return (
    <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
      {children}
    </p>
  );
}

/**
 * The subject with its label. The label has the direction of the page, the subject its own, and no
 * direction mark in it reaches the label.
 */
function Subject({ children }: { children: string }) {
  const { t } = useTranslation('inbox');
  const [before, after] = t('conversation.subject', { subject: '\n' }).split('\n');
  return (
    <p className="font-semibold wrap-anywhere whitespace-pre-wrap">
      {before}
      <bdi>{children}</bdi>
      {after}
    </p>
  );
}

/** The mark of an e-mail whose sender's address could not be confirmed; a press explains it. */
function SenderNotConfirmed() {
  const { t } = useTranslation('inbox');
  const [open, setOpen] = useState(false);
  const hint = useId();
  return (
    <div data-slot="sender-not-confirmed" className={cn('flex flex-col items-start gap-1', WIDTH)}>
      <Badge asChild variant="outline">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={hint}
          aria-describedby={hint}
          className="min-h-6 cursor-pointer outline-none [&>svg]:size-3.5"
          onClick={() => setOpen(!open)}
        >
          <SenderNotConfirmedIcon aria-hidden="true" focusable="false" />
          {t('conversation.senderNotConfirmed')}
        </button>
      </Badge>
      <p id={hint} hidden={!open} className="text-xs text-muted-foreground">
        {t('conversation.senderNotConfirmedHint')}
      </p>
    </div>
  );
}

function Delivery({
  view,
  item,
  channel,
}: {
  view: MessageView;
  item: InboxMessageItem;
  channel: string | null;
}) {
  const { t } = useTranslation('inbox');
  const { delivery, errorCode, wasSent } = view;
  if (delivery === null) return null;
  // Every other skipped message has a code: this is a draft that was discarded or replaced, and
  // whose record is still there.
  if (delivery === 'skipped' && errorCode === null) {
    return (
      <p data-delivery={delivery} className="text-xs text-muted-foreground">
        {t('ai.draftDiscarded')}
      </p>
    );
  }
  if (NOT_SENT.includes(delivery)) {
    // Sending it again changes nothing then; on WhatsApp the way leads to the approved messages.
    const isTooLate = errorCode === 'inbox_window_closed';
    const reason =
      isTooLate && customerWritesFirst(channel) ? 'reply.windowClosedChat' : notSentKey(errorCode);
    // The channel gave no answer: that it was not sent is not known either.
    const isUnknown = reason === 'notSent.send_failed';
    // The channel took it and said later that it did not arrive (a bounce, a refused number).
    const isUndelivered = delivery === 'failed' && wasSent && reason === 'notSent.general';
    const title = isUndelivered ? 'delivery.undelivered' : 'notSent.title';
    return (
      <>
        <p data-delivery={delivery} className={cn('text-end text-xs text-muted-foreground', WIDTH)}>
          <span className={cn('font-semibold', isUnknown ? 'text-foreground' : 'text-destructive')}>
            {t(isUnknown ? 'reply.unknown' : title)}
          </span>{' '}
          {t(isUndelivered ? 'notSent.undelivered' : reason)}
        </p>
        {delivery === 'failed' && (!isTooLate || channel === 'whatsapp') ? (
          <RetryButton item={item} channel={channel} isTooLate={isTooLate} isText={view.isText} />
        ) : null}
      </>
    );
  }
  // A state this version does not know is left out.
  if (!DELIVERY.includes(delivery)) return null;
  return (
    <p data-delivery={delivery} className="text-xs text-muted-foreground">
      {t(`delivery.${delivery}`)}
    </p>
  );
}

function Who({ view, name }: { view: MessageView; name: string | undefined }) {
  const { t } = useTranslation('inbox');
  const { author } = view;
  if (author === null && !view.draft) return null;
  if (view.draft || author === 'ai') {
    return (
      <Badge variant="signal" className="font-semibold">
        {t(view.draft ? 'ai.draft' : 'ai.badge')}
      </Badge>
    );
  }
  const text = (author === 'member' && name) || t(`conversation.author.${author}`);
  return <span className="font-medium text-foreground">{text}</span>;
}

interface MessageItemProps {
  item: InboxMessageItem;
  message: KeyedType;
  /** The kind of the message's channel; null when nothing tells it. */
  channel: string | null;
  /** The name of the member who wrote it, once it is known. */
  name: string | undefined;
}

/** Drawn again only when what it shows changed: a long timeline has hundreds. */
export const MessageItem = memo(
  function MessageItem({ item, message, channel, name }: MessageItemProps) {
    const { t } = useTranslation('inbox');
    const view = messageView(item, message, channel);
    const bubble = (
      <Bubble look={view.draft ? 'draft' : view.side}>
        {view.subject ? <Subject>{view.subject}</Subject> : null}
        {view.body ? <PlainText>{view.body}</PlainText> : null}
        {view.fileIds.length > 0 ? (
          <Attachments messageId={item.row.id} ids={view.fileIds} />
        ) : view.body ? null : (
          <p className="italic">{t('conversation.noText')}</p>
        )}
      </Bubble>
    );
    return (
      <li
        data-message-id={item.row.id}
        data-side={view.side}
        className={cn('flex min-w-0 flex-col gap-1', SIDE[view.side])}
      >
        <Meta who={<Who view={view} name={name} />} channel={channel} iso={view.sentAt} />
        {view.draft ? (
          <DraftActions item={item} body={view.body} channel={channel}>
            {bubble}
          </DraftActions>
        ) : (
          bubble
        )}
        {view.senderNotConfirmed ? <SenderNotConfirmed /> : null}
        <Delivery view={view} item={item} channel={channel} />
      </li>
    );
  },
  (a, b) =>
    a.message === b.message &&
    a.channel === b.channel &&
    a.name === b.name &&
    sameMessage(a.item, b.item),
);

/** A press the server has not confirmed. */
export const AttemptItem = memo(function AttemptItem({
  attempt,
  channel,
  name,
}: {
  attempt: InboxAttempt;
  channel: string | null;
  name: string | undefined;
}) {
  const { t } = useTranslation('inbox');
  const { input, state } = attempt;
  const text = 'text' in input ? input.text : (input.template.preview ?? input.template.name);
  return (
    <li
      data-attempt={state}
      // The member's own words are read when the server's message takes this one's place; that
      // nobody knows whether they went out is said at once.
      aria-live={state === 'sending' ? 'off' : undefined}
      className={cn('flex min-w-0 flex-col gap-1', SIDE.out)}
    >
      <Meta
        who={
          <span className="font-medium text-foreground">
            {name ?? t('conversation.author.member')}
          </span>
        }
        channel={channel}
        iso={attempt.at}
      />
      <Bubble look="out">
        <PlainText>{text}</PlainText>
      </Bubble>
      <p
        key={state}
        className={cn(
          'text-xs',
          state === 'unknown' ? 'font-semibold text-foreground' : 'text-muted-foreground',
        )}
      >
        {t(`reply.${state}`)}
      </p>
      {state === 'unknown' ? <AttemptActions attempt={attempt} channel={channel} /> : null}
    </li>
  );
});
