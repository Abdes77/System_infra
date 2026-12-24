// A small safe subset of Markdown as data: headings (#, ##, ###), paragraphs, bullet lists (- or *),
// numbered lists (1.), **bold**, *italic*, `code` and [links](http, https or mailto). Anything else
// is plain text. The result is a tree the component turns into elements; no HTML is ever built.
//
// With `{ answer: true }` (the text of an assistant answer, docs/design/part-13.md 2.25) the same
// blocks are read, but the only spans are **bold** and _emphasis_: there is no node that holds an
// address, and links, images, addresses and code stay text as written. That mode takes time linear
// in the length of the text, whatever it holds.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'bold' | 'italic'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Inline[] };

export type MarkdownBlock<I = Inline> =
  | { kind: 'heading'; level: 1 | 2 | 3; children: I[] }
  | { kind: 'paragraph'; children: I[] }
  | { kind: 'list'; ordered: boolean; items: I[][] };

export type AnswerInline =
  | { kind: 'text'; text: string }
  | { kind: 'bold' | 'italic'; children: AnswerInline[] };

export type AnswerBlock = MarkdownBlock<AnswerInline>;

export interface MarkdownOptions {
  answer: true;
}

const SAFE_HREF = /^(https?:\/\/|mailto:)[^\s]+$/i;

/** Whether a link target may be followed: http, https or mailto only. */
export const isSafeHref = (href: string): boolean => SAFE_HREF.test(href);

const TOKEN = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;

// Answer mode: bold, and emphasis whose underscores do not stand inside a word (snake_case stays).
// A marker with a space on its inner side is none (`2 ** 3 ** 4`, an address ending in `**`).
// No content class reaches past the next marker of its kind, so a failed try stays short.
const ANSWER_TOKEN =
  /\*\*(?!\s)([^*]+)(?<!\s)\*\*|(?<![\p{L}\p{N}_])_(?![\s_])([^_]*)(?<!\s)_(?![\p{L}\p{N}_])/gu;

// Answer mode: what stays as written, markers and all: a code span, a link or image (here up to its
// target, which `targetEnd` reads), and a web address from its `//`, `data:`, `mailto:`,
// `javascript:` or `www.` on.
const LITERAL = /`+[^`]*`+|\[[^[\]]*\]\(|(?:\/\/|\b(?:data|mailto|javascript):|\bwww\.)\S*/gi;
/** What may close a span right after an address: markers and the punctuation around them. */
const AFTER_ADDRESS = '*_.,;:!?)]}>"\'';

/** Where a link target that starts at `from` ends: after its closing bracket, or at a space. */
function targetEnd(source: string, from: number): { end: number; closed: boolean } {
  let depth = 1;
  let end = from;
  while (end < source.length && !/\s/.test(source[end] as string)) {
    if (source[end] === '(') depth += 1;
    else if (source[end] === ')') depth -= 1;
    end += 1;
    if (depth === 0) return { end, closed: true };
  }
  return { end, closed: false };
}

/** The line with the markers of its literal parts hidden; every position keeps its place. */
function hideLiterals(source: string): string {
  let shape = '';
  let at = 0;
  while (at < source.length) {
    LITERAL.lastIndex = at;
    const m = LITERAL.exec(source);
    if (!m) break;
    const link = m[0].startsWith('[');
    const { end, closed } = link
      ? targetEnd(source, LITERAL.lastIndex)
      : { end: LITERAL.lastIndex, closed: m[0].startsWith('`') };
    let hidden = end;
    // A loop, not `[...]+$`: that expression takes quadratic time on a long run of markers.
    if (!closed) {
      while (hidden > m.index && AFTER_ADDRESS.includes(source[hidden - 1] as string)) hidden -= 1;
    }
    shape += source.slice(at, m.index);
    shape += source.slice(m.index, hidden).replace(/[*_]/g, 'x');
    shape += source.slice(hidden, end);
    at = end;
  }
  return shape + source.slice(at);
}

type TextSpan = { kind: 'text'; text: string };

/**
 * The spans of one line. `token` is searched in `shape`, which is as long as `source`; the text
 * between two matches is taken from `source`.
 */
function spans<I>(
  source: string,
  shape: string,
  token: RegExp,
  span: (match: RegExpExecArray, end: number) => I,
): (I | TextSpan)[] {
  const out: (I | TextSpan)[] = [];
  let at = 0;
  while (at < source.length) {
    token.lastIndex = at;
    const m = token.exec(shape);
    if (!m) {
      out.push({ kind: 'text', text: source.slice(at) });
      break;
    }
    if (m.index > at) out.push({ kind: 'text', text: source.slice(at, m.index) });
    // Read before `span`, which searches with the same expression again.
    at = token.lastIndex;
    out.push(span(m, at));
  }
  return out;
}

/**
 * Inline spans of one line of text. `follow` says which link targets become links; the text of any
 * other link is kept as plain text.
 */
export function parseInline(
  source: string,
  follow: (href: string) => boolean = isSafeHref,
): Inline[] {
  return spans<Inline>(source, source, TOKEN, (m) => {
    if (m[1] !== undefined) return { kind: 'code', text: m[1] };
    if (m[2] !== undefined) return { kind: 'bold', children: parseInline(m[2], follow) };
    if (m[3] !== undefined) return { kind: 'italic', children: parseInline(m[3], follow) };
    const label = m[4] as string;
    const href = m[5] as string;
    return follow(href)
      ? { kind: 'link', href, children: parseInline(label, follow) }
      : { kind: 'text', text: label };
  });
}

function parseAnswerInline(source: string): AnswerInline[] {
  return spans<AnswerInline>(source, hideLiterals(source), ANSWER_TOKEN, (m, end) => {
    const bold = m[1] !== undefined;
    const marker = bold ? 2 : 1;
    return {
      kind: bold ? 'bold' : 'italic',
      children: parseAnswerInline(source.slice(m.index + marker, end - marker)),
    };
  });
}

// For trimmed lines. `\S` after the spaces keeps them linear: with `.*` alone, a line of many spaces
// that holds a U+2028 is tried again from each space.
const HEADING = /^(#{1,3})\s+(\S.*)$/;
const BULLET = /^[-*]\s+(\S.*)$/;
const NUMBERED = /^\d+\.\s+(\S.*)$/;

// Every line break there is: a `\r` or U+2028 left inside a line, which `.` does not match, would
// make the block expressions above backtrack.
const ANY_BREAK = /\r\n|[\n\r\u2028\u2029]/;

/** The blocks of a Markdown text; `follow` as in `parseInline`. */
export function parseMarkdown(source: string, follow?: (href: string) => boolean): MarkdownBlock[];
export function parseMarkdown(source: string, options: MarkdownOptions): AnswerBlock[];
export function parseMarkdown(
  source: string,
  how?: MarkdownOptions | ((href: string) => boolean),
): MarkdownBlock<unknown>[] {
  const follow = typeof how === 'function' ? how : isSafeHref;
  const options = typeof how === 'function' ? undefined : how;
  const inline: (line: string) => unknown[] = options?.answer
    ? parseAnswerInline
    : (line) => parseInline(line, follow);
  const lines = options?.answer
    ? source.split(ANY_BREAK)
    : source.replaceAll('\r\n', '\n').split('\n');
  const blocks: MarkdownBlock<unknown>[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', children: inline(paragraph.join(' ')) });
      paragraph = [];
    }
  };
  for (const raw of lines) {
    const line = raw.trim();
    if (line === '') {
      flush();
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      flush();
      blocks.push({
        kind: 'heading',
        level: (heading[1] as string).length as 1 | 2 | 3,
        children: inline(heading[2] as string),
      });
      continue;
    }
    const bullet = BULLET.exec(line);
    const numbered = bullet ? null : NUMBERED.exec(line);
    const item = bullet ?? numbered;
    if (item) {
      flush();
      const ordered = numbered !== null;
      const last = blocks.at(-1);
      const content = inline(item[1] as string);
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(content);
      else blocks.push({ kind: 'list', ordered, items: [content] });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}
