// tools/print/renderer.mjs: the local stand-in for the PDF renderer (docs/design/part-10.md
// sections 2.10, 2.11 and 4.1). It answers the one Gotenberg route that
// packages/server/src/adapters/pdf.ts calls, printing with the Chromium the browser suites use
// (tools/e2e/browser.mjs), scripts off and every outgoing request stopped.
//
//   node tools/print/renderer.mjs [--port <n>]      (pnpm print:renderer; default 3120)
//
//   GET  /health                        200 `ok` once the browser runs
//   POST /forms/chromium/convert/html   multipart as Gotenberg reads it: `files` (index.html,
//                                       optional header.html and footer.html), paperWidth,
//                                       paperHeight, marginTop/Bottom/Left/Right, landscape,
//                                       printBackground, preferCssPageSize (pdfa, embeds ignored)
//                                       -> 200 application/pdf with `X-Standin-Pdfa: no`
//   GET  /__blocked                     { total, blocked: [the last 1000 URLs] } (tests only)
//
// Lock-down: one context per request with JavaScript off; its route records every request,
// answers a main-frame navigation (a meta refresh) with an empty 204 so the page stays, and
// aborts everything else. Chromium itself runs behind a dead proxy (127.0.0.1:9, loopback
// included) because the route alone does not see every request (prefetch, prerender): see
// docs/DECISIONS.md, T10PS08. Listens on 127.0.0.1 only; one render at a time.
import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { chromium } from '@playwright/test';
import { PORTS } from '../dev/lib.mjs';
import { browserUse } from '../e2e/browser.mjs';

const ROUTE = '/forms/chromium/convert/html';
const RENDER_TIMEOUT_MS = 30_000;
const KEEP_BLOCKED = 1000;
/** Every request Chromium makes outside the route goes here, and nothing listens there. */
const DEAD_PROXY = { server: 'http://127.0.0.1:9', bypass: '<-loopback>' };

/** Gotenberg's defaults: Letter paper and margins of 0.39 inches. */
const DEFAULTS = {
  paperWidth: '8.5in',
  paperHeight: '11in',
  marginTop: '0.39in',
  marginBottom: '0.39in',
  marginLeft: '0.39in',
  marginRight: '0.39in',
};
const MM_PER = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96 };

class BadRequest extends Error {}

function parsePort(argv) {
  const at = argv.indexOf('--port');
  if (at < 0) return PORTS.pdfRenderer;
  const port = Number(argv[at + 1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('print:renderer: --port needs a port number');
    process.exit(2);
  }
  return port;
}

/** A length as Gotenberg reads it (a number with mm, cm, in, pt or px, or bare inches), in mm. */
function length(form, name) {
  const raw = form.get(name);
  const text = typeof raw === 'string' && raw.trim() !== '' ? raw.trim() : DEFAULTS[name];
  const m = /^(\d+(?:\.\d+)?|\.\d+)(mm|cm|in|pt|px)?$/.exec(text);
  if (!m) throw new BadRequest(`${name} must be a length such as 210mm`);
  const mm = Number(m[1]) * MM_PER[m[2] ?? 'in'];
  if (!Number.isFinite(mm)) throw new BadRequest(`${name} must be a length such as 210mm`);
  return `${Number(mm.toFixed(4))}mm`;
}

function flag(form, name) {
  const raw = form.get(name);
  if (raw === null || (typeof raw === 'string' && raw.trim() === '')) return false;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw new BadRequest(`${name} must be true or false`);
}

/** The render options of one request; throws `BadRequest`. */
async function readForm(request) {
  let form;
  try {
    form = await request.formData();
  } catch {
    throw new BadRequest('the body is not a multipart form');
  }
  const files = new Map();
  for (const entry of form.getAll('files')) {
    if (typeof entry !== 'string') files.set(entry.name, entry);
  }
  const index = files.get('index.html');
  if (!index) throw new BadRequest('the file index.html is missing');
  const header = files.get('header.html');
  const footer = files.get('footer.html');
  return {
    index: await index.text(),
    header: header ? await header.text() : null,
    footer: footer ? await footer.text() : null,
    width: length(form, 'paperWidth'),
    height: length(form, 'paperHeight'),
    margin: {
      top: length(form, 'marginTop'),
      bottom: length(form, 'marginBottom'),
      left: length(form, 'marginLeft'),
      right: length(form, 'marginRight'),
    },
    landscape: flag(form, 'landscape'),
    printBackground: flag(form, 'printBackground'),
    preferCSSPageSize: flag(form, 'preferCssPageSize'),
  };
}

const port = parsePort(process.argv.slice(2));

// ---------- the browser ----------

const use = browserUse();
const browser = await chromium.launch(
  use.channel
    ? { channel: use.channel, proxy: DEAD_PROXY }
    : { ...use.launchOptions, proxy: DEAD_PROXY },
);

let total = 0;
const blocked = [];
function record(url) {
  total++;
  blocked.push(url);
  if (blocked.length > KEEP_BLOCKED) blocked.splice(0, blocked.length - KEEP_BLOCKED);
}

function isMainFrame(request) {
  try {
    return request.frame().parentFrame() === null;
  } catch {
    return false; // a request without a frame (a worker): never the page itself
  }
}

/** One render; the context is closed afterwards whatever happened. */
async function render(options) {
  const context = await browser.newContext({ javaScriptEnabled: false });
  let timer;
  try {
    await context.route('**/*', async (route) => {
      const request = route.request();
      record(request.url());
      try {
        if (request.isNavigationRequest() && isMainFrame(request)) {
          await route.fulfill({ status: 204, body: '' });
        } else {
          await route.abort();
        }
      } catch {
        // the context closed meanwhile
      }
    });
    const work = (async () => {
      const page = await context.newPage();
      await page.setContent(options.index);
      const templates =
        options.header !== null || options.footer !== null
          ? {
              displayHeaderFooter: true,
              headerTemplate: options.header ?? '<span></span>',
              footerTemplate: options.footer ?? '<span></span>',
            }
          : { displayHeaderFooter: false };
      return page.pdf({
        width: options.width,
        height: options.height,
        margin: options.margin,
        landscape: options.landscape,
        printBackground: options.printBackground,
        preferCSSPageSize: options.preferCSSPageSize,
        ...templates,
      });
    })();
    const late = new Promise((resolve) => {
      timer = setTimeout(() => resolve('timeout'), RENDER_TIMEOUT_MS);
    });
    const result = await Promise.race([work, late]);
    if (result === 'timeout') {
      work.catch(() => {}); // closing the context below ends it
      return { timeout: true };
    }
    return { pdf: result };
  } finally {
    clearTimeout(timer);
    await context.close().catch(() => {});
  }
}

/** One render at a time: a second request waits for the first. */
let queue = Promise.resolve();
function inTurn(task) {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

// ---------- the server ----------

function send(res, status, body, type = 'text/plain; charset=utf-8', extra = {}) {
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : body;
  res.writeHead(status, { 'content-type': type, 'content-length': bytes.byteLength, ...extra });
  res.end(bytes);
}

function toRequest(req) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const v of value) headers.append(name, v);
    else if (value !== undefined) headers.set(name, value);
  }
  return new Request(`http://127.0.0.1${req.url}`, {
    method: req.method,
    headers,
    body: Readable.toWeb(req),
    duplex: 'half',
  });
}

const shortText = (error) =>
  (error instanceof Error ? error.message : String(error)).split('\n')[0].slice(0, 200);

async function convert(req, res) {
  let options;
  try {
    options = await readForm(toRequest(req));
  } catch (error) {
    if (error instanceof BadRequest) return send(res, 400, error.message);
    return send(res, 500, `the request could not be read: ${shortText(error)}`);
  }
  try {
    const result = await inTurn(() => render(options));
    if (result.timeout) return send(res, 503, 'the render took longer than 30 seconds');
    send(res, 200, result.pdf, 'application/pdf', { 'x-standin-pdfa': 'no' });
  } catch (error) {
    send(res, 500, `the render failed: ${shortText(error)}`);
  }
}

const server = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0];
  if (path === '/health' && req.method === 'GET') return send(res, 200, 'ok');
  if (path === '/__blocked' && req.method === 'GET') {
    return send(res, 200, JSON.stringify({ total, blocked }), 'application/json');
  }
  if (path === ROUTE) {
    if (req.method !== 'POST') return send(res, 405, 'POST only', undefined, { allow: 'POST' });
    convert(req, res).catch((error) => {
      if (!res.headersSent) send(res, 500, `the render failed: ${shortText(error)}`);
      else res.destroy();
    });
    return;
  }
  req.resume();
  send(res, 404, 'not found');
});

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  setTimeout(() => process.exit(0), 5000).unref();
  server.close();
  server.closeAllConnections();
  await browser.close().catch(() => {});
  process.exit(0);
}
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => void stop());

server.listen(port, '127.0.0.1', () => {
  console.log(`print:renderer: listening on http://127.0.0.1:${port}`);
});
