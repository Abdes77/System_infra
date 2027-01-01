// A commit whose answer never comes: the one failure after which nobody knows whether it was written.
import { connect, createServer, type Socket } from 'node:net';
import { onTestFinished } from 'vitest';

/**
 * A way for the clients of this process to the tenant database, for the rest of the case: `env` leads
 * there. Once `lose` was called, the next commit reaches the server and is made, but its answer does not
 * come back: the connection is reset. Every other connection, and every later one, works.
 */
export async function lostCommit(): Promise<{
  env: Record<string, string>;
  lose(): void;
  lost(): number;
}> {
  const url = new URL(process.env.CLIENT_TENANT_DATABASE_URL as string);
  // Kept before the URL is turned to this server, or it would connect to itself.
  const [host, port] = [url.hostname, Number(url.port || 5432)];
  const sockets = new Set<Socket>();
  let armed = false;
  let lost = 0;
  const server = createServer((client) => {
    const upstream = connect(port, host);
    let committing = false;
    for (const socket of [client, upstream]) {
      sockets.add(socket);
      socket.setNoDelay(true);
      socket.on('error', () => {});
    }
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
    client.on('data', (data) => {
      if (armed && data.toString('latin1').includes('commit\0')) {
        armed = false;
        committing = true;
      }
      upstream.write(data);
    });
    upstream.on('data', (data) => {
      if (!committing) {
        client.write(data);
        return;
      }
      lost += 1;
      client.resetAndDestroy();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(async () => {
    for (const socket of sockets) socket.destroy();
    await new Promise((resolve) => server.close(resolve));
  });
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as { port: number }).port);
  return {
    env: { CLIENT_TENANT_DATABASE_URL: url.toString() },
    lose: () => {
      armed = true;
    },
    lost: () => lost,
  };
}
