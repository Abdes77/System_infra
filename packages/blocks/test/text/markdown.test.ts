// @vitest-environment node
// The optional `follow` of the Markdown parser: without it only http, https and mailto become
// links, as before; with it the caller decides, at every depth, and sees every address.
import { describe, expect, it } from 'vitest';
import {
  type Inline,
  type MarkdownBlock,
  parseInline,
  parseMarkdown,
} from '../../src/blocks/text/markdown.ts';

const SOURCE = [
  '# [a](tel:1)',
  '',
  'x [b](https://b.example.com) **[c](about)** *[d](javascript:1)*',
  '',
  '- [e](mailto:e@example.com)',
  '- **y [f](tel:2)**',
  '',
  '1. *[g](g)*',
].join('\n');

function hrefs(spans: Inline[]): string[] {
  return spans.flatMap((s) => {
    if (s.kind === 'text' || s.kind === 'code') return [];
    return [...(s.kind === 'link' ? [s.href] : []), ...hrefs(s.children)];
  });
}
const linksOf = (blocks: MarkdownBlock[]) =>
  blocks.flatMap((b) => (b.kind === 'list' ? b.items.flatMap(hrefs) : hrefs(b.children)));

describe('parseMarkdown', () => {
  it('without `follow` links only http, https and mailto', () => {
    expect(linksOf(parseMarkdown(SOURCE))).toEqual([
      'https://b.example.com',
      'mailto:e@example.com',
    ]);
  });

  it('with `follow` links what it says, at every depth', () => {
    expect(linksOf(parseMarkdown(SOURCE, (href) => href.startsWith('tel:')))).toEqual([
      'tel:1',
      'tel:2',
    ]);
  });

  it('shows `follow` every address', () => {
    const seen: string[] = [];
    const all = parseMarkdown(SOURCE, (href) => {
      seen.push(href);
      return true;
    });
    expect(seen).toEqual([
      'tel:1',
      'https://b.example.com',
      'about',
      'javascript:1',
      'mailto:e@example.com',
      'tel:2',
      'g',
    ]);
    expect(linksOf(all)).toEqual(seen);
  });

  it('keeps the text of a link it does not follow', () => {
    expect(parseMarkdown('[a](https://a.example.com)', () => false)).toEqual([
      { kind: 'paragraph', children: [{ kind: 'text', text: 'a' }] },
    ]);
  });
});

describe('a line of many spaces', () => {
  const LS = String.fromCharCode(0x2028);

  it.each(['#', '-', '1.'])('"%s" is read as before, and in linear time', (mark) => {
    const spaces = ' '.repeat(100_000);
    const [block] = parseMarkdown(`${mark}${spaces}x`);
    expect(block?.kind).toBe(mark === '#' ? 'heading' : 'list');
    // A line separator inside the text: no heading and no list, as before.
    const start = performance.now();
    expect(parseMarkdown(`${mark}${spaces}x${LS}y`)[0]?.kind).toBe('paragraph');
    expect(performance.now() - start).toBeLessThan(1000);
    expect(parseMarkdown(mark)[0]?.kind).toBe('paragraph');
  });
});

describe('parseInline', () => {
  it('takes the same `follow`', () => {
    expect(parseInline('[a](tel:1)')).toEqual([{ kind: 'text', text: 'a' }]);
    expect(parseInline('**[a](tel:1)**', () => true)).toEqual([
      {
        kind: 'bold',
        children: [{ kind: 'link', href: 'tel:1', children: [{ kind: 'text', text: 'a' }] }],
      },
    ]);
  });
});
