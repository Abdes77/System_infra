// The list of staff in KWS23 (./kws23.mjs): `node --import tsx tools/kpi/sites/kws23-list.ts` with an
// IPC channel, its environment pointed at a database of 10,000 websites that nobody has read since it
// was copied. It waits for the turns (./kws23-list-plan.mjs), asks `staff.sites.list` through the
// staff app as somebody who signed in, four at a time, and sends every call with its time. Nothing is
// warmed up: the first call of each filter counts as the others do.
import { once } from 'node:events';
import { encodeSitesCursor } from '../../../packages/server-admin/src/sites/list.ts';
import { signInStaff, staffApp } from '../../../packages/server-admin/src/testing.ts';
import { misfits } from './kws23-list-plan.mjs';

const AT_ONCE = 4;

interface Call {
  input: { tenantId?: string; status?: string; flagged?: boolean; address?: string };
  place: [at: string, siteId: string, tenantId: string] | null;
  siteId: string | null;
}
interface Turn {
  filter: string;
  /** Each call goes on where the page before ended, and from the first page after the last. */
  goesOn: boolean;
  calls: Call[];
}
interface Page {
  sites: { siteId: string; tenantId: string }[];
  nextCursor: string | null;
}

process.once('disconnect', () => process.exit(1));
const staff = staffApp();
const { cookie } = await signInStaff('support');
process.send?.({ ready: true });
const [{ turns }] = (await once(process, 'message')) as [{ turns: Turn[] }];

const calls: object[] = [];
const seen = new Set<string>();
let next = 0;
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    while (next < turns.length) {
      const { filter, goesOn, calls: asked } = turns[next] as Turn;
      next += 1;
      const [place] = asked.map((call) => call.place);
      let cursor: string | null = place
        ? encodeSitesCursor({ at: place[0], siteId: place[1], tenantId: place[2] })
        : null;
      for (const call of asked) {
        const cold = !seen.has(filter);
        seen.add(filter);
        const input = { ...call.input, ...(cursor === null ? {} : { cursor }) };
        const from = performance.now();
        const { status, data } = await staff.call('staff.sites.list', input, cookie);
        const ms = performance.now() - from;
        const page = (status === 200 ? data : { sites: [], nextCursor: null }) as Page;
        const rows = page.sites.length;
        calls.push({ filter, ms, status, rows, cold, wrong: misfits(call, page.sites) });
        cursor = goesOn ? page.nextCursor : null;
      }
    }
  }),
);
await new Promise((done) => {
  process.send?.({ result: calls }, done);
});
process.exit(0);
