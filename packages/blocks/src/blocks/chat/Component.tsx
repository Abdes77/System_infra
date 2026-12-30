// The chat block in the page: the conversation and an input. A question goes to the server through
// `useAsk`; the answer is computed from records the user may read. Whether the conversation is kept
// and what state it is in is `useConversation`'s; the browser decides nothing of it.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Badge, Button, Input } from '@erp/ui';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { useAsk } from '../../hooks.ts';
import { ConversationList } from './ConversationList.tsx';
import { focusIsLost } from './focus.ts';
import { Messages } from './Messages.tsx';
import type { ChatSettings } from './settings.ts';
import { useConversation } from './useConversation.ts';
import { useDecisions } from './useDecisions.ts';
import { useSaid } from './useSaid.ts';

/** What the states without an input say, under `records:chat.`. */
const ENDED = { full: 'history.full', closed: 'history.closed', gone: 'history.gone' } as const;

export default function ChatBlock({ id, settings }: BlockProps<ChatSettings>) {
  const { t, i18n } = useTranslation('records');
  const available = useAsk() !== null;
  const view = useConversation();
  const { decisions, told, waitsIn } = useDecisions(view);
  const said = useSaid(view, told);
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const wayOn = useRef<HTMLButtonElement>(null);
  const toInput = useRef(false);
  const noticeId = useId();

  const { state, status, failed, pending } = view;
  const ended = state === 'open' ? null : ENDED[state];
  const asks = ended === null && status !== 'error';

  // The input comes and goes with the state; the focus is not lost with it.
  useEffect(() => {
    if (!asks) {
      if (focusIsLost(wayOn.current)) wayOn.current?.focus();
    } else if (toInput.current) {
      input.current?.focus();
    }
    toInput.current = false;
  }, [asks]);

  if (!available) {
    return (
      <p data-slot="chat-block" data-block-id={id} role="status">
        {t('chat.unavailable')}
      </p>
    );
  }

  const send = (event: FormEvent) => {
    event.preventDefault();
    if (draft.trim() === '' || pending || status !== 'ready') return;
    view.send(draft);
    setDraft('');
    input.current?.focus();
  };
  const startNew = () => {
    toInput.current = true;
    view.startNew();
  };
  // From the list the input may be there already, and the focus moves at once.
  const startFromList = () => {
    view.startNew();
    if (input.current) input.current.focus();
    else toInput.current = true;
  };
  const openAgain = () => {
    toInput.current = true;
    if (view.id !== null) view.open(view.id);
  };
  const retry = () => {
    failed?.retry?.();
    input.current?.focus();
  };

  const heading = (settings.title && pickText(settings.title, i18n.language)) || t('chat.label');
  const placeholder = settings.placeholder
    ? pickText(settings.placeholder, i18n.language)
    : t('chat.placeholder');

  return (
    <section
      data-slot="chat-block"
      data-block-id={id}
      aria-label={heading}
      className="bg-card text-card-foreground @container relative flex w-full min-w-0 flex-col rounded-xl border p-4.5"
    >
      <div className="flex min-w-0 flex-col gap-3.5 @3xl:flex-row @3xl:items-start">
        {view.kept ? (
          <ConversationList view={view} onNew={startFromList} waitsIn={waitsIn} />
        ) : null}
        <div className="flex min-w-0 flex-1 flex-col gap-3.5">
          <div className="flex items-center gap-2.5">
            <h2 className="min-w-0 text-base font-bold wrap-anywhere">{heading}</h2>
            <Badge variant="signal">{t('chat.badge')}</Badge>
          </div>
          <Messages view={view} decisions={decisions} />
          {failed && failed.errorKey !== ended ? (
            <div className="flex flex-wrap items-center gap-2">
              <p role="alert" className="text-destructive text-sm">
                {t(`chat.${failed.errorKey}`)}
              </p>
              {failed.retry ? (
                <Button variant="outline" size="sm" onClick={retry}>
                  {t('chat.history.retry')}
                </Button>
              ) : null}
            </div>
          ) : null}
          {asks ? (
            <form className="flex gap-2" onSubmit={send}>
              <Input
                ref={input}
                value={draft}
                maxLength={4000}
                placeholder={placeholder}
                aria-label={t('chat.input')}
                onChange={(e) => setDraft(e.target.value)}
              />
              <Button type="submit" disabled={pending || status !== 'ready' || draft.trim() === ''}>
                {t('chat.send')}
              </Button>
            </form>
          ) : (
            <div className="flex flex-col items-start gap-2.5">
              <p
                id={noticeId}
                // Said at once, but not when a full conversation is opened or just got its last answer.
                role={state === 'full' && !failed ? undefined : 'alert'}
                className="text-sm"
              >
                {t(`chat.${ended ?? 'history.loadFailed'}`)}
              </p>
              <div data-slot="chat-way-on" className="flex flex-wrap gap-2">
                {ended === null ? (
                  <Button ref={wayOn} variant="outline" onClick={openAgain}>
                    {t('chat.history.retry')}
                  </Button>
                ) : null}
                <Button
                  ref={ended === null ? undefined : wayOn}
                  aria-describedby={noticeId}
                  onClick={startNew}
                >
                  {t('chat.history.new')}
                </Button>
              </div>
            </div>
          )}
          {view.kept ? null : (
            <p className="text-muted-foreground text-xs">{t('chat.history.notSaved')}</p>
          )}
          <p role="status" className="sr-only">
            {said}
          </p>
        </div>
      </div>
    </section>
  );
}
