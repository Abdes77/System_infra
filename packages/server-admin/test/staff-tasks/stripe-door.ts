// The stand-in for Stripe behind a door (T12HS08c): the product asks the door, which hands each call on and
// its answer back, and a test may hold a call before it is handed on. So Stripe is slow, or a runner dies
// while its call is on the way, without a change of the product or of the stand-in.
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';

async function bodyOf(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

export interface StripeDoor {
  url: string;
  /** Each call handed on, as `POST /v1/credit_notes`. */
  calls: string[];
  /** Runs before a call is handed on; null: nothing is held. */
  before: ((call: string) => Promise<unknown>) | null;
  close(): Promise<void>;
}

export async function startStripeDoor(target: string): Promise<StripeDoor> {
  const server = createServer(async (req, res) => {
    const { method = 'GET', url = '/' } = req;
    const body = await bodyOf(req);
    const call = `${method} ${url.split('?')[0]}`;
    await door.before?.(call);
    door.calls.push(call);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) {
      if (!['host', 'connection', 'content-length'].includes(name))
        headers.set(name, String(value));
    }
    const answer = await fetch(`${target}${url}`, {
      method,
      headers,
      ...(body.length > 0 ? { body: new Uint8Array(body) } : {}),
    });
    const text = await answer.text();
    // Whoever asked may be gone by now.
    if (res.destroyed) return;
    res.writeHead(answer.status, {
      'content-type': answer.headers.get('content-type') ?? 'application/json',
    });
    res.end(text);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const door: StripeDoor = {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    calls: [],
    before: null,
    close: () =>
      new Promise((done) => {
        server.closeAllConnections();
        server.close(() => done());
      }),
  };
  return door;
}
