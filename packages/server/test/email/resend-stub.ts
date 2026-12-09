// A local stand-in for Resend's API in tests: a `node:http` server on port 0 that records each
// request (method, path with query, headers, JSON body) and answers from a test's handler.
// Nothing leaves the machine.
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface StubRequest {
  method: string;
  /** The path with its query, for example `/domains?limit=100`. */
  path: string;
  headers: IncomingHttpHeaders;
  /** The parsed JSON body; undefined when the request had none. */
  body: unknown;
}

export interface StubAnswer {
  status?: number;
  json?: unknown;
}

export type StubHandler = (request: StubRequest) => StubAnswer;

export interface ResendStub {
  baseUrl: string;
  requests: StubRequest[];
  /** Replaces the handler; the default answers 200 `{}`. */
  answer(handler: StubHandler): void;
  close(): Promise<void>;
}

export async function startResendStub(): Promise<ResendStub> {
  const requests: StubRequest[] = [];
  let handler: StubHandler = () => ({ status: 200, json: {} });
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const request: StubRequest = {
        method: req.method ?? '',
        path: req.url ?? '',
        headers: req.headers,
        body: text === '' ? undefined : JSON.parse(text),
      };
      requests.push(request);
      const answer = handler(request);
      const status = answer.status ?? 200;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(answer.json === undefined ? '' : JSON.stringify(answer.json));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    requests,
    answer(next) {
      handler = next;
    },
    close: () =>
      new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}
