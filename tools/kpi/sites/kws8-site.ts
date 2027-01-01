// The process of the websites in KWS8 (./kws8.mjs): the app and the routes of `apps/site` on a port
// of its own, with its limits of the database. Beside them only: the visitors of the run, the seams
// at which it dies or waits, and a clock that a request may set ahead or back (`CLOCK_HEADER`, in
// milliseconds), so that nobody waits the two seconds a ticket has to be old.
//
// Its seams, in the order a sending passes them:
//   read     the door has let it through and its visitor is read; nothing is written
//   change   inside the change, which has claimed the command; the entry is not written
//   row, commit   in the database (./kws8-database.ts)
//   answer   it is committed and the answer is made, and not a byte of it has left
import { AsyncLocalStorage } from 'node:async_hooks';
import type { AddressInfo } from 'node:net';
import { setDbLimits } from '../../../packages/db/src/index.ts';
import { createAdaptorServer } from '../../../packages/server/node_modules/@hono/node-server';
import { createSiteApp } from '../../../packages/server/src/sites/app.ts';
import { formRoutes } from '../../../packages/server/src/sites/entries/form.ts';
import { siteEntry } from '../../../packages/server/src/sites/health.ts';
import { siteRoutes } from '../../../packages/server/src/sites/routes.ts';
import { at, listen, say } from './kws8-seams.ts';
import { useVisitors } from './kws8-visitors.ts';

const CLOCK_HEADER = 'x-kws8-clock';

// As apps/site/server/index.ts.
setDbLimits({ tenantConnections: 3, platformConnections: 2, statementMs: 2_000 });
useVisitors({ read: (visitorId) => at('read', visitorId), now: () => at('change') });

const clock = new AsyncLocalStorage<number>();
const door = { now: () => Date.now() + (clock.getStore() ?? 0) };
const app = createSiteApp({ routes: [...siteRoutes({ door }), ...formRoutes({ door })] });
const entry = siteEntry(app);

/** Whether this answer says "sent". */
const saysSent = (request: Request, answer: Response): boolean =>
  request.method === 'POST' &&
  (answer.status === 303 || (answer.status === 200 && !answer.headers.has('x-door'))) &&
  !(answer.headers.get('content-type') ?? '').startsWith('text/html');

const server = createAdaptorServer({
  fetch: (request: Request) =>
    clock.run(Number(request.headers.get(CLOCK_HEADER) ?? 0), async () => {
      const answer = await entry(request);
      if (saysSent(request, answer)) await at('answer');
      return answer;
    }),
});
listen();
server.listen(0, '127.0.0.1', () => {
  say({ ready: true, port: (server.address() as AddressInfo).port });
});
