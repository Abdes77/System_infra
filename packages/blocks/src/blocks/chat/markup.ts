// The text of an assistant answer as a tree of plain nodes (docs/design/part-13.md 2.25; decision
// 023, "how answers are shown"): headings, lists, paragraphs, **bold** and _emphasis_. No node
// holds an address, so nothing that renders the tree can make a browser fetch or follow one: HTML,
// links, images, web addresses and code stay visible as the text they are. The parser is the text
// block's, in its answer mode.
import { type AnswerBlock, parseMarkdown } from '../text/markdown.ts';

export type { AnswerBlock, AnswerInline } from '../text/markdown.ts';

/** The blocks of an answer's text. */
export function parseAnswerText(text: string): AnswerBlock[] {
  return parseMarkdown(text, { answer: true });
}
