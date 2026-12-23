// A relay to the platform database of the tests, for the sign-in cases of the two
// `service-unavailable` files (TS7AS11a): it passes everything on, the host stage included, until a
// statement answers `fenced`; that connection then ends with a FATAL 57P01, as a connection
// `pg_terminate_backend` ends. So the failure hits the sign-in library and nothing before it.
import { connect, createServer, type Socket } from 'node:net';
import { dbUrlEnv, withConn } from '@erp/db/testing';

/** The protocol's message of a FATAL error of `sqlstate`. */
export function fatalMessage(sqlstate: string): Buffer {
  const fields = Buffer.from(`SFATAL\0VFATAL\0C${sqlstate}\0Mthe database is fenced\0\0`, 'utf8');
  const head = Buffer.alloc(5);
  head.write('E', 0, 'ascii');
  head.writeInt32BE(fields.length + 4, 1);
  return Buffer.concat([head, fields]);
}

export interface FencingRelay {
  /** The variable that points the role's platform URL at the relay, for `vi.stubEnv`. */
  env: Record<string, string>;
  /** How many connections it ended. */
  ended(): number;
  stop(): Promise<void>;
}

/**
 * Starts a relay for `role`. `fenced(text, begun)` is asked for what the driver sends: `begun` says
 * whether a transaction was started on that connection before.
 */
export async function fencingRelay(
  role: 'client' | 'admin',
  fenced: (text: string, begun: boolean) => boolean,
): Promise<FencingRelay> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query('select current_database() as name'),
  );
  const [[variable, address]] = Object.entries(
    dbUrlEnv('platform', { database: String(row?.name) }, role),
  ) as [[string, string]];
  const url = new URL(address);
  const target = { port: Number(url.port || 5432), host: url.hostname };
  const open = new Set<Socket>();
  let ended = 0;
  const server = createServer((socket) => {
    const upstream = connect(target);
    let begun = false;
    open.add(socket);
    socket.on('error', () => upstream.destroy());
    upstream.on('error', () => socket.destroy());
    socket.on('close', () => {
      open.delete(socket);
      upstream.destroy();
    });
    upstream.pipe(socket);
    socket.on('data', (chunk: Buffer) => {
      const text = chunk.toString('latin1');
      if (fenced(text, begun)) {
        ended += 1;
        upstream.unpipe(socket);
        upstream.destroy();
        socket.end(fatalMessage('57P01'));
        return;
      }
      if (/\bbegin\b/i.test(text)) begun = true;
      upstream.write(chunk);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  url.hostname = '127.0.0.1';
  url.port = String(port);
  return {
    env: { [variable]: url.toString() },
    ended: () => ended,
    stop: () =>
      new Promise<void>((resolve) => {
        for (const socket of open) socket.destroy();
        server.close(() => resolve());
      }),
  };
}
