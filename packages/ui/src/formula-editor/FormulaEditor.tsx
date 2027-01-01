// The formula editor (docs: A3.3 and A4 of track TUI05): a text area with suggestions, the call's
// signature and the first error with its place. The caller gives the names, the functions and
// the check; nothing here knows the builder or a server.
import { useTranslation } from '@erp/i18n';
import {
  type KeyboardEvent,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '../components/ui/button';
import { Label } from '../components/ui/label';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../lib/utils';
import { callAt, type Suggestion, suggestionsAt, wordAt } from './suggest.ts';
import type { FormulaCheckResult, FormulaEditorProps, FormulaIssueView } from './types.ts';

/** Suggestions drawn at a time. */
const SHOWN = 8;
/** The bar the shell may have at the bottom lies over the page: a suggestion stops above it. */
const ABOVE_NAVIGATION =
  'in-[[data-navigation]:not([data-navigation=side])]:scroll-mb-[calc(4.5rem+1px+max(0.25rem,env(safe-area-inset-bottom)))]';
const TYPES = new Set([
  'text',
  'number',
  'money',
  'boolean',
  'date',
  'dateTime',
  'duration',
  'user',
  'record',
  'choice',
  'list',
]);

interface Checked {
  key: string;
  result?: FormulaCheckResult;
  failed?: boolean;
}

/** Calls `check` once per pause; an answer for an older text is dropped. */
function useCheck({ value, check, checkKey, onResult, debounceMs = 300 }: FormulaEditorProps) {
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<Checked | null>(null);
  const latest = useRef({ check, onResult });
  latest.current = { check, onResult };
  const checks = check !== undefined;
  const key = JSON.stringify([value, checkKey ?? null, retry]);

  useEffect(() => {
    if (!checks) return;
    latest.current.onResult?.(null);
    if (value.trim() === '') return;
    let old = false;
    const timer = setTimeout(async () => {
      setState({ key });
      try {
        const result = await latest.current.check?.(value);
        if (old || !result) return;
        setState({ key, result });
        latest.current.onResult?.(result);
      } catch {
        if (!old) setState({ key, failed: true });
      }
    }, debounceMs);
    return () => {
      old = true;
      clearTimeout(timer);
    };
  }, [key, checks, value, debounceMs]);

  const current = checks && value.trim() !== '' && state?.key === key ? state : null;
  return {
    checking: current !== null && !current.result && !current.failed,
    result: current?.result,
    failed: current?.failed === true,
    retry: () => setRetry((n) => n + 1),
  };
}

/** The key belongs to an input method. Safari ends the composition first: only 229 tells it then. */
const inComposition = (event: globalThis.KeyboardEvent) =>
  event.isComposing || event.keyCode === 229;

/** Line and character (counted in characters, not UTF-16 units) and the marked piece of a line. */
function placeOf(text: string, issue: FormulaIssueView) {
  if (issue.from === undefined) return null;
  const from = Math.min(issue.from, text.length);
  const to = Math.max(from, Math.min(issue.to ?? from, text.length));
  const start = text.lastIndexOf('\n', from - 1) + 1;
  const lineStart = from === 0 ? 0 : start;
  const end = text.indexOf('\n', to);
  const before = Array.from(text.slice(lineStart, from));
  return {
    from,
    to,
    line: text.slice(0, from).split('\n').length,
    column: before.length + 1,
    before: before.slice(-30).join(''),
    piece: Array.from(text.slice(from, to)).slice(0, 60).join(''),
    after: Array.from(text.slice(to, end === -1 ? text.length : end))
      .slice(0, 30)
      .join(''),
  };
}

export function FormulaEditor(props: FormulaEditorProps) {
  const { value, onChange, names, functions, maxLength = 4000, disabled } = props;
  const { t, i18n } = useTranslation('formula');
  const auto = useId();
  const id = props.id ?? auto;
  const [hintId, listId, stateId] = [`${id}-hint`, `${id}-list`, `${id}-state`];
  const area = useRef<HTMLTextAreaElement>(null);
  const composing = useRef(false);
  /** Where the cursor goes once the caller has handed back the accepted text. */
  const pending = useRef<number | null>(null);
  const [caret, setCaret] = useState(value.length);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { checking, result, failed, retry } = useCheck(props);

  const items =
    open && !disabled ? suggestionsAt(value, caret, names, functions, i18n.language) : [];
  const shown = items.length > 0;
  const index = Math.min(active, Math.max(0, items.length - 1));
  const first = Math.max(0, Math.min(index - SHOWN + 1, items.length - SHOWN));
  const optionId = (i: number) => `${listId}-${i}`;

  const close = useCallback(() => setOpen(false), []);
  const show = () => {
    setActive(0);
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (pending.current === null || area.current?.value !== value) return;
    area.current.setSelectionRange(pending.current, pending.current);
    pending.current = null;
  });

  // The list stands under the text, often below the visible part of a drawer or of the page. The
  // chosen suggestion is brought into sight when the list opens, after a key and after typing;
  // `nearest` moves nothing that is visible already, and the pointer chooses nothing by itself.
  // `value` is here because a longer text moves what stands under it.
  useEffect(() => {
    if (!shown) return;
    document.getElementById(`${listId}-${index}`)?.scrollIntoView?.({ block: 'nearest' });
  }, [shown, listId, index, value]);

  // Escape belongs to the open list alone. A drawer or dialog listens on the document while the
  // event goes down, so it is stopped one step earlier, on the window.
  useEffect(() => {
    if (!shown) return;
    const stop = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || inComposition(event) || event.target !== area.current) return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    window.addEventListener('keydown', stop, true);
    return () => window.removeEventListener('keydown', stop, true);
  }, [shown, close]);

  // The list stands in the page: were it gone as soon as something under it is pressed, that would
  // move from under the pointer and the press would be lost. So it closes once the press is over;
  // a touch leaves the text only after the finger is up, just before its click.
  const pressing = useRef(false);
  const leave = useCallback(() => {
    setTimeout(() => {
      if (!pressing.current && document.activeElement !== area.current) close();
    });
  }, [close]);
  useEffect(() => {
    if (!shown) return;
    const down = () => {
      pressing.current = true;
    };
    const up = () => {
      pressing.current = false;
      leave();
    };
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      pressing.current = false;
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, [shown, leave]);

  /** After an edit: a letter, `.` or `"` opens the list; other edits keep or close it. */
  const follow = (text: string, at: number, typed: boolean) => {
    const before = typed ? (Array.from(text.slice(0, at)).at(-1) ?? '') : '';
    const word = wordAt(text, at);
    if (
      /\p{L}/u.test(before) ||
      (before === '.' && word.path.length > 0) ||
      (before === '"' && word.literal)
    )
      show();
    else if (!(word.literal || word.word || word.path.length)) close();
    else setActive(0);
  };

  const accept = (item: Suggestion) => {
    const next = value.slice(0, item.from) + item.insert + value.slice(item.to);
    if (next.length > maxLength) return close();
    const at = item.from + item.cursor;
    pending.current = at;
    setCaret(at);
    setActive(0);
    setOpen(item.again);
    onChange(next);
    area.current?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (composing.current || inComposition(event.nativeEvent) || disabled) return;
    if (event.ctrlKey && (event.key === ' ' || event.code === 'Space')) {
      event.preventDefault();
      setCaret(event.currentTarget.selectionStart);
      return show();
    }
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return close();
    if (!shown) return;
    const to = (next: number) => {
      event.preventDefault();
      setActive(next);
    };
    const last = items.length - 1;
    if (event.key === 'ArrowDown') to(index === last ? 0 : index + 1);
    else if (event.key === 'ArrowUp') to(index === 0 ? last : index - 1);
    else if (event.key === 'PageDown') to(Math.min(last, index + SHOWN));
    else if (event.key === 'PageUp') to(Math.max(0, index - SHOWN));
    else if (event.key === 'Enter' || event.key === 'Tab') {
      if (event.shiftKey) return close();
      event.preventDefault();
      accept(items[index] as Suggestion);
    }
  };

  const issues = props.check ? (result?.ok === false ? result.issues : []) : (props.issues ?? []);
  const wrong = issues.length > 0 || result?.ok === false;
  const issue = issues[0];
  const place = issue ? placeOf(value, issue) : null;
  const message = () => {
    if (!issue || !i18n.exists(`formula:issue.${issue.code}`))
      return t('formula:editor.otherIssue');
    const covered = place ? value.slice(place.from, place.to).replace(/^"|"$/g, '') : '';
    return t(`formula:issue.${issue.code}`, { name: issue.name ?? covered });
  };
  const type =
    typeof result?.resultType === 'string'
      ? result.resultType
      : Object.keys((result?.resultType as object | undefined) ?? {})[0];

  const call = callAt(value, caret);
  const fn = call && functions.find((f) => f.name === call.name);
  const current = fn && call ? Math.min(call.index, fn.params.length - 1) : -1;

  return (
    <div data-slot="formula-editor" className="flex w-full min-w-0 flex-col gap-1.5">
      <Label htmlFor={id} className="text-sm font-semibold">
        {props.label}
      </Label>
      <p id={hintId} className="text-[13px] text-muted-foreground">
        {props.hint ?? t('formula:editor.hint')}
      </p>
      <Textarea
        ref={area}
        id={id}
        value={value}
        disabled={disabled}
        maxLength={maxLength}
        dir="ltr"
        className="text-start font-mono"
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        aria-invalid={wrong}
        aria-describedby={`${hintId} ${stateId}`}
        aria-autocomplete="list"
        aria-haspopup="listbox"
        aria-controls={listId}
        aria-activedescendant={shown ? optionId(index) : undefined}
        onChange={(event) => {
          const { value: next, selectionStart } = event.currentTarget;
          pending.current = null;
          setCaret(selectionStart);
          onChange(next);
          const kind = (event.nativeEvent as InputEvent).inputType ?? '';
          // Phone keyboards compose every word, so the list follows a composition too; only the keys
          // are left to it. A paste, a drop, an undo or a deletion is not typing.
          follow(next, selectionStart, !/^(delete|history|insertFrom)/.test(kind));
        }}
        onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
        onCompositionStart={() => {
          composing.current = true;
        }}
        onCompositionEnd={() => {
          composing.current = false;
        }}
        onKeyDown={onKeyDown}
        onClick={close}
        onBlur={leave}
      />
      <div
        id={listId}
        role="listbox"
        aria-label={t('formula:editor.suggestions')}
        hidden={!shown}
        // A press in the list must not take the focus from the text area (mouse and touch).
        onMouseDown={(event) => event.preventDefault()}
        className="max-h-60 w-full overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
      >
        {items.slice(first, first + SHOWN).map((item, i) => (
          // The text area keeps the focus and takes the keys: an option is pressed, never focused.
          // biome-ignore lint/a11y/useKeyWithClickEvents: keys are on the text area
          <div
            key={`${item.kind}:${item.name}`}
            id={optionId(first + i)}
            role="option"
            tabIndex={-1}
            aria-selected={first + i === index}
            aria-posinset={first + i + 1}
            aria-setsize={items.length}
            className={cn(
              'flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-sm',
              ABOVE_NAVIGATION,
              first + i === index && 'bg-accent text-accent-foreground',
            )}
            onClick={() => accept(item)}
          >
            <span className="min-w-0 truncate">{item.label}</span>
            {item.name !== item.label && (
              <span dir="ltr" className="min-w-0 truncate font-mono text-xs">
                {item.name}
              </span>
            )}
            <span className="ms-auto shrink-0 text-xs">
              {t(`formula:editor.kind.${item.kind}`)}
            </span>
          </div>
        ))}
      </div>
      {/* Seen too when more match than are drawn: by touch or mouse, typing on is the way to them. */}
      <p
        role="status"
        className={items.length > SHOWN ? 'text-[13px] text-muted-foreground' : 'sr-only'}
      >
        {shown ? t('formula:editor.count', { count: items.length }) : ''}
      </p>
      {fn && (
        <div data-slot="formula-signature" className="text-[13px] text-muted-foreground">
          <code dir="ltr" className="block text-start font-mono break-words">
            {`${fn.name}(`}
            {fn.params.map((param, i) => (
              <span key={param}>
                {i > 0 && ', '}
                {i === current ? (
                  <strong aria-current="true" className="text-foreground underline">
                    {param}
                  </strong>
                ) : (
                  param
                )}
              </span>
            ))}
            {')'}
          </code>
          {i18n.exists(`formula:fn.${fn.name}`) && <p>{t(`formula:fn.${fn.name}`)}</p>}
        </div>
      )}
      <div id={stateId} aria-live="polite" className="text-[13px]">
        {checking && <p className="text-muted-foreground">{t('formula:editor.checking')}</p>}
        {failed && <p className="text-destructive">{t('formula:editor.checkFailed')}</p>}
        {result?.ok && type && TYPES.has(type) && (
          <p className="text-muted-foreground">
            {t('formula:editor.correct', { type: t(`formula:editor.type.${type}`) })}
          </p>
        )}
        {wrong && (
          <div className="text-destructive">
            <p>{message()}</p>
            {place && (
              <>
                <p>{t('formula:editor.place', { line: place.line, column: place.column })}</p>
                <code
                  dir="ltr"
                  className="block text-start font-mono break-all whitespace-pre-wrap"
                >
                  {place.before}
                  <mark className="bg-destructive/20 text-foreground">{place.piece || ' '}</mark>
                  {place.after}
                </code>
              </>
            )}
          </div>
        )}
      </div>
      {place && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          disabled={disabled}
          onClick={() => {
            close();
            area.current?.focus();
            area.current?.setSelectionRange(place.from, place.to);
            setCaret(place.from);
          }}
        >
          {t('formula:editor.goTo')}
        </Button>
      )}
      {failed && (
        <Button
          type="button"
          variant="outline"
          className="self-start"
          onClick={() => {
            // The button goes away with the message; the focus must not go with it.
            area.current?.focus();
            retry();
          }}
        >
          {t('formula:editor.retry')}
        </Button>
      )}
    </div>
  );
}
