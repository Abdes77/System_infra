// What free text may not hold (Q56.1808).
import type { ListingDoc, MarketProfile } from './docs.ts';
import { emails, spelledOut, webs } from './text-address.ts';
import { type Folded, fold, type Span } from './text-fold.ts';
import { phones } from './text-phone.ts';

export type TextIssueKind = 'identifier' | 'phone' | 'email' | 'web' | 'name';

/** `at` and `length` count UTF-16 units of the text as given. */
export type TextIssue = Readonly<{ kind: TextIssueKind; at: number; length: number }>;

type Look = Readonly<{ identifiers: readonly string[]; names?: readonly string[] }>;

const KINDS: readonly TextIssueKind[] = ['identifier', 'phone', 'email', 'web', 'name'];

const LETTER_OR_DIGIT = /[\p{L}\p{N}]/gu;
const BEFORE = /[\p{L}\p{N}]$/u;
const AFTER = /^[\p{L}\p{N}]/u;

/** An identifier or a name as it is looked for: its letters and digits. */
type Needle = Readonly<{ kind: 'identifier' | 'name'; key: string; wholeWord: boolean }>;

function needles(kind: Needle['kind'], values: readonly string[]): Needle[] {
  return values.flatMap((value) => {
    const key = fold(value).text.match(LETTER_OR_DIGIT)?.join('') ?? '';
    return key === '' ? [] : [{ kind, key, wholeWord: [...key].length < 5 }];
  });
}

/** The letters and digits of a searched form, and where each of their units stands in it. */
function lettersOf(text: string): { key: string; place: number[] } {
  let key = '';
  const place: number[] = [];
  for (const found of text.matchAll(LETTER_OR_DIGIT)) {
    key += found[0];
    for (let i = 0; i < found[0].length; i += 1) place.push(found.index + i);
  }
  return { key, place };
}

function prepare(look: Look): (given: string) => TextIssue[] {
  const wanted = [...needles('identifier', look.identifiers), ...needles('name', look.names ?? [])];
  return (given) => {
    const issues = new Map<string, TextIssue>();
    const add = (kind: TextIssueKind, { from, to }: Folded, [start, end]: Span) => {
      const at = from[start] as number;
      const length = (to[end - 1] as number) - at;
      issues.set(`${kind} ${at} ${length}`, { kind, at, length });
    };
    const folded = fold(given);
    const { text } = folded;
    const letters = lettersOf(text);
    for (const { kind, key, wholeWord } of wanted) {
      let next = letters.key.indexOf(key);
      while (next >= 0) {
        const start = letters.place[next] as number;
        const end = (letters.place[next + key.length - 1] as number) + 1;
        const fits =
          !wholeWord ||
          (!BEFORE.test(text.slice(Math.max(0, start - 2), start)) &&
            !AFTER.test(text.slice(end, end + 2)));
        if (fits) add(kind, folded, [start, end]);
        next = letters.key.indexOf(key, next + (fits ? key.length : 1));
      }
    }
    for (const found of phones(text)) add('phone', folded, found);
    const spelled = spelledOut(folded);
    const addresses = emails(spelled.text);
    for (const found of addresses) add('email', spelled, found);
    // Both lists are in order, so one pass finds the web hits that lie within an address.
    let i = 0;
    let reach = 0;
    for (const [start, end] of webs(spelled.text)) {
      for (; i < addresses.length && (addresses[i] as Span)[0] <= start; i += 1) {
        reach = Math.max(reach, (addresses[i] as Span)[1]);
      }
      if (end > reach) add('web', spelled, [start, end]);
    }
    return [...issues.values()].sort(
      (a, b) => a.at - b.at || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.length - b.length,
    );
  };
}

/**
 * Every identifier, telephone number, e-mail address, web address and given name in `text`, however
 * it is spelled, by `at`, then kind. Not promised: a number in words, a postal address, any other
 * name, a letter of another script that looks like one of these, and an identifier spread over two
 * texts.
 */
export function textIssues(text: string, look: Look): TextIssue[] {
  return prepare(look)(text);
}

type Path = readonly (string | number)[];

/** `textIssues` of every string that the document holds, in the order of the document. */
export function listingTextIssues(doc: ListingDoc, look: Look): (TextIssue & { path: Path })[] {
  const search = prepare(look);
  const out: (TextIssue & { path: Path })[] = [];
  const walk = (value: unknown, path: Path) => {
    if (typeof value === 'string') {
      for (const issue of search(value)) out.push({ ...issue, path });
    } else if (Array.isArray(value)) {
      for (const [i, entry] of value.entries()) walk(entry, [...path, i]);
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, entry] of Object.entries(value)) walk(entry, [...path, key]);
    }
  };
  walk(doc, []);
  return out;
}

/** What a caller passes as `names`, so that a text does not say who sells. */
export function hiddenNames(p: MarketProfile): string[] {
  return [p.name, p.legalName, p.email.slice(p.email.lastIndexOf('@') + 1)];
}
