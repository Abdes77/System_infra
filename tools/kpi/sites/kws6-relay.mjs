// KWS6 (./kws6.mjs): the way from the app to the database, which can be cut. So the database is gone
// for the app alone, and nobody else on this PostgreSQL server notices.
import { once } from 'node:events';
import { connect, createServer } from 'node:net';

/**
 * A port of 127.0.0.1 that leads to `to` (`{ host, port }`). `cut()` ends every connection and
 * refuses new ones, as a server does that is down, until `mend()`.
 */
export async function startRelay(defer, to) {
  const open = new Set();
  const server = createServer((near) => {
    const far = connect(to);
    for (const [one, other] of [
      [near, far],
      [far, near],
    ]) {
      open.add(one);
      one.setNoDelay(true);
      one.on('error', () => other.destroy());
      one.once('close', () => {
        open.delete(one);
        other.destroy();
      });
      one.pipe(other);
    }
  });
  const listen = async (port) => {
    server.listen(port, '127.0.0.1');
    await once(server, 'listening');
  };
  const cut = async () => {
    if (!server.listening) return;
    const closed = once(server, 'close');
    server.close();
    for (const socket of open) socket.destroy();
    await closed;
  };
  defer(cut);
  await listen(0);
  const { port } = server.address();
  return { host: '127.0.0.1', port, cut, mend: () => listen(port) };
}
