// A server process for shutdown.test.ts. On the message `{ block: <file> }` it says `blocked` and
// holds its event loop until that file exists: whatever the test sends meanwhile (connections,
// requests, SIGTERM) has arrived in the kernel, and the process has read none of it.
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { stopOnSignals } from '../../../src/shutdown.ts';

const server = createServer((_req, res) => {
  res.end('ok');
});
server.listen(0, '127.0.0.1', () => {
  process.send?.({ port: (server.address() as AddressInfo).port });
});
// The work kept back until the answers have left: the process must not end before it is done.
stopOnSignals(
  server,
  () => new Promise((resolve) => process.send?.('last work done', () => resolve())),
);

process.on('message', (message: { block: string }) => {
  process.send?.('blocked', () => {
    while (!existsSync(message.block));
  });
});
