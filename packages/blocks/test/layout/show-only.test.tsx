// The text and tabs blocks on a surface that only shows (`ShowOnlyContext`), beside what they do
// on a page: no link, picture, italic or code from a text; the address neither read nor written.
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
  ShowOnlyContext,
} from '../../src';
import { tabsBlock } from '../../src/blocks/tabs/definition.ts';
import { textBlock } from '../../src/blocks/text/definition.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, listRuntime, wait } from '../list/helpers.tsx';

const ID = '0190a2c4-0000-7000-8000-0000000000c2';

let view: Mounted;
beforeAll(async () => {
  await textBlock.component();
  await tabsBlock.component();
});
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  window.history.replaceState(null, '', '/');
});

/** Shows one block; `showOnly` undefined leaves the context at its default. */
async function show(
  type: 'text' | 'tabs',
  settings: Record<string, unknown>,
  showOnly?: boolean,
  slots?: Record<string, React.ReactNode>,
): Promise<string[]> {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const rt = listRuntime();
  const scope = rt.runtime.usePageScope();
  const set: string[] = [];
  rt.runtime.usePageScope = () => ({
    ...scope,
    setVariable: (name, value) => void set.push(`${name}=${value}`),
  });
  const node = { id: ID, type, v: 1, settings } as BlockNode;
  const block = (
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={node} slots={slots} />
    </BlockRuntimeContext.Provider>
  );
  await view.render(
    showOnly === undefined ? (
      block
    ) : (
      <ShowOnlyContext.Provider value={showOnly}>{block}</ShowOnlyContext.Provider>
    ),
  );
  await wait(50);
  return set;
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];

const MARKS = [
  '# A [linked](https://a.test) head',
  '',
  'A **bold [word](https://a.test)**, *slanted [x](https://b.test) text* and `code`.',
  '',
  '- one *two*',
  '- [three](mailto:a@a.test)',
].join('\n');

describe('text block, showing only', () => {
  it('keeps headings, paragraphs, lists and bold; a link, italic and code are their words', async () => {
    await show('text', { text: { en: MARKS } }, true);
    expect(q('h2')?.textContent).toBe('A linked head');
    expect(q('p')?.textContent).toBe('A bold word, slanted x text and code.');
    expect(q('strong')?.textContent).toBe('bold word');
    expect(all('li').map((li) => li.textContent)).toEqual(['one two', 'three']);
    expect(all('a, em, code')).toEqual([]);
  });

  it.each([
    ['a picture mark', '![x](https://a.test/p.png)', '!x'],
    ['a script address', '[x](javascript:alert1)', 'x'],
    ['a bare address', 'see https://a.test/x', 'see https://a.test/x'],
    ['markup', '<img src=x onerror=alert(1)>', '<img src=x onerror=alert(1)>'],
  ])('%s makes no element', async (_name, source, words) => {
    await show('text', { text: { en: source } }, true);
    expect(q('p')?.textContent).toBe(words);
    expect(q('p')?.children).toHaveLength(0);
  });

  it.each([undefined, false])('is as on a page with the context %s', async (context) => {
    await show('text', { text: { en: MARKS } }, context);
    expect(all('a').map((a) => a.getAttribute('href'))).toEqual([
      'https://a.test',
      'https://a.test',
      'https://b.test',
      'mailto:a@a.test',
    ]);
    expect(all('em')).toHaveLength(2);
    expect(q('code')?.textContent).toBe('code');
  });
});

describe('tabs block, showing only', () => {
  const settings = {
    variable: 'tab',
    tabs: [
      { id: 'one', label: { en: 'First' } },
      { id: 'two', label: { en: ' ' } },
      { id: 'three', label: {} },
    ],
  };
  const slots = { one: <p>Panel one</p>, two: <p>Panel two</p>, three: <p>Panel three</p> };
  const labels = () => all('[role="tab"]').map((tab) => tab.textContent);

  it('neither reads nor writes the address, and still opens a tab', async () => {
    window.history.replaceState(null, '', '/?tab=two');
    const set = await show('tabs', settings, true, slots);
    expect(set).toEqual([]);
    await click(all('[role="tab"]')[2]);
    expect(set).toEqual(['tab=three']);
    expect(window.location.search).toBe('?tab=two');
  });

  it('names a tab without a label by its number', async () => {
    await show('tabs', settings, true, slots);
    expect(labels()).toEqual(['First', 'Part 2', 'Part 3']);
  });

  it.each([undefined, false])('is as on a page with the context %s', async (context) => {
    window.history.replaceState(null, '', '/?tab=two');
    const set = await show('tabs', settings, context, slots);
    expect(set).toEqual(['tab=two']);
    await click(all('[role="tab"]')[2]);
    expect(window.location.search).toBe('?tab=three');
    expect(labels()).toEqual(['First', ' ', '']);
  });
});

describe('refused settings, showing only', () => {
  it.each([
    [true, false],
    [false, true],
  ])('with the context %s the warning repeats words of the document: %s', async (context, told) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      await show('text', { text: { 'Salary of Ann': 5 } }, context);
      expect(q('[data-slot="block-placeholder"]')?.getAttribute('data-reason')).toBe('migrate');
      expect(warn).toHaveBeenCalled();
      expect(warn.mock.calls.flat().map(String).join(' ').includes('Salary of Ann')).toBe(told);
    } finally {
      warn.mockRestore();
    }
  });
});
