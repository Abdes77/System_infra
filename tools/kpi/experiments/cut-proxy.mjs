// A way to the database that can be cut: a relay on a port of this machine that drops every connection at once and
// refuses new ones until it is opened again, as a server that is gone does.
import { once } from 'node:events';
import { connect, createServer } from 'node:net';

/** Relays to `target` (`{ host, port }`). `cut` answers how many connections it dropped. */
export async function cutProxy(target) {
  const sockets = new Set();
  const open = (port) => {
    const server = createServer((client) => {
      const upstream = connect(target);
      for (const [socket, other] of [
        [client, upstream],
        [upstream, client],
      ]) {
        sockets.add(socket);
        // Statements and answers are small: nothing waits for more.
        socket.setNoDelay(true);
        socket.on('error', () => {});
        socket.on('close', () => {
          sockets.delete(socket);
          other.destroy();
        });
        socket.pipe(other);
      }
    });
    server.listen(port, '127.0.0.1');
    return once(server, 'listening').then(() => server);
  };
  let server = await open(0);
  const { port } = server.address();
  return {
    port,
    async cut() {
      const closed = once(server, 'close');
      server.close();
      // Each connection has two sockets.
      const dropped = sockets.size / 2;
      for (const socket of sockets) socket.resetAndDestroy();
      await closed;
      return dropped;
    },
    async restore() {
      server = await open(port);
    },
    async end() {
      server.close();
      for (const socket of sockets) socket.destroy();
    },
  };
}
