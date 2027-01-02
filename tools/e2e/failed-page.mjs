// A reporter of Playwright beside `list`: after the run it prints what the page of each failed test
// showed, from the `error-context.md` Playwright keeps, which is gone with GitHub's machine. Logs of a
// public repository are read by everybody, so what may be a secret is left out (`publicPage`): of a
// field only how much stands in it, of an address nothing after `?` or `#`, and nothing that looks
// like a code or a token. With more than one page open Playwright keeps one, not always the red one.
import { readFileSync } from 'node:fs';

/** The most tests whose page is printed, the most lines of one, and the most characters of a line. */
const TESTS = 10;
const LINES = 150;
const LENGTH = 400;

/** A field a person types in, or a piece of code: the pages show keys in one, cut in groups. */
const FIELD = /^(?:textbox|searchbox|spinbutton|combobox|code)\b/;
/** What the page itself says inside a field: its placeholder and the choices of a list. */
const OWN = /^(?:\/placeholder$|option\b)/;
const NAME = /"((?:[^"\\]|\\.)*)"/;
const HIDDEN = '(hidden)';

/** A run of the letters of a token: a long piece of it, or all of it when it looks like a random one. */
const hideToken = (run) =>
  /\d/.test(run) && /[a-z]/.test(run) && /[A-Z]/.test(run)
    ? HIDDEN
    : run.replace(/[\w~+=-]{20,}/g, HIDDEN);
const SECRETS = [
  // What follows an address: tokens of links, codes, where a sign-in leads; and who signs in by it.
  [/[?#][^\s"']+/g, `?${HIDDEN}`],
  [/\/\/[^/\s@]*@/g, `//${HIDDEN}@`],
  // The codes of an email or an authenticator, and longer numbers.
  [/\d(?:[ -]?\d){5,}/g, HIDDEN],
  // Ids, tokens, keys; the key of an authenticator in groups; backup codes.
  [/\b(?:whsec|re|sk|pk|rk)_\S+/g, HIDDEN],
  [/[\w~+/=.-]{20,}/g, hideToken],
  [/\b(?:[A-Z2-7]{4}[ -]){2,}[A-Z2-7]{1,4}\b/g, HIDDEN],
  [/(?<![A-Za-z0-9])[A-Za-z0-9]{5}-[A-Za-z0-9]{5}(?![A-Za-z0-9])/g, HIDDEN],
];

/** A text of YAML without its quotes. */
function unquoted(text) {
  if (/^'.*'$/.test(text)) return text.slice(1, -1).replaceAll("''", "'");
  if (!/^".*"$/.test(text)) return text;
  try {
    // YAML may write a letter as `\x07`, which JSON does not know.
    const json = text.replace(/\\(?:x([0-9a-f]{2})|.)/gi, (all, hex) =>
      hex ? `\\u00${hex}` : all,
    );
    return String(JSON.parse(json));
  } catch {
    return text.slice(1, -1);
  }
}

/** A line of the snapshot: how far it is moved in, its element (`button "Send"`) and its text. */
function parts(line) {
  const [, before, rest] = /^(\s*(?:- )?)(.*)$/.exec(line);
  // YAML puts the whole element in quotes when its name has a colon, a brace or the like.
  const quoted = /^'((?:[^']|'')*)'(?::\s*(.*))?$/.exec(rest);
  const plain = /^(\/?[a-z]+(?: "(?:[^"\\]|\\.)*")?(?: \[[^\]]*\])*)(?::\s*(.*))?$/.exec(rest);
  const [element, text] = quoted
    ? [quoted[1].replaceAll("''", "'"), quoted[2]]
    : plain
      ? [plain[1], plain[2]]
      : ['', rest];
  return { before, element, text: unquoted((text ?? '').trim()), open: rest.endsWith(':') };
}

/** The snapshot of the page in an `error-context.md`, line by line, without what may be a secret. */
export function publicPage(markdown) {
  // The fences of the page alone: the source of the test and the error are in the log already.
  const pages = [...markdown.matchAll(/^```yaml\n([\s\S]*?)^```/gm)].map((found) => found[1]);
  const lines = pages
    .join('')
    // Playwright's own marks, which say nothing to a reader.
    .replace(/ \[(?:ref|cursor)=[^\]]*\]/g, '')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map(parts);

  /** What stands in the fields. */
  const typed = new Set();
  /** How far the field is moved in that the line stands inside of, if it does. */
  let inside = null;
  const shown = lines.map(({ before, element, text, open }) => {
    const depth = before.search(/\S|$/);
    if (inside !== null && depth <= inside) inside = null;
    const within = inside !== null;
    const field = FIELD.test(element);
    if (field && !within) inside = depth;
    if ((!within && !field) || OWN.test(element)) {
      return { before, element, colon: open || (element && text), text };
    }
    typed.add(text);
    // The name of a field is the page's own; the name of what stands in it is its text.
    const name = field ? undefined : NAME.exec(element)?.[1];
    if (name) typed.add(name).add(name.replace(/\\(.)/g, '$1'));
    const own = name ? element.replace(NAME, () => `"${HIDDEN}"`) : element;
    const count = text && ` (${text.length} characters)`;
    return { before, element: own, colon: open || text, text: '', count };
  });

  // The page says it again elsewhere: a row, a box or a button is named by all that stands in it.
  const values = [...typed]
    .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])
    .filter((value) => value.length > 2)
    .sort((a, b) => b.length - a.length);
  const without = (text) => values.reduce((rest, value) => rest.replaceAll(value, HIDDEN), text);
  return shown.map(({ before, element, colon, text, count = '' }) => {
    // The word of the element and the count are this file's and Playwright's, no text of the page.
    const [word] = /^\/?[a-z]*/.exec(element);
    const said = text && `${colon ? ' ' : ''}${without(text)}`;
    const whole = `${before}${word}${without(element.slice(word.length))}${colon ? ':' : ''}${said}`;
    // A piece of a word at the cut could be a piece of a token that no pattern knows any more.
    const cut =
      whole.length > LENGTH ? `${whole.slice(0, LENGTH).replace(/\S*$/, '')}(cut)` : whole;
    const safe = SECRETS.reduce((rest, [secret, instead]) => rest.replace(secret, instead), cut);
    // A line stays one line: what follows a break would stand in the log without its sign.
    return `${safe}${count}`.replace(/[\p{Cc}\u2028\u2029]+/gu, ' ');
  });
}

export default class FailedPage {
  #failed = [];

  printsToStdio() {
    return false;
  }

  onTestEnd(test, result) {
    if (result.status === test.expectedStatus || result.status === 'skipped') return;
    const path = result.attachments.find(({ name }) => name === 'error-context')?.path;
    if (path) this.#failed.push([test.titlePath().filter(Boolean).join(' › '), path]);
  }

  onEnd() {
    for (const [title, path] of this.#failed.slice(0, TESTS)) {
      let lines;
      try {
        lines = publicPage(readFileSync(path, 'utf8'));
      } catch (error) {
        lines = [`not read: ${error.code ?? error.name}`];
      }
      if (lines.length === 0) lines = ['no page was open'];
      const more = lines.length - LINES;
      if (more > 0) lines = [...lines.slice(0, LINES), `and ${more} more lines`];
      // With a sign before each line no text of a page is a command to GitHub's runner.
      console.log(
        `\nThe page when it failed: ${title}\n${lines.map((l) => `  | ${l}`).join('\n')}`,
      );
    }
    const left = this.#failed.length - TESTS;
    if (left > 0) console.log(`\n${left} more tests failed; their pages are not printed.`);
  }
}
