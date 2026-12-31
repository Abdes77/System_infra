// A Markdown text of a document, read for the page, the structured data and the check alike.
import { type Inline, type MarkdownBlock, parseMarkdown } from '@erp/blocks/blocks/text/markdown';
import { isCleanText, marksKeeper } from './limits.ts';

/** The words of a line without their Markdown. */
export const spans = (nodes: readonly Inline[]): string =>
  nodes
    .map((node) =>
      node.kind === 'text' || node.kind === 'code' ? node.text : spans(node.children),
    )
    .join('');

const linesOf = (blocks: readonly MarkdownBlock[]): readonly Inline[][] =>
  blocks.flatMap((block) => (block.kind === 'list' ? block.items : [block.children]));

/**
 * Whether the words of each line are clean once the Markdown between them is gone: a browser draws
 * the marks after `[` on the letter before it, so eight and eight are sixteen on the page.
 */
export const hasCleanLines = (blocks: readonly MarkdownBlock[]): boolean =>
  linesOf(blocks).every((line) => isCleanText(spans(line)));

/** The line with the first eight marks of each letter, counted across its links and bold words. */
function fewMarks(line: Inline[]): Inline[] {
  if (isCleanText(spans(line))) return line;
  const keep = marksKeeper();
  const walk = (nodes: readonly Inline[]): Inline[] =>
    nodes.map((node) =>
      node.kind === 'text' || node.kind === 'code'
        ? { ...node, text: keep(node.text) }
        : { ...node, children: walk(node.children) },
    );
  return walk(line);
}

/** The blocks of a text as the page shows them; `follow` says which targets become links. */
export const readMarkdown = (source: string, follow: (href: string) => boolean): MarkdownBlock[] =>
  parseMarkdown(source, follow).map((block) =>
    block.kind === 'list'
      ? { ...block, items: block.items.map(fewMarks) }
      : { ...block, children: fewMarks(block.children) },
  );
