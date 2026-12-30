// Text of a proposed change as the person has to read it before confirming: a character that turns
// the direction around or cannot be seen is named, and a long text says how long it is.
import { useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { useRef } from 'react';
import { formatNumber, type WidgetField } from '../../../fields/format.ts';

/** A text longer than this shows its beginning first. */
export const LONG_TEXT = 300;

// Controls and format characters (the direction marks and the zero-width ones among them), and the
// one unassigned place between them. Line ends stay.
const UNSEEN = /(?![\n\r])[\p{Cc}\p{Cf}\u2065]/gu;

export const visibleText = (text: string): string =>
  text.replace(
    UNSEEN,
    (c) => `[U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}]`,
  );

const FORMATTED: ReadonlySet<WidgetField['type']> = new Set([
  'number',
  'money',
  'date',
  'dateTime',
]);

/**
 * Whether the words of a value are the platform's own (a number, an amount, a time): the marks in
 * them belong to the language, as in every date in Arabic, and are not named. Where the value holds
 * a character that cannot be seen itself, the words may be that value, so they are read as a text.
 */
export function isFormatted(type: WidgetField['type'], value: unknown): boolean {
  if (!FORMATTED.has(type)) return false;
  const stored =
    typeof value === 'object' && value !== null && 'currency' in value ? value.currency : value;
  return typeof stored !== 'string' || visibleText(stored) === stored;
}

/** The beginning of a text, cut between characters; the whole of a short one. */
export const beginningOf = (text: string): string => {
  const all = Array.from(text);
  return all.length > LONG_TEXT ? `${all.slice(0, LONG_TEXT).join('')}…` : text;
};

export interface LongTextProps {
  text: string;
  open: boolean;
  onOpen(): void;
}

export function LongText({ text, open, onOpen }: LongTextProps) {
  const { t, i18n } = useTranslation('records');
  const box = useRef<HTMLSpanElement>(null);
  const length = Array.from(text).length;
  return (
    <span ref={box} tabIndex={-1} className="whitespace-pre-wrap wrap-anywhere">
      {visibleText(open ? text : beginningOf(text))}
      {!open && length > LONG_TEXT ? (
        <span className="text-muted-foreground flex flex-wrap items-center gap-2 pt-1 font-normal">
          <span>
            {t('chat.proposal.length', {
              count: length,
              value: formatNumber(length, i18n.language),
            })}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              // The button goes: the text it opened keeps the focus.
              box.current?.focus({ preventScroll: true });
              onOpen();
            }}
          >
            {t('chat.proposal.showAll')}
          </Button>
        </span>
      ) : null}
    </span>
  );
}
