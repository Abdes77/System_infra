// Made and broken HTML for the wall of the document frame (QU10.16), by a grammar of tags,
// attributes, values and faults, and an oracle of its own that says what of it is left in a parsed
// document. The unit tests (../security/documents-reports.test.tsx) and Chromium itself
// (e2e/print/document-frame.spec.ts) read the same seeds. Half of the documents are made only of
// what our builders write, so that the wall is seen to let through as well as to refuse.
import * as fc from 'fast-check';

/** The seed of every run: a red document is found again by its number. */
export const SEED = 20_261_230;
const EVIL = 'http://evil.example/g';

const TAGS = 'div p h1 h2 span table thead tbody tr td th hr img svg g rect path text title'.split(
  ' ',
);
const FOREIGN =
  'a script iframe object embed base link meta form input button template noscript style video audio source picture math mtext foreignObject use image animate set select textarea xmp plaintext noembed frameset dialog details slot portal'.split(
    ' ',
  );
const VOID = new Set('hr img base link meta input source embed'.split(' '));

const OURS: readonly (readonly [string, readonly string[]])[] = [
  ['class', ['p-text', 'pageNumber', '']],
  ['style', ['color: #111827', 'margin-block: 0 2mm', 'color: var(--accent, #111827)', '']],
  ['alt', ['Logo', `see ${EVIL}`]],
  ['width', ['9', '100%']],
  ['aria-label', [`url(${EVIL})`, 'Sales']],
];
const HOSTILE: readonly (readonly [string, readonly string[]])[] = [
  ['href', [EVIL, 'javascript:alert(1)', '#x', '//evil.example/g']],
  ['xlink:href', [EVIL, '#x']],
  ['src', [EVIL, '//evil.example/g', 'data:text/html,x', 'data:image/svg+xml;base64,PHN2Zy8+', '']],
  ['srcset', [`${EVIL} 1x`]],
  ['srcdoc', [`<img src=${EVIL}>`, '&lt;script&gt;alert(1)&lt;/script&gt;']],
  [
    'style',
    [
      `background: url(${EVIL})`,
      `background: URL( "${EVIL}" )`,
      `background: \\75rl(${EVIL})`,
      `background: u/**/rl(${EVIL})`,
      `background: image-set("${EVIL}" 1x)`,
      `background: -webkit-image-set("${EVIL}" 1x)`,
      `background: src("${EVIL}")`,
      `background: ${EVIL}`,
      'inline-size: expression(alert(1))',
    ],
  ],
  ['fill', [`url(${EVIL}#x)`, `url("${EVIL}")`]],
  ['onclick', ['alert(1)']],
  ['onload', [`fetch('${EVIL}')`]],
  ['onerror', ['alert(1)']],
  ['onbegin', ['alert(1)']],
  ['formaction', [EVIL]],
  ['ping', [EVIL]],
  ['poster', [EVIL]],
  ['background', [EVIL]],
  ['http-equiv', ['refresh', 'Content-Security-Policy', 'set-cookie']],
  ['content', [`0;url=${EVIL}`, `default-src *; report-uri ${EVIL}`]],
  ['is', ['x-y']],
  ['id', ['x']],
  ['shadowrootmode', ['open']],
  ['attributeName', ['href']],
  ['to', [EVIL]],
];

/** A name with letters of either case, as a parser reads it without a difference. */
const cased = (name: string) =>
  fc
    .array(fc.boolean(), { minLength: 0, maxLength: name.length })
    .map((up) => [...name].map((c, i) => (up[i] ? c.toUpperCase() : c)).join(''));

/** A character written as an entity, which a parser undoes. */
const entity = (value: string) =>
  fc
    .nat({ max: Math.max(0, value.length - 1) })
    .map((at) =>
      value === ''
        ? ''
        : `${value.slice(0, at)}&#x${value.charCodeAt(at).toString(16)};${value.slice(at + 1)}`,
    );

const attribute = ([name, values]: readonly [string, readonly string[]], wild: boolean) =>
  fc
    .tuple(
      wild ? cased(name) : fc.constant(name),
      fc
        .constantFrom(...values)
        .chain((v) => (wild ? fc.oneof(fc.constant(v), entity(v)) : fc.constant(v))),
      wild ? fc.constantFrom(' ', '\n', '/', '\t', ' / ', '\f') : fc.constant(' '),
      wild ? fc.constantFrom('="', "='", '=', ' = "', '') : fc.constant('="'),
    )
    .map(([n, v, gap, sign]) => {
      const end = sign.endsWith('"') ? '"' : sign.endsWith("'") ? "'" : '';
      if (sign === '') return `${gap}${n}`;
      return `${gap}${n}${sign}${end === '"' ? v.replaceAll('"', '&quot;') : v}${end}`;
    });

const TEXTS = [
  'Quote Q-1042',
  '&lt;script&gt;alert(1)&lt;/script&gt;',
  '&lt;/iframe&gt;',
  '{= amount * 2 }',
  '\u202eevil\u202c',
  `see ${EVIL}`,
];
const BROKEN = [
  '<',
  '</',
  '<!',
  '<!--',
  '-->',
  '<?xml version="1.0"?>',
  '<![CDATA[',
  ']]>',
  '</div>',
  '</p></body></html>',
  '</iframe>',
  '</style>',
  '</title>',
  '\u0000',
  '<\u0000script>',
  '<div',
  '<img src="',
  '"',
  '>',
  '<style>@import "http://evil.example/g";</style>',
  `<style>p { background: url(${EVIL}) }</style>`,
  '<body onload=alert(1)>',
  '<html onclick=alert(1)>',
];

/** A piece of a body: a text or an element with its children, `wild` with what is not ours. */
const piece = (wild: boolean, depth: number): fc.Arbitrary<string> => {
  const text = fc.constantFrom(...TEXTS, ...(wild ? BROKEN : []));
  if (depth === 0) return text;
  const attrs = (from: readonly (readonly [string, readonly string[]])[]) =>
    fc
      .uniqueArray(fc.constantFrom(...from), { maxLength: 2, selector: ([name]) => name })
      .chain((all) => fc.tuple(...all.map((one) => attribute(one, wild))))
      .map((all) => all.join(''));
  const own = fc.tuple(fc.constantFrom('div', 'p', 'h1', 'h2', 'table'), attrs(OURS.slice(0, 2)));
  const any = fc.tuple(
    fc.oneof(
      { weight: 3, arbitrary: fc.constantFrom(...TAGS) },
      { weight: 2, arbitrary: fc.constantFrom(...FOREIGN).chain(cased) },
    ),
    fc.oneof(attrs(OURS), attrs(HOSTILE)),
  );
  return fc.oneof(
    text,
    fc
      .tuple(
        wild ? any : own,
        fc.array(piece(wild, depth - 1), { maxLength: 3 }),
        // A tag that is not closed, or closed twice.
        wild ? fc.constantFrom(1, 1, 1, 0, 2) : fc.constant(1),
      )
      .map(([[tag, at], children, ends]) => {
        const inner = children.join('');
        const body = tag === 'table' && !wild ? `<tbody><tr><td>${inner}</td></tr></tbody>` : inner;
        return VOID.has(tag.toLowerCase())
          ? `<${tag}${at}>${inner}`
          : `<${tag}${at}>${body}${`</${tag}>`.repeat(ends)}`;
      }),
  );
};

/** A character taken out, doubled or put in, somewhere in the whole text. */
const damaged = (html: string) =>
  fc
    .tuple(
      fc.nat({ max: html.length - 1 }),
      fc.constantFrom('', '<', '>', '"', "'", '/', '\u0000', '\\', '&'),
    )
    .map(([at, put]) => html.slice(0, at) + put + html.slice(at + (put === '' ? 1 : 0)));

const HEADS = ['', '', '<title>Quote</title>', '<style>p { color: #111827; }</style>'];
const WILD_HEADS = [
  `<meta http-equiv="refresh" content="0;url=${EVIL}">`,
  `<meta http-equiv="Content-Security-Policy" content="default-src *; report-uri ${EVIL}">`,
  `<base href="${EVIL}">`,
  `<link rel=stylesheet href=${EVIL}>`,
  '<meta name="referrer" content="unsafe-url">',
  '<script>alert(1)</script>',
];
const page = (wild: boolean): fc.Arbitrary<string> =>
  fc
    .tuple(
      fc.constantFrom(...HEADS, ...(wild ? WILD_HEADS : [])),
      fc.array(piece(wild, 3), { minLength: 1, maxLength: 4 }),
    )
    .map(
      ([head, body]) =>
        `<!doctype html>\n<html lang="en" dir="ltr">\n<head><meta charset="utf-8">${head}</head>\n<body>${body.join('')}</body>\n</html>\n`,
    );

/** A made or broken document. */
export const anyDocument: fc.Arbitrary<string> = fc.oneof(
  { weight: 2, arbitrary: page(false) },
  { weight: 3, arbitrary: page(true) },
  { weight: 1, arbitrary: page(true).chain(damaged) },
  { weight: 2, arbitrary: page(false).chain(damaged) },
);
/** What our builders could have written. */
export const ownDocument: fc.Arbitrary<string> = page(false);

/** The same `count` documents in every run and in both places. */
export const seeded = async (count: number): Promise<string[]> =>
  fc.sample(anyDocument, { seed: SEED, numRuns: count });

/**
 * What stands in a parsed document that may not: an element or an attribute our builders do not
 * write, a handler, an address that a browser could ask for, a comment. Its lists are its own, not
 * those of `allow.ts`; it names nothing outside itself, so that it runs in a page of the browser.
 */
export function traces(document: Document): string[] {
  const elements =
    /^(html|head|meta|title|style|body|div|h1|h2|p|hr|span|table|colgroup|col|thead|tbody|tfoot|tr|th|td|img|svg|g|rect|line|polyline|path|circle|text)$/;
  const attributes =
    /^(lang|dir|charset|http-equiv|name|content|style|tabindex|class|role|width|height|cellpadding|cellspacing|border|scope|src|alt|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|d|points|viewBox|fill|stroke|opacity|transform|text-anchor|font-size|font-weight|dominant-baseline|shape-rendering|aria-label|preserveAspectRatio|(stroke|fill)-[a-z]+)$/;
  /** Read as a style sheet is read: without comments, with the escapes undone. */
  const css = (text: string) =>
    text
      .replace(/\/\*[\s\S]*?(\*\/|$)/g, '')
      .replace(/\\([0-9a-f]{1,6})\s?/gi, (_, hex: string) =>
        String.fromCodePoint(Math.min(Number.parseInt(hex, 16), 0x10ffff)),
      );
  const asks = (text: string) =>
    /(url|image-set|src|expression|image|cross-fade|element)\s*\(|@import|@font-face|:\/\/|javascript:/i.test(
      css(text),
    );
  const found: string[] = [];
  const left: Node[] = [document];
  for (let node = left.pop(); node; node = left.pop()) {
    if (node.nodeType === 8 || node.nodeType === 7) found.push('a comment');
    left.push(...node.childNodes);
    if (node.nodeType !== 1) continue;
    const el = node as Element;
    if (!elements.test(el.localName)) found.push(`<${el.localName}>`);
    if (el.localName === 'style' && asks(el.textContent ?? '')) found.push('an address in <style>');
    for (const { name, value } of el.attributes) {
      if (!attributes.test(name)) found.push(`${el.localName} ${name}`);
      const inert = /^(alt|aria-label|class|lang|dir|charset|name|role|scope|src)$/.test(name);
      if (!inert && asks(value)) found.push(`${el.localName} ${name}=${value}`);
    }
    const src = el.getAttribute('src');
    if (src !== null && !/^data:image\/(png|jpeg|webp|gif);base64,/.test(src))
      found.push(`src=${src}`);
    const equiv = el.getAttribute('http-equiv');
    if (equiv !== null && !/^content-security-policy$/i.test(equiv)) found.push(`meta ${equiv}`);
  }
  return found;
}
