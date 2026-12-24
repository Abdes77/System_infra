// The Markdown of the text block as elements, never as HTML: `@erp/blocks/markdown`. An entry of its
// own, so that a block of another package draws the same text without the index of this one. On a
// surface that only shows (`ShowOnlyContext`) links, italic and code are their plain words.
import { type ReactNode, useContext } from 'react';
import { ShowOnlyContext } from '../../show-only.ts';
import { type Inline, parseMarkdown } from './markdown.ts';

function inline(nodes: Inline[], showOnly: boolean): ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${i}`;
    switch (n.kind) {
      case 'text':
        return n.text;
      case 'code':
        if (showOnly) return n.text;
        return (
          <code key={key} className="rounded bg-muted px-1 font-mono text-sm">
            {n.text}
          </code>
        );
      case 'bold':
        return <strong key={key}>{inline(n.children, showOnly)}</strong>;
      case 'italic':
        if (showOnly) return inline(n.children, showOnly);
        return <em key={key}>{inline(n.children, showOnly)}</em>;
      case 'link':
        if (showOnly) return inline(n.children, showOnly);
        return (
          <a
            key={key}
            href={n.href}
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-4"
          >
            {inline(n.children, showOnly)}
          </a>
        );
      default:
        return null;
    }
  });
}

const HEADING_CLASS = {
  1: 'text-2xl font-semibold',
  2: 'text-xl font-semibold',
  3: 'text-lg font-medium',
} as const;

/** The elements of a Markdown text, without a box around them. */
export function MarkdownView({ source }: { source: string }) {
  const showOnly = useContext(ShowOnlyContext);
  return (
    <>
      {parseMarkdown(source).map((b, i) => {
        const key = `${i}`;
        if (b.kind === 'heading') {
          const Tag = `h${b.level + 1}` as 'h2' | 'h3' | 'h4';
          return (
            <Tag key={key} className={HEADING_CLASS[b.level]}>
              {inline(b.children, showOnly)}
            </Tag>
          );
        }
        if (b.kind === 'list') {
          const Tag = b.ordered ? 'ol' : 'ul';
          return (
            <Tag key={key} className={`ps-6 ${b.ordered ? 'list-decimal' : 'list-disc'}`}>
              {b.items.map((item, j) => (
                <li key={`${j}`}>{inline(item, showOnly)}</li>
              ))}
            </Tag>
          );
        }
        return <p key={key}>{inline(b.children, showOnly)}</p>;
      })}
    </>
  );
}
