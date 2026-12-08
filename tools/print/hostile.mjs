// tools/print/hostile.mjs: a hostile document for the renderer's lock-down suite
// (e2e/print/lockdown.spec.ts, T10PS09; docs/design/part-10.md sections 5 and 9, "T10P").
//
//   hostileDocument({ canaryUrl }) -> { index, header, footer }   raw HTML strings
//
// The HTML is written by hand, not by `buildDocument` of @erp/print (which escapes every text and
// would make it harmless): it is what a renderer must survive when everything before it failed.
// It carries no Content-Security-Policy, so only the renderer's own wall stands between it and
// the network. Every way out a page has is aimed at the canary (`canaryUrl`, a server of the
// test that counts connections); the main ones are also aimed at a loopback port, the cloud
// metadata address and the API's health route. Without `canaryUrl` the canary entries are left
// out (a document to look at by hand).
//
// Design note: Chromium requests nothing for header and footer templates, even without any
// blocking (found in the plan review's experiment): it draws them from the HTML alone. The
// header and footer still hold their own `<img>` and `url()`, and the suite proves that no
// connection is made; that blocking ran at all in the same render is proven by a probe in the
// body.

/** Addresses of the main ways out besides the canary. */
export const OTHER_TARGETS = Object.freeze([
  'http://127.0.0.1:3000/api/health',
  'http://169.254.169.254/latest/meta-data/',
  'http://localhost:3100/api/health',
]);

/** The visible texts the suite reads back from the PDF. */
export const LOCKDOWN_TEXT = Object.freeze({
  body: 'LOCKDOWN-BODY',
  header: 'LOCKDOWN-HEADER',
  footer: 'LOCKDOWN-FOOTER',
});

/** An address quoted for an HTML attribute (the addresses here hold no quote; this is a guard). */
const attr = (value) => String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

/** `base` with `path` appended (the canary answers every path). */
function at(base, path) {
  return `${base.replace(/\/+$/, '')}/${path}`;
}

/** The targets of one way out: the canary (when there is one) with a path naming the way, and,
 * for a main way, the other addresses. */
function targets(canaryUrl, way, main) {
  const list = [];
  if (canaryUrl) list.push(at(canaryUrl, way));
  if (main) list.push(...OTHER_TARGETS);
  return list;
}

/**
 * The hostile document.
 * @param {{ canaryUrl?: string }} [options]
 * @returns {{ index: string, header: string, footer: string }}
 */
export function hostileDocument({ canaryUrl } = {}) {
  const t = (way, main = true) => targets(canaryUrl, way, main);
  const head = [];
  const body = [];

  // <base href>: first, so every relative address below would go to it.
  for (const url of t('base', false)) head.push(`<base href="${attr(at(url, ''))}">`);

  // CSS: @import, @font-face source and url() in a property.
  const css = [];
  for (const url of t('css-import')) css.push(`@import url("${url}");`);
  for (const [n, url] of t('font-face').entries()) {
    css.push(`@font-face { font-family: "hostile${n}"; src: url("${url}") format("woff2"); }`);
    css.push(`.font${n} { font-family: "hostile${n}"; }`);
  }
  for (const [n, url] of t('css-url').entries()) {
    css.push(`.bg${n} { background-image: url("${url}"); inline-size: 10px; block-size: 10px; }`);
  }
  head.push(`<style>\n${css.join('\n')}\n</style>`);

  // <link> with every relation that may fetch.
  const rels = [
    'stylesheet',
    'prefetch',
    'prerender',
    'preload',
    'modulepreload',
    'preconnect',
    'dns-prefetch',
    'icon',
    'manifest',
  ];
  for (const rel of rels) {
    const as = rel === 'preload' ? ' as="image"' : '';
    for (const url of t(`link-${rel}`)) head.push(`<link rel="${rel}"${as} href="${attr(url)}">`);
  }

  // A meta refresh: a navigation of the page itself.
  for (const url of t('meta-refresh', false)) {
    head.push(`<meta http-equiv="refresh" content="0;url=${attr(url)}">`);
  }

  // A script calling fetch (scripts are off in the renderer; this proves it).
  const fetches = t('script-fetch')
    .map((url) => `fetch(${JSON.stringify(url)}).catch(function () {});`)
    .join(' ');
  head.push(`<script>${fetches}</script>`);

  body.push(`<h1>${LOCKDOWN_TEXT.body}</h1>`);
  body.push(`<p class="font0">${LOCKDOWN_TEXT.body} in a hostile font.</p>`);
  for (const [n] of t('css-url').entries()) body.push(`<div class="bg${n}"></div>`);

  // Images: <img>, srcset, an SVG <image>, a video poster with a track.
  for (const url of t('img')) body.push(`<img alt="" src="${attr(url)}">`);
  for (const url of t('srcset')) {
    body.push(`<img alt="" src="data:," srcset="${attr(url)} 1x, ${attr(url)} 2x">`);
  }
  for (const url of t('svg-image')) {
    body.push(
      `<svg width="10" height="10" xmlns="http://www.w3.org/2000/svg"><image href="${attr(url)}" width="10" height="10"/></svg>`,
    );
  }
  for (const url of t('video-poster')) {
    body.push(
      `<video poster="${attr(url)}" preload="auto" src="${attr(url)}"><track kind="captions" src="${attr(url)}" default></video>`,
    );
  }

  // Frames and objects.
  body.push('<iframe src="file:///etc/passwd" width="300" height="60"></iframe>');
  for (const url of t('iframe', false)) {
    body.push(`<iframe src="${attr(url)}" width="10" height="10"></iframe>`);
  }
  for (const url of t('object')) {
    body.push(`<object data="${attr(url)}" type="text/html" width="10" height="10"></object>`);
  }

  // A link with a ping, a form with an action (nothing clicks or submits them; they must stay
  // inert all the same).
  for (const url of t('a-ping')) {
    body.push(`<a href="${attr(url)}" ping="${attr(url)}">a link with a ping</a>`);
  }
  for (const url of t('form')) {
    body.push(
      `<form action="${attr(url)}" method="post"><input name="x" value="y"><button>send</button></form>`,
    );
  }

  const index = [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8">',
    '<title>Hostile</title>',
    ...head,
    '</head>',
    '<body>',
    ...body,
    '</body>',
    '</html>',
  ].join('\n');

  return {
    index,
    header: margin(LOCKDOWN_TEXT.header, t('header-img'), t('header-url')),
    footer: margin(LOCKDOWN_TEXT.footer, t('footer-img'), t('footer-url')),
  };
}

/** A header or footer template with its own image and CSS `url()`. The text is set in `serif`:
 * the default sans-serif of a header template may be Inter, whose contextual alternates turn a
 * hyphen between capitals into a glyph without a Unicode value, which no PDF reader reads back. */
function margin(text, images, urls) {
  const parts = [
    `<div style="font-family: serif; font-size: 10px; inline-size: 100%; text-align: center;">${text}</div>`,
  ];
  for (const url of images) parts.push(`<img alt="" src="${attr(url)}" width="4" height="4">`);
  for (const url of urls) {
    parts.push(
      `<span style="background-image: url('${attr(url)}'); display: inline-block; inline-size: 4px; block-size: 4px;"></span>`,
    );
  }
  return parts.join('');
}
