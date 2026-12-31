// The reply (TUI17, QU17.9): where the answer goes, the text, and "Send". What is typed and what is
// chosen live in the hook's draft, so they outlast the block; only this component reads the draft,
// so typing draws no message. A right that is missing is said here and never tried. Where the
// window of WhatsApp is closed, the approved messages stand in the box's place (QU17.14).
import { useTranslation } from '@erp/i18n';
import { Alert, AlertDescription, AlertTitle, Button, cn, Textarea } from '@erp/ui';
import {
  type ComponentProps,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import type { BlockProps } from '../../contract.ts';
import { refusalKey } from '../../inbox/refusals.ts';
import { RightNote } from '../../inbox/rights.tsx';
import { LoadError } from '../../inbox/States.tsx';
import type {
  InboxConversationsState,
  InboxReplyOptions,
  InboxReplyOptionsState,
  InboxTemplate,
  InboxTimelineState,
} from '../../inbox.ts';
import { AnswerOn, ChoiceText } from './AnswerOn.tsx';
import { useFocusLost, useReply } from './reply-context.ts';
import {
  answerChoices,
  customerWritesFirst,
  firstChoice,
  TEXT_MAX,
  windowClosedKey,
  windowView,
} from './reply-model.ts';
import { replyNoticeKey } from './reply-notice.ts';
import { TemplatePicker } from './TemplatePicker.tsx';
import { templateId } from './template-model.ts';
import { type ConversationFields, channelsOf } from './timeline-model.ts';

const CHOOSE = 'reply.choose';

/** The window of the options as it stands now; it is looked at again when it is about to close. */
function useWindow({ options, refetch }: InboxReplyOptionsState) {
  const [looks, look] = useReducer((n: number) => n + 1, 0);
  const view = windowView(options?.window, Date.now());
  const { lookAt, closesSoon } = view;
  const latest = useRef(refetch);
  latest.current = refetch;
  // With `looks`: a timer that came early starts again.
  useEffect(() => {
    if (lookAt === null) return;
    const timer = setTimeout(() => {
      look();
      // At its end the server is asked: its clock decides.
      if (closesSoon !== null) latest.current();
    }, lookAt - Date.now());
    return () => clearTimeout(timer);
  }, [lookAt, closesSoon, looks]);
  return view;
}

/** The text field. `onLost` is told when it is taken away while it has the focus. */
function Box({
  field,
  onLost,
  ...props
}: ComponentProps<typeof Textarea> & {
  field: RefObject<HTMLTextAreaElement | null>;
  onLost(): void;
}) {
  useFocusLost(field, onLost);
  return <Textarea ref={field} {...props} />;
}

/** A sentence that belongs to the text field. */
function Hint({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm text-muted-foreground', className)} {...props} />;
}

interface ReplyBoxProps {
  newestInbound: InboxTimelineState['newestInbound'];
  conversations: InboxConversationsState;
  fields: ConversationFields;
  emit: BlockProps<unknown>['emit'];
  /** Stands first in the reply: on a phone what is above the box is hidden behind it. */
  above?: ReactNode;
}

/**
 * On a phone the box stays at the bottom of the screen while the block is on it, above the bar of
 * the navigation where the shell has one there (its height is that of `BottomNav` in `@erp/ui`).
 * The approved messages do not: a list and a form at the bottom would hide the messages. Nor does
 * it on a low screen, as a desk's at 200 % zoom is, of which it would leave a hand's breadth free.
 */
const STUCK =
  'max-md:[@media(min-height:35rem)]:sticky max-md:bottom-0 max-md:z-10 max-md:-mx-4 max-md:-mb-4 max-md:rounded-b-[12px] max-md:border-t max-md:border-border max-md:bg-card max-md:p-4 max-md:in-[[data-navigation]:not([data-navigation=side])]:bottom-[calc(3.875rem+1px+max(0.375rem,env(safe-area-inset-bottom,0px)))]';

function Place({
  stuck = true,
  above,
  children,
}: {
  stuck?: boolean;
  above: ReactNode;
  children: ReactNode;
}) {
  return (
    <div data-slot="inbox-reply" className={cn('flex min-w-0 flex-col gap-3', stuck && STUCK)}>
      {above}
      {children}
    </div>
  );
}

function Answer({ newestInbound, conversations, fields, emit, above }: ReplyBoxProps) {
  const { t, i18n } = useTranslation('inbox');
  const { inbox, leadId, setProblem, learn, box, search, pick, ...reply } = useReply();
  const [draft, patch] = inbox.useDraft(leadId);
  const { items, status, refetch } = conversations;
  const kinds = useMemo(() => channelsOf(items, fields.conversation), [items, fields]);
  const choices = useMemo(
    () => answerChoices(items, kinds, fields.conversation),
    [items, kinds, fields],
  );

  // Once, when the conversations are there: from then on only the member moves it.
  const isDecided = useRef(draft.conversationId !== null);
  useEffect(() => {
    if (isDecided.current || status !== 'success') return;
    isDecided.current = true;
    const conversationId = firstChoice(newestInbound, items, kinds);
    if (conversationId !== null) patch({ conversationId });
  }, [status, newestInbound, items, kinds, patch]);

  // One that is not there any more is not chosen.
  const choice = choices.find((c) => c.id === draft.conversationId) ?? null;
  const chosen = choice?.id ?? null;
  const kind = choice?.kind ?? null;
  // "Choose" is answered also when the choice was made on coming back.
  const problem = reply.problem?.text === CHOOSE && chosen !== null ? null : reply.problem;
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (chosen === null || told.current === chosen) return;
    told.current = chosen;
    emit('conversation', { id: chosen, channelKind: kind });
  }, [chosen, kind, emit]);

  const replyOptions = inbox.useReplyOptions(chosen);
  const view = useWindow(replyOptions);
  const { closesSoon } = view;
  // A send refused for the window closes it too, until the options say something new about it.
  const seen = replyOptions.options?.window;
  const [shut, setShut] = useState<{
    nth: number;
    conversationId: string;
    seen: InboxReplyOptions['window'] | undefined;
    // One from before the lead was opened closes nothing: the options are read anew.
  } | null>(() => problem && { nth: problem.nth, conversationId: '', seen: undefined });
  if (
    problem?.text === refusalKey('inbox_window_closed') &&
    problem.conversationId === chosen &&
    chosen !== null &&
    shut?.nth !== problem.nth
  ) {
    setShut({ nth: problem.nth, conversationId: chosen, seen });
  }
  const isShut = shut?.conversationId === chosen && shut?.seen === seen;
  const closed = view.closed || (kind === 'whatsapp' && isShut);
  const maySend = replyOptions.options?.maySend;
  // While only the customer can open the window, "Send again" would fail as well. The window is
  // known for the chosen conversation alone; with another choice it may open unseen.
  const isUseless = closed && customerWritesFirst(kind);
  // And on WhatsApp it leads to the approved messages instead.
  const needsTemplate = closed && kind === 'whatsapp';
  useEffect(() => {
    if (chosen === null || maySend === undefined) return;
    learn(chosen, maySend && !isUseless, needsTemplate);
    return () => learn(chosen, maySend);
  }, [chosen, maySend, isUseless, needsTemplate, learn]);

  // The box, or the approved messages, went away under the member's hands: on to what stands in
  // its place, else to where another conversation is chosen.
  const answerOn = useRef<HTMLButtonElement>(null);
  const isLost = useRef(false);
  const lose = () => {
    isLost.current = true;
  };
  const goOn = () => (box.current ?? search.current ?? answerOn.current)?.focus();
  useLayoutEffect(() => {
    if (!isLost.current) return;
    isLost.current = false;
    goOn();
  });

  // "Send again" of a message leads here. `picked` counts, so that the focus moves once drawn.
  const [picked, setPicked] = useState(0);
  useEffect(() => {
    pick.current = (conversationId) => {
      isDecided.current = true;
      patch({ conversationId });
      setProblem(null);
      setPicked((n) => n + 1);
    };
  });
  useEffect(() => {
    if (picked > 0) (box.current ?? search.current ?? answerOn.current)?.focus();
  }, [picked, box, search]);

  const id = useId();
  if (status === 'error') {
    return (
      <Place above={above}>
        <LoadError onRetry={refetch} />
      </Place>
    );
  }
  if (status === 'success' && items.length === 0) {
    return (
      <Place above={above}>
        <RightNote>{t('reply.noConversation')}</RightNote>
      </Place>
    );
  }

  const { text } = draft;
  const isBlank = text.trim() === '';
  const isReady = !isBlank && !closed && status === 'success';
  const send = async () => {
    if (!isReady) return;
    if (chosen === null) {
      setProblem({ text: CHOOSE, conversationId: null });
      answerOn.current?.focus();
      return;
    }
    // "Send" gives the focus back, also on a phone, where the keyboard then stays.
    box.current?.focus();
    // The server counts what it sends: the text without the blanks around it.
    if (text.trim().length > TEXT_MAX) {
      setProblem({ text: refusalKey('too_long'), conversationId: chosen });
      return;
    }
    setProblem(null);
    const answer = await inbox.send(leadId, { conversationId: chosen, text });
    if (answer.result !== 'refused') return;
    setProblem({ text: refusalKey(answer.error, { channel: kind }), conversationId: chosen });
  };
  const sendTemplate = async (template: InboxTemplate) => {
    if (chosen === null) return;
    // The form goes with the press; the focus stays where the next one is found.
    search.current?.focus();
    setProblem(null);
    const answer = await inbox.send(leadId, { conversationId: chosen, template });
    if (answer.result !== 'refused') return;
    setProblem({ text: refusalKey(answer.error, { channel: kind }), conversationId: chosen });
  };
  const options = replyOptions.options;
  const showsTemplates = closed && kind === 'whatsapp' && maySend === true;

  const noticeKey = replyNoticeKey(kind);
  const windowText = closed
    ? t(windowClosedKey(kind))
    : closesSoon === null
      ? null
      : t('reply.windowSoon', {
          time: new Intl.DateTimeFormat(i18n.language, { timeStyle: 'short' }).format(closesSoon),
        });
  // Of another conversation than the chosen one: that one is named.
  const about =
    problem && problem.conversationId !== chosen
      ? choices.find((c) => c.id === problem.conversationId)
      : undefined;
  const noticeId = `${id}notice`;
  const windowId = `${id}window`;
  const problemId = `${id}problem`;
  const keysId = `${id}keys`;
  const isAsked = problem?.text === CHOOSE;
  return (
    <Place stuck={!showsTemplates} above={above}>
      <AnswerOn
        choices={choices}
        chosen={chosen}
        onChoose={(conversationId) => {
          if (conversationId === '') return;
          patch({ conversationId });
          setProblem(null);
        }}
        isLoading={status !== 'success'}
        control={answerOn}
        problemId={isAsked ? problemId : undefined}
      />
      {noticeKey ? <Hint id={noticeId}>{t(noticeKey)}</Hint> : null}
      {windowText && maySend ? (
        <Hint id={windowId} role="status">
          {windowText}
        </Hint>
      ) : null}
      {problem ? (
        <Alert key={problem.nth} variant="destructive">
          {about ? (
            <AlertTitle>
              <ChoiceText choice={about} />
            </AlertTitle>
          ) : null}
          <AlertDescription id={problemId}>{t(problem.text)}</AlertDescription>
        </Alert>
      ) : null}
      {maySend === false ? (
        <RightNote>{t('reply.cannotAnswer')}</RightNote>
      ) : showsTemplates && options ? (
        <TemplatePicker
          key={chosen}
          options={options}
          kept={draft.template}
          returned={draft.returned}
          keep={(template) =>
            patch({
              template,
              // The chosen one has its values.
              ...(draft.returned && template
                ? {
                    returned: draft.returned.filter((r) => templateId(r) !== templateId(template)),
                  }
                : {}),
            })
          }
          onSend={(template) => void sendTemplate(template)}
          hasText={!isBlank}
          search={search}
          describedBy={[windowId, ...(problem ? [problemId] : [])].join(' ')}
          onLost={lose}
        />
      ) : (
        <>
          <Box
            field={box}
            onLost={lose}
            rows={3}
            dir="auto"
            value={text}
            aria-label={t('reply.label')}
            aria-describedby={[
              ...(noticeKey ? [noticeId] : []),
              ...(windowText && maySend ? [windowId] : []),
              ...(problem && !isAsked ? [problemId] : []),
              keysId,
            ].join(' ')}
            // Not `disabled`: the text can still be read and copied, and the focus stays.
            readOnly={closed}
            aria-disabled={closed}
            className="max-h-[calc(8lh+1rem+2px)] min-h-[calc(3lh+1rem+2px)] resize-none rounded-[8px] aria-disabled:cursor-not-allowed aria-disabled:bg-muted aria-disabled:text-muted-foreground"
            onChange={(event) => patch({ text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
              event.preventDefault();
              // Safari ends an input method's word before the key that ended it, which has code 229.
              const isWord = event.nativeEvent.isComposing || event.keyCode === 229;
              if (!event.repeat && !isWord) void send();
            }}
          />
          <div className="flex items-center justify-end gap-3">
            <Hint id={keysId} className="text-xs max-md:sr-only">
              {t('reply.shortcut')}
            </Hint>
            <Button
              type="button"
              className="font-semibold max-md:h-11"
              disabled={!isReady}
              onClick={() => void send()}
            >
              {t('reply.send')}
            </Button>
          </div>
        </>
      )}
    </Place>
  );
}

export function ReplyBox(props: ReplyBoxProps) {
  const { t } = useTranslation('inbox');
  const { mayAnswer } = useReply();
  return mayAnswer ? (
    <Answer {...props} />
  ) : (
    <Place above={props.above}>
      <RightNote>{t('reply.noRight')}</RightNote>
    </Place>
  );
}
