// The text block in the page: Markdown of the user's language as elements, never as HTML. On a
// surface that only shows (`ShowOnlyContext`) links, italic and code are their plain words.
import { text as pickText, useTranslation } from '@erp/i18n';
import { type ReactNode, useContext } from 'react';
import type { BlockProps } from '../../contract.ts';
import { ShowOnlyContext } from '../../show-only.ts';
import { type Inline, parseMarkdown } from './markdown.ts';
import type { TextSettings } from './settings.ts';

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

export default function TextBlock({ id, settings, children }: BlockProps<TextSettings>) {
  const { i18n } = useTranslation('records');
  const showOnly = useContext(ShowOnlyContext);
  const blocks = parseMarkdown(pickText(settings.text, i18n.language));
  return (
    <section data-slot="text-block" data-block-id={id} className="flex flex-col gap-2">
      {blocks.map((b, i) => {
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
      {children}
    </section>
  );
}
