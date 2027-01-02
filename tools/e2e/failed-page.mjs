// A reporter of Playwright beside `list`: after the run it prints what the page of each failed test
// showed, from the `error-context.md` Playwright keeps, which is gone with GitHub's machine. Logs of a
// public repository are read by everybody, so what may be a secret is left out (`publicPage`): of a
// field only how much stands in it, of an address nothing after `?` or `#`, and no code or token.
import { readFileSync } from 'node:fs';

/** The most tests whose page is printed, and the most lines of one. */
const TESTS = 10;
const LINES = 150;

/** A field a person types in, or a piece of code: the pages show keys in one, cut in groups. */
const FIELD = /^\s*- (?:textbox|searchbox|spinbutton|combobox|code)\b/;
const HIDDEN = '(hidden)';
const SECRETS = [
  // What follows an address: tokens of links, codes, where a sign-in leads.
  [/[?#][^\s"']+/g, `?${HIDDEN}`],
  // The codes of an email or an authenticator, and longer numbers.
  [/\d(?:[ -]?\d){5,}/g, HIDDEN],
  // Ids, tokens, keys; the key of an authenticator in one piece or in groups; backup codes.
  [/[\w~+/=-]*[\w~+=-]{20,}[\w~+/=-]*/g, HIDDEN],
  [/\b(?:[A-Z2-7]{4}[ -]){3,}[A-Z2-7]{1,4}\b/g, HIDDEN],
  [/\b[A-Za-z0-9]{5}-[A-Za-z0-9]{5}\b/g, HIDDEN],
];

const withoutSecrets = (line) =>
  SECRETS.reduce((text, [secret, instead]) => text.replace(secret, instead), line);

/** The snapshot of the page in an `error-context.md`, line by line, without what may be a secret. */
export function publicPage(markdown) {
  // The fences of the page alone: the source of the test and the error are in the log already.
  const pages = [...markdown.matchAll(/^```yaml\n([\s\S]*?)^```/gm)].map((found) => found[1]);
  const lines = pages
    .join('')
    // Playwright's own marks, which say nothing to a reader.
    .replace(/ \[(?:ref|cursor)=[^\]]*\]/g, '')
    .split('\n')
    .filter((line) => line.trim() !== '');
  /** How far the field is moved in that the line stands inside of, if it does. */
  let inside = null;
  return lines.map((line) => {
    const depth = line.search(/\S/);
    if (inside !== null && depth <= inside) inside = null;
    const field = FIELD.test(line);
    if (inside === null && !field) return withoutSecrets(line);
    if (field && inside === null) inside = depth;
    // The placeholder and the choices of a list are the page's own words, as the name of a field.
    if (/^\s*- (?:\/placeholder:|option\b)/.test(line)) return withoutSecrets(line);
    const [, before, value] =
      /^(\s*- (?:[a-z]+)(?: "(?:[^"\\]|\\.)*")?(?: \[[^\]]*\])*:?)(.*)$/.exec(line) ?? [
        '',
        `${' '.repeat(depth)}-`,
        ' ?',
      ];
    const typed = value.trim();
    const own = field ? before : before.replace(/ "(?:[^"\\]|\\.)*"/, ` "${HIDDEN}"`);
    return withoutSecrets(own) + (typed === '' ? '' : ` (${typed.length} characters)`);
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
