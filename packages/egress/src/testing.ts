// @erp/egress/testing: the only way a test reaches a local HTTPS server through the gate
// (docs/design/part-08.md sections 2.11 and 4.1). Never imported outside test folders.
//
// The certificate under ./testing/ was made once with:
//   openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
//     -keyout key.pem -out cert.pem -days 36500 -subj "/CN=erp-egress-test" \
//     -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
import { readFileSync } from 'node:fs';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { addressClass } from './ranges.ts';
import { type ConnectTarget, createEgress } from './request.ts';
import { createSocketResolver, type SocketTargetResolver } from './socket.ts';
import type { Egress } from './types.ts';

const CERT = readFileSync(new URL('./testing/cert.pem', import.meta.url), 'utf8');
const KEY = readFileSync(new URL('./testing/key.pem', import.meta.url), 'utf8');

/** A fixed answer, or a function asked on each lookup (it may answer differently each time). */
export type TestResolveAnswer = string[] | ((host: string) => string[] | Promise<string[]>);

export interface TestEgressOptions {
  /** Host to addresses; a host missing here does not resolve (`dns_failed`). */
  resolve: Record<string, TestResolveAnswer>;
  /** Loopback addresses that count as public for this instance only. */
  allowAddresses?: string[];
  /** Host to socket target: the checks still see the URL, only the socket goes here. */
  connect?: Record<string, ConnectTarget>;
  blocked?: string[];
  selfDomains?: string[];
}

/**
 * A gate that resolves through `resolve`, trusts the test certificate as its CA and accepts it
 * for any host name. Everything else (checks, pinning, limits, secrets) is the production code.
 */
export function createTestEgress(opts: TestEgressOptions): Egress {
  for (const address of opts.allowAddresses ?? []) {
    if (addressClass(address) !== 'loopback') {
      throw new TypeError(`allowAddresses takes loopback addresses only: ${address}`);
    }
  }
  const answers = new Map<string, TestResolveAnswer>();
  for (const [host, answer] of Object.entries(opts.resolve)) {
    answers.set(host.toLowerCase().replace(/\.$/, ''), answer);
  }
  const connect: Record<string, ConnectTarget> = {};
  for (const [host, target] of Object.entries(opts.connect ?? {})) {
    connect[host.toLowerCase().replace(/\.$/, '')] = target;
  }
  return createEgress({
    blocked: opts.blocked ?? [],
    selfDomains: opts.selfDomains ?? [],
    allowAddresses: opts.allowAddresses ?? [],
    connect,
    resolve: async (host) => {
      const answer = answers.get(host);
      if (answer === undefined) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
      return typeof answer === 'function' ? answer(host) : [...answer];
    },
    tls: { ca: CERT, checkServerIdentity: () => undefined },
  });
}

export interface TestSocketOptions {
  /** Host to addresses; a host missing here does not resolve (`dns_failed`). */
  resolve: Record<string, TestResolveAnswer>;
  /** Loopback addresses that count as public for this instance only. */
  allowAddresses?: string[];
  /** Checked port to the port of a local test server; the checked address is kept. */
  ports?: Record<number, number>;
  blocked?: string[];
  selfDomains?: string[];
}

/**
 * A socket resolver (`resolveSocketTarget` of the gate) that resolves through `resolve`. Every
 * check is the production code; only the lookup, the loopback addresses allowed and the port the
 * socket uses differ. The mail adapter takes it through its own test seam.
 */
export function createTestSocketResolver(opts: TestSocketOptions): SocketTargetResolver {
  for (const address of opts.allowAddresses ?? []) {
    if (addressClass(address) !== 'loopback') {
      throw new TypeError(`allowAddresses takes loopback addresses only: ${address}`);
    }
  }
  const answers = new Map<string, TestResolveAnswer>();
  for (const [host, answer] of Object.entries(opts.resolve)) {
    answers.set(host.toLowerCase().replace(/\.$/, ''), answer);
  }
  return createSocketResolver({
    blocked: opts.blocked ?? [],
    selfDomains: opts.selfDomains ?? [],
    allowAddresses: opts.allowAddresses ?? [],
    ports: opts.ports ?? {},
    resolve: async (host) => {
      const answer = answers.get(host);
      if (answer === undefined) throw Object.assign(new Error('not found'), { code: 'ENOTFOUND' });
      return typeof answer === 'function' ? answer(host) : [...answer];
    },
  });
}

export interface RecordedRequest {
  method: string;
  /** The path as received, without the query. */
  path: string;
  /** The query parameters; the last value wins. */
  query: Record<string, string>;
  /** The request target as received (path and query). */
  url: string;
  /** Lower-case names. */
  headers: Record<string, string>;
  body: string;
}

export type TestReply =
  | { status: number; headers?: Record<string, string>; body?: string | Uint8Array }
  | { hang: true };

export type TestHandler = (req: RecordedRequest) => TestReply | Promise<TestReply>;

export interface TestServer {
  url: string;
  port: number;
  requests: RecordedRequest[];
  /** TCP connections accepted so far: 0 proves no socket reached the server. */
  readonly connections: number;
  close(): Promise<void>;
}

/**
 * An HTTPS server on 127.0.0.1 and a free port with the fixed test certificate. Records every
 * request and counts every connection; `{ hang: true }` never answers (the connection is closed
 * by `close()`).
 */
export async function startTestServer(handler: TestHandler): Promise<TestServer> {
  const requests: RecordedRequest[] = [];
  const server = https.createServer({ key: KEY, cert: CERT }, (req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const target = req.url ?? '/';
      const parsed = new URL(target, 'https://test.invalid');
      const headers: Record<string, string> = {};
      for (const [name, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers[name] = Array.isArray(value) ? value.join(', ') : value;
      }
      const recorded: RecordedRequest = {
        method: req.method ?? '',
        path: target.split('?')[0] ?? '',
        query: Object.fromEntries(parsed.searchParams),
        url: target,
        headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      requests.push(recorded);
      Promise.resolve()
        .then(() => handler(recorded))
        .then(
          (reply) => {
            if ('hang' in reply) return;
            res.writeHead(reply.status, reply.headers ?? {});
            res.end(reply.body ?? '');
          },
          () => {
            res.writeHead(500);
            res.end();
          },
        );
    });
  });
  let connections = 0;
  server.on('connection', () => {
    connections++;
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  return {
    url: `https://127.0.0.1:${port}`,
    port,
    requests,
    get connections() {
      return connections;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
