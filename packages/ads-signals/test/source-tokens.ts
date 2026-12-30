// Reads a source file as tokens for `source.test.ts` and `imports.test.ts`: comments are dropped, and text
// inside strings, templates and regular expressions is no code. What cannot be read for certain (an
// unfinished string, a name written with `\u0061`) is an error, never skipped.

export interface Token {
  kind: 'word' | 'number' | 'text' | 'sign';
  /** The word or sign as written; the content of a text. */
  value: string;
  line: number;
}

/** Words after which a `/` starts a regular expression, not a division. */
const BEFORE_VALUE = new Set(
  'return typeof case in of new delete void throw instanceof else do await yield'.split(' '),
);
const NUMBER = /(?:0[xob][\da-f_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?\d+)?)n?/iy;
const WORD = /[\p{ID_Start}$_#][\p{ID_Continue}$]*/uy;
const REGEX = /\/(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\/[a-z]*/y;
const STRING = /'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"/y;

/** What ends a line of code, and so a `//` comment. */
const LINE_END = /[\n\r\u2028\u2029]/g;

const isMember = (all: Token[], at: number): boolean =>
  all[at - 1]?.kind === 'sign' && ['.', '?.'].includes((all[at - 1] as Token).value);

/** The word before the `(` at `at`, `for` for a `for await`; `undefined` when it names a member or is none. */
function wordBefore(all: Token[], at: number): string | undefined {
  const before = all[at - 1];
  if (before?.kind !== 'word' || isMember(all, at - 1)) return undefined;
  const isLoop = before.value === 'await' && all[at - 2]?.value === 'for';
  return isLoop ? 'for' : before.value;
}

/** The same for the `(` that the `)` at `at` closes. */
function wordOfBrackets(all: Token[], at: number): string | undefined {
  let depth = 0;
  for (let k = at; k >= 0; k -= 1) {
    if (all[k]?.kind !== 'sign') continue;
    if (all[k]?.value === ')') depth += 1;
    if (all[k]?.value === '(') depth -= 1;
    if (depth === 0) return wordBefore(all, k);
  }
  return undefined;
}

/** Words before the brackets of a condition: no value, so a `/` after them starts a regular expression. */
const CONDITIONS = ['if', 'while', 'for', 'with'];

/**
 * Whether the `{` or `(` at `at` opens a block or the head of a loop, which are no function: a `var` in it
 * belongs to what is around it.
 */
export function opensBlock(all: Token[], at: number): boolean {
  const before = all[at - 1];
  if (all[at]?.value === '(') return wordBefore(all, at) === 'for';
  if (all[at]?.value !== '{') return false;
  if (!before) return true;
  if (before.kind === 'word') {
    return (
      ['else', 'try', 'finally', 'do', 'catch'].includes(before.value) && !isMember(all, at - 1)
    );
  }
  if (before.kind !== 'sign') return false;
  if (before.value !== ')') return [';', '{', '}'].includes(before.value);
  return [...CONDITIONS, 'catch', 'switch'].includes(wordOfBrackets(all, at - 1) ?? '');
}

/** Whether a value ends at `at`: a `/` after it divides, and a `[` after it reads a member. */
export function endsValue(all: Token[], at: number): boolean {
  const token = all[at];
  if (!token) return false;
  if (token.kind !== 'sign') {
    return token.kind !== 'word' || isMember(all, at) || !BEFORE_VALUE.has(token.value);
  }
  if (token.value === '++' || token.value === '--') return endsValue(all, at - 1);
  if (token.value === ')') return !CONDITIONS.includes(wordOfBrackets(all, at) ?? '');
  return [']', '}'].includes(token.value);
}

export function tokens(source: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  // The offsets of the line ends, found once: a search per token, not a count from the start of the file.
  const ends: number[] = [];
  for (let at = source.indexOf('\n'); at >= 0; at = source.indexOf('\n', at + 1)) ends.push(at);
  /** One more than the line ends before `at`. A search, as a template asks for an earlier place last. */
  const lineAt = (at: number) => {
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((ends[middle] as number) < at) low = middle + 1;
      else high = middle;
    }
    return low + 1;
  };
  const add = (kind: Token['kind'], value: string, at: number) =>
    out.push({ kind, value, line: lineAt(at) });
  const match = (re: RegExp) => {
    re.lastIndex = i;
    return re.exec(source)?.[0];
  };
  const afterValue = () => endsValue(out, out.length - 1);

  /** A template from its backtick on: its text, and the tokens of every `${ }` in it. */
  const template = () => {
    const start = i;
    let text = '';
    i += 1;
    while (source[i] !== '`') {
      if (i >= source.length) throw new Error(`line ${lineAt(start)}: unfinished template`);
      if (source.startsWith('${', i)) {
        add('sign', '(', i);
        i += 2;
        code('}');
        add('sign', ')', i);
        i += 1;
      } else if (source[i] === '\\') {
        i += 2;
      } else {
        text += source[i];
        i += 1;
      }
    }
    i += 1;
    add('text', text, start);
  };

  /** Reads code up to the end, or up to the `}` that closes a template's `${`. */
  const code = (end?: '}') => {
    let open = 0;
    while (i < source.length) {
      const c = source[i] as string;
      if (/\s/.test(c)) {
        i += 1;
      } else if (source.startsWith('//', i)) {
        LINE_END.lastIndex = i;
        i = LINE_END.exec(source)?.index ?? source.length;
      } else if (source.startsWith('/*', i)) {
        const close = source.indexOf('*/', i + 2);
        if (close < 0) throw new Error(`line ${lineAt(i)}: unfinished comment`);
        i = close + 2;
      } else if (c === '`') {
        template();
      } else if (c === "'" || c === '"') {
        const text = match(STRING);
        if (!text) throw new Error(`line ${lineAt(i)}: unfinished string`);
        add('text', text.slice(1, -1), i);
        i += text.length;
      } else if (c === '/' && out.at(-1)?.kind === 'sign' && out.at(-1)?.value === '}') {
        // A regular expression after a block, a division after an object: nothing here tells which.
        throw new Error(`line ${lineAt(i)}: a / after a }`);
      } else if (c === '\\') {
        throw new Error(`line ${lineAt(i)}: a \\ outside of a text`);
      } else if (c === '/' && !afterValue()) {
        const regex = match(REGEX);
        if (!regex) throw new Error(`line ${lineAt(i)}: unfinished regular expression`);
        add('text', regex, i);
        i += regex.length;
      } else if (
        /^![^=]/.test(source.slice(i, i + 2)) &&
        /\S/.test(source[i - 1] ?? ' ') &&
        afterValue()
      ) {
        i += 1; // `x!` of TypeScript says nothing at run time
      } else {
        const number = match(NUMBER);
        const word = number ? undefined : match(WORD);
        if (number || word) {
          add(number ? 'number' : 'word', (number ?? word) as string, i);
          i += (number ?? word)?.length as number;
          continue;
        }
        if (c === '}' && end && open === 0) return;
        if (c === '{') open += 1;
        if (c === '}') open -= 1;
        const double = ['**', '++', '--'].find((two) => source.startsWith(two, i));
        const sign = double ?? (/^\?\.(?!\d)/.test(source.slice(i, i + 3)) ? '?.' : c);
        add('sign', sign, i);
        i += sign.length;
      }
    }
    if (end) throw new Error('unfinished ${ in a template');
  };

  code();
  return out;
}
