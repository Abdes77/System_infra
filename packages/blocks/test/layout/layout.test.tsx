// The text, tabs and button blocks: the Markdown subset as elements (no HTML), the active tab held
// in a page variable and in the address, and the click event of the button.
import type { BlockNode } from '@erp/config';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BlockBoundary,
  BlockRuntimeContext,
  createRegistry,
  registerStandardBlocks,
} from '../../src';
import { buttonBlock } from '../../src/blocks/button/definition.ts';
import { tabsBlock } from '../../src/blocks/tabs/definition.ts';
import { textBlock } from '../../src/blocks/text/definition.ts';
import { isSafeHref, parseMarkdown } from '../../src/blocks/text/markdown.ts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { click, listRuntime, wait } from '../list/helpers.tsx';

const ID = '0190a2c4-0000-7000-8000-0000000000c1';
const node = (type: string, settings: Record<string, unknown>) =>
  ({ id: ID, type, v: 1, settings }) as BlockNode;

let view: Mounted;
beforeAll(async () => {
  await textBlock.component();
  await tabsBlock.component();
  await buttonBlock.component();
});
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  window.history.replaceState(null, '', '/');
});

async function show(
  n: BlockNode,
  rt = listRuntime(),
  props: { emit?: (e: string) => void; slots?: Record<string, React.ReactNode> } = {},
) {
  const registry = createRegistry();
  registerStandardBlocks(registry);
  await view.render(
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <BlockBoundary registry={registry} node={n} emit={props.emit} slots={props.slots} />
    </BlockRuntimeContext.Provider>,
  );
  await wait(50);
}
const q = (sel: string) => view.host.querySelector(sel);
const all = (sel: string) => [...view.host.querySelectorAll(sel)];

describe('markdown subset', () => {
  it('parses headings, paragraphs, lists and inline spans', () => {
    const blocks = parseMarkdown(
      '# Title\n\nSome **bold** and *it* `c`\nsecond line\n\n- a\n- b\n\n1. x',
    );
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'list', 'list']);
    expect(blocks[2]).toMatchObject({ ordered: false });
    expect((blocks[2] as { items: unknown[] }).items).toHaveLength(2);
    expect(blocks[3]).toMatchObject({ ordered: true });
  });
  it('only follows http, https and mailto links', () => {
    expect(isSafeHref('https://example.com')).toBe(true);
    expect(isSafeHref('mailto:a@b.c')).toBe(true);
    expect(isSafeHref('javascript:alert(1)')).toBe(false);
    const [p] = parseMarkdown('[x](javascript:alert1)');
    expect(p).toEqual({ kind: 'paragraph', children: [{ kind: 'text', text: 'x' }] });
  });
});

describe('text block', () => {
  it('renders markdown as elements and never as HTML', async () => {
    await show(node('text', { text: { en: '# Hi\n\n**b** <script>alert(1)</script> <b>x</b>' } }));
    expect(q('[data-slot="text-block"] h2')?.textContent).toBe('Hi');
    expect(q('strong')?.textContent).toBe('b');
    expect(q('script')).toBeNull();
    expect(q('p b')).toBeNull();
    expect(q('p')?.textContent).toContain('<script>alert(1)</script>');
  });
  it('shows the text of the user language', async () => {
    await show(node('text', { text: { en: 'English', de: 'Deutsch' } }));
    expect(q('p')?.textContent).toBe('English');
  });
});

describe('button block', () => {
  it('fires click and uses the style', async () => {
    const emit = vi.fn();
    await show(node('button', { label: { en: 'Go' }, style: 'destructive' }), listRuntime(), {
      emit,
    });
    const b = q('button') as HTMLButtonElement;
    expect(b.textContent).toBe('Go');
    await click(b);
    expect(emit).toHaveBeenCalledWith('click');
    expect(buttonBlock.events).toEqual(['click']);
  });
  it('refuses an unknown style', () => {
    expect(() => buttonBlock.settings.parse({ label: { en: 'x' }, style: 'neon' })).toThrow();
  });
});

describe('tabs block', () => {
  const settings = {
    variable: 'tab',
    tabs: [
      { id: 'one', label: { en: 'First' } },
      { id: 'two', label: { en: 'Second' } },
    ],
  };
  const slots = { one: <p>Panel one</p>, two: <p>Panel two</p> };
  function withVars(vars: Record<string, string | null>) {
    const rt = listRuntime();
    const set = vi.fn();
    const scope = rt.runtime.usePageScope();
    rt.runtime.usePageScope = () => ({
      ...scope,
      scope: { ...scope.scope, vars },
      setVariable: set,
    });
    return { rt, set };
  }

  it('shows the first tab without a value and the held tab otherwise', async () => {
    const a = withVars({});
    await show(node('tabs', settings), a.rt, { slots });
    expect(q('[role="tabpanel"]')?.textContent).toBe('Panel one');
    expect(all('[role="tab"]').map((t) => t.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
    ]);
    view.unmount();
    view = mount();
    const b = withVars({ tab: 'two' });
    await show(node('tabs', settings), b.rt, { slots });
    expect(q('[role="tabpanel"]')?.textContent).toBe('Panel two');
  });

  it('sets the blocks of a tab 16 px apart, each directly in the panel', async () => {
    const two = [<p key="a">Above</p>, null, <p key="b">Below</p>];
    await show(node('tabs', settings), withVars({}).rt, { slots: { ...slots, one: two } });
    const panel = q('[role="tabpanel"]');
    expect([...(panel?.classList ?? [])]).toEqual(
      expect.arrayContaining(['flex', 'flex-col', 'gap-4']),
    );
    // A block that draws nothing leaves no box behind, so it takes no room either.
    expect([...(panel?.children ?? [])].map((e) => e.textContent)).toEqual(['Above', 'Below']);
  });

  it('sets the variable and the address when a tab is chosen', async () => {
    const { rt, set } = withVars({ tab: 'one' });
    await show(node('tabs', settings), rt, { slots });
    await click(all('[role="tab"]')[1]);
    expect(set).toHaveBeenCalledWith('tab', 'two');
    expect(new URL(window.location.href).searchParams.get('tab')).toBe('two');
  });

  it('takes the tab from the address when the block shows', async () => {
    window.history.replaceState(null, '', '/?tab=two');
    const { rt, set } = withVars({ tab: 'one' });
    await show(node('tabs', settings), rt, { slots });
    expect(set).toHaveBeenCalledWith('tab', 'two');
  });

  it('moves between tabs with the arrow keys in the reading direction, and Home and End', async () => {
    const three = {
      ...settings,
      tabs: [...settings.tabs, { id: 'three', label: { en: 'Third' } }],
    };
    const press = (key: string) => {
      const focused = document.activeElement as HTMLElement;
      focused.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    };
    const { rt, set } = withVars({});
    await show(node('tabs', three), rt, { slots });
    (all('[role="tab"]')[0] as HTMLElement).focus();
    press('ArrowRight');
    expect(set).toHaveBeenLastCalledWith('tab', 'two');
    expect(document.activeElement?.getAttribute('data-tab-id')).toBe('two');
    press('End');
    expect(set).toHaveBeenLastCalledWith('tab', 'three');
    press('ArrowRight');
    expect(set).toHaveBeenLastCalledWith('tab', 'one');
    press('ArrowLeft');
    expect(set).toHaveBeenLastCalledWith('tab', 'three');
    press('Home');
    expect(set).toHaveBeenLastCalledWith('tab', 'one');

    view.host.setAttribute('dir', 'rtl');
    (all('[role="tab"]')[0] as HTMLElement).focus();
    press('ArrowLeft');
    expect(set).toHaveBeenLastCalledWith('tab', 'two');
    press('ArrowRight');
    expect(set).toHaveBeenLastCalledWith('tab', 'one');
    view.host.removeAttribute('dir');
  });

  it('refuses duplicate or missing tabs', () => {
    expect(() => tabsBlock.settings.parse({ variable: 'tab', tabs: [] })).toThrow();
    expect(() =>
      tabsBlock.settings.parse({
        variable: 'tab',
        tabs: [
          { id: 'a', label: {} },
          { id: 'a', label: {} },
        ],
      }),
    ).toThrow();
  });
});
