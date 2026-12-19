// A fake of the script dispatch Worker and of Cloudflare's API for the Cloudflare adapter's tests
// (design part 19, section 8). A `node:http` server on 127.0.0.1 that records every request,
// checks the `x-erp-dispatch` header of every request to `/run` with `verifyWebhookSignature` of
// packages/server/src/workflows/hook-signature.ts (the oracle: the scheme the platform's
// incoming-call signatures are verified with), and answers what the test set with `answer`.
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  type SignatureCheck,
  verifyWebhookSignature,
} from '../../server/src/workflows/hook-signature.ts';

export interface RecordedRequest {
  method: string;
  /** Path and query, as sent. */
  path: string;
  headers: IncomingHttpHeaders;
  body: Buffer;
  text: string;
  /** For a request to `/run`: the oracle's verdict on its `x-erp-dispatch` header. */
  signature?: SignatureCheck;
  /** The body parsed as multipart form data (a deploy's upload). */
  form(): Promise<FormData>;
}

export interface FakeAnswer {
  status: number;
  /** A string is sent as is, anything else as JSON. */
  body?: unknown;
  headers?: Record<string, string>;
  /** Wait this long before answering. */
  delayMs?: number;
  /** Drop the connection without an answer. */
  destroy?: boolean;
}

export type Handler = (req: RecordedRequest) => FakeAnswer | Promise<FakeAnswer>;

export interface FakeDispatch {
  /** `http://127.0.0.1:<port>`. */
  url: string;
  requests: RecordedRequest[];
  /** Sets how the next requests are answered. */
  answer(handler: Handler): void;
  /** Checks a recorded request's `x-erp-dispatch` header against `body` with the oracle. */
  verify(req: RecordedRequest, body?: string): SignatureCheck;
  close(): Promise<void>;
}

const DEFAULT_HANDLER: Handler = () => ({ status: 200, body: { success: true, result: {} } });

/** Starts a fake; `secret` is the dispatch secret the oracle checks `/run` requests with. */
export async function startFakeDispatch(secret: string): Promise<FakeDispatch> {
  const requests: RecordedRequest[] = [];
  let handler: Handler = DEFAULT_HANDLER;

  const header = (headers: IncomingHttpHeaders): string | null => {
    const value = headers['x-erp-dispatch'];
    return typeof value === 'string' ? value : null;
  };

  const server: Server = createServer((incoming, outgoing) => {
    const chunks: Buffer[] = [];
    incoming.on('data', (c: Buffer) => chunks.push(c));
    incoming.on('end', async () => {
      const body = Buffer.concat(chunks);
      const text = body.toString('utf8');
      const path = incoming.url ?? '/';
      const headers = incoming.headers;
      const recorded: RecordedRequest = {
        method: incoming.method ?? '',
        path,
        headers,
        body,
        text,
        form: () =>
          new Request('http://fake.invalid/', {
            method: 'POST',
            headers: { 'content-type': String(headers['content-type'] ?? '') },
            body,
          }).formData(),
      };
      if (path === '/run' || path.endsWith('/run')) {
        recorded.signature = verifyWebhookSignature(secret, header(headers), text, new Date());
      }
      requests.push(recorded);
      let answer: FakeAnswer;
      try {
        answer = await handler(recorded);
      } catch {
        answer = { status: 599, body: 'the test handler threw' };
      }
      if (answer.delayMs) await new Promise((r) => setTimeout(r, answer.delayMs));
      if (answer.destroy) {
        incoming.socket.destroy();
        return;
      }
      if (outgoing.destroyed) return;
      const payload =
        answer.body === undefined
          ? ''
          : typeof answer.body === 'string'
            ? answer.body
            : JSON.stringify(answer.body);
      outgoing.writeHead(answer.status, {
        'content-type': typeof answer.body === 'string' ? 'text/plain' : 'application/json',
        ...answer.headers,
      });
      outgoing.end(payload);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    answer(next) {
      handler = next;
    },
    verify(req, body) {
      return verifyWebhookSignature(secret, header(req.headers), body ?? req.text, new Date());
    },
    close() {
      server.closeAllConnections();
      return new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
