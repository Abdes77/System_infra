// The wall in front of the frame that draws a made document (DocumentFrame.tsx): the final text is
// read without running or loading anything and drawn only when it holds nothing but what our HTML
// builders write (`buildDocument`, `buildEmail` and `svgToString` of `@erp/print`). The lists are
// proven against the builders in packages/blocks/test/document/allow.test.ts, and against hostile
// HTML in Chromium itself in e2e/print/document-frame.spec.ts, which is why this file imports nothing.

/** The policy `buildDocument` writes (`CONTENT_SECURITY_POLICY` of `@erp/print`). */
const DOCUMENT_POLICY =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:";
/** The frame's own policy: put first in the document, so nothing before it can load. */
export const FRAME_POLICY = `${DOCUMENT_POLICY}; form-action 'none'; base-uri 'none'`;

const DOCTYPE = '<!doctype html>';
const POLICY_META = `<meta http-equiv="Content-Security-Policy" content="${FRAME_POLICY}">`;

/** A page around a frame is not told that the frame has the focus, so the ring is drawn inside. */
const FOCUS_STYLE =
  '<style>body:focus-visible { outline: 3px solid Highlight; outline-offset: -3px; }</style>';

/**
 * The final text of a frame: the policy first, right after the doctype (which keeps the document
 * out of quirks mode), and the page numbers a renderer would fill: this sheet is page 1, how many
 * there are is not known here. The empty spans are the builder's; a record's text is escaped.
 * With `scrolls` the body is a stop of the Tab key, so that the keys can scroll it: Chromium
 * passes over a frame that holds nothing to stop at, whatever the `tabindex` of the frame says.
 */
export function frameText(html: string, scrolls = false): string {
  const document = html.replace(/^\s*<!doctype html>/i, '');
  const rest = scrolls
    ? `${FOCUS_STYLE}${document.replace('<body', '<body tabindex="0"')}`
    : document;
  return `${DOCTYPE}${POLICY_META}${rest}`
    .replaceAll('<span class="pageNumber"></span>', '<span class="pageNumber">1</span>')
    .replaceAll('<span class="totalPages"></span>', '<span class="totalPages">…</span>');
}

const HTML = 'http://www.w3.org/1999/xhtml';
const SVG = 'http://www.w3.org/2000/svg';

type Names = Readonly<Record<string, readonly string[]>>;

const PART = ['class', 'style'];
const HTML_NAMES: Names = {
  html: ['lang', 'dir'],
  head: [],
  meta: ['charset', 'http-equiv', 'name', 'content'],
  title: [],
  style: [],
  // `tabindex` is written by `frameText` alone.
  body: ['style', 'tabindex'],
  // `lang` and `dir`: the one `<div>` of a header or footer (`marginDocument` of the builder).
  div: [...PART, 'lang', 'dir'],
  h1: PART,
  h2: PART,
  p: PART,
  hr: PART,
  span: ['class'],
  table: [...PART, 'role', 'dir', 'width', 'cellpadding', 'cellspacing', 'border'],
  colgroup: [],
  col: ['style'],
  thead: [],
  tbody: [],
  tfoot: [],
  tr: PART,
  th: [...PART, 'scope'],
  td: [...PART, 'width'],
  img: [...PART, 'src', 'alt'],
};

/** What `svgToString` lets through on any of its tags. */
const DRAWN = [
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'width',
  'height',
  'stroke-width',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'font-size',
  'fill',
  'stroke',
  'd',
  'points',
  'viewBox',
  'stroke-dasharray',
  'stroke-linecap',
  'stroke-linejoin',
  'text-anchor',
  'dominant-baseline',
  'font-weight',
  'role',
  'aria-label',
  'preserveAspectRatio',
  // Not each in quotes: the last alone would read as a class name and be built into the stylesheet.
  ...'shape-rendering|transform'.split('|'),
];
const SVG_NAMES: Names = {
  svg: [...DRAWN, ...PART],
  g: DRAWN,
  rect: DRAWN,
  line: DRAWN,
  polyline: DRAWN,
  path: DRAWN,
  circle: DRAWN,
  text: DRAWN,
  title: DRAWN,
};

/** An image is in the document itself, and of a type of `MIME` in `@erp/print`: no SVG, no HTML. */
const IMAGE = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/;
const META_NAMES = ['viewport', 'x-apple-disable-message-reformatting', 'color-scheme'];

/**
 * Whether a style or a drawing's value holds only the functions and at-rules the builders write.
 * They write no escape and no comment, with which `url(` and `@import` can be hidden.
 */
function plain(css: string, functions: readonly string[]): boolean {
  // Nor an address, in whatever place.
  if (css.includes('\\') || css.includes('/*') || css.includes('//')) return false;
  // The word before each bracket, read backwards over a few characters: never slow on a long text.
  for (let at = css.indexOf('('); at >= 0; at = css.indexOf('(', at + 1)) {
    const word = /[\w-]*$/.exec(css.slice(Math.max(0, at - 20), at))?.[0] ?? '';
    if (!functions.includes(word)) return false;
  }
  for (const [, name] of css.matchAll(/@\s*([\w-]*)/g)) {
    if (name !== 'page' && name !== 'media') return false;
  }
  return true;
}
const STYLE_FUNCTIONS = ['var', 'rgba'];
const DRAWN_FUNCTIONS = ['var', 'translate', 'rotate', 'scale'];

const namesOf = (names: Names, key: string): readonly string[] | undefined =>
  Object.hasOwn(names, key) ? names[key] : undefined;

function metaAllowed(el: Element): boolean {
  const equiv = el.getAttribute('http-equiv');
  const content = el.getAttribute('content') ?? '';
  if (equiv !== null) {
    // A policy only as we write it: another could name an address for its reports.
    const ours = content === FRAME_POLICY || content === DOCUMENT_POLICY;
    if (equiv.toLowerCase() !== 'content-security-policy' || !ours) return false;
  }
  const name = el.getAttribute('name');
  return (name === null || META_NAMES.includes(name)) && !content.includes('//');
}

function elementAllowed(el: Element): boolean {
  const svg = el.namespaceURI === SVG;
  if (!svg && el.namespaceURI !== HTML) return false;
  const names = namesOf(svg ? SVG_NAMES : HTML_NAMES, el.localName);
  if (!names) return false;
  for (const { name, namespaceURI, value } of el.attributes) {
    if (namespaceURI !== null || !names.includes(name)) return false;
    if (name === 'style' && !plain(value, STYLE_FUNCTIONS)) return false;
    // A record's text stands in `aria-label`, which is read out and never drawn.
    if (svg && name !== 'style' && name !== 'aria-label' && !plain(value, DRAWN_FUNCTIONS)) {
      return false;
    }
  }
  if (svg) return true;
  if (el.localName === 'img') return IMAGE.test(el.getAttribute('src') ?? '');
  if (el.localName === 'meta') return metaAllowed(el);
  return el.localName !== 'style' || plain(el.textContent ?? '', STYLE_FUNCTIONS);
}

/**
 * A `<` that starts anything but a listed tag or the doctype: the builders escape every other one.
 * Looked for before the text is parsed: `DOMParser` runs and loads nothing, but Chromium's already
 * takes up the address of a `<base>` or a `<video>` (the page's policy reports it), so it is not
 * given one.
 */
function hasOtherTag(text: string): boolean {
  const listed = [...new Set([...Object.keys(HTML_NAMES), ...Object.keys(SVG_NAMES)])].join('|');
  return new RegExp(`<(?!/?(?:${listed})[\\s/>]|!doctype html>)`, 'i').test(text);
}

/**
 * Whether the text, read as the frame will read it, holds only listed elements and attributes. A
 * comment, which no builder writes, is refused too. Alone it refuses every hostile form as well
 * (the browser test asks it alone); `isAllowed` looks at the tags first.
 */
export function treeAllowed(text: string): boolean {
  let left: Node[];
  try {
    left = [new DOMParser().parseFromString(text, 'text/html')];
  } catch {
    return false;
  }
  for (let node = left.pop(); node; node = left.pop()) {
    if (node.nodeType === 1) {
      if (!elementAllowed(node as Element)) return false;
    } else if (node.nodeType !== 3 && node.nodeType !== 9 && node.nodeType !== 10) return false;
    for (const child of node.childNodes) left.push(child);
  }
  return true;
}

/** Whether the text holds only what our builders write. */
export function isAllowed(text: string): boolean {
  return !hasOtherTag(text) && treeAllowed(text);
}

/** The text to draw for a built document, or null when it may not be drawn. */
export function drawable(html: string, scrolls = false): string | null {
  const text = frameText(html, scrolls);
  return isAllowed(text) ? text : null;
}
