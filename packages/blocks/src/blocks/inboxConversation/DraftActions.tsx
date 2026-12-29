// A draft of the AI in the timeline (TUI17, QU17.15): "Send", "Edit" and "Discard" below it, the
// text field while it is edited, and what became of it when a colleague or the AI was faster. The
// edited text lives in the hook's draft, so it outlasts the block; one that did not go out moves to
// the reply box, whether the member pressed "Send" or the draft went away while they were typing.
import { useTranslation } from '@erp/i18n';
import {
  Alert,
  AlertDescription,
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Textarea,
} from '@erp/ui';
import {
  type ComponentProps,
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePageScope } from '../../hooks.ts';
import type { KeyedType } from '../../inbox/keyed-type.ts';
import { refusalKey } from '../../inbox/refusals.ts';
import { useChangeRight } from '../../inbox/rights.tsx';
import type {
  InboxConversationItem,
  InboxDraftResult,
  InboxMessageItem,
  InboxTimelineState,
} from '../../inbox.ts';
import {
  type DraftCall,
  type DraftPlace,
  draftFate,
  endsDoubleClick,
  type Fate,
  isDraft,
  isHeldKey,
  withEdit,
} from './ai-model.ts';
import { Note, Problem } from './ConversationState.tsx';
import { focusLog, useFocusLost, useReply } from './reply-context.ts';
import { TEXT_MAX, windowClosedKey } from './reply-model.ts';
import type { ConversationFields } from './timeline-model.ts';

type Action = 'send' | 'discard';

/** What became of a draft, as it is said above the reply box. */
interface Told {
  messageId: string;
  /** `forbidden`: it stands, and this member may not send it. */
  fate: Fate | 'forbidden';
  /** The button that was pressed; null: none, it went by itself. */
  action: Action | null;
  /** The edited text that moved to the reply box. */
  moved: string | null;
  /** Differs for each, so that the same sentence is read out again. */
  nth: number;
}

interface Drafts {
  conversations: readonly InboxConversationItem[];
  /** The record type of a conversation. */
  typeId: string;
  /** The drafts whose press has no answer yet. */
  busy: ReadonlySet<string>;
  /** Makes the call of a press, and tells what became of the draft. */
  act(messageId: string, action: Action, call: DraftCall): Promise<InboxDraftResult>;
  told: Told | null;
  tell(told: Omit<Told, 'nth'>): void;
}

const Context = createContext<Drafts | null>(null);
/** Around the timeline and the reply, where `DraftOutcome` stands. */
export const DraftsProvider = Context.Provider;
function useDrafts(): Drafts {
  const drafts = useContext(Context);
  if (!drafts) throw new Error('useDrafts needs <DraftsProvider> around the conversation');
  return drafts;
}

/** The value for `DraftsProvider`. */
export function useDraftsState(
  conversations: readonly InboxConversationItem[],
  conversation: KeyedType,
): Drafts {
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const [told, setTold] = useState<Told | null>(null);
  const running = useRef(new Set<string>());
  const count = useRef(0);
  const { typeId } = conversation;
  const acts = useMemo(() => {
    const tell: Drafts['tell'] = (next) => {
      count.current += 1;
      setTold({ ...next, nth: count.current });
    };
    const act: Drafts['act'] = async (messageId, action, call) => {
      running.current.add(messageId);
      setBusy(new Set(running.current));
      setTold(null);
      // Without the call there is nothing that could have changed.
      const answer = (await call()) ?? { result: 'draft' as const };
      running.current.delete(messageId);
      setBusy(new Set(running.current));
      if (answer.result !== 'draft' && answer.result !== 'refused') {
        tell({ messageId, fate: answer.result, action, moved: null });
      }
      return answer;
    };
    return { act, tell };
  }, []);
  return useMemo(
    () => ({ conversations, typeId, busy, told, ...acts }),
    [conversations, typeId, busy, told, acts],
  );
}

const SENTENCE: Record<Fate, string> = {
  sent: 'ai.draftSent',
  replaced: 'ai.draftReplaced',
  discarded: 'ai.draftDiscarded',
};

/**
 * What became of a draft, and the move of an edited text that did not go out. It is the only part
 * beside the buttons that reads what is typed, so typing draws no message.
 */
export function DraftOutcome({
  timeline,
  message,
}: {
  timeline: Pick<InboxTimelineState, 'messages' | 'hasOlder'>;
  message: ConversationFields['message'];
}) {
  const { t } = useTranslation('inbox');
  const { inbox, leadId } = useReply();
  const { busy, told, tell } = useDrafts();
  const [draft, patch] = inbox.useDraft(leadId);
  const me = usePageScope().scope.user.id;
  const { messages } = timeline;
  const fieldOf = (item: InboxMessageItem | undefined, key: string): unknown =>
    item?.row.values[message.field(key) ?? ''];
  /** Who sent it: a member approves a draft, the AI does not. */
  const approverOf = (item: InboxMessageItem | undefined): string | null => {
    const user = fieldOf(item, 'author_user');
    return typeof user === 'string' ? user : null;
  };

  /** Where the drafts stood that were seen since the lead was opened. */
  const places = useRef(new Map<string, DraftPlace>());
  useLayoutEffect(() => {
    const at = (item: InboxMessageItem) => Date.parse(String(fieldOf(item, 'sent_at')));
    for (const item of messages) {
      if (!isDraft(item)) continue;
      const body = String(fieldOf(item, 'body') ?? '');
      places.current.set(item.row.id, { conversationId: item.conversationId, at: at(item), body });
    }
    // One at a time: the change draws this again.
    for (const [id, edit] of Object.entries(draft.edits)) {
      if (busy.has(id)) continue;
      const answered = told?.messageId === id ? told : null;
      const place = places.current.get(id);
      const fate =
        answered?.fate ??
        draftFate(id, place, timeline, {
          at,
          hasApprover: (item) => approverOf(item) !== null,
        });
      if (fate === null) continue;
      const { [id]: _, ...edits } = draft.edits;
      const body = String(
        fieldOf(
          messages.find((m) => m.row.id === id),
          'body',
        ) ?? '',
      );
      // Nobody typed the AI's own text, and one that went out, whoever sent it, is not to be sent
      // again.
      const isNotNeeded =
        edit.trim() === '' ||
        edit === place?.body ||
        (fate === 'sent' && body.trim() === edit.trim());
      if (isNotNeeded) {
        patch({ edits });
        const action = fate === 'sent' ? 'send' : null;
        if (!answered) tell({ messageId: id, fate, action, moved: null });
        return;
      }
      patch({ edits, text: withEdit(edit, draft.text) });
      tell({ messageId: id, fate, action: answered?.action ?? null, moved: edit });
      return;
    }
  });

  if (!told) return null;
  const { fate, action, moved, messageId } = told;
  // The text went out from the box, or the member took it away: nothing more to say.
  if (moved !== null && !draft.text.startsWith(moved)) return null;
  const by = approverOf(messages.find((m) => m.row.id === messageId));
  // The member's own "Send" is no news. That somebody else was faster is told by who approved it.
  const isOwn =
    fate === 'sent' && moved === null && action === 'send' && (by === null || by === me);
  const sentence = fate === 'forbidden' || isOwn ? null : SENTENCE[fate];
  if (sentence === null && moved === null) return null;
  return (
    <Alert key={told.nth} data-slot="inbox-draft-outcome">
      <AlertDescription className="text-foreground">
        {sentence ? <p>{t(sentence)}</p> : null}
        {moved === null ? null : <p>{t('ai.editKept')}</p>}
      </AlertDescription>
    </Alert>
  );
}

/** A button that tells `onLost` when it is taken away with the focus on it. */
function Press({
  control,
  onLost,
  ...props
}: ComponentProps<typeof Button> & {
  control?: RefObject<HTMLButtonElement | null>;
  onLost(): void;
}) {
  const own = useRef<HTMLButtonElement>(null);
  const button = control ?? own;
  useFocusLost(button, onLost);
  return (
    <Button
      onKeyDown={(event) => {
        if (isHeldKey(event)) event.preventDefault();
      }}
      {...props}
      ref={button}
      type="button"
      className="font-semibold aria-disabled:opacity-50 max-md:h-11"
    />
  );
}

/** "Discard", which asks first. */
function Discard({
  isBusy,
  onDiscard,
  onLost,
  control,
}: {
  isBusy: boolean;
  onDiscard(): void;
  onLost(): void;
  control: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation('inbox');
  const [isOpen, setOpen] = useState(false);
  const log = useRef<HTMLElement | null>(null);
  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        log.current = control.current?.closest<HTMLElement>('[role="log"]') ?? log.current;
        setOpen(open && !isBusy);
      }}
    >
      <DialogTrigger asChild>
        <Press control={control} variant="ghost" aria-disabled={isBusy} onLost={onLost}>
          {t('ai.draftDiscard')}
        </Press>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          // The draft may have gone meanwhile, and its button with it.
          (control.current ?? log.current)?.focus({ preventScroll: true });
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('ai.discardTitle')}</DialogTitle>
          <DialogDescription>{t('ai.discardText')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" className="max-md:h-11">
              {t('ai.discardKeep')}
            </Button>
          </DialogClose>
          <Button
            type="button"
            variant="destructive"
            className="max-md:h-11"
            onClick={() => {
              setOpen(false);
              onDiscard();
            }}
          >
            {t('ai.draftDiscard')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface DraftProps {
  item: InboxMessageItem;
  /** The AI's text. */
  body: string;
  /** The kind of its channel. */
  channel: string | null;
  /** The bubble; the text field takes its place while the draft is edited. */
  children: ReactNode;
}

function Actions({ item, body, channel, children }: DraftProps) {
  const { t } = useTranslation('inbox');
  const { inbox, leadId, mayAnswer } = useReply();
  const { conversations, typeId, busy, act, tell } = useDrafts();
  const { id } = item.row;
  const conversation = conversations.find((c) => c.row.id === item.conversationId);
  const right = useChangeRight(typeId, conversation?.row);
  // A rule with a condition is decided by the conversation: nothing is offered before it is read.
  const may = conversation !== undefined && right.may;
  const [{ edits, editedFrom }, patch] = inbox.useDraft(leadId);
  const edit = edits[id];
  const { options } = inbox.useReplyOptions(may ? item.conversationId : null);
  const isClosed = options?.window.state === 'closed';
  const isBusy = busy.has(id);
  const [problem, setProblem] = useState<{ text: string; nth: number } | null>(null);
  const [wasRefused, setRefused] = useState(false);
  const count = useRef(0);

  // The draft goes from under the member's hands: the keyboard stays in the timeline. Only one of
  // its buttons goes: on to what stands there now, and never to "Send".
  const root = useRef<HTMLDivElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const discardButton = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const isLost = useRef(false);
  const lose = () => {
    isLost.current = true;
  };
  useFocusLost(root, focusLog);
  useLayoutEffect(() => {
    if (!isLost.current) return;
    isLost.current = false;
    if (document.activeElement !== document.body) return;
    const text = field.current;
    (text ?? editButton.current ?? discardButton.current)?.focus();
    text?.setSelectionRange(text.value.length, text.value.length);
  });

  // Who may not send the draft may still answer: the text is not lost with the field.
  const isStranded = conversation !== undefined && !right.may && edit !== undefined && !isBusy;
  useEffect(() => {
    if (isStranded) tell({ messageId: id, fate: 'forbidden', action: null, moved: null });
  }, [isStranded, id, tell]);

  const say = (text: string) => {
    count.current += 1;
    setProblem({ text, nth: count.current });
  };
  const run = async (action: Action, call: DraftCall) => {
    if (isBusy) return;
    setProblem(null);
    const answer = await act(id, action, call);
    if (answer.result === 'draft') say('error.general');
    if (answer.result !== 'refused') return;
    if (answer.error.code === 'FORBIDDEN') {
      setRefused(true);
      right.refused();
    } else {
      say(refusalKey(answer.error, { channel }));
    }
  };
  const isBlank = edit !== undefined && edit.trim() === '';
  const send = () => {
    if (isBlank || isClosed) return;
    // The server counts what it sends: the text without the blanks around it.
    if (edit !== undefined && edit.trim().length > TEXT_MAX) {
      say(refusalKey('too_long'));
      return;
    }
    // Always the text on screen: the draft's record may hold another one by now. The server leaves
    // the draft the AI's when the text is the AI's.
    const text = edit ?? (body || undefined);
    void run('send', () => inbox.approveDraft?.(leadId, id, text));
  };
  /** When "Edit" was pressed: "Send" may then stand where it stood. */
  const beganEdit = useRef(Number.NEGATIVE_INFINITY);
  const windowId = useId();

  return (
    <div ref={root} className="flex w-full min-w-0 flex-col items-end gap-2">
      {may && edit !== undefined ? (
        <Field
          field={field}
          onLost={lose}
          rows={3}
          dir="auto"
          value={edit}
          aria-label={t('ai.editLabel')}
          aria-describedby={isClosed ? windowId : undefined}
          readOnly={isBusy}
          aria-disabled={isBusy}
          className="max-h-[calc(8lh+1rem+2px)] min-h-[calc(3lh+1rem+2px)] resize-none rounded-[8px] bg-card md:max-w-[70%]"
          onChange={(event) => patch({ edits: { ...edits, [id]: event.target.value } })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
            event.preventDefault();
            // Safari ends an input method's word before the key that ended it, which has code 229.
            const isWord = event.nativeEvent.isComposing || event.keyCode === 229;
            if (!event.repeat && !isWord) send();
          }}
        />
      ) : (
        children
      )}
      {may && isClosed ? (
        <p id={windowId} className="text-end text-sm text-muted-foreground">
          {t(windowClosedKey(channel))}
        </p>
      ) : null}
      {may ? (
        // biome-ignore lint/a11y/useSemanticElements: a fieldset is for the fields of a form.
        <div role="group" aria-label={t('ai.draft')} className="flex flex-wrap justify-end gap-2">
          {isClosed ? null : (
            <Press
              disabled={isBlank}
              aria-disabled={isBusy}
              onLost={lose}
              onClick={(event) => {
                if (!endsDoubleClick(event, beganEdit.current)) send();
              }}
            >
              {t('ai.draftSend')}
            </Press>
          )}
          {edit !== undefined ? (
            <Press
              variant="outline"
              aria-disabled={isBusy}
              onLost={lose}
              onClick={() => {
                if (isBusy) return;
                const { [id]: _, ...others } = edits;
                setProblem(null);
                patch({ edits: others });
              }}
            >
              {t('ai.draftCancel')}
            </Press>
          ) : (
            <>
              {/* An answer in one's own words is for who may answer. */}
              {mayAnswer && !isClosed ? (
                <Press
                  control={editButton}
                  variant="outline"
                  aria-disabled={isBusy}
                  onLost={lose}
                  onClick={(event) => {
                    if (isBusy) return;
                    beganEdit.current = event.timeStamp;
                    setProblem(null);
                    // To the text field, also where a press does not focus the button (Safari).
                    lose();
                    patch({
                      edits: { ...edits, [id]: body },
                      editedFrom: { ...editedFrom, [id]: body },
                    });
                  }}
                >
                  {t('ai.draftEdit')}
                </Press>
              ) : null}
              <Discard
                control={discardButton}
                isBusy={isBusy}
                onLost={lose}
                onDiscard={() => void run('discard', () => inbox.discardDraft?.(leadId, id))}
              />
            </>
          )}
        </div>
      ) : null}
      {may ? <Problem problem={problem} /> : null}
      {conversation && !right.may ? <Note isNew={wasRefused} /> : null}
    </div>
  );
}

/** The text field of an edited draft. */
function Field({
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

export function DraftActions(props: DraftProps) {
  const { inbox } = useReply();
  return inbox.approveDraft && inbox.discardDraft ? <Actions {...props} /> : props.children;
}
