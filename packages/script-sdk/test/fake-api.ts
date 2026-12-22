// A fake of the platform's API for the script runtime's tests (design part 19, T19A): a
// `node:http` server on 127.0.0.1 (a random port) that records every request (method, path,
// headers, JSON body) and answers per path from a table the test sets. Nothing leaves the
// machine. The later steps of the track (entries, the local stand-in, the platform side) reuse it.
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeApiRequest {
  method: string;
  /** The path with its query, for example `/records/list`. */
  path: string;
  headers: IncomingHttpHeaders;
  /** The parsed JSON body; the raw text when it is not JSON; undefined when there was none. */
  body: unknown;
}

export interface FakeApiAnswer {
  /** Default 200. */
  status?: number;
  /** Sent as JSON; nothing is sent when both `json` and `text` are undefined. */
  json?: unknown;
  /** Sent as it is, in place of `json`. */
  text?: string;
  /** Extra headers, for example `location` of a redirect. */
  headers?: Record<string, string>;
  /** Waits this long before answering. */
  delayMs?: number;
}

export type FakeApiRoute = FakeApiAnswer | ((request: FakeApiRequest) => FakeApiAnswer);

export interface FakeApi {
  /** `http://127.0.0.1:<port>`. */
  baseUrl: string;
  port: number;
  /** Every request seen, in order. */
  requests: FakeApiRequest[];
  /** Sets the answer for a path (without query). A path not in the table answers 404 NOT_FOUND. */
  route(path: string, answer: FakeApiRoute): void;
  /** Empties the table and the request list. */
  reset(): void;
  close(): Promise<void>;
}

const NOT_FOUND: FakeApiAnswer = {
  status: 404,
  json: { code: 'NOT_FOUND', message: 'no such path on the fake API' },
};

export async function startFakeApi(): Promise<FakeApi> {
  const requests: FakeApiRequest[] = [];
  const table = new Map<string, FakeApiRoute>();
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      let body: unknown;
      if (text !== '') {
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      }
      const path = req.url ?? '';
      const request: FakeApiRequest = {
        method: req.method ?? '',
        path,
        headers: req.headers,
        body,
      };
      requests.push(request);
      const route = table.get(path.split('?')[0] ?? '') ?? NOT_FOUND;
      const answer = typeof route === 'function' ? route(request) : route;
      const send = () => {
        const payload =
          answer.text ?? (answer.json === undefined ? '' : JSON.stringify(answer.json));
        res.writeHead(answer.status ?? 200, {
          ...(answer.text === undefined ? { 'content-type': 'application/json' } : {}),
          ...answer.headers,
        });
        res.end(payload);
      };
      if (answer.delayMs) setTimeout(send, answer.delayMs);
      else send();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    port,
    requests,
    route(path, answer) {
      table.set(path, answer);
    },
    reset() {
      table.clear();
      requests.length = 0;
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections();
        server.close((e) => (e ? reject(e) : resolve()));
      }),
  };
}
