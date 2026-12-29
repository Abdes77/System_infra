// The static checks of one text (design part 44, section 5.1). They stop mistakes, no more: the
// safety rests on `mayAct`. Every pattern here is linear: nothing in it can backtrack far.
import { CURRENCY_CODES } from './currencies.ts';

/** Currencies that count in any case of their letters. */
const ANY_CASE = new Set(['kr', 'eur', 'usd', 'gbp', 'sek', 'nok', 'dkk', 'chf']);

const LINKS: readonly RegExp[] = [
  /[a-z0-9+.-]:\/\//i,
  /www\./i,
  /mailto:/i,
  // Not the end of a longer word: "Hotel:" is ordinary writing.
  /(?<!\p{L})tel:/iu,
  /[\p{L}\p{M}\p{N}-]\.(?:com|net|org|info|biz|eu|io|se|de|uk|co)(?![\p{L}\p{N}])/iu,
];
const EMAIL = /[^\s@]@[^\s@]/u;
// Every dash, the minus sign (U+2212) and every space count as the plain one.
const PHONE = /\p{Nd}(?:[\p{Zs}\p{Pd}\u2212./()+]{0,3}\p{Nd}){6}/u;
// A number may begin with its sign or its separator: -20, .50.
const SIGN_MONEY = /\p{Nd}\s?\p{Sc}|\p{Sc}\s?[-+\u2212.,]?\p{Nd}/u;
const NUMBER_BEFORE = /\p{Nd}\s?$/u;
const NUMBER_AFTER = /^\s?[-+\u2212.,]?\p{Nd}/u;
// \x60 is the backtick.
const MARKUP = /[<>]|\x60{3}/;
const DIRECTION = /\p{Bidi_Control}/u;
// Controls, format characters, line and paragraph separators, lone surrogates and everything that
// is drawn as nothing (variation selectors, Hangul fillers, U+034F among them).
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Default_Ignorable_Code_Point}\u2028\u2029]/gu;

function money(text: string): boolean {
  if (SIGN_MONEY.test(text)) return true;
  for (const match of text.matchAll(/\p{L}+/gu)) {
    const word = match[0];
    if (!CURRENCY_CODES.has(word) && !ANY_CASE.has(word.toLowerCase())) continue;
    const end = match.index + word.length;
    // A few units are enough: one digit (up to two units), one space, one separator.
    if (NUMBER_BEFORE.test(text.slice(Math.max(0, match.index - 4), match.index))) return true;
    if (NUMBER_AFTER.test(text.slice(end, end + 5))) return true;
  }
  return false;
}

/** A `{…}` that is not exactly a declared name, or a brace without its partner. */
function badPlaceholder(text: string, names: readonly string[]): boolean {
  let open = -1;
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '{') {
      if (open >= 0) return true;
      open = at;
    } else if (text[at] === '}') {
      if (open < 0 || !names.includes(text.slice(open + 1, at))) return true;
      open = -1;
    }
  }
  return open >= 0;
}

function unknownTool(text: string, names: readonly string[], tools: readonly string[]): boolean {
  let rest = text;
  for (const name of names) rest = rest.split(`{${name}}`).join(' ');
  for (const [word] of rest.matchAll(/[\p{L}\p{M}\p{N}_]+/gu)) {
    if (word.includes('_') && !tools.includes(word)) return true;
  }
  return false;
}

function invisible(text: string): boolean {
  for (const [found] of text.matchAll(UNSEEN)) {
    if (found !== '\n' && found !== '\t' && !DIRECTION.test(found)) return true;
  }
  return false;
}

/**
 * The codes of everything `text` may not hold, in the order of the table of Q44.103. Each check
 * looks at the text and at its NFKC form.
 */
export function textProblems(
  text: string,
  placeholders: readonly string[],
  toolNames: readonly string[],
): string[] {
  const normal = text.normalize('NFKC');
  const forms = normal === text ? [text] : [text, normal];
  const checks: [string, (form: string) => boolean][] = [
    ['link', (form) => LINKS.some((pattern) => pattern.test(form))],
    ['email', (form) => EMAIL.test(form)],
    ['phone', (form) => PHONE.test(form)],
    ['money', money],
    ['placeholder', (form) => badPlaceholder(form, placeholders)],
    ['tool_name', (form) => unknownTool(form, placeholders, toolNames)],
    ['markup', (form) => MARKUP.test(form)],
    ['invisible', invisible],
    ['direction', (form) => DIRECTION.test(form)],
  ];
  return checks.filter(([, found]) => forms.some(found)).map(([code]) => code);
}
