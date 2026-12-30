// The website chat's script as a file of the client app: `/widget/v1/chat.js`, the address a
// customer's website loads it from (`bundleChat` in widget.mjs makes the bytes). It is a static
// file, no route of the server: the same bytes on every host, with no cookie read and none set.
//
// `v1` is a promise to pages nobody here can edit: their tag stays as it was copied. The name
// changes only when an embedded page would break (another tag, another attribute); every other
// change of the script is served under the same name and reaches the pages within `max-age`.
//
// On the hosting the headers and the 404 come from apps/client/vercel.json; Vite's two servers
// answer the same here (tools/build/test/chat-served.test.ts compares them).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { bundleChat, CHAT_SOURCES, GZIP_BUDGET_BYTES } from './widget.mjs';

const FOLDER = '/widget/';
export const CHAT_PATH = `${FOLDER}v1/chat.js`;

/**
 * The answer's headers. No `Access-Control-Allow-Origin`: a classic script needs none, and without
 * it a page can run the file but not read it.
 */
export const CHAT_HEADERS = Object.freeze({
  'Content-Type': 'text/javascript; charset=utf-8',
  'Cache-Control': 'public, max-age=3600',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'cross-origin',
});

/** Every file of `sources` (files and folders) with its time and size: another text, other sources. */
function stampOf(sources) {
  const files = sources.flatMap((source) =>
    statSync(source).isDirectory()
      ? readdirSync(source, { recursive: true }).map((name) => join(source, name))
      : [source],
  );
  return files
    .map((file) => {
      const { mtimeMs, size } = statSync(file);
      return `${file} ${mtimeMs} ${size}`;
    })
    .join('\n');
}

/** The script, made once and again when a source changed. A failed attempt is not kept. */
function madeOnce(make, sources) {
  let stamp;
  let script;
  return async () => {
    const now = stampOf(sources);
    if (!script || now !== stamp) {
      const made = make();
      stamp = now;
      script = made;
      made.catch(() => {
        if (script === made) script = undefined;
      });
    }
    return (await script).code;
  };
}

/**
 * Answers everything under `/widget/`, so that Vite's fallback never gives the app's page there:
 * the script with its headers, and 404 for any other path or when `read` has no script.
 */
function serve(read) {
  return async (req, res, next) => {
    const path = (req.url ?? '').split('?')[0];
    if (!path.startsWith(FOLDER)) return next();
    try {
      const script = path === CHAT_PATH ? await read() : undefined;
      if (script === undefined) {
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        return res.end('Not found');
      }
      for (const [name, value] of Object.entries(CHAT_HEADERS)) res.setHeader(name, value);
      res.end(script);
    } catch (error) {
      next(error);
    }
  };
}

/** The Vite plugin. `make` and `sources` are only given by its test. */
export function chatScript({ make = bundleChat, sources = CHAT_SOURCES } = {}) {
  let file = '';
  return {
    name: 'erp-chat-script',
    configResolved(config) {
      file = join(resolve(config.root, config.build.outDir), CHAT_PATH);
    },
    configureServer(server) {
      server.middlewares.use(serve(madeOnce(make, sources)));
    },
    configurePreviewServer(server) {
      server.middlewares.use(
        serve(async () => (existsSync(file) ? readFileSync(file) : undefined)),
      );
    },
    async generateBundle() {
      const { code, gzipBytes } = await make();
      if (gzipBytes > GZIP_BUDGET_BYTES) {
        this.error(`${CHAT_PATH} has ${gzipBytes} bytes gzipped, over KW3 (${GZIP_BUDGET_BYTES})`);
      }
      this.emitFile({ type: 'asset', fileName: CHAT_PATH.slice(1), source: code });
    },
  };
}
