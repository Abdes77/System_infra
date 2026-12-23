// A small safe subset of Markdown as data: headings (#, ##, ###), paragraphs, bullet lists (- or *),
// numbered lists (1.), **bold**, *italic*, `code` and [links](http, https or mailto). Anything else
// is plain text. The result is a tree the component turns into elements; no HTML is ever built.

export type Inline =
  | { kind: 'text'; text: string }
  | { kind: 'bold' | 'italic'; children: Inline[] }
  | { kind: 'code'; text: string }
  | { kind: 'link'; href: string; children: Inline[] };

export type MarkdownBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; children: Inline[] }
  | { kind: 'paragraph'; children: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] };

const SAFE_HREF = /^(https?:\/\/|mailto:)[^\s]+$/i;

/** Whether a link target may be followed: http, https or mailto only. */
export const isSafeHref = (href: string): boolean => SAFE_HREF.test(href);

const TOKEN = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\(([^)\s]+)\)/;

/**
 * Inline spans of one line of text. `follow` says which link targets become links; the text of any
 * other link is kept as plain text.
 */
export function parseInline(
  source: string,
  follow: (href: string) => boolean = isSafeHref,
): Inline[] {
  const out: Inline[] = [];
  let rest = source;
  while (rest.length > 0) {
    const m = TOKEN.exec(rest);
    if (!m) {
      out.push({ kind: 'text', text: rest });
      break;
    }
    if (m.index > 0) out.push({ kind: 'text', text: rest.slice(0, m.index) });
    if (m[1] !== undefined) out.push({ kind: 'code', text: m[1] });
    else if (m[2] !== undefined) out.push({ kind: 'bold', children: parseInline(m[2], follow) });
    else if (m[3] !== undefined) out.push({ kind: 'italic', children: parseInline(m[3], follow) });
    else if (m[4] !== undefined && m[5] !== undefined) {
      if (follow(m[5])) out.push({ kind: 'link', href: m[5], children: parseInline(m[4], follow) });
      else out.push({ kind: 'text', text: m[4] });
    }
    rest = rest.slice(m.index + m[0].length);
  }
  return out;
}

// For trimmed lines. `\S` after the spaces keeps them linear: with `.*` alone, a line of many spaces
// that holds a U+2028 is tried again from each space.
const HEADING = /^(#{1,3})\s+(\S.*)$/;
const BULLET = /^[-*]\s+(\S.*)$/;
const NUMBERED = /^\d+\.\s+(\S.*)$/;

/** The blocks of a Markdown text; `follow` as in `parseInline`. */
export function parseMarkdown(
  source: string,
  follow: (href: string) => boolean = isSafeHref,
): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: 'paragraph', children: parseInline(paragraph.join(' '), follow) });
      paragraph = [];
    }
  };
  for (const raw of source.replaceAll('\r\n', '\n').split('\n')) {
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
        children: parseInline(heading[2] as string, follow),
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
      const content = parseInline(item[1] as string, follow);
      if (last?.kind === 'list' && last.ordered === ordered) last.items.push(content);
      else blocks.push({ kind: 'list', ordered, items: [content] });
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}
