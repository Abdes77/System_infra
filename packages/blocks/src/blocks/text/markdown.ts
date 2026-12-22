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
// No content class reaches past the next marker of its kind, so a failed try stays short.
const ANSWER_TOKEN =
  /\*\*([^*]+)\*\*|(?<![\p{L}\p{N}_])_(?![\s_])([^_]*)(?<!\s)_(?![\p{L}\p{N}_])/gu;

// Answer mode: what stays as written, markers and all: a code span, a link or image with its
// target, and a web address from its `//`, `data:`, `mailto:`, `javascript:` or `www.` on.
const LITERAL = /`[^`]*`|\[[^[\]]*\]\(\S*|(?:\/\/|\b(?:data|mailto|javascript):|\bwww\.)\S*/gi;
/** What may close a span right after an address: markers and the punctuation around them. */
const AFTER_ADDRESS = '*_.,;:!?)]}>"\'';

/** The line with the markers of its literal parts hidden; every position keeps its place. */
function hideLiterals(source: string): string {
  return source.replace(LITERAL, (found) => {
    // A loop, not `[...]+$`: that expression takes quadratic time on a long run of markers.
    let end = found.length;
    while (end > 0 && AFTER_ADDRESS.includes(found[end - 1] as string)) end -= 1;
    return found.slice(0, end).replace(/[*_]/g, 'x') + found.slice(end);
  });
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

/** Inline spans of one line of text. */
export function parseInline(source: string): Inline[] {
  return spans<Inline>(source, source, TOKEN, (m) => {
    if (m[1] !== undefined) return { kind: 'code', text: m[1] };
    if (m[2] !== undefined) return { kind: 'bold', children: parseInline(m[2]) };
    if (m[3] !== undefined) return { kind: 'italic', children: parseInline(m[3]) };
    const label = m[4] as string;
    const href = m[5] as string;
    return isSafeHref(href)
      ? { kind: 'link', href, children: parseInline(label) }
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

const HEADING = /^(#{1,3})\s+(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const NUMBERED = /^\d+\.\s+(.*)$/;

// Every line break there is: a `\r` or U+2028 left inside a line, which `.` does not match, would
// make the block expressions above backtrack.
const ANY_BREAK = /\r\n|[\n\r\u2028\u2029]/;

/** The blocks of a Markdown text. */
export function parseMarkdown(source: string): MarkdownBlock[];
export function parseMarkdown(source: string, options: MarkdownOptions): AnswerBlock[];
export function parseMarkdown(source: string, options?: MarkdownOptions): MarkdownBlock<unknown>[] {
  const inline: (line: string) => unknown[] = options?.answer ? parseAnswerInline : parseInline;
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
