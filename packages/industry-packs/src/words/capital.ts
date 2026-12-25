// The capital first letter of a form (Q48.102). `define.ts` needs it to judge a length and
// `resolve.ts` to make the forms that start a sentence, so it imports nothing.

/** The languages whose own rule of the runtime is used; that of every other one is the plain rule. */
const OWN_CASING: ReadonlySet<string> = new Set(['tr', 'az', 'lt']);

/** One language for each way in which `capital` can work; `''` stands for the plain rule. */
export const CAPITAL_RULES: readonly string[] = Object.freeze(['', ...OWN_CASING, 'nl']);

/** Letters that are two signs in one: at the start of a word only the first of them is a capital. */
const TITLE_CASE: ReadonlyMap<string, string> = new Map([
  ['\u01C6', '\u01C5'],
  ['\u01C9', '\u01C8'],
  ['\u01CC', '\u01CB'],
  ['\u01F3', '\u01F2'],
]);
const IS_TITLE_CASE = /^\p{Lt}$/u;
/** The capitals of Georgian, which are for a text all in capitals and never start a word. */
const GEORGIAN_CAPITAL = /^[\u{1C90}-\u{1CBF}]/u;

function firstPart(language: string): string {
  const hyphen = language.indexOf('-');
  return (hyphen === -1 ? language : language.slice(0, hyphen)).toLowerCase();
}

/** The form with a capital first letter, by the rule of the language the form is written in. */
export function capital(form: string, language: string): string {
  if (form === '') return '';
  const part = firstPart(language);
  if (part === 'nl' && form.startsWith('ij')) return `IJ${form.slice(2)}`;
  const first = String.fromCodePoint(form.codePointAt(0) as number);
  const rest = form.slice(first.length);
  const title = TITLE_CASE.get(first);
  if (title !== undefined) return title + rest;
  if (IS_TITLE_CASE.test(first)) return form;
  const own = OWN_CASING.has(part);
  const upper = own ? first.toLocaleUpperCase(part) : first.toUpperCase();
  if (GEORGIAN_CAPITAL.test(upper)) return form;
  const [head = '', ...more] = upper;
  // More than one character, as for a sharp s: only the first stays a capital.
  const tail = more.join('');
  return head + (own ? tail.toLocaleLowerCase(part) : tail.toLowerCase()) + rest;
}
