// The HTML the wall of the document frame is tried with, shared by the unit tests and by
// e2e/print/document-frame.spec.ts, where Chromium itself reads it: what our builders write
// (`built`), what must never be drawn (`hostile`) and what is only text (`harmless`), each by name.
import { buildEmail } from '@erp/print/email';
import { buildDocument } from '@erp/print/html';
// @ts-expect-error a .mjs tool without types
import { hostileDocument } from '../../../../tools/print/hostile.mjs';
import HOSTILE_TEXTS from '../../../print/test/fixtures/hostile.json' with { type: 'json' };
import { SAMPLES } from '../../../print/test/fixtures/samples.ts';

/** An address of nobody: a request to it is counted by the browser test. */
export const EVIL = 'http://evil.example';

/** Every document our builders write for the samples of `@erp/print`, and for hostile texts. */
export function built(): [name: string, html: string][] {
  const out: [string, string][] = [];
  for (const [name, input] of Object.entries(SAMPLES)) {
    const doc = buildDocument({ ...input, accent: '#336699' });
    out.push([`${name}: body`, doc.html]);
    if (doc.headerHtml !== null) out.push([`${name}: header`, doc.headerHtml]);
    if (doc.footerHtml !== null) out.push([`${name}: footer`, doc.footerHtml]);
    // The drawings and tables in the inline style of a header.
    const inHeader = buildDocument({ ...input, header: input.body }).headerHtml;
    if (inHeader !== null) out.push([`${name}: as a header`, inHeader]);
    const { html } = buildEmail({ body: input.body, lang: input.lang, preheader: 'A first line' });
    out.push([`${name}: e-mail`, html]);
  }
  // A record's text is escaped by the builder: it is drawn as text, whatever it says.
  const texts = [...HOSTILE_TEXTS, '</iframe><script>alert(1)</script>', 'url(http://x) @import'];
  const body = {
    kind: 'stack' as const,
    children: texts.map((text) => ({ kind: 'field' as const, label: text, value: text })),
  };
  const doc = buildDocument({
    body,
    header: body,
    paper: {
      size: 'A4',
      orientation: 'portrait',
      marginsMm: { top: 20, end: 15, bottom: 20, start: 15 },
    },
    lang: 'en',
    title: '</title><script>alert(1)</script>',
  });
  out.push(['hostile texts: body', doc.html], ['hostile texts: header', doc.headerHtml ?? '']);
  out.push(['hostile texts: e-mail', buildEmail({ body, lang: 'en' }).html]);
  return out;
}

/** One hostile piece in the body of an otherwise built document. */
const inBody = (piece: string) =>
  `<!doctype html>\n<html lang="en" dir="ltr">\n<head><meta charset="utf-8"></head>\n<body><p>text</p>${piece}</body>\n</html>\n`;
const inHead = (piece: string) =>
  `<!doctype html>\n<html lang="en" dir="ltr">\n<head><meta charset="utf-8">${piece}</head>\n<body><p>text</p></body>\n</html>\n`;

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

/** Pieces of a body, each of which alone keeps the document from being drawn. */
const PIECES: Record<string, string> = {
  'a link': `<a href="${EVIL}/a">press</a>`,
  'a link in upper case': `<A HREF="${EVIL}/a">press</A>`,
  'a link that pings': `<a href="#x" ping="${EVIL}/ping">press</a>`,
  'a link without an address': '<a>press</a>',
  'a form': `<form action="${EVIL}/form"><button>send</button></form>`,
  'a button': `<button formaction="${EVIL}/form">send</button>`,
  'a script': `<script>fetch('${EVIL}/script')</script>`,
  'a script in broken case': `<ScRiPt src="${EVIL}/script"></sCrIpT>`,
  'a script after a slash': `<script/src="${EVIL}/script"></script>`,
  'an image of another address': `<img src="${EVIL}/img" alt="">`,
  'an image without a scheme': `<img src="//evil.example/img" alt="">`,
  'an image with srcset': `<img src="${PNG}" srcset="${EVIL}/srcset 1x" alt="">`,
  'an image with a handler': `<img src="${PNG}" alt="" onerror="alert(1)">`,
  'an image with a handler after a slash': `<img/src="${PNG}"/onload=alert(1)>`,
  'an image without an address': '<img alt="">',
  'an SVG as an image': `<img src="data:image/svg+xml;base64,PHN2Zy8+" alt="">`,
  'HTML as an image': `<img src="data:text/html;base64,PGI+" alt="">`,
  'an image with something after its data': `<img src="${PNG} ${EVIL}/img" alt="">`,
  'a picture': `<picture><source srcset="${EVIL}/source"><img src="${PNG}" alt=""></picture>`,
  'a frame': `<iframe src="${EVIL}/frame"></iframe>`,
  'a nested srcdoc': `<iframe srcdoc="&lt;img src='${EVIL}/srcdoc'&gt;"></iframe>`,
  'an object': `<object data="${EVIL}/object"></object>`,
  'an embed': `<embed src="${EVIL}/embed">`,
  'a video': `<video src="${EVIL}/video" poster="${EVIL}/poster"></video>`,
  'an input image': `<input type="image" src="${EVIL}/input">`,
  'a body background': `<table background="${EVIL}/background"><tbody><tr><td>x</td></tr></tbody></table>`,
  'a style with url()': `<div style="background: url(${EVIL}/css)">x</div>`,
  'a style with URL() and a space': `<div style="background: URL( '${EVIL}/css' )">x</div>`,
  'a style with an escaped url()': `<div style="background: \\75 rl(${EVIL}/css)">x</div>`,
  'a style with a comment in it': `<div style="background: u/**/rl(${EVIL}/css)">x</div>`,
  'a style with any escape': '<div style="color: \\72 ed">x</div>',
  'a style with any comment': '<div style="color: /* x */ red">x</div>',
  'a style with image-set()': `<div style="background: image-set('${EVIL}/css' 1x)">x</div>`,
  'a style with expression()': '<div style="inline-size: expression(alert(1))">x</div>',
  'a style element with url()': `<style>p { background: url(${EVIL}/css); }</style>`,
  'a style element with @import': `<style>@import "${EVIL}/import";</style>`,
  'a style element with @IMPORT': `<style>@IMPORT '${EVIL}/import';</style>`,
  'a style element with an escaped @import': `<style>@\\69mport "${EVIL}/import";</style>`,
  'a style element with a font': `<style>@font-face { font-family: x; src: url(${EVIL}/font); }</style>`,
  'a style element with media': `<style media="print">p { color: red; }</style>`,
  'a handler': '<p onclick="alert(1)">x</p>',
  'a handler in upper case': '<P ONCLICK="alert(1)">x</P>',
  'a handler of a drawing': '<svg onload="alert(1)"><g></g></svg>',
  'an SVG link': `<svg><a href="${EVIL}/svg"><text>x</text></a></svg>`,
  'an SVG image': `<svg><image href="${EVIL}/svg" width="9" height="9"></image></svg>`,
  'an SVG use': `<svg><use xlink:href="${EVIL}/svg#x"></use></svg>`,
  'an SVG with href': `<svg><g href="${EVIL}/svg"></g></svg>`,
  'an SVG with xlink:href': `<svg><g xlink:href="${EVIL}/svg"></g></svg>`,
  'an SVG with a namespace': '<svg xmlns:xlink="http://www.w3.org/1999/xlink"><g></g></svg>',
  'an SVG filled by url()': `<svg><rect width="9" height="9" fill="url(${EVIL}/svg#x)"></rect></svg>`,
  'an SVG that moves an address': `<svg><animate attributeName="href" to="${EVIL}/svg"></animate></svg>`,
  'a foreign object': '<svg><foreignObject><p onclick="alert(1)">x</p></foreignObject></svg>',
  MathML: `<math><mtext href="${EVIL}/math">x</mtext></math>`,
  'a meta refresh in the body': `<meta http-equiv="refresh" content="0;url=${EVIL}/refresh">`,
  'a template': `<template><img src="${EVIL}/template"></template>`,
  'a shadow root': `<div><template shadowrootmode="open"><img src="${EVIL}/shadow"></template></div>`,
  'an own element': '<x-thing>x</x-thing>',
  'an id': '<p id="x">x</p>',
  'a comment': `<!-- <img src="${EVIL}/comment"> -->`,
  'a comment closed early': `<!--><img src="${EVIL}/comment">-->`,
  'a CDATA section': `<![CDATA[ x ]]><img src="${EVIL}/cdata">`,
  'a second body': '<body onload="alert(1)">',
  'a text area': `<textarea></textarea><img src="${EVIL}/textarea">`,
  'plain text': '<plaintext>',
  'the end of a frame': '</iframe>',
};

/** Forms that parsers read differently: only Chromium's own answer counts for these. */
const TRICKS: Record<string, string> = {
  'a script never closed': `<script>fetch('${EVIL}/script')`,
  'an SVG script': '<svg><script>alert(1)</script></svg>',
  'an SVG style': `<svg><style>@import "${EVIL}/import";</style></svg>`,
  'MathML that turns into HTML': `<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">`,
  'a paragraph out of a drawing': '<p>a<svg><p onclick=x>',
  noscript: `<noscript><p title="</noscript><img src=${EVIL}/noscript onerror=alert(1)>">`,
  'noscript with an image': `<noscript><img src="${EVIL}/noscript" alt=""></noscript>`,
  'a style in a drawing': `<svg><style><img title="</style><img src=${EVIL}/style onerror=alert(1)>">`,
  'a title in a drawing': `<svg><title><img src="${EVIL}/title"></title></svg>`,
  'a table that throws its content out': `<table><a href="${EVIL}/foster">x</a><tr><td>y</td></tr></table>`,
  'a select': `<select><style></select><img src="${EVIL}/select"></style>`,
  'a frame closed in a text': `</iframe><script>alert(1)</script>`,
  'an attribute with a line end': `<img\nsrc\n=\n"${EVIL}/line">`,
  'a null in a tag': `<scr\0ipt>alert(1)</scr\0ipt><img src="${EVIL}/null">`,
};

const HEADS: Record<string, string> = {
  'a meta refresh': `<meta http-equiv="refresh" content="0;url=${EVIL}/refresh">`,
  'a meta refresh in upper case': `<META HTTP-EQUIV="REFRESH" CONTENT="0;URL=${EVIL}/refresh">`,
  'a meta that sends the address on': '<meta name="referrer" content="unsafe-url">',
  'a base': `<base href="${EVIL}/">`,
  'a stylesheet': `<link rel="stylesheet" href="${EVIL}/link">`,
  'a prefetch': `<link rel="dns-prefetch" href="${EVIL}">`,
};

/** What must not be drawn. `tricks` are left to the browser test. */
export function hostile({ tricks }: { tricks: boolean }): [name: string, html: string][] {
  const { index, header, footer } = hostileDocument({ canaryUrl: EVIL });
  return [
    ['the hostile document of tools/print', index],
    ['its header', header],
    ['its footer', footer],
    ['a script before the document', `<script>alert(1)</script>${inBody('')}`],
    ['a handler on the root', inBody('').replace('<html ', '<html onclick="alert(1)" ')],
    ...Object.entries(PIECES).map(([name, piece]): [string, string] => [name, inBody(piece)]),
    ...Object.entries(HEADS).map(([name, piece]): [string, string] => [name, inHead(piece)]),
    ...(tricks
      ? Object.entries(TRICKS).map(([name, piece]): [string, string] => [name, inBody(piece)])
      : []),
  ];
}

/** Forms that look hostile and leave nothing but text: Chromium makes no element of them. */
export function harmless(): [name: string, html: string][] {
  return [
    ['a tag never closed', inBody(`<img src="${EVIL}/open" alt="`)],
    ['an escaped script', inBody('&lt;script&gt;alert(1)&lt;/script&gt;')],
  ];
}
