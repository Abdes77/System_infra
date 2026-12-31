// `@erp/blocks/markdown`: the Markdown elements of the text block for blocks of other packages.
import { MarkdownView } from '@erp/blocks/markdown';
import { afterEach, beforeEach, expect, it } from 'vitest';
import * as index from '../../src';
import { type Mounted, mount } from '../contract/helpers.tsx';

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => view.unmount());

it('draws headings, lists, spans and safe links as elements, without a box around them', async () => {
  const source = '## Title\n\nOne **two** `x`\n\n1. a\n2. [b](https://example.com)\n\n- c';
  await view.render(<MarkdownView source={source} />);
  expect([...view.host.children].map((el) => el.tagName)).toEqual(['H3', 'P', 'OL', 'UL']);
  expect(view.host.querySelector('p strong')?.textContent).toBe('two');
  expect(view.host.querySelector('p code')?.textContent).toBe('x');
  expect(view.host.querySelector('ol a')?.getAttribute('href')).toBe('https://example.com');
});

it('never makes HTML or an unsafe link out of the text', async () => {
  await view.render(<MarkdownView source={'<b>x</b> [go](javascript:alert)'} />);
  expect(view.host.querySelector('b, a')).toBeNull();
  expect(view.host.textContent).toBe('<b>x</b> go');
});

it('is not in the index of the package', () => {
  expect(index).not.toHaveProperty('MarkdownView');
});
