// The console of a test channel: an administrator writes to the company as a customer would and
// sees the conversation. Plain lines only: replying, drafts and taking over belong to the
// conversation view. The messages are real ones: they create real leads.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Input,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Textarea,
} from '@erp/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type RefObject, useId, useRef, useState } from 'react';
import { api, configQuery, queryClient } from '../../../../api';
import type { PageMe } from '../../../../page-chunk';
import { formatWhen } from '../../connections';
import { channelsQuery } from '../channel-actions';
import type { Channel } from '../kinds';
import { ActionButton } from '../parts/action-button';
import { refusalAt, refusalsOf } from '../parts/error-text';
import { FailedCall } from '../parts/failed-call';
import { Field } from '../parts/field';
import { Loading } from '../parts/loading';
import { AS_LOADED, type InboxSettings, inboxSettingsQuery, refreshInbox } from '../parts/queries';
import { QueryState } from '../parts/query-state';
import { isReadOnly, ReadOnlyNote } from '../parts/read-only';
import { useSend } from '../parts/use-send';
import { useTestConversation } from './use-test-conversation';

/** The longest sender and text the server takes. */
const MAX_FROM = 200;
const MAX_TEXT = 20_000;

type Config = Awaited<ReturnType<typeof api.config.resolved>>['config'];

/** The word of each author of a message. */
const WHO = { customer: 'customer', member: 'team', ai: 'assistant', system: 'system' } as const;

/** Whether the member's own configuration lets them read the three types of the inbox. */
function mayRead(config: Config, bindings: NonNullable<InboxSettings['bindings']>): boolean {
  return ['inbox_conversation', 'inbox_message', 'lead'].every((key) =>
    config.recordTypes.some(
      (type) => type.id === bindings[key]?.typeId && type.access.read.allow === true,
    ),
  );
}

interface ConsoleProps {
  channel: Channel;
  me: PageMe;
  returnFocus: RefObject<HTMLElement | null>;
  onClose: () => void;
}

export function TestConsole({ channel, me, returnFocus, onClose }: ConsoleProps) {
  const { t } = useTranslation('channels');
  const settings = useQuery({ ...inboxSettingsQuery(), ...AS_LOADED }, queryClient);
  const config = useQuery(configQuery(), queryClient);
  return (
    <Sheet open onOpenChange={(open) => (open ? null : onClose())}>
      <SheetContent
        closeLabel={t('common:close')}
        className="w-full gap-0 bg-card text-card-foreground sm:max-w-120"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const back = returnFocus.current;
          (back?.isConnected
            ? back
            : document.querySelector<HTMLElement>('[data-slot="setup-title"]')
          )?.focus();
        }}
      >
        <SheetHeader className="gap-0.5 border-b px-6 py-5 pe-12">
          <SheetTitle className="text-lg font-bold break-words">
            {t('test.console.title', { name: channel.name })}
          </SheetTitle>
          <SheetDescription className="text-[13px]">{t('test.console.leads')}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-6">
          <QueryState query={settings}>
            {({ bindings, bound }) => (
              <QueryState query={config}>
                {(resolved) => (
                  <Console
                    channel={channel}
                    me={me}
                    bindings={bindings}
                    bound={bound}
                    config={resolved.config}
                  />
                )}
              </QueryState>
            )}
          </QueryState>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function Console({
  channel,
  me,
  bindings,
  bound,
  config,
}: {
  channel: Channel;
  me: PageMe;
  bindings: InboxSettings['bindings'];
  bound: boolean;
  config: Config;
}) {
  const { t, i18n } = useTranslation('channels');
  const runtime = useQueryClient();
  const base = useId();
  const channels = useQuery({ ...channelsQuery(), ...AS_LOADED }, queryClient);
  const current = channels.data?.items.find((c) => c.id === channel.id) ?? channel;
  const [from, setFrom] = useState('');
  const [text, setText] = useState('');
  const [said, setSaid] = useState<'sent' | 'resumed' | null>(null);
  const sendButton = useRef<HTMLButtonElement>(null);
  const status = useRef<HTMLParagraphElement>(null);

  const message = bindings?.inbox_message;
  // A binding that no longer fits names types that are gone: no question of rights then.
  const allowed = bindings === null || !bound || mayRead(config, bindings);
  const conversationField = message?.fields.conversation;
  // Nothing is taken in while the inbox is not connected or its binding is stale: no wait then.
  const talk = useTestConversation(
    bound && allowed && message && conversationField
      ? { typeId: message.typeId, conversationField }
      : null,
  );
  const denied = !allowed || talk.refused;

  const sending = useSend({
    mutationFn: (input: Parameters<typeof api.inbox.test.receive>[0]) =>
      api.inbox.test.receive(input),
    onMutate: () => setSaid(null),
    // A refusal may say that something changed underneath (`inbox_not_bound`, the status).
    onError: () => refreshInbox(runtime),
  });
  const resuming = useSend({
    mutationFn: () =>
      api.inbox.channels.update({
        id: current.id,
        expectedVersion: current.version,
        status: 'active',
      }),
    onSettled: () => refreshInbox(runtime),
  });

  const readOnly = isReadOnly(me);
  const readOnlyId = readOnly ? `${base}-read-only` : undefined;
  const at = (path: string) => refusalAt(sending.error, path);
  const inactive = refusalsOf(sending.error).some((r) => r.code === 'channel_inactive');

  const submit = () => {
    resuming.clear();
    sending.send({ channelId: channel.id, from, text }, ({ messageId }) => {
      // What was typed meanwhile stays.
      setText((now) => (now === text ? '' : now));
      setSaid('sent');
      talk.follow(messageId);
    });
  };
  const resume = () =>
    resuming.send(undefined, () => {
      sending.clear();
      setSaid('resumed');
      sendButton.current?.focus();
    });

  const state = talk.waiting && !denied ? 'waiting' : said;
  return (
    <div className="flex flex-col gap-4">
      <form
        noValidate
        aria-label={t('test.console.formName')}
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (!readOnly) submit();
        }}
      >
        <Field
          label={t('test.console.from')}
          help={t('test.console.fromHelp')}
          required
          refusal={at('from')}
        >
          {(control) => (
            <Input
              {...control}
              data-field="from"
              dir="auto"
              autoComplete="off"
              maxLength={MAX_FROM}
              readOnly={readOnly}
              className="max-md:h-11"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            />
          )}
        </Field>
        <Field label={t('test.console.text')} required refusal={at('text')}>
          {(control) => (
            <Textarea
              {...control}
              data-field="text"
              dir="auto"
              rows={3}
              maxLength={MAX_TEXT}
              readOnly={readOnly}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          )}
        </Field>
        {readOnlyId ? <ReadOnlyNote id={readOnlyId} /> : null}
        <FailedCall error={sending.error} shown={new Set(['from', 'text'])} />
        <FailedCall error={resuming.error} />
        <div className="flex flex-wrap gap-2">
          <ActionButton
            ref={sendButton}
            type="submit"
            data-slot="send"
            working={sending.working}
            workingLabel={t('test.console.sending')}
            offBecause={readOnlyId}
          >
            {t('test.console.send')}
          </ActionButton>
          {inactive ? (
            <ActionButton
              variant="outline"
              data-slot="resume"
              working={resuming.working}
              workingLabel={t('list.working.resume')}
              offBecause={readOnlyId}
              onClick={resume}
            >
              {t('test.console.resume')}
            </ActionButton>
          ) : null}
        </div>
      </form>
      <p
        ref={status}
        role="status"
        tabIndex={-1}
        data-slot="console-said"
        className="m-0 text-sm outline-none empty:-mt-4"
      >
        {state === null ? '' : t(`test.console.${state}`)}
      </p>
      {denied ? (
        <p data-slot="console-no-rights" className="m-0 text-sm">
          {t('test.console.noRights')}
        </p>
      ) : !bound ? (
        <p data-slot="console-not-connected" className="m-0 text-sm text-muted-foreground">
          {t(bindings === null ? 'test.console.notConnected' : 'errors.inbox_binding_stale')}
        </p>
      ) : null}
      {talk.late && !denied ? (
        <Alert data-slot="console-late">
          <AlertDescription>
            <p className="m-0">{t('test.console.late')}</p>
            <FailedCall error={talk.late.error} />
            <ActionButton
              variant="outline"
              className="mt-2 text-foreground"
              onClick={() => {
                talk.lookAgain();
                status.current?.focus();
              }}
            >
              {t('test.console.lookAgain')}
            </ActionButton>
          </AlertDescription>
        </Alert>
      ) : null}
      {denied ? null : (
        <section aria-labelledby={`${base}-list`} className="flex flex-col gap-2">
          <h3 id={`${base}-list`} className="m-0 text-base font-bold">
            {t('test.console.conversation')}
          </h3>
          <FailedCall error={talk.listError} onRetry={talk.readList} />
          {talk.listing && talk.messages === null && talk.listError === null ? <Loading /> : null}
          {bound && (!talk.listing || talk.messages?.length === 0) ? (
            <p data-slot="console-empty" className="m-0 text-sm text-muted-foreground">
              {t('test.console.empty')}
            </p>
          ) : null}
          {/* Always drawn: a screen reader only announces what is added to a log it knows. */}
          <div role="log" aria-live="polite" aria-labelledby={`${base}-list`}>
            <ol className="m-0 flex list-none flex-col gap-3 p-0">
              {talk.messages?.map(({ row }) => {
                const value = (key: string) => {
                  const held = row.values[message?.fields[key] ?? ''];
                  return typeof held === 'string' ? held : '';
                };
                const author = value('author');
                const sent = value('sent_at');
                return (
                  <li key={row.id} data-message={row.id} className="flex flex-col gap-0.5">
                    <p className="m-0 flex flex-wrap gap-x-2 text-[13px] text-muted-foreground">
                      <span data-slot="message-who" className="font-semibold">
                        {Object.hasOwn(WHO, author)
                          ? t(`test.console.who.${WHO[author as keyof typeof WHO]}`)
                          : t('test.console.who.other')}
                      </span>
                      {sent === '' ? null : (
                        <time dateTime={sent}>{formatWhen(sent, i18n.language)}</time>
                      )}
                    </p>
                    <p dir="auto" className="m-0 text-sm break-words whitespace-pre-wrap">
                      {value('body')}
                    </p>
                  </li>
                );
              })}
            </ol>
          </div>
        </section>
      )}
    </div>
  );
}
