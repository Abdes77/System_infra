// Text of a proposed change as the person has to read it before confirming: a character that turns
// the direction around or cannot be seen is named, and a long text says how long it is.
import { useTranslation } from '@erp/i18n';
import { normalizeValue } from '@erp/records/model';
import { Button } from '@erp/ui';
import { useRef } from 'react';
import { formatNumber, type WidgetField } from '../../../fields/format.ts';

/** A text longer than this shows its beginning first. */
export const LONG_TEXT = 300;

// Controls, format characters (the direction marks and the zero-width ones among them), the line and
// paragraph separators, all that Unicode says to draw as nothing (fillers, joiners, variation
// selectors) and the empty braille cell. Line ends stay.
const UNSEEN = String.raw`(?![\n\r])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]`;

// What is drawn as nothing but belongs to what is written, so it stays: the selector and the joiners
// of a picture, the selector of a keycap, and the joiners of a script that is written with them,
// about as Unicode allows them in names (UAX 31): one non-joiner between two Arabic letters, and one
// joiner or non-joiner at the sign that takes the vowel off a letter of an Indic script.
const PICTURE = String.raw`\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?`;
const KEYCAP = String.raw`[0-9#*]\uFE0F\u20E3`;
const letterOf = (script: string) => String.raw`(?=\p{L})\p{Script=${script}}\p{M}{0,5}`;
const NO_VOWEL = String.raw`[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA]`;
const INDIC = ['Deva', 'Beng', 'Guru', 'Gujr', 'Orya', 'Taml', 'Telu', 'Knda', 'Mlym', 'Sinh'];

const joinersOf = (script: string): string => {
  const letter = letterOf(script);
  const next = String.raw`(?=\p{L})(?=\p{Script=${script}})`;
  return [
    String.raw`(?<=${letter}(?<=${NO_VOWEL}))(?:\u200D(?!\p{M})|\u200C${next})`,
    String.raw`(?<=${letter})\u200D(?=${NO_VOWEL}${next})`,
  ].join('|');
};

// Made when the first text is read and then kept: a module of this package does nothing on import.
const made = new Map<'named', RegExp>();
const named = (): RegExp => {
  const kept = made.get('named');
  if (kept) return kept;
  const arabic = String.raw`(?<=${letterOf('Arabic')})\u200C(?=\p{L})(?=\p{Script=Arabic})`;
  const indic = INDIC.map(joinersOf).join('|');
  const pattern = new RegExp(
    String.raw`(${PICTURE}(?:\u200D${PICTURE})*|${KEYCAP}|${arabic}|${indic})|${UNSEEN}`,
    'gu',
  );
  made.set('named', pattern);
  return pattern;
};

/** Accents and vowel signs piled on one letter cannot be read; up to `MOST_MARKS` a script sets. */
const PILED = /\p{M}{6,}/gu;
const MOST_MARKS = 5;

const codeOf = (c: string): string =>
  `[U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0')}]`;

export const visibleText = (text: string): string =>
  text
    .replace(named(), (found, stays?: string) => stays ?? codeOf(found))
    .replace(PILED, (marks) =>
      Array.from(marks, (mark, i) => (i < MOST_MARKS ? mark : codeOf(mark))).join(''),
    );

const FORMATTED: ReadonlySet<WidgetField['type']> = new Set([
  'number',
  'money',
  'date',
  'dateTime',
]);

/**
 * Whether the words of a value are the platform's own (a number, an amount, a time): the marks in
 * them belong to the language, as in every date in Arabic, and are not named. Only a value the
 * record store would take as it stands is one; any other may be its own words, so it is read as a
 * text: hidden characters named, line ends kept, a long one with its length.
 */
export function isFormatted(field: WidgetField, value: unknown): boolean {
  if (!FORMATTED.has(field.type) || value === null || value === undefined) return false;
  // The store cuts what stands around a date, a byte order mark too: the words would hold it.
  if (typeof value === 'string' && value.trim() !== value) return false;
  return normalizeValue(field, value).ok;
}

/** Whether a text shows only its beginning until the person asks for all of it. */
export const isCut = (text: string): boolean => Array.from(text).length > LONG_TEXT;

/** The beginning of a text, cut between characters; the whole of a short one. */
export const beginningOf = (text: string): string => {
  const all = Array.from(text);
  return all.length > LONG_TEXT ? `${all.slice(0, LONG_TEXT).join('')}…` : text;
};

export interface LongTextProps {
  text: string;
  open: boolean;
  onOpen(): void;
  /** The button stands out: the text has to be read before anything else can be done. */
  main?: boolean;
}

export function LongText({ text, open, onOpen, main = false }: LongTextProps) {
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
            variant={main ? 'default' : 'outline'}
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
