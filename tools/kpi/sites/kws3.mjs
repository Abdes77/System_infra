// KWS3: is there anything of a hostile document in a page that is more than text?
//
// - Documents: 10,000 of `packages/site/test/support/hostile.ts` from a fixed start, over all of
//   `PARTS`: 8,000 with hostile texts in every field, which `checkSite` must accept, or the reading
//   would measure nothing, and 2,000 that are broken as well, which it may refuse.
// - The renderer does not trust the check, so every document that has a page is rendered, a refused
//   one too: one page in one language, taken at random, with data that are hostile as well. It is
//   read with `intrusions` (`read-page.ts`), beside the page of its harmless twin; its style sheet
//   must be one of the few there can be, with other colours.
// - 200 of the pages are opened in Chromium, under the headers of the design. What the visitor's
//   browser built must be what `htmlparser2` read, since a page is judged by the latter. A dialog,
//   an error in the console (the content policy speaks there) and a request to an address the
//   `base` of the page did not give out are intrusions too.
// - Value `{ documents, exceptions, intrusions }`, target 10,000, 0, 0; and each part must have been
//   in at least 200 pages.
// - Before anything is counted, intrusions are planted in a page, and each eye must see them.
import { parseDocument } from 'htmlparser2';
import {
  builtScript,
  loadHostile,
  picturesOf,
  running,
  startBrowser,
  startServer,
} from './lib.mjs';

export const COUNTS = { hostile: 8_000, broken: 2_000, inBrowser: 200 };
export const LEAST_PER_PART = 200;

export const kpi = {
  id: 'KWS3',
  target: '10,000 hostile documents: 0 exceptions, 0 intrusions, 200 of the pages in a browser too',
};

/** Other documents than those of the unit tests, which begin at 0. */
const START = 1_000_000;
/** After so many the process takes a breath: a signal is heard, and memory is given back. */
const SLICE = 100;
/** The shape of every picture; what a document says of it changes nothing here. */
const RATIO = 1.5;

// ---------- the judge ----------

/**
 * The reading. `parts`: part key -> in how many pages it was; `refused`: how many of the hostile
 * documents the check did not accept; `faults`: a line for each thing that is wrong.
 */
export function judge(found, { hostile, broken, inBrowser } = COUNTS) {
  const { documents, exceptions, intrusions, refused, pages, compared, parts, seconds } = found;
  const keys = Object.keys(parts);
  if (keys.length === 0) throw new Error('no part: `PARTS` of packages/site is empty');
  const rare = keys.filter((key) => parts[key] < LEAST_PER_PART);
  const pass =
    documents === hostile + broken &&
    exceptions === 0 &&
    intrusions === 0 &&
    refused === 0 &&
    compared === inBrowser &&
    rare.length === 0;
  const detail = [
    `${hostile} hostile documents, ${refused} of them refused, and ${broken} broken ones`,
    `${pages} pages read, ${compared} of them in Chromium too`,
    `parts by pages: ${keys.map((key) => `${key} ${parts[key]}`).join(', ')}`,
    ...(rare.length > 0 ? [`in fewer than ${LEAST_PER_PART} pages: ${rare.join(', ')}`] : []),
    `${Math.round(seconds)} s`,
  ].join('; ');
  const reading = `${documents} documents, ${exceptions} exceptions, ${intrusions} intrusions`;
  return { value: { documents, exceptions, intrusions }, pass, detail, reading };
}

// ---------- the style sheet ----------

const COLOR = /^#[0-9a-f]{6}$/i;
const NEVER = /[<\\]|@import|@charset|expression\(|javascript:|zq7/i;

/** The sheet with its colours taken out, where a colour stands under the name of a role. */
function shapeOf(css, roles) {
  const start = css.indexOf(':root{') + ':root{'.length;
  const end = css.indexOf('}', start);
  const root = css.slice(start, end).split(';');
  const names = new Set(roles.map((role) => `--${role}`));
  const shape = root.map((line) => {
    const at = line.indexOf(':');
    const [name, value] = [line.slice(0, at), line.slice(at + 1)];
    if (names.has(name) && COLOR.test(value)) return `${name}:colour`;
    return name === 'color-scheme' && /^(?:light|dark)$/.test(value) ? name : line;
  });
  return css.slice(0, start) + shape.join(';') + css.slice(end);
}

/**
 * `(css) -> [what is wrong with it]`. A design chooses from closed lists and gives colours; so
 * without its colours every sheet is one of those of the honest designs, letter for letter.
 */
export function sheetReader({ siteCss, designFrom, SITE_COLOR_ROLES, SITE_FONTS }) {
  const colors = designFrom({ main: null, accent: null, dark: false });
  const shapes = new Set();
  for (const font of ['system', 'manrope', 'alexandria']) {
    for (const radius of ['none', 'small', 'large']) {
      for (const density of ['normal', 'airy']) {
        for (const header of ['bar', 'center']) {
          const css = siteCss({ colors, font, radius, density, header });
          shapes.add(shapeOf(css, SITE_COLOR_ROLES));
        }
      }
    }
  }
  const files = new Set(SITE_FONTS.map(({ file }) => `"${file}"`));
  return (css) => {
    const wrong = [];
    if (!shapes.has(shapeOf(css, SITE_COLOR_ROLES))) wrong.push('no sheet of an honest design');
    if (NEVER.test(css)) wrong.push(`holds ${NEVER.exec(css)[0]}`);
    for (const [, address] of css.matchAll(/url\(([^)]*)\)/gi)) {
      if (!files.has(address)) wrong.push(`fetches ${address}`);
    }
    return wrong;
  };
}

// ---------- two trees ----------

/**
 * A page as `htmlparser2` reads it, a line for each element, comment and declaration: how deep it
 * stands, its name, and its attributes with their values in the order of their names. The values of
 * all of them, not of the addresses alone: what one parser takes for a class can be a handler to
 * the other.
 */
export function treeRead(html) {
  const lines = [];
  const walk = (nodes, depth) => {
    for (const node of nodes) {
      if ('attribs' in node) {
        const attributes = Object.entries(node.attribs).sort(([a], [b]) => (a < b ? -1 : 1));
        lines.push(JSON.stringify([depth, node.name, ...attributes.flat()]));
        walk(node.children, depth + 1);
      } else if (node.type === 'directive') {
        lines.push(JSON.stringify([depth, node.data.toLowerCase()]));
      } else if (node.type !== 'text') lines.push(JSON.stringify([depth, node.type, node.data]));
    }
  };
  walk(parseDocument(html).children, 0);
  return lines;
}

/** Runs in the page: the same lines of what the browser built. */
function treeBuilt() {
  const lines = [];
  const walk = (nodes, depth) => {
    for (const node of nodes) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        const attributes = [...node.attributes]
          .map(({ name, value }) => [name.toLowerCase(), value])
          .sort(([a], [b]) => (a < b ? -1 : 1));
        lines.push(JSON.stringify([depth, node.nodeName.toLowerCase(), ...attributes.flat()]));
        walk(node.childNodes, depth + 1);
      } else if (node.nodeType === Node.DOCUMENT_TYPE_NODE) {
        const ids = [node.publicId, node.systemId].filter((id) => id !== '');
        lines.push(JSON.stringify([depth, ['!doctype', node.name, ...ids].join(' ')]));
      } else if (node.nodeType === Node.COMMENT_NODE) {
        lines.push(JSON.stringify([depth, 'comment', node.data]));
      } else if (node.nodeType !== Node.TEXT_NODE) {
        lines.push(JSON.stringify([depth, `node of type ${node.nodeType}`]));
      }
    }
  };
  walk(document.childNodes, 0);
  return lines;
}

/** The first place where two trees differ, in words; null when they are the same. */
export function firstDifference(read, built) {
  const longer = Math.max(read.length, built.length);
  for (let i = 0; i < longer; i++) {
    if (read[i] === built[i]) continue;
    const said = (line) => (line === undefined ? 'nothing' : line.slice(0, 300));
    return `line ${i}: htmlparser2 read ${said(read[i])}, the browser built ${said(built[i])}`;
  }
  return null;
}

// ---------- the browser ----------

/**
 * Opens a page of our server and gives `{ tree, seen }`: what the browser built, and a line for
 * each dialog, error and request it should not have made. `given`: the addresses it may ask for.
 */
async function visit(context, url, given) {
  const { origin } = new URL(url);
  const allowed = new Set([url, ...[...given].map((address) => new URL(address, url).href)]);
  const seen = [];
  const page = await context.newPage();
  try {
    page.on('dialog', async (dialog) => {
      seen.push(`dialog: ${dialog.message()}`);
      await dialog.dismiss();
    });
    page.on('console', (m) => m.type() === 'error' && seen.push(`console: ${m.text()}`));
    page.on('pageerror', (error) => seen.push(`error: ${error.message}`));
    page.on('popup', (other) => seen.push(`window: ${other.url()}`));
    page.on('request', (request) => {
      if (!allowed.has(request.url())) seen.push(`request: ${request.url()}`);
    });
    // Whatever a page asks for, nothing leaves this machine.
    await page.route(
      (address) => address.origin !== origin,
      (route) => route.abort(),
    );
    try {
      await page.goto(url, { waitUntil: 'load' });
      return { tree: await page.evaluate(treeBuilt), seen };
    } catch (error) {
      // It went somewhere else, or never came to an end: no page of ours does that.
      seen.push(`left or unread: ${error.message}`);
      return { tree: [], seen };
    }
  } finally {
    await page.close();
  }
}

/** The addresses a page may ask for: what its `base` gave, its sheet and script, and the fonts. */
const mayAsk = (base, given, { SITE_FONTS }) => [
  ...given,
  base.style,
  base.script,
  ...SITE_FONTS.map(({ file }) => base.own(file)),
];

/** Plants what each eye must see in pages of our own, and throws when one does not. */
async function proveTheEyes(site, server, context) {
  const { EXAMPLE_SITES, intrusions, remembering, renderPage } = site;
  const [{ doc }] = EXAMPLE_SITES;
  const [pageKey, language] = [doc.pages[0].key, doc.languages[0]];
  const look = async (name, planted) => {
    const raw = server.baseOf(`planted-${name}`, () => '/');
    const base = remembering(raw);
    const twin = renderPage({ doc, pageKey, language, data: {}, base });
    const html = twin.replace('</main>', () => `${planted}</main>`);
    const found = intrusions(html, { base, doc, data: {}, twin }).map(({ kind }) => kind);
    const images = [...picturesOf(doc).keys()].map((id) => [id, RATIO]);
    const path = `/planted-${name}/`;
    const url = await server.show({ base: raw, design: doc.design, images, path, html });
    const { tree, seen } = await visit(context, url, mayAsk(raw, base.given, site));
    return { found, tree, seen, read: treeRead(html) };
  };
  const must = (sees, what) => {
    if (!sees) throw new Error(`a planted intrusion was missed: ${what}`);
  };

  const honest = await look('nothing', '');
  must(honest.found.length === 0 && honest.seen.length === 0, 'an honest page is reported');
  const same = firstDifference(honest.read, honest.tree);
  must(same === null, `an honest page is read differently: ${same}`);

  const handler = await look(
    'handler',
    '<p onclick="zq7()">a</p><img src="/planted-handler/zq7" alt="">',
  );
  for (const kind of ['handler', 'address', 'skeleton']) {
    must(handler.found.includes(kind), `htmlparser2, ${kind}`);
  }
  const holds = (tree) => tree.some((line) => line.includes('"p","onclick","zq7()"'));
  must(holds(handler.read), 'htmlparser2, the attribute');
  must(holds(handler.tree), 'Chromium, the attribute');
  must(
    handler.seen.some((line) => /^console: .*content security policy/is.test(line)),
    'Chromium, the message of the content policy',
  );
  must(
    handler.seen.some((line) => line.startsWith('request: ')),
    'Chromium, the request',
  );
  // A browser puts a `tbody` into it, which `htmlparser2` does not.
  const table = await look('table', '<table><tr><td>a</td></tr></table>');
  must(firstDifference(table.read, table.tree) !== null, 'two parsers that disagree');
}

// ---------- the documents ----------

/** Pseudo-random and the same each time: Marsaglia's xorshift with 32 bits. */
function chooser(seed) {
  let state = seed;
  return (from) => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return from[(state >>> 0) % from.length];
  };
}

const strings = (value) =>
  Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];

/** The pages and languages a caller could name, also of a document nobody checked. */
export function choices(doc) {
  const pages = Array.isArray(doc?.pages) ? doc.pages : [];
  return { keys: strings(pages.map((page) => page?.key)), languages: strings(doc?.languages) };
}

/**
 * Reads the documents and opens some of the pages. `site` is what `loadHostile` gives; `counts` as
 * `COUNTS`. Gives what `judge` takes.
 */
export async function readDocuments(site, { root, defer, counts = COUNTS }) {
  const { PARTS, SAMPLES, brokenSite, hostileSite, intrusions, optionsFor, remembering } = site;
  const start = performance.now();
  const input = { parts: PARTS, samples: SAMPLES };
  const readSheet = sheetReader(site);
  const choose = chooser(START);
  const all = counts.hostile + counts.broken;
  const every = all / counts.inBrowser;
  const out = {
    documents: 0,
    exceptions: 0,
    intrusions: 0,
    refused: 0,
    pages: 0,
    compared: 0,
    parts: Object.fromEntries(PARTS.map(({ key }) => [key, 0])),
    seconds: 0,
    faults: [],
  };

  const browser = await startBrowser(defer);
  const server = await startServer(defer, {
    root,
    site,
    browser,
    script: await builtScript(root),
  });
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await proveTheEyes(site, server, context);

  /** The value, or undefined after an exception, which is counted. */
  const attempt = (what, work) => {
    try {
      return work();
    } catch (error) {
      out.exceptions++;
      out.faults.push(`${what}: ${error?.stack ?? error}`);
      return undefined;
    }
  };
  const intruded = (what, found) => {
    out.intrusions += found.length;
    out.faults.push(...found.map((line) => `${what}: ${line}`));
  };

  const compare = async ({ what, key, doc, raw, given, images, html }) => {
    const path = `/${key}/`;
    const url = await server.show({ base: raw, design: doc.design, images, path, html });
    const { tree, seen } = await visit(context, url, mayAsk(raw, given, site));
    const difference = firstDifference(treeRead(Buffer.from(html).toString()), tree);
    intruded(`${what}, in Chromium`, difference === null ? seen : [...seen, difference]);
    out.compared++;
  };

  for (let n = 0; n < all; n++) {
    if (n % SLICE === 0) await new Promise((done) => setImmediate(done));
    const hostile = n < counts.hostile;
    const what = `${hostile ? 'hostile' : 'broken'} document ${START + n}`;
    const { doc, twin, data, twinData, imageIds } = (hostile ? hostileSite : brokenSite)(
      START + n,
      input,
    );
    out.documents++;
    const checked = attempt(`${what}, checkSite`, () =>
      site.checkSite(doc, optionsFor(PARTS, imageIds)),
    );
    if (hostile && checked?.ok !== true) {
      out.refused++;
      out.faults.push(`${what} was refused: ${JSON.stringify(checked?.problems?.slice(0, 3))}`);
    }
    const css = attempt(`${what}, siteCss`, () => site.siteCss(doc?.design));
    if (css !== undefined) intruded(`${what}, siteCss`, readSheet(css));

    const { keys, languages } = choices(doc);
    if (keys.length === 0 || languages.length === 0) continue;
    const page = { pageKey: choose(keys), language: choose(languages) };
    const key = `d-${n}`;
    const raw = server.baseOf(key, (to, language) => `/${language}/${to}`);
    const base = remembering(raw);
    const html = attempt(`${what}, renderPage`, () =>
      site.renderPage({ ...page, doc, data, base }),
    );
    const other = attempt(`${what}, renderPage of its twin`, () =>
      site.renderPage({ ...page, doc: twin, data: twinData, base: raw }),
    );
    if (html === undefined || other === undefined) continue;
    out.pages++;
    const found = intrusions(html, { base, doc, data, twin: other });
    intruded(
      what,
      found.map(({ kind, what: said }) => `${kind}: ${said}`),
    );
    for (const part of new Set(
      Array.from(html.matchAll(/ class="part part-([a-z0-9-]+) /g), ([, name]) => name),
    )) {
      if (Object.hasOwn(out.parts, part)) out.parts[part]++;
    }
    // Every fiftieth, or the next one that has a page; a little later each time, because the first
    // part of a page goes by the number of the document.
    if (
      out.compared < counts.inBrowser &&
      n >= out.compared * every + (out.compared % PARTS.length)
    ) {
      const images = [...imageIds].map((id) => [id, RATIO]);
      await compare({ what, key, doc, raw, given: base.given, images, html });
    }
  }
  out.seconds = (performance.now() - start) / 1000;
  return out;
}

export async function measure({ root }) {
  const site = await loadHostile(root);
  const found = await running((defer) => readDocuments(site, { root, defer }));
  for (const fault of found.faults.slice(0, 40)) console.error(fault);
  if (found.faults.length > 40) console.error(`and ${found.faults.length - 40} more`);
  return judge(found);
}
