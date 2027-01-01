// The process under test of health.test.ts: apps/site as it is started, on a free port, which it tells
// the test beside it. `{ count: key }` counts a stranger through the door in this process, as an
// endpoint does that takes a sending, and answers how that ended.
import type { AddressInfo } from 'node:net';
import { start } from '../../../../apps/site/server/index.ts';
import { countDoor } from '../../src/sites/door/index.ts';

const server = await start(0);
const tell = () => process.send?.({ port: (server.address() as AddressInfo).port });
if (server.listening) tell();
else server.once('listening', tell);

process.on('message', ({ count }: { count: string }) => {
  const from = performance.now();
  const done = (how: string) => process.send?.({ count, how, ms: performance.now() - from });
  countDoor(count, { window: 3600, max: 1000 }).then(
    () => done('counted'),
    (error: Error) => done(error.name),
  );
});
