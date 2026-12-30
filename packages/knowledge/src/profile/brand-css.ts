// A small reader of style sheets for `brand.ts`: the rules of a sheet over the tokens of
// `@csstools/css-tokenizer`, and what a selector says. Nothing here calls itself, so nesting costs
// nothing, and a token is only kept when it belongs to a selector or a value that is read: with the
// tokens of 512 kB in one array (`tokenize`) most of the time went to moving them about in memory.
import { type CSSToken, TokenType, tokenizer } from '@csstools/css-tokenizer';

/** Places in all sheets together at which the tokenizer reports an error; it is slow at that. */
export const MAX_BROKEN_LINES = 20_000;
/** A rule with a longer selector is not read. */
export const MAX_SELECTOR = 10_000;
/** Selectors of all sheets together that are read. */
export const MAX_SELECTORS = 50_000;
/** A value of more tokens says no colour and is not read. */
export const MAX_VALUE_TOKENS = 1_000;
/** The condition of an `@media` or a `media` attribute is read up to here. */
const MAX_CONDITION = 1_000;

export interface CssValue {
  readonly tokens: readonly CSSToken[];
  /** The first token of the value. */
  readonly start: number;
  /** The token after its last. */
  readonly end: number;
}
export interface CssDeclaration extends CssValue {
  /** In lower case, but for a variable (`--Name`), which keeps its case. */
  readonly name: string;
}
export interface CssRule {
  /** Empty for a `style` attribute. */
  readonly selectors: readonly CssSelector[];
  readonly declarations: readonly CssDeclaration[];
  /** Inside `@media` or `@layer`: it does not replace what stands outside. */
  readonly inner: boolean;
}

/** One selector of a list, `header.top > a.btn:hover`. */
export interface CssSelector {
  readonly text: string;
  /** The classes an element (or one around it) must carry, `:not()` aside. */
  readonly classes: readonly string[];
  /** The classes inside `:is()` and `:where()`: one of them is enough. */
  readonly anyClass: readonly string[];
  /** The tags before the last part. */
  readonly around: readonly string[];
  /** The last part: the element the rule is about. */
  readonly subject: CssSubject;
  /** `:root`, `html` or `body` and nothing more. */
  readonly root: boolean;
  /** A state (`:hover`), a part that is no element (`::before`) or a dark theme. */
  readonly special: boolean;
}
export interface CssSubject {
  tag: string | null;
  /** `.class` and `#id`. */
  names: string[];
  submit: boolean;
  /** The value of `[role=…]`. */
  role: string | null;
}

const isLineEnd = (code: number) => code === 0x0a || code === 0x0d || code === 0x0c;
/** A sign no address without quotes may hold; blanks and line ends aside. */
const isControl = (code: number) =>
  code <= 0x08 || code === 0x0b || (code >= 0x0e && code <= 0x1f) || code === 0x7f;

/**
 * The lines on which a string is not closed or that end on a backslash: the tokenizer makes an
 * error object with a stack for each, about 4 µs. It does so too for a `url(` without quotes that
 * holds a quote, a bracket or a control character: each of these counts as a line. One pass; it
 * stops above `limit`.
 */
export function brokenLines(css: string, limit: number): number {
  let count = 0;
  let quote = 0;
  /** Inside a `url(` without quotes, where a quote opens nothing. */
  let isUrl = false;
  for (let index = 0; index < css.length && count <= limit; index += 1) {
    const code = css.charCodeAt(index);
    if (isUrl) {
      if (code === 0x29) isUrl = false;
      else if (code === 0x5c) {
        if (isLineEnd(css.charCodeAt(index + 1))) count += 1;
        index += 1;
      } else if (code === 0x22 || code === 0x27 || code === 0x28 || isControl(code)) count += 1;
    } else if (isLineEnd(code)) {
      if (quote !== 0) count += 1;
      quote = 0;
    } else if (code === 0x5c) {
      if (isLineEnd(css.charCodeAt(index + 1))) count += 1;
      index += 1;
    } else if (quote !== 0) {
      if (code === quote) quote = 0;
    } else if (code === 0x22 || code === 0x27) {
      quote = code;
    } else if (code === 0x28 && css.slice(Math.max(0, index - 3), index).toLowerCase() === 'url') {
      let first = index + 1;
      while (isLineEnd(css.charCodeAt(first)) || /[ \t]/.test(css.charAt(first))) first += 1;
      isUrl = css[first] !== '"' && css[first] !== "'";
      index = first - 1;
    } else if (code === 0x2f && css.charCodeAt(index + 1) === 0x2a) {
      const close = css.indexOf('*/', index + 2);
      if (close === -1) break;
      index = close + 1;
    }
  }
  return count;
}

/** True when a condition of a medium holds only for print or for a dark screen. */
export function isOtherMedium(condition: string): boolean {
  const parts = condition.slice(0, MAX_CONDITION).toLowerCase().split(',');
  return parts.every(
    (part) =>
      !/\bnot\b/.test(part) &&
      (/prefers-color-scheme\s{0,9}:\s{0,9}dark/.test(part) ||
        /(?:^|[^\w-])print(?![\w-])/.test(part)),
  );
}

/** What is read of a rule, beside its variables. */
const READ = new Set(['color', 'background', 'background-color']);

const isBlank = (token: CSSToken | undefined) =>
  token?.[0] === TokenType.Whitespace || token?.[0] === TokenType.Comment;

type Next = () => CSSToken;

/** Reads past the end of a block whose `{` was read. */
function skipBlock(next: Next): void {
  for (let depth = 1; depth > 0; ) {
    const [type] = next();
    if (type === TokenType.EOF) return;
    if (type === TokenType.OpenCurly) depth += 1;
    else if (type === TokenType.CloseCurly) depth -= 1;
  }
}

/**
 * The variables, text and background colours up to the `}` of a block whose `{` was read; rules
 * nested among them are stepped over. `closed` is false when the text ended first.
 */
function readBlock(next: Next): { declarations: CssDeclaration[]; closed: boolean } {
  const declarations: CssDeclaration[] = [];
  /** The declaration that is being read: nothing yet, its name, its value, or one that is not read. */
  let state: 'start' | 'name' | 'value' | 'other' = 'start';
  let name = '';
  let tokens: CSSToken[] = [];
  let parens = 0;
  const finish = () => {
    if (state === 'value') declarations.push({ name, tokens, start: 0, end: tokens.length });
    state = 'start';
    parens = 0;
  };
  for (;;) {
    const token = next();
    const type = token[0];
    if (type === TokenType.EOF || type === TokenType.CloseCurly) {
      finish();
      return { declarations, closed: type === TokenType.CloseCurly };
    }
    if (type === TokenType.OpenCurly) {
      skipBlock(next);
      state = 'start';
      parens = 0;
      continue;
    }
    if (type === TokenType.Semicolon && parens === 0) {
      finish();
      continue;
    }
    if (type === TokenType.Function || type === TokenType.OpenParen) parens += 1;
    else if (type === TokenType.CloseParen && parens > 0) parens -= 1;
    if (state === 'value') {
      if (tokens.length < MAX_VALUE_TOKENS) tokens.push(token);
      else state = 'other';
    } else if (state !== 'other' && !isBlank(token)) {
      if (state === 'name') {
        state = type === TokenType.Colon ? 'value' : 'other';
        tokens = [];
      } else {
        name = type === TokenType.Ident ? token[4].value : '';
        if (!name.startsWith('--')) name = name.toLowerCase();
        state = name.startsWith('--') || READ.has(name) ? 'name' : 'other';
      }
    }
  }
}

/**
 * The rules of a sheet in their order. `@media` and `@layer` are entered one level deep, but for
 * print and dark screens; every other at-rule (`@import`, `@font-face`, `@keyframes`) is stepped
 * over, and so is a rule that says nothing of a colour. `cut`: the text was shortened, so a rule that
 * is open at its end is left out.
 */
export function rulesOf(css: string, cut: boolean, maxSelectors = MAX_SELECTORS): CssRule[] {
  const { nextToken: next } = tokenizer({ css });
  const rules: CssRule[] = [];
  let left = maxSelectors;
  /** Inside an `@media` or `@layer` that was entered. */
  let inner = false;
  /** What stands before a `{`, with it; empty for one that is too long. */
  let prelude: CSSToken[] = [];
  let from = -1;
  let isAt = false;
  for (;;) {
    const token = next();
    const type = token[0];
    if (type === TokenType.EOF) return rules;
    if (type === TokenType.CloseCurly) {
      // The end of the block around, or one too many: what stood before it is no selector.
      inner = false;
      from = -1;
      continue;
    }
    if (from === -1) {
      if (
        isBlank(token) ||
        type === TokenType.CDO ||
        type === TokenType.CDC ||
        type === TokenType.Semicolon
      ) {
        continue;
      }
      from = token[2];
      isAt = type === TokenType.AtKeyword;
      prelude = [];
    }
    if (token[2] - from <= MAX_SELECTOR) prelude.push(token);
    else prelude = [];
    if (type === TokenType.Semicolon && isAt) from = -1;
    if (type !== TokenType.OpenCurly) continue;
    from = -1;
    const first = prelude[0];
    if (first === undefined) {
      skipBlock(next);
    } else if (first[0] === TokenType.AtKeyword) {
      const name = first[4].value.toLowerCase();
      const isEntered =
        name === 'layer' || (name === 'media' && !isOtherMedium(css.slice(first[3] + 1, token[2])));
      if (isEntered && !inner) inner = true;
      else skipBlock(next);
    } else {
      const { declarations, closed } = readBlock(next);
      if (declarations.length === 0 || (cut && !closed)) continue;
      const selectors = selectorsOf(css, prelude);
      left -= selectors.length;
      if (left < 0) return rules;
      rules.push({ selectors, declarations, inner });
    }
  }
}

/** The declarations of a `style` attribute as a rule without a selector. */
export function styleRule(css: string): CssRule {
  const { nextToken } = tokenizer({ css });
  return { selectors: [], declarations: readBlock(nextToken).declarations, inner: false };
}

const STATES = new Set([
  'hover',
  'focus',
  'focus-within',
  'focus-visible',
  'active',
  'visited',
  'disabled',
  'checked',
  'target',
]);
/** Pseudo-elements that CSS also allows with one colon. */
const OLD_PARTS = new Set(['before', 'after', 'first-line', 'first-letter']);
const ANY = new Set(['is', 'where', 'matches', '-webkit-any', '-moz-any']);

/** The selectors before a `{`, which is the last of the tokens. */
function selectorsOf(css: string, tokens: readonly CSSToken[]): CssSelector[] {
  const out: CssSelector[] = [];
  const end = tokens.length - 1;
  let first = 0;
  let depth = 0;
  for (let index = 0; index <= end; index += 1) {
    const type = tokens[index]?.[0];
    if (index === end || (type === TokenType.Comma && depth === 0)) {
      out.push(selectorOf(css, tokens, first, index));
      first = index + 1;
    } else if (
      type === TokenType.Function ||
      type === TokenType.OpenParen ||
      type === TokenType.OpenSquare
    ) {
      depth += 1;
    } else if ((type === TokenType.CloseParen || type === TokenType.CloseSquare) && depth > 0) {
      depth -= 1;
    }
  }
  return out;
}

function selectorOf(
  css: string,
  tokens: readonly CSSToken[],
  start: number,
  end: number,
): CssSelector {
  const classes: string[] = [];
  const anyClass: string[] = [];
  const around: string[] = [];
  let subject: CssSubject = { tag: null, names: [], submit: false, role: null };
  let parts = 0;
  let special = false;
  let plain = true;
  let isRoot = false;
  /** A blank or a combinator was read: the next simple selector starts a new part. */
  let fresh = true;

  const begin = () => {
    if (!fresh) return;
    fresh = false;
    if (subject.tag !== null) around.push(subject.tag);
    subject = { tag: null, names: [], submit: false, role: null };
    parts += 1;
  };

  let index = start;
  while (index < end) {
    const token = tokens[index] as CSSToken;
    const next = tokens[index + 1];
    index += 1;
    switch (token[0]) {
      case TokenType.Whitespace:
        fresh = true;
        break;
      case TokenType.Comment:
        break;
      case TokenType.Ident:
        begin();
        subject.tag = token[4].value.toLowerCase();
        break;
      case TokenType.Hash:
        begin();
        plain = false;
        subject.names.push(`#${token[4].value}`);
        break;
      case TokenType.Delim:
        if (token[4].value === '.' && index < end && next?.[0] === TokenType.Ident) {
          begin();
          plain = false;
          classes.push(next[4].value);
          subject.names.push(`.${next[4].value}`);
          index += 1;
        } else if (token[4].value === '*' || token[4].value === '&') {
          begin();
          plain = false;
        } else {
          fresh = true;
        }
        break;
      case TokenType.OpenSquare: {
        begin();
        plain = false;
        const words: string[] = [];
        while (index < end && tokens[index]?.[0] !== TokenType.CloseSquare) {
          const inside = tokens[index] as CSSToken;
          if (inside[0] === TokenType.Ident || inside[0] === TokenType.String) {
            words.push(inside[4].value.toLowerCase());
          }
          index += 1;
        }
        index += 1;
        const [name, value = ''] = words;
        if (name === 'type' && value === 'submit') subject.submit = true;
        if (name === 'role') subject.role = value;
        if (value.includes('dark')) special = true;
        break;
      }
      case TokenType.Colon:
        begin();
        if (index >= end) break;
        if (next?.[0] === TokenType.Colon) {
          special = true;
          index += 1;
        } else if (next?.[0] === TokenType.Ident) {
          const name = next[4].value.toLowerCase();
          if (name === 'root') isRoot = true;
          if (STATES.has(name) || OLD_PARTS.has(name)) special = true;
          index += 1;
        }
        break;
      case TokenType.Function: {
        const any = ANY.has(token[4].value.toLowerCase());
        if (any) plain = false;
        let depth = 1;
        while (index < end && depth > 0) {
          const inside = tokens[index] as CSSToken;
          const after = tokens[index + 1];
          if (inside[0] === TokenType.Function || inside[0] === TokenType.OpenParen) depth += 1;
          else if (inside[0] === TokenType.CloseParen) depth -= 1;
          else if (any && after?.[0] === TokenType.Ident) {
            if (inside[0] === TokenType.Delim && inside[4].value === '.') {
              anyClass.push(after[4].value);
            } else if (inside[0] === TokenType.Colon && STATES.has(after[4].value.toLowerCase())) {
              special = true;
            }
          }
          index += 1;
        }
        break;
      }
      default:
        break;
    }
  }
  const from = tokens[start]?.[2] ?? 0;
  const to = tokens[end]?.[2] ?? from;
  return {
    text: css.slice(from, to).trim(),
    classes,
    anyClass,
    around,
    subject,
    root: plain && !special && parts === 1 && (isRoot || isRootTag(subject.tag)),
    special,
  };
}

const isRootTag = (tag: string | null) => tag === 'html' || tag === 'body';
