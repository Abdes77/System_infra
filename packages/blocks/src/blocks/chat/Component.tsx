// The chat block in the page: a message list and an input. A question goes to the server through
// `useAsk`; the answer is computed from records the user may read. The conversation is UI state:
// nothing is stored, and a reload starts a new one.
import { text as pickText, useTranslation } from '@erp/i18n';
import { Button, Input } from '@erp/ui';
import { type FormEvent, useRef, useState } from 'react';
import type { BlockProps } from '../../contract.ts';
import { type AskMessage, useAsk } from '../../hooks.ts';
import { errorKey, withQuestion } from './conversation.ts';
import type { ChatSettings } from './settings.ts';

export default function ChatBlock({ id, settings }: BlockProps<ChatSettings>) {
  const { t, i18n } = useTranslation('records');
  const runner = useAsk();
  const [messages, setMessages] = useState<AskMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);

  if (!runner) {
    return (
      <p data-slot="chat-block" data-block-id={id} role="status">
        {t('chat.unavailable')}
      </p>
    );
  }

  const send = async (event: FormEvent) => {
    event.preventDefault();
    const question = draft.trim();
    if (question === '' || busy.current) return;
    busy.current = true;
    const asked = withQuestion(messages, question);
    setMessages(asked);
    setDraft('');
    setError(null);
    setPending(true);
    try {
      const result = await runner.ask(asked);
      if (result.stopped === 'step_limit' || result.answer === '') {
        setError('error.stepLimit');
      } else {
        setMessages([...asked, { role: 'assistant', content: result.answer }]);
      }
    } catch (failure) {
      setError(errorKey((failure as { code?: string } | null)?.code));
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  const title = settings.title ? pickText(settings.title, i18n.language) : '';
  const placeholder = settings.placeholder
    ? pickText(settings.placeholder, i18n.language)
    : t('chat.placeholder');

  return (
    <section
      data-slot="chat-block"
      data-block-id={id}
      aria-label={title || t('chat.label')}
      className="flex flex-col gap-3"
    >
      {title ? <h2 className="text-base font-medium">{title}</h2> : null}
      {/* The log holds the list: a list that is itself the log is no list to a screen reader. */}
      <div role="log" aria-live="polite" aria-label={t('chat.messages')} className="min-h-24">
        <ol className="flex flex-col gap-2">
          {messages.length === 0 ? (
            <li className="text-muted-foreground text-sm">{t('chat.empty')}</li>
          ) : null}
          {messages.map((m, at) => (
            <li
              // biome-ignore lint/suspicious/noArrayIndexKey: the conversation only grows at its end
              key={at}
              data-role={m.role}
              className={
                m.role === 'user'
                  ? 'bg-primary text-primary-foreground ms-auto max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap'
                  : 'bg-muted me-auto max-w-[85%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap'
              }
            >
              <span className="sr-only">
                {t(m.role === 'user' ? 'chat.you' : 'chat.assistant')}
              </span>
              {m.content}
            </li>
          ))}
          {pending ? (
            <li className="text-muted-foreground text-sm">
              <span role="status">{t('chat.thinking')}</span>
            </li>
          ) : null}
        </ol>
      </div>
      {error ? (
        <p role="alert" className="text-destructive text-sm">
          {t(`chat.${error}`)}
        </p>
      ) : null}
      <form className="flex gap-2" onSubmit={(e) => void send(e)}>
        <Input
          value={draft}
          maxLength={4000}
          placeholder={placeholder}
          aria-label={t('chat.input')}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button type="submit" disabled={pending || draft.trim() === ''}>
          {t('chat.send')}
        </Button>
      </form>
    </section>
  );
}
