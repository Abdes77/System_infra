// What the readings of the public pages share (`tools/kpi/sites/*.mjs`): the sources of @erp/site,
// a server that sends a page the way the design says, pictures that weigh what photographs do,
// Chromium, one Lighthouse run, and the end of everything that was started.
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { constants } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { PREINSTALLED_CHROMIUM } from '../../e2e/browser.mjs';

// ---------- the end of what was started ----------

const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];

/**
 * Runs `work(defer)`. What it hands to `defer` is called, the last first, when the work is done,
 * after an error, and on a signal, which then ends the process with 128 and its number.
 */
export async function running(work) {
  const open = [];
  let ending = null;
  const close = async (one) => {
    try {
      await one();
    } catch (error) {
      console.error(`could not end something: ${error.message}`);
    }
  };
  const end = () => {
    ending ??= (async () => {
      while (open.length > 0) await close(open.pop());
    })();
    return ending;
  };
  const onSignal = async (signal) => {
    await end();
    process.exit(128 + constants.signals[signal]);
  };
  for (const signal of SIGNALS) process.on(signal, onSignal);
  try {
    return await work((one) => {
      // Started while the signal was already being handled; `close` logs its own error.
      if (ending) void close(one);
      else open.push(one);
    });
  } finally {
    await end();
    for (const signal of SIGNALS) process.off(signal, onSignal);
  }
}

// ---------- the sources ----------

/** `@erp/site` and its examples, straight from the TypeScript of the repository. */
export async function loadSite(root) {
  const { tsImport } = await import('tsx/esm/api');
  const load = (file) =>
    tsImport(pathToFileURL(join(root, 'packages', 'site', 'src', file)).href, {
      parentURL: import.meta.url,
      tsconfig: join(root, 'packages', 'site', 'tsconfig.json'),
    });
  // Two graphs of modules: a schema of one is unknown to the other, a document is plain data.
  const [site, examples] = await Promise.all([load('index.ts'), load('examples/index.ts')]);
  return { ...site, ...examples };
}

/**
 * `@erp/site` with its samples, the generator of hostile documents and the reader of pages, in one
 * graph of modules: the generator walks the schemas of the parts.
 */
export async function loadHostile(root) {
  const { register } = await import('tsx/esm/api');
  const folder = join(root, 'packages', 'site');
  const graph = register({ namespace: 'hostile', tsconfig: join(folder, 'tsconfig.json') });
  const modules = [];
  for (const file of [
    'src/index.ts',
    'src/examples/index.ts',
    'src/examples/samples.ts',
    'test/support/hostile.ts',
    'test/support/read-page.ts',
  ]) {
    modules.push(await graph.import(pathToFileURL(join(folder, file)).href, import.meta.url));
  }
  return Object.assign({}, ...modules);
}

// ---------- Chromium ----------

export async function startBrowser(defer) {
  const { chromium } = await import('@playwright/test');
  // The signals are ours (`running`), so that the server ends too.
  const own = { handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false };
  const browser = await chromium.launch({ executablePath: PREINSTALLED_CHROMIUM, ...own });
  defer(() => browser.close());
  return browser;
}

// ---------- pictures ----------

/**
 * Width of a file -> its bytes: the least, the aim and the most. Those of photographs, or every
 * reading of speed would flatter.
 */
export const PICTURE_BYTES = new Map([
  [480, [20_000, 38_000, 60_000]],
  [960, [60_000, 100_000, 150_000]],
  [1440, [110_000, 180_000, 280_000]],
  [1920, [160_000, 270_000, 420_000]],
]);

/** The width of the file there is that is nearest to the one asked for. */
export function nearestWidth(width, widths = [...PICTURE_BYTES.keys()]) {
  return widths.reduce((best, w) => (Math.abs(w - width) < Math.abs(best - width) ? w : best));
}

/** Runs in the page: soft and hard shapes and noise from a seed, as WebP of about `aim` bytes. */
async function draw({ ratio, files }) {
  let state = 20_261_223;
  // Marsaglia's xorshift of 32 bits.
  const random = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
  const canvasOf = (width) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = Math.max(1, Math.round(width / ratio));
    return [canvas, canvas.getContext('2d')];
  };
  const colour = () =>
    `hsl(${Math.round(20 + random() * 200)} ${Math.round(15 + random() * 40)}% ${Math.round(15 + random() * 65)}% / .7)`;
  const shapes = (canvas, pen, count) => {
    const { width: w, height: h } = canvas;
    for (let i = 0; i < count; i++) {
      pen.fillStyle = colour();
      pen.beginPath();
      const [x, y, size] = [random() * w, random() * h, (0.01 + random() * 0.12) * w];
      if (i % 2 === 0) pen.ellipse(x, y, size, size * random(), random() * 3, 0, 7);
      else pen.rect(x, y, size, size * random());
      pen.fill();
    }
  };
  // The soft ones are drawn small and enlarged, which takes far less time than a blur.
  const [soft, softPen] = canvasOf(120);
  softPen.fillStyle = 'hsl(35 25% 55%)';
  softPen.fillRect(0, 0, soft.width, soft.height);
  shapes(soft, softPen, 90);
  const [master, pen] = canvasOf(1920);
  const { width: w, height: h } = master;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(soft, 0, 0, w, h);
  shapes(master, pen, 170);
  const pixels = pen.getImageData(0, 0, w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (random() - 0.5) * 60;
    for (const c of [0, 1, 2]) pixels.data[i + c] += grain;
  }
  pen.putImageData(pixels, 0, 0);

  const out = [];
  for (const [width, aim] of files) {
    const [canvas, small] = canvasOf(width);
    small.imageSmoothingQuality = 'high';
    small.drawImage(master, 0, 0, canvas.width, canvas.height);
    let [low, high, best] = [0.02, 0.99, null];
    // Near enough is a tenth of the aim.
    for (let step = 0; step < 7 && Math.abs((best?.size ?? 0) - aim) > aim / 10; step++) {
      const quality = (low + high) / 2;
      const blob = await new Promise((done) => canvas.toBlob(done, 'image/webp', quality));
      if (best === null || Math.abs(blob.size - aim) < Math.abs(best.size - aim)) best = blob;
      if (blob.size < aim) low = quality;
      else high = quality;
    }
    const url = await new Promise((done) => {
      const reader = new FileReader();
      reader.onload = () => done(reader.result);
      reader.readAsDataURL(best);
    });
    out.push([width, url.slice(url.indexOf(',') + 1)]);
  }
  return out;
}

/** Width -> WebP of the shape `ratio` (width by height), in the weights of `PICTURE_BYTES`. */
export async function drawPicture(browser, ratio) {
  const page = await browser.newPage();
  try {
    const files = [...PICTURE_BYTES].map(([width, [, aim]]) => [width, aim]);
    const drawn = await page.evaluate(draw, { ratio, files });
    return new Map(
      drawn.map(([width, base64]) => {
        const body = Buffer.from(base64, 'base64');
        const [least, , most] = PICTURE_BYTES.get(width);
        if (body.length < least || body.length > most) {
          throw new Error(
            `a picture of ${width} px weighs ${body.length} bytes, not ${least} to ${most}`,
          );
        }
        return [width, body];
      }),
    );
  } finally {
    await page.close();
  }
}

/** Every picture in a document: its id and its shape, kept within what a photograph has. */
export function picturesOf(value, found = new Map()) {
  if (typeof value !== 'object' || value === null) return found;
  const { image, width, height } = value;
  if (typeof image === 'string' && width > 0 && height > 0 && !found.has(image)) {
    const ratio = Math.min(2.5, Math.max(0.5, width / height));
    found.set(image, Math.round(ratio * 100) / 100);
  }
  for (const member of Object.values(value)) picturesOf(member, found);
  return found;
}

// ---------- the browser script ----------

/** The browser script of a site as `pnpm build:site-script` builds it, from the sources of `root`. */
export async function builtScript(root) {
  const { buildSiteScripts } = await import('../../build/site-script.mjs');
  const [site] = await buildSiteScripts({ root, write: false });
  return site.contents;
}

// ---------- the server ----------

/** The headers of the design (part 45) on every answer. */
export const HEADERS = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
};

const HTML = 'text/html; charset=utf-8';
const CSS = 'text/css; charset=utf-8';
const SCRIPT = 'text/javascript; charset=utf-8';

/** A file as it is sent: text also packed. `gzip` is the weight a visitor pays, 0 for nothing. */
function fileOf(type, content) {
  const body = Buffer.from(content);
  const packed = type.startsWith('text/') && body.length > 0 ? gzipSync(body) : null;
  return { type, body, packed, gzip: (packed ?? body).length };
}

/**
 * The server on a free port of 127.0.0.1. `add` puts up one site,
 * `{ key, doc, data?, languages?, visits? }`, under `/<key>/` and gives its pages in the languages asked for
 * (all of the document without them), each with its address and its weights:
 * `{ origin, add(site) -> [{ site, page, path, language, url, html, weight }] }`.
 * `visits` is what its pages say about keeping visits (`SiteBase`); without it nothing.
 * `baseOf(key, pathOf, visits?)` is the `base` of a site under `/<key>/`, for a page that is rendered
 * elsewhere, and `show({ base, design, images, path, html })` puts such a page up as it is.
 * `browser` draws the pictures the documents show. `script`: the browser script (`builtScript`);
 * without it an empty file stands in.
 */
export async function startServer(defer, { root, site, browser, script = '' }) {
  const { renderPage, siteCss, SITE_FONTS } = site;
  const files = new Map();
  const drawn = new Map(); // ratio -> width -> bytes
  const pictures = new Map(); // `/<key>/_s/image/<id>` -> width -> file
  const fonts = SITE_FONTS.map(({ file, source }) => ({
    file,
    font: fileOf('font/woff2', readFileSync(join(root, source))),
  }));

  const answer = (path) => {
    const at = path.lastIndexOf('/');
    const width = path.slice(at + 1);
    const picture = /^[0-9]{1,5}$/.test(width) ? pictures.get(path.slice(0, at)) : undefined;
    return picture ? picture.get(nearestWidth(Number(width))) : files.get(path);
  };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, 'http://127.0.0.1');
    if (pathname === '/_s/where') {
      // What the script of every page with the question asks first: a reading is no visit.
      response.writeHead(200, { ...HEADERS, 'content-type': 'application/json' });
      response.end('{"do":"nothing"}');
      return;
    }
    const file = request.method === 'GET' ? answer(pathname) : undefined;
    if (file === undefined) {
      // The browser asks for an icon by itself; a site has none, and that is no broken page.
      response.writeHead(pathname === '/favicon.ico' ? 204 : 404, HEADERS).end();
      return;
    }
    const packed = file.packed && /\bgzip\b/.test(request.headers['accept-encoding'] ?? '');
    const body = packed ? file.packed : file.body;
    response.writeHead(200, {
      ...HEADERS,
      'content-type': file.type,
      'content-length': body.length,
      ...(file.packed ? { vary: 'accept-encoding' } : {}),
      ...(packed ? { 'content-encoding': 'gzip' } : {}),
    });
    response.end(body);
  });
  defer(async () => {
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${server.address().port}`;

  /** `pathOf(page, language)` starts with a `/`. */
  function baseOf(key, pathOf, visits = null) {
    const own = (path) => `/${key}/_s/${path}`;
    return {
      style: own('site.css'),
      script: own('site.js'),
      chatScript: null,
      version: 'reading',
      image: (id, width) => own(`image/${id}/${width}`),
      page: (page, language) => `${origin}/${key}${pathOf(page, language)}`,
      own,
      visits,
      // Of another app, so nothing answers there; a page only names it.
      signup: (ask) => `${origin}/signup${ask ? `?plan=${ask.plan}` : ''}`,
      preview: false,
      footerSlot: null,
    };
  }

  /** What a page needs beside itself: `images` are `[id, ratio]`. Gives its style and script. */
  async function putBeside(base, design, images) {
    const style = fileOf(CSS, siteCss(design));
    const ours = fileOf(SCRIPT, script);
    files.set(base.style, style);
    files.set(base.script, ours);
    for (const { file, font } of fonts) files.set(base.own(file), font);
    for (const [id, ratio] of images) {
      if (!drawn.has(ratio)) {
        const picture = await drawPicture(browser, ratio);
        drawn.set(ratio, new Map([...picture].map(([w, body]) => [w, fileOf('image/webp', body)])));
      }
      pictures.set(base.own(`image/${id}`), drawn.get(ratio));
    }
    return { style, ours };
  }

  async function show({ base, design, images, path, html }) {
    await putBeside(base, design, images);
    files.set(path, fileOf(HTML, html));
    return `${origin}${path}`;
  }

  async function add({ key, doc, data = {}, languages = doc.languages, visits = null }) {
    const paths = new Map(doc.pages.map((page) => [page.key, page.path]));
    const pathOf = (page, language) =>
      `${language === doc.languages[0] ? '' : `/${language.toLowerCase()}`}${paths.get(page) ?? '/'}`;
    const base = baseOf(key, pathOf, visits);
    const { style, ours } = await putBeside(base, doc.design, picturesOf(doc));

    return languages.flatMap((language) =>
      doc.pages.map((page) => {
        const text = renderPage({ doc, pageKey: page.key, language, data, base });
        const html = fileOf(HTML, text);
        const path = `/${key}${pathOf(page.key, language)}`;
        files.set(path, html);
        const weight = { html: html.gzip, style: style.gzip, script: ours.gzip };
        return { site: key, page, path, language, url: `${origin}${path}`, html: text, weight };
      }),
    );
  }

  return { origin, add, baseOf, show };
}

// ---------- Lighthouse ----------

/**
 * Ends what a launcher started and waits for it. `kill` also takes away the profile folder, so it is
 * called for a browser that ended by itself too; that one says `close` no more.
 */
export async function endLauncher(launcher) {
  const { chromeProcess } = launcher;
  if (!chromeProcess) return;
  const gone = chromeProcess.exitCode !== null || chromeProcess.signalCode !== null;
  const closed = gone ? null : once(chromeProcess, 'close');
  launcher.kill();
  await closed;
}

/** A Chromium of its own for Lighthouse, started by the launcher Lighthouse brings; its port. */
export async function startLighthouseBrowser(defer) {
  const from = createRequire(fileURLToPath(import.meta.resolve('lighthouse')));
  const { Launcher } = from('chrome-launcher');
  const launcher = new Launcher({
    chromePath: PREINSTALLED_CHROMIUM,
    chromeFlags: ['--headless=new', '--no-sandbox'],
    handleSIGINT: false,
    logLevel: 'silent',
  });
  defer(() => endLauncher(launcher));
  await launcher.launch();
  return launcher.port;
}

/** The id of the first picture of a page, or null. */
export const firstPictureOf = (html) =>
  /<img\b[^>]*\bsrc="[^"]*\/_s\/image\/([A-Za-z0-9_-]+)\//.exec(html)?.[1] ?? null;

/**
 * What a run says of a page: `{ score, lcpMs, picture }`, the score 0 to 100 and the bytes of the
 * first picture as they came over the line (null without one). Throws when it measured nothing.
 */
export function readRun(lhr, html) {
  if (lhr?.runtimeError) throw new Error(`Lighthouse: ${lhr.runtimeError.message}`);
  const score = lhr?.categories?.performance?.score;
  const lcpMs = lhr?.audits?.['largest-contentful-paint']?.numericValue;
  if (!Number.isFinite(score)) throw new Error('Lighthouse gave no score');
  if (!Number.isFinite(lcpMs)) throw new Error('Lighthouse saw no largest content');
  const id = firstPictureOf(html);
  if (id === null)
    return { score: Math.round(score * 100), lcpMs: Math.round(lcpMs), picture: null };
  const requests = lhr.audits['network-requests']?.details?.items ?? [];
  const request = requests.find(({ url }) => url.includes(`/_s/image/${id}/`));
  if (!Number.isFinite(request?.transferSize)) {
    throw new Error(`the first picture (${id}) was not loaded`);
  }
  return {
    score: Math.round(score * 100),
    lcpMs: Math.round(lcpMs),
    picture: request.transferSize,
  };
}

/** One run on a simulated phone, the default of Lighthouse, of the category performance alone. */
export async function runLighthouse(port, { url, html }) {
  const { default: lighthouse } = await import('lighthouse');
  const result = await lighthouse(url, {
    port,
    output: 'json',
    logLevel: 'silent',
    onlyCategories: ['performance'],
  });
  return readRun(result?.lhr, html);
}
