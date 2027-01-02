// A process of its own that sends one booking to the real app and kills itself with SIGKILL on the way
// (kill.test.ts; started by ./book-runner.ts). Nothing of the product knows of it: the process watches
// what it is about to send to the database, and is dead before the statement leaves it. So what was
// committed before stays, and a change that was open is rolled back by the database.
import { Socket } from 'node:net';
import { createSiteApp } from '../../../src/sites/app.ts';
import { bookingRoutes } from '../../../src/sites/booking/routes.ts';
import { registerSites } from '../../../src/sites/register.ts';
import { env } from '../door/support.ts';
import type { Order, Seam } from './book-runner.ts';
import { sendTo } from './support.ts';

/**
 * Two texts for each place: once the first was sent, the process dies before the second is. The name of an
 * action goes out with the audit row, just before its change is committed.
 */
const PLACES: Record<Seam, readonly [RegExp, RegExp]> = {
  'in the change of the entry': [/insert into tenant\.site_entries/, /site\.booking\.sent/],
  'after the entry': [/site\.entry\.stored/, /tenant\.schedule_offers/],
  'after the time is held': [/insert into tenant\.schedule_holds/, /record\.create/],
  'after the record': [/record\.create/, /schedule\.confirm/],
  'after the booking': [/schedule\.confirm/, /tenant\.site_entries/],
  'in the last change': [/insert into tenant\.site_outcomes/, /site\.booking\.finished/],
  // The answer is ready, and nobody gets it.
  'after the last change': [/site\.booking\.finished/, /^$/],
};

const dead = () => process.kill(process.pid, 'SIGKILL');

process.on('message', async ({ host, fields, cookie, ip, killAt }: Order) => {
  const [before, at] = PLACES[killAt];
  let passed = false;
  const write = Socket.prototype.write;
  Socket.prototype.write = function (this: Socket, ...args: Parameters<Socket['write']>) {
    const text = Buffer.from(args[0] as Uint8Array).toString('latin1');
    if (passed && at.test(text)) {
      dead();
      // The signal ends the process before this is over: not one statement more.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
    }
    if (before.test(text)) passed = true;
    return write.apply(this, args);
  } as Socket['write'];
  registerSites();
  const app = createSiteApp({ routes: bookingRoutes({ door: { env } }) });
  const answer = await sendTo(app, { host }, '/_s/book', fields, { cookie, ip });
  const text = await answer.text();
  if (killAt === 'after the last change' && text.includes('"state":"booked"')) dead();
  else console.log(answer.status, text, passed);
  process.exit(1);
});
