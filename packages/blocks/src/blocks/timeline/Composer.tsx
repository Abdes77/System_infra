// The field a comment is written in, with `@` to mention a colleague (QU09.4, QU09.5): a text area
// that is a combobox while there are people to choose from. What was typed is kept until the server
// has taken it; a refusal says why and changes nothing of it.
import { useTranslation } from '@erp/i18n';
import { Button, Textarea } from '@erp/ui';
import {
  type Dispatch,
  type KeyboardEvent as ReactKeyboardEvent,
  type SetStateAction,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { formatNumber } from '../../fields/format.ts';
import { hasPeople, type Person, usePeople } from '../../hooks.ts';
import {
  asShown,
  BODY_MAX,
  type Draft,
  EMPTY_DRAFT,
  edit,
  inMention,
  insertMention,
  length,
  PEOPLE_MAX,
  peopleCount,
  queryAt,
  toBody,
} from './mentions.ts';

/** Why the server did not take a text; each has its own sentence in the catalog. */
type Refusal =
  | 'empty'
  | 'too_long'
  | 'too_many_mentions'
  | 'invalid_parent'
  | 'gone'
  | 'forbidden'
  | 'other';

function refusalOf(error: unknown): Refusal {
  const { code, reason } = (error ?? {}) as { code?: unknown; reason?: unknown };
  switch (reason) {
    case 'empty':
    case 'too_long':
    case 'too_many_mentions':
    case 'invalid_parent':
    case 'gone':
      return reason;
    default:
      return code === 'FORBIDDEN' ? 'forbidden' : 'other';
  }
}

export interface ComposerState {
  draft: Draft;
  sending: boolean;
  refusal: Refusal | null;
  /** The last text was taken and nothing has been typed since. */
  posted: boolean;
}
export type ComposerKept = [ComposerState, Dispatch<SetStateAction<ComposerState>>];

/** The state of a composer. Whoever takes the composer off the screen for a while holds it. */
export function useComposerState(initial: Draft = EMPTY_DRAFT): ComposerKept {
  return useState<ComposerState>({
    draft: initial,
    sending: false,
    refusal: null,
    posted: false,
  });
}

export interface ComposerProps {
  initial?: Draft;
  label: string;
  submitLabel: string;
  /** Sends the body; rejects with a `BlockDataError` when the server refuses it. */
  onSubmit(body: string): Promise<void>;
  /** Shows "Cancel"; Escape calls it too while no list is open. */
  onCancel?(): void;
  /** With "Cancel": Escape does not call it, and still goes no further than this editor. */
  keepOnEscape?: boolean;
  autoFocus?: boolean;
  /** The state, when it outlives the composer; `initial` is then not read. */
  kept?: ComposerKept;
}

/** Keys of an input method that is composing a word belong to it (229: Safari's last one). */
const inComposition = (e: KeyboardEvent) => e.isComposing || e.keyCode === 229;

export function Composer({ initial, kept, ...props }: ComposerProps) {
  const own = useComposerState(initial);
  const [state, setState] = kept ?? own;
  const { draft, sending, refusal, posted } = state;
  const shown = asShown(draft);
  const { t, i18n } = useTranslation('records');
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const nextCaret = useRef<number | null>(null);
  const [caret, setCaret] = useState(shown.text.length);
  const [focused, setFocused] = useState(false);
  const [scrolled, setScrolled] = useState(0);
  const [active, setActive] = useState(0);
  /** Where the `@` stands whose list was closed with Escape. */
  const [dismissed, setDismissed] = useState<number | null>(null);

  const lookup = hasPeople();
  const word = lookup ? queryAt(shown.text, caret) : null;
  const at = word === null ? null : caret - word.length - 1;
  // An `@` of a mention that is already there (a name may hold one too) asks for nobody.
  // Nor does the token `@[…]` of somebody who has left, which an edited body keeps.
  const asking =
    focused &&
    !sending &&
    at !== null &&
    at !== dismissed &&
    !word?.startsWith('[') &&
    !inMention(shown, at);
  const found = usePeople(asking ? (word ?? '') : '');
  const people = asking && word ? found.people : [];
  const open = people.length > 0;
  const current = open ? Math.min(active, people.length - 1) : -1;
  const note =
    !asking || open
      ? ''
      : !word
        ? t('timeline.compose.mentionHint')
        : found.status === 'pending'
          ? t('user.loading')
          : found.status === 'success'
            ? t('user.noMatches')
            : '';

  const tooLong = length(draft) > BODY_MAX;
  const tooMany = peopleCount(draft) > PEOPLE_MAX;
  const off = sending || draft.text.trim() === '' || tooLong || tooMany;
  const limit = (key: 'too_long' | 'too_many_mentions') =>
    t(`timeline.compose.refused.${key}`, {
      max: formatNumber(key === 'too_long' ? BODY_MAX : PEOPLE_MAX, i18n.language),
    });
  const refused =
    refusal === null ||
    (refusal === 'too_long' && tooLong) ||
    (refusal === 'too_many_mentions' && tooMany)
      ? null
      : refusal === 'too_long' || refusal === 'too_many_mentions'
        ? limit(refusal)
        : t(`timeline.compose.refused.${refusal}`);

  // The caret starts behind a text that is there already.
  useEffect(() => {
    const field = area.current;
    if (!props.autoFocus || !field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [props.autoFocus]);

  // A chosen mention puts the caret behind it, once the new text is in the field.
  useLayoutEffect(() => {
    if (nextCaret.current === null) return;
    area.current?.setSelectionRange(nextCaret.current, nextCaret.current);
    nextCaret.current = null;
  });

  // The button that sent is off while it sends, so the focus may have left: back to the text,
  // unless the person has gone elsewhere meanwhile.
  const wasPosted = useRef(posted);
  useEffect(() => {
    const already = wasPosted.current;
    wasPosted.current = posted;
    if (!posted || already) return;
    const now = document.activeElement;
    if (!now || now === document.body || root.current?.contains(now)) area.current?.focus();
  }, [posted]);

  const moved = (to: number) => {
    if (to === caret) return;
    setCaret(to);
    setActive(0);
  };

  const choose = (person: Person) => {
    if (at === null) return;
    const next = insertMention(shown, { start: at, end: caret }, person);
    nextCaret.current = next.caret;
    setCaret(next.caret);
    setActive(0);
    setState((s) => ({ ...s, draft: next.draft, refusal: null, posted: false }));
  };

  const send = () => {
    if (off) return;
    // The button is off while it sends and would lose the focus: Escape would then close a drawer
    // around it, with a text the server may still refuse.
    area.current?.focus();
    setState((s) => ({ ...s, sending: true, refusal: null, posted: false }));
    props.onSubmit(toBody(draft)).then(
      () => {
        setCaret(0);
        setDismissed(null);
        setState({ draft: EMPTY_DRAFT, sending: false, refusal: null, posted: true });
      },
      (error) => setState((s) => ({ ...s, sending: false, refusal: refusalOf(error) })),
    );
  };

  // Escape belongs to the list, then to "Cancel". A drawer or a window listens on the document while
  // the event goes down and would close with the text in it, so it is stopped one step earlier, on
  // the window (as `FormulaEditor` does). With "Cancel" its buttons keep it too.
  useEffect(() => {
    const listed = open || note !== '';
    const { onCancel, keepOnEscape } = props;
    if (!listed && !onCancel) return;
    const stop = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || inComposition(e)) return;
      const ours = onCancel ? root.current?.contains(e.target as Node) : e.target === area.current;
      if (!ours) return;
      e.preventDefault();
      e.stopPropagation();
      if (listed) setDismissed(at);
      else if (!keepOnEscape) onCancel?.();
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  });

  // The list is lower than ten people are: the active one is scrolled into it.
  const listId = `${id}-list`;
  const optionId = (i: number) => `${id}-option-${i}`;
  const activeId = open ? optionId(current) : undefined;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  const onKeyDown = (e: ReactKeyboardEvent<HTMLTextAreaElement>) => {
    if (inComposition(e.nativeEvent)) return;
    if (open) {
      const person = people[current];
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : people.length - 1;
        setActive((current + step) % people.length);
        return;
      }
      if (person && (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey))) {
        e.preventDefault();
        choose(person);
        return;
      }
    }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      send();
    }
  };

  return (
    <div ref={root} data-slot="timeline-composer" className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {props.label}
      </label>
      <div className="relative">
        <Textarea
          ref={area}
          id={id}
          dir="auto"
          value={shown.text}
          readOnly={sending}
          aria-invalid={tooLong || tooMany || undefined}
          {...(lookup
            ? {
                role: 'combobox',
                'aria-expanded': open,
                'aria-controls': listId,
                'aria-autocomplete': 'list' as const,
                'aria-activedescendant': activeId,
              }
            : {})}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onScroll={(e) => setScrolled(e.currentTarget.scrollTop)}
          onSelect={(e) => moved(e.currentTarget.selectionStart)}
          onChange={(e) => {
            const { value, selectionStart } = e.target;
            const next = queryAt(value, selectionStart);
            // Another `@`, or none: the one that was closed is forgotten.
            if (next === null || selectionStart - next.length - 1 !== dismissed) {
              setDismissed(null);
            }
            setCaret(selectionStart);
            setActive(0);
            setState((s) => ({
              ...s,
              draft: edit(asShown(s.draft), value, selectionStart),
              refusal: null,
              posted: false,
            }));
          }}
          onKeyDown={onKeyDown}
        />
        {/* An unseen copy of the text up to the caret: what hangs below it is under its line. */}
        <div
          className="pointer-events-none invisible absolute inset-x-0 top-0 border border-transparent px-3 pt-2 text-base break-words whitespace-pre-wrap md:text-sm"
          style={{ marginTop: -scrolled }}
        >
          <span aria-hidden="true">{asking ? shown.text.slice(0, caret) : ''}</span>
          <div
            id={listId}
            role="listbox"
            aria-label={t('timeline.compose.people')}
            hidden={!open}
            className="pointer-events-auto visible absolute inset-x-0 top-full z-10 max-h-60 overflow-auto rounded-md border bg-popover text-sm whitespace-normal text-popover-foreground shadow-md"
          >
            {people.map((p, i) => (
              <div
                key={p.id}
                id={optionId(i)}
                role="option"
                aria-selected={i === current}
                tabIndex={-1}
                className="cursor-pointer px-3 py-2 hover:bg-accent aria-selected:bg-accent"
                // The focus stays in the text.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(p)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') choose(p);
                }}
              >
                <bdi>{p.name || p.id}</bdi>
              </div>
            ))}
          </div>
          <div
            role="status"
            data-slot="timeline-mention-note"
            className={
              note
                ? 'visible absolute inset-x-0 top-full z-10 rounded-md border bg-popover px-3 py-1.5 text-sm whitespace-normal text-muted-foreground shadow-md'
                : 'visible sr-only'
            }
          >
            {note}
          </div>
        </div>
      </div>
      {tooLong ? (
        <p role="alert" className="text-sm text-destructive">
          {limit('too_long')}
        </p>
      ) : null}
      {tooMany ? (
        <p role="alert" className="text-sm text-destructive">
          {limit('too_many_mentions')}
        </p>
      ) : null}
      {refused ? (
        <p role="alert" data-slot="timeline-refused" className="text-sm text-destructive">
          {refused}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" disabled={off} onClick={send}>
          {props.submitLabel}
        </Button>
        {props.onCancel ? (
          <Button type="button" variant="outline" onClick={props.onCancel}>
            {t('timeline.compose.cancel')}
          </Button>
        ) : null}
        <span role="status" data-slot="timeline-added" className="text-sm text-muted-foreground">
          {posted ? t('timeline.compose.added') : ''}
        </span>
      </div>
    </div>
  );
}
