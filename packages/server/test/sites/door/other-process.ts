// Run by counters.test.ts as a process of its own: opens the door once with the key of its
// environment and prints the counter keys it wrote.
import { type DoorRule, openDoor, type SiteRef } from '../../../src/sites/door/index.ts';
import { listed, newStand, sending, ticketOf } from './support.ts';

const { site, rule, ip, at } = JSON.parse(process.argv[2] ?? '{}') as {
  site: SiteRef;
  rule: DoorRule;
  ip: string;
  at: number;
};
listed(rule);
const s = newStand({ env: process.env });
s.clock.at = at;
const request = sending(site, { ip, ticket: ticketOf(site, rule, s.deps) });
const result = await openDoor(request, site, rule, s.deps);
process.stdout.write(JSON.stringify({ ok: result.ok, keys: s.counts.writes }));
process.exit(0);
