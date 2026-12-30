// A drawing of `@erp/print` (`SvgNode`) on the page, as React elements and never as markup: only the
// elements and attributes that `svgToString` writes, by its own two lists. `ChartDrawing` is a chart
// in the colours of the page's tokens, as wide as its room. It is hidden from readers: who draws it
// puts the figures beside it.
import type { ChartSpec, SvgNode } from '@erp/print';
import { CHART_WIDTH_PX } from '@erp/print/report/screen';
import { chartSvg, SVG_ATTRIBUTES, SVG_TAGS } from '@erp/print/svg';
import {
  type CSSProperties,
  createElement,
  type ReactElement,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

/** `font-size` as React names it; `aria-label` keeps its name. */
const propOf = (name: string): string =>
  name.startsWith('aria-') ? name : name.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

export interface SvgProps {
  node: SvgNode;
  /** Of the outermost element. */
  style?: CSSProperties;
}

/** The drawing; an element that is not listed is left out with its children. */
export function Svg({ node, style }: SvgProps): ReactElement | null {
  if (!SVG_TAGS.has(node.tag)) return null;
  const props: Record<string, unknown> = style ? { style } : {};
  for (const [name, value] of Object.entries(node.attrs)) {
    if (SVG_ATTRIBUTES.has(name)) props[propOf(name)] = value;
  }
  // The parts of a drawing have no id and never change places.
  const children = node.children?.map((child, i) => <Svg key={i} node={child} />) ?? [];
  return createElement(
    node.tag,
    props,
    ...(node.text === undefined ? [] : [node.text]),
    ...children,
  );
}

/** Texts and lines in the tokens of the page. */
const INK = {
  text: 'var(--foreground)',
  grid: 'var(--border)',
  axis: 'var(--muted-foreground)',
};
const WHOLE: CSSProperties = { display: 'block', width: '100%', height: 'auto' };

/** A chart drawn anew for the width it has, so that its texts keep their size on a phone. */
export function ChartDrawing({ spec }: { spec: Omit<ChartSpec, 'widthPx' | 'ink' | 'marks'> }) {
  const box = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setRoom(el.clientWidth);
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const node = chartSvg({ ...spec, widthPx: room || CHART_WIDTH_PX, ink: INK, marks: true });
  return (
    <div ref={box} aria-hidden="true" data-slot="report-drawing" className="w-full">
      <Svg node={node} style={WHOLE} />
    </div>
  );
}
