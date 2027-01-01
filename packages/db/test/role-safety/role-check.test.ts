// One look at a role (`unsafeReason`) and its connection: a server that is slow to close takes nothing
// from the answer, and a look whose check is over already opens nothing. The server is a door to the
// local database.
import { connect, createServer, type Server, type Socket } from 'node:net';
import { afterAll, describe, expect, it } from 'vitest';
import { unsafeReason } from '../../src/role-check.ts';
import { unsafeDbEnv } from '../../src/testing.ts';

const open = new Set<Socket>();
const servers: Server[] = [];
afterAll(() => {
  for (const socket of open) socket.destroy();
  for (const server of servers) server.close();
});

/** A door to the platform's database as the table owner that keeps the client's goodbye to itself. */
async function slowToClose(): Promise<{ url: string; taken: () => number }> {
  const url = new URL(unsafeDbEnv('owner').CLIENT_PLATFORM_DATABASE_URL ?? '');
  const real = { port: Number(url.port || 5432), host: url.hostname };
  let taken = 0;
  const door = createServer({ allowHalfOpen: true }, (from) => {
    taken += 1;
    const to = connect(real.port, real.host);
    for (const socket of [from, to]) open.add(socket.on('error', () => {}));
    from.on('data', (data) => {
      // The message Terminate.
      if (data[0] !== 0x58) to.write(data);
    });
    to.pipe(from, { end: false });
  });
  await new Promise<void>((resolve) => door.listen(0, '127.0.0.1', resolve));
  servers.push(door);
  url.hostname = '127.0.0.1';
  url.port = String((door.address() as { port: number }).port);
  return { url: url.toString(), taken: () => taken };
}

describe('one look at a role', () => {
  it('answers although its connection is slow to close', async () => {
    const door = await slowToClose();
    const started = performance.now();
    expect(await unsafeReason(door.url, 'client')).toBe('owns-tenant-table');
    // Below the half second the check leaves to those that are still at it (`LAST_WORD_MS`), with
    // the time of the look itself.
    expect(performance.now() - started).toBeLessThan(2_000);
  });

  it('opens nothing once the check is over', async () => {
    const door = await slowToClose();
    const over = AbortSignal.abort();
    await expect(unsafeReason(door.url, 'client', 1_000, over)).rejects.toThrow('was over');
    expect(door.taken()).toBe(0);
  });
});
