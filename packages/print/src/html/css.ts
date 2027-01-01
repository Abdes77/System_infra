// The styles of the HTML builder (design part 10, sections 2.9 and 4.1), built from constants
// only: the declarations of every drawn part are fixed text, and the few numbers (page size,
// margins) arrive as finite, clamped numbers. No text of the input is ever written here.
// Logical properties only (`pnpm check:logical-css` reads this file); `@page` takes the margins
// as one shorthand whose physical sides `pageCss` works out from the direction.

export const FONT_STACK = '"Noto Sans", "Noto Sans Arabic", "DejaVu Sans", sans-serif';

/** Declarations of each drawn part, used as a class in the document and inline in header and footer. */
export const DECLARATIONS = {
  text: 'margin-block: 0 2mm; white-space: pre-wrap; overflow-wrap: anywhere',
  'text-title':
    'font-size: 18pt; font-weight: 700; color: var(--accent, #111827); margin-block-end: 4mm',
  'text-heading':
    'font-size: 13pt; font-weight: 700; color: var(--accent, #111827); margin-block-start: 3mm',
  'text-body': 'font-size: 10pt',
  'text-muted': 'font-size: 10pt; color: #6b7280',
  'text-small': 'font-size: 8pt; color: #4b5563',
  bold: 'font-weight: 700',
  field: 'display: flex; column-gap: 4mm; margin-block-end: 1.5mm; break-inside: avoid',
  'field-label': 'flex: 0 0 35%; color: #4b5563',
  'field-value': 'flex: 1 1 0%; min-inline-size: 0; white-space: pre-wrap; overflow-wrap: anywhere',
  table: 'inline-size: 100%; border-collapse: collapse; margin-block-end: 3mm; font-size: 9.5pt',
  'table-row': 'break-inside: avoid',
  'table-head':
    'padding-block: 1.5mm; padding-inline: 2mm; border-block-end: 0.4mm solid var(--accent, #111827); font-weight: 700; text-align: start; vertical-align: bottom',
  'table-cell':
    'padding-block: 1mm; padding-inline: 2mm; border-block-end: 0.2mm solid #e5e7eb; text-align: start; vertical-align: top; white-space: pre-wrap; overflow-wrap: anywhere',
  'table-foot':
    'padding-block: 1mm; padding-inline: 2mm; border-block-start: 0.4mm solid #111827; font-weight: 700; text-align: start; vertical-align: top; white-space: pre-wrap; overflow-wrap: anywhere',
  stack: 'display: block',
  row: 'display: flex; column-gap: 4mm; align-items: flex-start',
  'row-item': 'flex: 1 1 0%; min-inline-size: 0',
  divider: 'border: 0; border-block-start: 0.3mm solid #d1d5db; margin-block: 3mm',
  columns: 'display: flex; column-gap: 6mm; align-items: flex-start',
  column: 'flex: 1 1 0%; min-inline-size: 0',
  'kv-table': 'border-collapse: collapse; margin-block-end: 3mm; font-size: 10pt',
  'kv-label':
    'padding-block: 0.8mm; padding-inline: 0 6mm; color: #4b5563; font-weight: 400; text-align: start; vertical-align: top',
  'kv-value':
    'padding-block: 0.8mm; padding-inline: 0; text-align: end; vertical-align: top; white-space: pre-wrap; overflow-wrap: anywhere',
  'kv-strong': 'font-weight: 700; color: #111827',
  'kv-start': 'margin-inline: 0 auto',
  'kv-center': 'margin-inline: auto',
  'kv-end': 'margin-inline: auto 0',
  image: 'margin-block-end: 3mm',
  img: 'max-inline-size: 100%; object-fit: contain; vertical-align: top',
  'image-alt': 'color: #6b7280; font-style: italic',
  svg: 'margin-block-end: 3mm',
  'svg-drawing': 'display: inline-block; max-inline-size: 100%; vertical-align: top',
  spacer: 'display: block',
  'page-break': 'break-after: page; block-size: 0',
  'page-number': 'font-size: 9pt; color: #4b5563; white-space: pre-wrap',
  'align-start': 'text-align: start',
  'align-center': 'text-align: center',
  'align-end': 'text-align: end',
} as const;

export type StyleName = keyof typeof DECLARATIONS;

/** Order of the rules in the `<style>`: alignment and weight last, so they win over the parts. */
const LAST: readonly StyleName[] = [
  'bold',
  'kv-strong',
  'align-start',
  'align-center',
  'align-end',
];

/** A finite number rounded to three decimals, written without exponent noise. */
export function num(n: number): string {
  const rounded = Math.round(n * 1000) / 1000;
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

/** The class name of a part in the document. */
export const className = (name: StyleName): string => `p-${name}`;

/** The declarations of several parts as one inline `style` value. */
export function inlineDeclarations(names: readonly StyleName[]): string {
  return names.map((n) => DECLARATIONS[n]).join('; ');
}

/** Page geometry in millimetres: finite, clamped numbers only. */
export interface PageGeometry {
  /** Width and height of the page as printed (turned when landscape). */
  pageWidthMm: number;
  pageHeightMm: number;
  margins: { top: number; end: number; bottom: number; start: number };
  dir: 'ltr' | 'rtl';
  /** A colour already checked against `#rrggbb`, or null. */
  accent: string | null;
}

/** The font stack with single quotes, so that it can stand inside a double-quoted `style` attribute. */
const FONT_STACK_INLINE = FONT_STACK.replaceAll('"', "'");
const baseText = (fonts: string) =>
  `font-family: ${fonts}; font-size: 10pt; line-height: 1.4; color: #111827`;
const COLOUR_ADJUST = '-webkit-print-color-adjust: exact; print-color-adjust: exact';

/** The text of the document's one `<style>` element. */
export function documentCss(g: PageGeometry): string {
  const m = g.margins;
  // `@page` has no logical margins: the physical sides follow the direction.
  const [physicalA, physicalB] = g.dir === 'rtl' ? [m.start, m.end] : [m.end, m.start];
  const lines: string[] = [
    `@page { size: ${num(g.pageWidthMm)}mm ${num(g.pageHeightMm)}mm; margin: ${num(m.top)}mm ${num(physicalA)}mm ${num(m.bottom)}mm ${num(physicalB)}mm; }`,
    '*, *::before, *::after { box-sizing: border-box; }',
  ];
  if (g.accent) lines.push(`:root { --accent: ${g.accent}; }`);
  lines.push(`html { ${COLOUR_ADJUST}; }`);
  lines.push(`body { margin: 0; ${baseText(FONT_STACK)}; }`);
  const names = Object.keys(DECLARATIONS) as StyleName[];
  const ordered = [...names.filter((n) => !LAST.includes(n)), ...LAST];
  for (const name of ordered) lines.push(`.${className(name)} { ${DECLARATIONS[name]}; }`);
  lines.push(
    '@media screen {',
    '  html { background: #e5e7eb; }',
    `  body { inline-size: ${num(g.pageWidthMm)}mm; min-block-size: ${num(g.pageHeightMm)}mm; margin-block: 8mm; margin-inline: auto; padding-block: ${num(m.top)}mm ${num(m.bottom)}mm; padding-inline: ${num(m.start)}mm ${num(m.end)}mm; background: #ffffff; box-shadow: 0 1mm 4mm rgba(0, 0, 0, 0.15); }`,
    `  .${className('page-break')} { block-size: 0; margin-block: 8mm; margin-inline: -${num(m.start)}mm -${num(m.end)}mm; border-block-start: 0.4mm dashed #9ca3af; }`,
    '}',
  );
  return lines.join('\n');
}

/** The inline style of the element that holds a header or footer (`marginDocument`). */
export function marginStyle(g: PageGeometry): string {
  const accent = g.accent ? `--accent: ${g.accent}; ` : '';
  return `${accent}box-sizing: border-box; inline-size: 100%; padding-block: 0; padding-inline: ${num(g.margins.start)}mm ${num(g.margins.end)}mm; ${baseText(FONT_STACK_INLINE)}; font-size: 9pt; ${COLOUR_ADJUST}`;
}
