// `Svg` and `ChartDrawing` (QU10.11): React elements by the two lists of `svgToString`, no markup, and
// a chart in the tokens of the page, drawn for the width it has and hidden from readers.
import { readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChartSpec, SvgNode } from '../../../print/src/model.ts';
import { chartSvg, svgToString } from '../../../print/src/svg/index.ts';
import { ChartDrawing, Svg } from '../../src/report/Svg.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
const q = (selector: string) => view.host.querySelector(selector);

const SPEC: Omit<ChartSpec, 'widthPx'> = {
  kind: 'line',
  categories: ['Jan', 'Feb', 'Mar'],
  series: [
    { name: 'Sales', values: [1, null, 3] },
    { name: '<img src=x onerror=alert(1)>', values: [2, 4, -3] },
  ],
  heightPx: 200,
  dir: 'ltr',
  valueLabel: (n) => `${n}`,
};

describe('Svg', () => {
  it.each(['bar', 'stackedBar', 'line', 'pie'] as const)(
    '%s: the elements, attributes and texts that `svgToString` writes',
    async (kind) => {
      const node = chartSvg({ ...SPEC, kind, widthPx: 500 });
      const complaint = vi.spyOn(console, 'error').mockImplementation(() => {});
      await view.render(<Svg node={node} />);
      expect(complaint).not.toHaveBeenCalled();
      const written = document.createElement('div');
      written.innerHTML = svgToString(node);
      const read = (root: ParentNode) =>
        [...root.querySelectorAll('*')].map((el) => [
          el.tagName.toLowerCase(),
          [...el.attributes].map((a) => a.name).sort(),
          el.children.length === 0 ? el.textContent : null,
        ]);
      expect(read(view.host)).toEqual(read(written));
      expect(q('svg')?.namespaceURI).toBe('http://www.w3.org/2000/svg');
      expect(q('img')).toBeNull();
    },
  );

  it('leaves out an element or an attribute that is not listed', async () => {
    const node = {
      tag: 'svg',
      attrs: { width: 10, onclick: 'x()', style: 'color:red', href: 'https://x.test', class: 'a' },
      children: [
        { tag: 'script', attrs: {}, text: 'boo', children: [{ tag: 'rect', attrs: {} }] },
        { tag: 'foreignObject', attrs: {}, children: [] },
        { tag: 'a', attrs: { href: 'javascript:x' }, text: 'link' },
        { tag: 'rect', attrs: { x: 1, 'xlink:href': '#a', dangerouslySetInnerHTML: 1 } },
      ],
    } as unknown as SvgNode;
    await view.render(<Svg node={node} />);
    expect(view.host.innerHTML).toBe('<svg width="10"><rect x="1"></rect></svg>');
  });

  it('makes no markup by hand', () => {
    const source = readFileSync('packages/blocks/src/report/Svg.tsx', 'utf8');
    expect(source).not.toContain('dangerouslySetInnerHTML');
    expect(source).not.toContain('innerHTML');
  });
});

describe('ChartDrawing', () => {
  const tokens = ['var(--foreground)', 'var(--border)', 'var(--muted-foreground)'];

  it('is hidden from readers, and its texts and lines are tokens', async () => {
    await view.render(<ChartDrawing spec={SPEC} />);
    expect(q('[data-slot="report-drawing"]')?.getAttribute('aria-hidden')).toBe('true');
    for (const text of view.host.querySelectorAll('text')) {
      expect(text.getAttribute('fill')).toBe(tokens[0]);
    }
    const grid = [...view.host.querySelectorAll('line')].map((l) => l.getAttribute('stroke'));
    expect(grid).toEqual(expect.arrayContaining(tokens.slice(1)));
    expect(view.host.innerHTML).not.toMatch(/#374151|#e5e7eb|#9ca3af/);
    // Until its room is known it is as wide as on paper, and never wider than its card.
    expect(q('svg')?.getAttribute('viewBox')).toBe('0 0 640 200');
    expect((q('svg') as unknown as HTMLElement).style.width).toBe('100%');
  });

  it('is drawn anew for the width it gets', async () => {
    let width = 320;
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => width);
    let tell = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(read: () => void) {
          tell = read;
        }
        observe() {}
        disconnect = disconnect;
      },
    );
    await view.render(<ChartDrawing spec={SPEC} />);
    expect(q('svg')?.getAttribute('viewBox')).toBe('0 0 320 200');
    width = 700;
    await act(async () => tell());
    expect(q('svg')?.getAttribute('viewBox')).toBe('0 0 700 200');
    await view.render(null);
    expect(disconnect).toHaveBeenCalled();
  });
});
