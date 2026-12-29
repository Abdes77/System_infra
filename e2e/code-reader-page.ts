// Builds the page of `e2e/fixtures/code-reader/` as the client is built, and serves it with the
// headers of the hosted client. No app holds this page: it exists only while
// `e2e/code-reader.spec.ts` runs, below `.tmp/code-reader-page/`.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { extname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tailwind } from '../apps/client/tailwind.ts';
import type { Pixels } from '../packages/ui/test/code-reader/support/pictures.ts';
import { headersFor } from '../tools/build/app-headers.mjs';

const root = join(import.meta.dirname, '..');
const client = join(root, 'apps', 'client');
const locales = join(root, 'packages', 'i18n', 'locales');
/** Everything a run writes. */
export const FOLDER = join(root, '.tmp', 'code-reader-page');
const SITE = join(FOLDER, 'site');

/** What a plugin of Vite has of it here: the types of Vite are not installed at the root. */
interface Resolver {
  resolve(id: string, importer: string, options: { skipSelf: boolean }): Promise<unknown>;
}

/** The files of the built page, by their paths on the server. */
export type Site = Map<string, Buffer>;

export async function buildPage(): Promise<Site> {
  rmSync(FOLDER, { recursive: true, force: true });
  // The packages of the client and of `@erp/ui` are not installed at the root.
  const vitePath = createRequire(join(client, 'package.json')).resolve('vite');
  const { build } = await import(pathToFileURL(vitePath).href);
  await build({
    configFile: false,
    envDir: false,
    root: join(import.meta.dirname, 'fixtures', 'code-reader'),
    // A failed build throws; the warnings are of packages and their "use client".
    logLevel: 'error',
    // Whatever the process of the test runs as.
    define: { 'process.env.NODE_ENV': JSON.stringify('production') },
    plugins: [
      tailwind(),
      {
        name: 'packages-of-the-client',
        enforce: 'pre',
        resolveId(this: Resolver, id: string, importer?: string) {
          if (!importer?.startsWith(import.meta.dirname) || /^[./]/.test(id)) return null;
          return this.resolve(id, join(client, 'src', 'main.tsx'), { skipSelf: true });
        },
      },
    ],
    build: { target: 'es2023', outDir: SITE, emptyOutDir: true },
  });
  const files = readdirSync(SITE, { recursive: true, withFileTypes: true });
  return new Map(
    files
      .filter((file) => file.isFile())
      .map((file) => join(file.parentPath, file.name))
      .map((file) => [file.slice(SITE.length).replaceAll('\\', '/'), readFileSync(file)]),
  );
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
};

/** The headers of the hosted client, but for the one that ties a host to https. */
export function hostedHeaders(path: string): Record<string, string> {
  const { 'Strict-Transport-Security': _https, ...headers } = headersFor('client', path);
  return headers;
}

/** The Permissions-Policy of the hosted client, with another list of who may use the camera. */
export function policyWithCamera(list: string): string {
  const policy = hostedHeaders('/')['Permissions-Policy'] ?? '';
  if (!/\bcamera=/.test(policy)) throw new Error('the hosted client says nothing of the camera');
  return policy.replace(/\bcamera=(\([^)]*\)|\*)/, `camera=${list}`);
}

/**
 * The film a camera of Chromium plays (`--use-file-for-fake-video-capture`), ten pictures a second.
 * The pictures are grey, so both colours stand in their middle.
 */
export function filmOf(pictures: readonly Pixels[]): Buffer {
  const { width, height } = pictures[0] as Pixels;
  const colours = Buffer.alloc((width * height) / 2, 128);
  const shown = pictures.flatMap(({ data }) => {
    const light = Uint8Array.from({ length: width * height }, (_, i) => data[i * 4] ?? 0);
    return [Buffer.from('FRAME\n'), light, colours];
  });
  const head = `YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`;
  return Buffer.concat([Buffer.from(head), ...shown]);
}

export interface Served {
  origin: string;
  /** The paths that were asked for, in their order. */
  asked: string[];
  close(): Promise<void>;
}

/** Serves the page at `/` and the catalogs. `localhost` is a secure address for the browser. */
export async function servePage(site: Site): Promise<Served> {
  const asked: string[] = [];
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?', 1)[0] ?? '/';
    asked.push(path);
    const lang = /^\/locales\/([A-Za-z-]+)\.json$/.exec(path)?.[1];
    const name = path === '/' ? '/index.html' : path;
    const locale = join(locales, `${lang}.json`);
    // i18next asks for the plain language too (`ar` for `ar-XB`), which is not there.
    const body = existsSync(locale) ? readFileSync(locale) : site.get(name);
    const type = TYPES[extname(name)] ?? 'application/octet-stream';
    res.writeHead(body ? 200 : 404, { ...hostedHeaders(path), 'Content-Type': type });
    res.end(body);
  });
  await new Promise<void>((ready) => server.listen(0, 'localhost', ready));
  return {
    origin: `http://localhost:${(server.address() as AddressInfo).port}`,
    asked,
    close: () =>
      new Promise((closed) => {
        server.close(() => closed());
        server.closeAllConnections();
      }),
  };
}
