// KWS9 (./kws9.mjs), what runs at the pace of the machine: 1,000 sendings by real Chromium against
// a small local server, and 500 by a program that solves the sums. Only the lanes hold them (20 stored from each address).
import { existsSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { type Browser, chromium } from '@playwright/test';
import { build } from 'esbuild';
import {
  type DoorDeps,
  type SiteRef,
  type TicketPlace,
  ticketAnswer,
} from '../../../packages/server/src/sites/door/index.ts';
import { browserUse } from '../../e2e/browser.mjs';
import { type Endpoint, newFetch, respond } from './kws9-door.ts';
import type { planOf } from './kws9-plan.mjs';
import { type RobotResult, sendAll } from './kws9-robot.ts';

type Sender = ReturnType<typeof planOf>['browsers'][number];

/** Runs `work` for each of `list`, `atOnce` at a time. */
async function pooled<T, R>(list: T[], atOnce: number, work: (one: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  const left = [...list.entries()];
  const lane = async (): Promise<void> => {
    for (let next = left.shift(); next; next = left.shift()) out[next[0]] = await work(next[1]);
  };
  await Promise.all(Array.from({ length: atOnce }, lane));
  return out;
}

const joined = (results: RobotResult[]): RobotResult => ({
  answers: results.flatMap(({ answers }) => answers),
  sums: results.flatMap(({ sums }) => sums),
});

/** The program: the page's script in Node, with a ticket and a solved sum for each sending. */
export async function runSolver(options: {
  site: SiteRef;
  /** The name of the endpoint's rule. */
  door: string;
  place: TicketPlace;
  deps: DoorDeps;
  endpoint: Endpoint;
  senders: Sender[];
  atOnce: number;
}): Promise<RobotResult> {
  const { site, door, place, deps, endpoint, senders, atOnce } = options;
  return joined(
    await pooled(senders, atOnce, ({ who, address, count }) =>
      sendAll({ who, count, door, place, fetch: newFetch({ site, deps, endpoint, address }) }),
    ),
  );
}

/** Chromium as the browser tests start it; the reason in place of it when there is none. */
export async function startChromium(): Promise<Browser | string> {
  const use = browserUse();
  const path =
    'launchOptions' in use ? use.launchOptions?.executablePath : chromium.executablePath();
  if (path === undefined || !existsSync(path)) return `no Chromium at ${path}`;
  return chromium.launch({ executablePath: path });
}

const PAGE = (
  place: TicketPlace,
  door: string,
) => `<!doctype html><html lang="en"><title>Contact</title>
<body data-version="${place.versionId}" data-page="${place.pageKey}">
<form id="${place.sectionId}" data-door="${door}" method="post" action="/_s/form"><input name="message"></form>
<script src="/door.js"></script></body></html>`;
const SCRIPT = `import { sendAll } from './kws9-robot.ts';
const { version: versionId, page: pageKey } = document.body.dataset;
const [form] = document.forms;
const place = { versionId, pageKey, sectionId: form.id };
const { door } = form.dataset;
globalThis.sendAll = (who, count) =>
  sendAll({ who, count, door, place, fetch: (input, init) => fetch(input, init) });`;

/** The pages, each address in a browser context of its own and `atOnce` of them at a time. */
export async function runBrowsers(options: {
  browser: Browser;
  /** The site for the server's host, with its endpoint. */
  siteAt: (host: string) => { site: SiteRef; endpoint: Endpoint };
  /** The name of the endpoint's rule. */
  door: string;
  place: TicketPlace;
  deps: DoorDeps;
  senders: Sender[];
  atOnce: number;
}): Promise<RobotResult> {
  const { browser, siteAt, door, place, deps, senders, atOnce } = options;
  const bundle = await build({
    stdin: { contents: SCRIPT, resolveDir: import.meta.dirname, loader: 'ts' },
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
  });
  const script = bundle.outputFiles[0]?.text ?? '';
  let at: ReturnType<typeof siteAt> | undefined;
  const answer = async (request: Request): Promise<Response> => {
    if (at === undefined) throw new Error('not listening yet');
    const { pathname } = new URL(request.url);
    if (pathname === '/_s/form') return respond(await at.endpoint(request));
    if (pathname === '/_s/ticket') return ticketAnswer(request, at.site, deps);
    if (pathname === '/door.js') {
      return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    }
    if (pathname !== '/') return new Response(null, { status: 404 });
    return new Response(PAGE(place, door), {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  };
  let failed: unknown;
  const server = createServer((request, response) => {
    serve(request, response, answer).catch((error) => {
      failed ??= error;
      response.destroy();
    });
  });
  try {
    await new Promise<void>((done, fail) => {
      server.once('error', fail);
      server.listen(0, '127.0.0.1', done);
    });
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    at = siteAt(host);
    const results = await pooled(senders, atOnce, async ({ who, address, count }) => {
      // The header stands for the proxy in front of the server.
      const context = await browser.newContext({
        extraHTTPHeaders: { 'x-forwarded-for': address },
      });
      try {
        const page = await context.newPage();
        await page.goto(`http://${host}/`);
        return await page.evaluate(
          ([name, n]) =>
            (
              globalThis as unknown as { sendAll: (who: string, n: number) => Promise<RobotResult> }
            ).sendAll(name, n),
          [who, count] as [string, number],
        );
      } finally {
        await context.close();
      }
    });
    if (failed) throw failed;
    return joined(results);
  } catch (error) {
    throw failed ?? error;
  } finally {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  }
}

async function serve(
  incoming: IncomingMessage,
  outgoing: ServerResponse,
  answer: (request: Request) => Promise<Response>,
): Promise<void> {
  const chunks: Buffer[] = [];
  for await (const chunk of incoming) chunks.push(chunk);
  const { method = 'GET', headers, url = '/' } = incoming;
  const request = new Request(new URL(url, `http://${headers.host}`), {
    method,
    headers: Object.entries(headers).map(([name, value]) => [name, String(value)]),
    ...(method === 'GET' || method === 'HEAD' ? {} : { body: Buffer.concat(chunks) }),
  } as RequestInit);
  const response = await answer(request);
  outgoing.writeHead(response.status, Object.fromEntries(response.headers));
  outgoing.end(Buffer.from(await response.arrayBuffer()));
}
