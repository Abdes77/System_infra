// The text of an answer as elements. What the model wrote is text: no HTML, no link, no picture, no
// button; the tree of `parseAnswerText` has no node for them.
import { memo, type ReactNode } from 'react';
import { type AnswerInline, parseAnswerText } from './markup.ts';

function inline(nodes: AnswerInline[]): ReactNode[] {
  return nodes.map((n, i) => {
    if (n.kind === 'text') return n.text;
    const Tag = n.kind === 'bold' ? 'strong' : 'em';
    return <Tag key={`${i}`}>{inline(n.children)}</Tag>;
  });
}

export const AnswerText = memo(function AnswerText({ text }: { text: string }) {
  return parseAnswerText(text).map((b, i) => {
    const key = `${i}`;
    if (b.kind === 'heading') {
      // Under the block's `h2` and the `h3` of a card.
      const Tag = `h${b.level + 3}` as 'h4' | 'h5' | 'h6';
      return (
        <Tag key={key} dir="auto" className="font-semibold">
          {inline(b.children)}
        </Tag>
      );
    }
    if (b.kind === 'list') {
      const Tag = b.ordered ? 'ol' : 'ul';
      return (
        <Tag key={key} dir="auto" className={`ps-5 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
          {b.items.map((item, j) => (
            <li key={`${j}`}>{inline(item)}</li>
          ))}
        </Tag>
      );
    }
    return (
      <p key={key} dir="auto">
        {inline(b.children)}
      </p>
    );
  });
});
