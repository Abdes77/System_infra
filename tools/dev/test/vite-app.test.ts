// The development server leaves CORS to the API (TUI18S01): a preflight from another site reaches
// the API behind the `/api` proxy and its answer comes back unchanged. A tiny HTTP server stands
// for the API; Vite runs with the options of tools/dev/vite-app.mjs, on an empty folder.
import { mkdtempSync, rmSync } from 'node:fs';
import {
  createServer as createHttpServer,
  type IncomingHttpHeaders,
  request,
  type Server,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { serverOptions, viteOf } from '../vite-app.mjs';

const SITE = 'https://www.shop.example';
const HOST = 'acme.ws.localhost:3000';
const PATH = '/api/inbox/widget/session';

/** What the stand-in API answers to a preflight: values Vite's own CORS would never give. */
const API_STATUS = 299;
const API_HEADERS = {
  'access-control-allow-origin': SITE,
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'access-control-allow-headers': 'authorization,content-type',
  'access-control-max-age': '601',
  vary: 'Origin, X-Stand-In',
  'x-stand-in': 'the API',
};

interface Seen {
  method: string | undefined;
  url: string | undefined;
  host: string | undefined;
  origin: string | undefined;
}

let api: Server;
let apiPort: number;
let dir: string;
let seen: Seen[] = [];

const portOf = (server: Server): number => (server.address() as AddressInfo).port;
const listen = (server: Server): Promise<void> =>
  new Promise((done, failed) => {
    server.once('error', failed);
    server.listen(0, '127.0.0.1', () => done());
  });
const close = (server: Server): Promise<void> => new Promise((done) => server.close(() => done()));

/** A port nothing listens on now (the development server insists on the port it is given). */
async function freePort(): Promise<number> {
  const probe = createHttpServer();
  await listen(probe);
  const port = portOf(probe);
  await close(probe);
  return port;
}

/** The preflight a browser sends for the chat's call, with the workspace's host. */
function preflight(port: number): Promise<{ status: number; headers: IncomingHttpHeaders }> {
  return new Promise((done, failed) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        path: PATH,
        method: 'OPTIONS',
        agent: false,
        headers: {
          host: HOST,
          origin: SITE,
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'content-type',
        },
      },
      (res) => {
        res.resume();
        res.on('error', failed);
        res.on('end', () => done({ status: res.statusCode ?? 0, headers: res.headers }));
      },
    );
    req.on('error', failed);
    req.end();
  });
}

/** Runs `use` against a Vite server with the options of the local stack, `change` laid over them. */
async function withVite<T>(change: object, use: (port: number) => Promise<T>): Promise<T> {
  const { createServer } = await viteOf('client');
  const port = await freePort();
  const server = await createServer({
    root: dir,
    configFile: false,
    logLevel: 'silent',
    server: { ...serverOptions(port, apiPort), ...change },
  });
  try {
    await server.listen();
    return await use(port);
  } finally {
    await server.close();
  }
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'vite-app-'));
  api = createHttpServer((req, res) => {
    const { host, origin } = req.headers;
    seen.push({ method: req.method, url: req.url, host, origin });
    res.writeHead(API_STATUS, API_HEADERS).end();
  });
  await listen(api);
  apiPort = portOf(api);
});
afterAll(async () => {
  await close(api);
  rmSync(dir, { recursive: true, force: true });
});
beforeEach(() => {
  seen = [];
});

describe('the development server of the local stack', () => {
  it("hands a preflight from another site to the API and gives the API's own answer", async () => {
    const answer = await withVite({}, preflight);
    expect(seen).toEqual([{ method: 'OPTIONS', url: PATH, host: HOST, origin: SITE }]);
    expect(answer.status).toBe(API_STATUS);
    expect(answer.headers).toMatchObject(API_HEADERS);
    const cors = Object.keys(answer.headers).filter((name) => name.startsWith('access-control-'));
    expect(cors.sort()).toEqual(
      Object.keys(API_HEADERS)
        .filter((name) => name.startsWith('access-control-'))
        .sort(),
    );
  });

  it("needs that option: with Vite's own CORS the preflight never arrives", async () => {
    const answer = await withVite({ cors: undefined }, preflight);
    expect(seen).toEqual([]);
    expect(answer.status).not.toBe(API_STATUS);
    expect(answer.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('keeps the address, the port and the proxy the stack relies on', () => {
    expect(serverOptions('3000', '3100')).toEqual({
      host: '0.0.0.0',
      port: 3000,
      strictPort: true,
      cors: false,
      proxy: { '/api': { target: 'http://127.0.0.1:3100', changeOrigin: false } },
    });
  });
});
