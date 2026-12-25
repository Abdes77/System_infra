// The field to type a code in, which a hand scanner uses too: beside the button and in the dialog.
import { useTranslation } from '@erp/i18n';
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
  useId,
  useRef,
  useState,
} from 'react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Label } from '../ui/label';
import { TARGET } from './target.ts';
import { acceptCode, shownCode } from './text.ts';

/** Stands for the code in the sentence of the catalog, so the code itself never goes through i18next. */
const CODE_PLACE = '\uFFFC';

/** The key belongs to an input method. Safari ends the composition first: only 229 tells it then. */
const inComposition = (event: globalThis.KeyboardEvent) =>
  event.isComposing || event.keyCode === 229;

/** "Code found: ...", for the status beside the field and the one in the dialog. */
export function FoundSentence({ code }: { code: string }) {
  const { t } = useTranslation('common');
  const [before, after] = t('codeReader.found', { code: CODE_PLACE }).split(CODE_PLACE);
  return (
    <span>
      {before}
      <bdi dir="ltr" className="break-all whitespace-pre-wrap">
        {shownCode(code)}
      </bdi>
      {after}
    </span>
  );
}

export interface CodeFieldProps {
  label: string;
  onTake(text: string): void;
  onRefused(): void;
  /** The input, for who moves the focus there. */
  inputRef?: RefObject<HTMLInputElement | null>;
}

export function CodeField({ label, onTake, onRefused, inputRef }: CodeFieldProps) {
  const { t } = useTranslation('common');
  const id = useId();
  const own = useRef<HTMLInputElement>(null);
  const field = inputRef ?? own;
  const [refused, setRefused] = useState<'too_long' | 'unusable' | null>(null);

  /** Reads the field itself, not a state: a hand scanner is faster than the drawing. */
  function takeTyped() {
    const input = field.current;
    if (!input) return;
    input.focus();
    const answer = acceptCode(input.value.trim());
    if (!answer.ok) {
      if (answer.reason === 'empty') return;
      setRefused(answer.reason);
      onRefused();
      // Marked, so the next scan replaces the refused text instead of growing it.
      input.select();
      return;
    }
    input.value = '';
    setRefused(null);
    // Last: what the caller does with the focus stands, and what it throws leaves the field ready.
    onTake(answer.text);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // A hand scanner may send U+001D, which separates the fields of a GS1 code, as Ctrl+]. With
    // Alt it is how a German keyboard types "]".
    if (
      event.key === ']' &&
      event.ctrlKey &&
      !event.altKey &&
      !event.metaKey &&
      !inComposition(event.nativeEvent)
    ) {
      event.preventDefault();
      const input = event.currentTarget;
      const end = input.value.length;
      input.setRangeText('\u001D', input.selectionStart ?? end, input.selectionEnd ?? end, 'end');
      // It sends no `input` event, so the refusal is taken away here.
      setRefused(null);
      return;
    }
    if (event.key !== 'Enter' || inComposition(event.nativeEvent)) return;
    // A form around the reader is not sent by the Enter of a scanner.
    event.preventDefault();
    event.stopPropagation();
    takeTyped();
  }

  /** A one-line field would join the lines of a pasted or dropped text, which makes another code. */
  function refuseLines(
    event: ClipboardEvent<HTMLInputElement> | DragEvent<HTMLInputElement>,
    data: DataTransfer,
  ) {
    const lines = data.getData('text').replace(/^[\r\n]+|[\r\n]+$/g, '');
    if (!/[\r\n]/.test(lines)) return;
    event.preventDefault();
    setRefused('unusable');
    onRefused();
  }

  return (
    <>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex flex-wrap gap-2">
        <Input
          ref={field}
          // Never narrower than this: beside a long name the button goes to a line of its own.
          style={{ ...TARGET, flex: '1 1 8rem', inlineSize: '8rem' }}
          id={id}
          type="text"
          // In an Arabic page "123-ABC" would otherwise be drawn as "ABC-123", another code.
          dir="ltr"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          aria-invalid={refused !== null}
          aria-describedby={refused ? `${id}-hint ${id}-refused` : `${id}-hint`}
          onChange={() => setRefused(null)}
          onKeyDown={onKeyDown}
          onPaste={(event) => refuseLines(event, event.clipboardData)}
          onDrop={(event) => refuseLines(event, event.dataTransfer)}
        />
        <Button type="button" variant="outline" style={TARGET} onClick={takeTyped}>
          {t('codeReader.use')}
        </Button>
      </div>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {t('codeReader.typeHint')}
      </p>
      {refused && (
        <p id={`${id}-refused`} role="alert" className="text-sm text-destructive">
          {t(refused === 'too_long' ? 'codeReader.tooLong' : 'codeReader.unusable')}
        </p>
      )}
    </>
  );
}
