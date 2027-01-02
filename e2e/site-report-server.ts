// The site app of `site-report.ts` in a process of its own: the real app with the real routes of
// "Report this site", but with the door's counters and clock in the hands of the test, for the one
// of the stack counts ten reports an hour for an address and takes none pressed within a second.
// What the door does with a request stands in its header `x-stand`; the app never reads that one.
// Started with tsx, because Playwright compiles JSX for itself and the pages are React.
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createSiteApp } from '../packages/server/src/sites/app.ts';
import { DoorUnavailable } from '../packages/server/src/sites/door/index.ts';
import { reportRoutes } from '../packages/server/src/sites/report.ts';
import { siteRoutes } from '../packages/server/src/sites/routes.ts';
import { fakeCounts, KEY } from '../packages/server/test/sites/door/support.ts';
import { madeAssets } from '../packages/server/test/sites/serve-support.ts';

export interface Stand {
  /** The address of the visitor: the door remembers each. */
  sender: string;
  /** What the counters do: count, say that it is enough, or not answer. */
  counters: 'count' | 'enough' | 'nothing';
  /** The clock stands still when a ticket is to be too young. */
  clockGoes: boolean;
  /** Without the signing key the door is closed. */
  key: boolean;
}

let stand: Stand = { sender: '203.0.113.50', counters: 'count', clockGoes: true, key: true };
let ahead = 0;
const now = (): number => {
  if (stand.clockGoes) ahead += 3_000;
  return Date.now() + ahead;
};
const memory = fakeCounts(Date.now);
const app = createSiteApp({
  routes: [
    ...siteRoutes({ assets: () => madeAssets('0') }),
    ...reportRoutes({
      now,
      count: async (key, rule) => {
        if (stand.counters === 'nothing') throw new DoorUnavailable('a test');
        const counted = await memory.count(key, rule);
        return stand.counters === 'enough'
          ? { ...counted, allowed: false, retryAfter: 3_600 }
          : counted;
      },
    }),
  ],
  assets: madeAssets('0'),
});

const server = createServer((request, response) => {
  const chunks: Buffer[] = [];
  request.on('data', (chunk: Buffer) => chunks.push(chunk));
  request.on('end', async () => {
    const { method = 'GET', url, headers } = request;
    const { 'x-stand': asked, ...sent } = headers as Record<string, string>;
    if (asked) stand = JSON.parse(asked) as Stand;
    process.env.SITES_SIGNING_KEY = stand.key ? KEY : '';
    const answer = await app.fetch(
      new Request(`http://${headers.host}${url}`, {
        method,
        headers: { ...sent, 'x-forwarded-for': stand.sender },
        ...(method === 'POST' && { body: Buffer.concat(chunks) }),
      }),
    );
    response.writeHead(answer.status, Object.fromEntries(answer.headers));
    response.end(Buffer.from(await answer.arrayBuffer()));
  });
});
server.listen(0, '127.0.0.1', () => {
  const { port } = server.address() as AddressInfo;
  process.env.SITES_DOMAIN = `sites.localhost:${port}`;
  process.send?.(port);
});
// The test is over, also when it died.
process.on('disconnect', () => process.exit(0));
